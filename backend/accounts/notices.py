"""Emails that tell a person what an administrator did to their account.

Email is the one channel that always reaches them: a suspended, archived or deleted account cannot sign in to see
the notification bell, and phone alerts only go to approved accounts. Each notice is recorded in Email History
(the EventNotification table, with no event) and retried by the background scheduler if delivery fails.
The notice never names the administrator: it is signed by the Campus Parking Administration.
"""
from django.conf import settings
from django.db import transaction

from parking.models import EventNotification, Notification

Kind = EventNotification.Kind

NOTICES = {
    Kind.ACCOUNT_SUSPENDED: (
        "Your CampusPark account has been suspended",
        "Your CampusPark account has been suspended.",
        "While it is suspended you cannot sign in, and your registered vehicle cannot use campus parking.",
    ),
    Kind.ACCOUNT_ARCHIVED: (
        "Your CampusPark account has been archived",
        "Your CampusPark account has been archived.",
        "You can no longer sign in, and your registered vehicle can no longer use campus parking. "
        "Your parking records are kept by the administration.",
    ),
    Kind.ACCOUNT_DELETED: (
        "Your CampusPark account has been deleted",
        "Your CampusPark account has been permanently deleted.",
        "You can no longer sign in, and your vehicle is no longer registered for campus parking. "
        "To use campus parking again, you will need to register a new account.",
    ),
    Kind.ACCOUNT_REINSTATED: (
        "Your CampusPark account is active again",
        "Your CampusPark account has been reinstated.",
        "You can sign in again, and your registered vehicle can use campus parking.",
    ),
    Kind.ACCOUNT_RESTORED: (
        "Your CampusPark account has been restored",
        "Your CampusPark account has been restored.",
        "You can sign in again, and your registered vehicle can use campus parking.",
    ),
}
WELCOME_BACK = {Kind.ACCOUNT_REINSTATED, Kind.ACCOUNT_RESTORED}


def _blocked(email):
    domain = email.rsplit("@", 1)[-1].lower()
    return domain in settings.EMAIL_BLOCKED_DOMAINS


def _body(name, kind, reason):
    _, headline, meaning = NOTICES[kind]
    lines = [f"Dear {name},", "", headline]
    if reason:
        lines += ["", f"Reason: {reason}"]
    lines += ["", meaning, ""]
    if kind in WELCOME_BACK:
        lines += [f"Sign in: {settings.FRONTEND_URL}/login", ""]
    else:
        contact = f" ({settings.PARKING_OFFICE_CONTACT})" if settings.PARKING_OFFICE_CONTACT else ""
        lines += [f"If you think this is a mistake, please visit or contact the Campus Parking Office{contact}.", ""]
    lines += ["Campus Parking Administration", "Parking Management System"]
    return "\n".join(lines) + "\n"


def send_account_notice(user, kind, reason=""):
    """Record and send one account notice after the current transaction commits. Returns the record, or None
    when the address must never receive real email (EMAIL_BLOCKED_DOMAINS)."""
    from parking.events import dispatch_notifications

    if not user.email or _blocked(user.email):
        return None
    subject = f"CampusPark - {NOTICES[kind][0]}"
    notice = EventNotification.objects.create(
        event=None,
        recipient=user,
        recipient_email=user.email,
        recipient_label=user.full_name,
        kind=kind,
        revision=0,
        subject=subject,
        body=_body(user.full_name, kind, reason),
    )
    transaction.on_commit(lambda: dispatch_notifications([notice.pk]))
    if kind in WELCOME_BACK:
        # Approved again, so the bell and phone alerts reach them too.
        from parking.services import notify

        notify(user, NOTICES[kind][0], NOTICES[kind][2], Notification.Level.SUCCESS, "/dashboard", push=True)
    return notice
