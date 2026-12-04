"""Web Push: CampusPark's own phone notifications for student assistants and faculty.

Each browser or installed app that turns on "Phone notifications" stores one PushSubscription. Sending goes through
the browser vendor's push service (Google, Apple, Microsoft, Mozilla) over HTTPS, signed with our VAPID key.
Messages are sent by one background worker, in order, so a notice to every member never starts hundreds of threads.
"""
import json
import logging
import queue
import threading

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import close_old_connections, transaction
from django.utils import timezone

from .models import PushSubscription

log = logging.getLogger(__name__)
DEFAULT_TTL = 12 * 60 * 60  # an event notice is still useful hours later


def push_enabled():
    return bool(settings.VAPID_PUBLIC_KEY and settings.VAPID_PRIVATE_KEY)


def push_roles():
    User = get_user_model()
    return (User.Role.STUDENT, User.Role.FACULTY)


def can_receive(user):
    User = get_user_model()
    return bool(user and user.is_active and user.role in push_roles() and user.account_status == User.AccountStatus.APPROVED)


def _vapid_claims():
    return {"sub": settings.VAPID_SUBJECT}


def deliver(user_id, payload, ttl=DEFAULT_TTL, urgency="normal"):
    """Send one notification to every device of one user. Expired devices are removed."""
    from pywebpush import WebPushException, webpush

    User = get_user_model()
    user = User.objects.filter(pk=user_id).first()
    if not push_enabled() or not can_receive(user):
        return 0
    sent = 0
    data = json.dumps(payload)
    for sub in PushSubscription.objects.filter(user_id=user_id):
        try:
            webpush(
                subscription_info={"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
                data=data,
                vapid_private_key=settings.VAPID_PRIVATE_KEY,
                vapid_claims=_vapid_claims(),
                ttl=ttl,
                headers={"Urgency": urgency},
                timeout=10,
            )
            sent += 1
            PushSubscription.objects.filter(pk=sub.pk).update(last_success_at=timezone.now(), failures=0)
        except WebPushException as exc:
            code = getattr(exc.response, "status_code", None)
            if code in (404, 410):  # the user turned notifications off or uninstalled: forget this device
                sub.delete()
            else:
                log.warning("Push to subscription %s failed: HTTP %s", sub.pk, code)
                PushSubscription.objects.filter(pk=sub.pk).update(failures=sub.failures + 1)
        except Exception as exc:  # network trouble must never break the caller
            log.warning("Push to subscription %s failed: %s", sub.pk, exc.__class__.__name__)
    return sent


_queue = queue.Queue()
_worker = None
_worker_lock = threading.Lock()


def _run():
    while True:
        job = _queue.get()
        try:
            deliver(*job)
        except Exception:
            log.exception("Push delivery stopped unexpectedly")
        finally:
            close_old_connections()
            _queue.task_done()


def _start_worker():
    global _worker
    with _worker_lock:
        if _worker is None or not _worker.is_alive():
            _worker = threading.Thread(target=_run, name="web-push", daemon=True)
            _worker.start()


def send_push(user, title, body, url="/dashboard", tag="", ttl=DEFAULT_TTL, urgency="normal"):
    """Queue a phone notification for after the current transaction commits. Does nothing for admins."""
    if not push_enabled() or not can_receive(user):
        return
    payload = {"title": title, "body": body, "url": url or "/dashboard", "tag": tag}
    job = (user.pk, payload, ttl, urgency)
    if getattr(settings, "PUSH_SYNC", False):  # tests
        transaction.on_commit(lambda: deliver(*job))
        return

    def enqueue():
        _start_worker()
        _queue.put(job)

    transaction.on_commit(enqueue)
