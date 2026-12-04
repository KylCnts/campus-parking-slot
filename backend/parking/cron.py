"""Wake-up endpoint for an outside scheduler (cron-job.org, GitHub Actions, ...).

Render's free tier puts the backend to sleep when no one is using it, which also stops the in-process scheduler,
so an event-day reminder could be missed. Calling this URL every few minutes wakes the server and runs the same
work the scheduler does. It is protected by CRON_SECRET, sent as `Authorization: Bearer <CRON_SECRET>`.
"""
import hmac
import logging

from django.conf import settings
from django.http import Http404, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods

from .scheduling import process_schedule, retry_stuck_emails

log = logging.getLogger(__name__)


@csrf_exempt
@require_http_methods(["GET", "POST"])
def run_schedule(request):
    secret = settings.CRON_SECRET
    if not secret:
        raise Http404  # turned off until CRON_SECRET is set
    header = request.headers.get("Authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if not hmac.compare_digest(token.encode(), secret.encode()):
        return JsonResponse({"detail": "Invalid or missing cron token."}, status=401)
    try:
        released = process_schedule()
        retry_stuck_emails()
    except Exception:
        log.exception("Cron schedule run failed")
        return JsonResponse({"detail": "The schedule run failed. See the server log."}, status=500)
    return JsonResponse({"ok": True, "released_slots": len(released)})
