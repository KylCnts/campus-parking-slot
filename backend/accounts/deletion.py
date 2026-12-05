"""Permanent account deletion.

Archive is the normal way to remove someone (it keeps their history and can be undone). Delete is for accounts
that should never have existed: duplicates, test accounts, spam or mistaken registrations. So it is allowed only
for accounts with no parking history, and only the Head Admin (a superuser) may do it.
"""
from django.db import transaction
from django.db.models import Exists, OuterRef

from parking.models import ParkingTransaction, Vehicle
from parking.services import audit, close_user_connections, log_activity, snapshot

from .models import AccountVerification, User
from .verification import _delete_image

SELF = "You cannot delete your own account."
HEAD_ADMIN_ONLY = "Only the Head Admin can permanently delete accounts. Archive it instead."
HAS_HISTORY = "This account has parking history. Archive it instead to keep the records."

USER_FIELDS = ("full_name", "email", "role", "id_number", "department", "year_level", "contact_number", "account_status")


def can_delete_accounts(user):
    return bool(user and user.is_authenticated and user.is_superuser)


def history_annotation():
    """Annotate a User queryset with has_parking_history, without a query per row."""
    return Exists(ParkingTransaction.objects.filter(vehicle__owner=OuterRef("pk")))


def has_parking_history(user):
    annotated = getattr(user, "has_parking_history", None)
    if annotated is not None:
        return annotated
    return ParkingTransaction.objects.filter(vehicle__owner=user).exists()


def delete_blocker(actor, user):
    """Why `actor` may not delete `user`, or None when they may."""
    if user.pk == actor.pk:
        return SELF
    if not can_delete_accounts(actor):
        return HEAD_ADMIN_ONLY
    if has_parking_history(user):
        return HAS_HISTORY
    return None


def delete_account(request, user_id, reason, notify_user=True):
    """Delete the account and everything that only made sense with it. Returns what was removed.

    `reason` goes into the audit trail and, when `notify_user`, into the email that tells the person.
    Raises PermissionError or ValueError with a message for the administrator.
    """
    from .notices import Kind, send_account_notice

    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=user_id)
        blocker = delete_blocker(request.user, user)
        if blocker == HEAD_ADMIN_ONLY:
            raise PermissionError(blocker)
        if blocker:
            raise ValueError(blocker)

        # The vehicle record stays, marked retired with the owner's name, so its plate can be registered again.
        plates = list(user.vehicles.values_list("plate_number", flat=True))
        Vehicle.objects.filter(owner=user).update(owner_name=user.full_name, is_active=False)

        # A registration nobody reviewed has no decision worth keeping; remove it and its School ID photo.
        # Decided reviews stay on record (their photos were already deleted when the decision was made).
        pending = list(user.verifications.select_for_update().filter(status=AccountVerification.Status.PENDING))
        for verification in pending:
            _delete_image(verification)
            verification.delete()
        for verification in user.verifications.filter(school_id_image__gt=""):
            _delete_image(verification)
            verification.save(update_fields=["school_id_image", "image_deleted_at"])

        notice = send_account_notice(user, Kind.ACCOUNT_DELETED, reason) if notify_user else None
        summary = {"email": user.email, "plates": plates, "pending_registration_removed": bool(pending), "emailed": notice is not None}
        audit(request, "ACCOUNT_DELETED", user, snapshot(user, USER_FIELDS), None, reason)
        close_user_connections(user.pk)
        user.delete()  # notifications and phone alert subscriptions go with it; logs keep the actor's name
        log_activity(request.user, "USER_DELETE", f"Deleted account {summary['email']}.", request)
    return summary
