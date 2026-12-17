"""Permanent account deletion.

Archive is the normal way to remove someone (it keeps their history and can be undone). Permanent deletion is
reserved for the Head Admin (a superuser) and removes the account together with its vehicles and parking history,
provided none of its vehicles are currently parked.
"""
from django.db import transaction
from django.db.models import Exists, OuterRef

from parking.models import ParkingTransaction, Reservation, Vehicle
from parking.services import audit, close_user_connections, log_activity, snapshot

from .models import AccountVerification, User
from .verification import _delete_image

SELF = "You cannot delete your own account."
HEAD_ADMIN_ONLY = "Only the Head Admin can permanently delete accounts. Archive it instead."
ACTIVE_PARKING = "This account currently has a parked vehicle. Record its exit or release the slot first."

USER_FIELDS = ("full_name", "email", "role", "id_number", "department", "year_level", "contact_number", "account_status")


def can_delete_accounts(user):
    return bool(user and user.is_authenticated and user.is_superuser)


def history_annotation():
    """Annotate a User queryset with has_parking_history, without a query per row."""
    return Exists(ParkingTransaction.objects.filter(vehicle__owner=OuterRef("pk")))


def active_parking_annotation():
    """Annotate a User queryset with has_active_parking, without a query per row."""
    return Exists(
        ParkingTransaction.objects.filter(vehicle__owner=OuterRef("pk"), status=ParkingTransaction.Status.ACTIVE)
    )


def has_parking_history(user):
    annotated = getattr(user, "has_parking_history", None)
    if annotated is not None:
        return annotated
    return ParkingTransaction.objects.filter(vehicle__owner=user).exists()


def has_active_parking(user):
    annotated = getattr(user, "has_active_parking", None)
    if annotated is not None:
        return annotated
    return ParkingTransaction.objects.filter(vehicle__owner=user, status=ParkingTransaction.Status.ACTIVE).exists()


def delete_blocker(actor, user):
    """Why `actor` may not delete `user`, or None when they may."""
    if user.pk == actor.pk:
        return SELF
    if not can_delete_accounts(actor):
        return HEAD_ADMIN_ONLY
    if has_active_parking(user):
        return ACTIVE_PARKING
    return None


def delete_account(request, user_id, reason, notify_user=True):
    """Delete the account, its vehicles, and its parking history. Returns what was removed.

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

        vehicles = list(user.vehicles.select_for_update())
        plates = [v.plate_number for v in vehicles]
        deleted_txns = 0
        deleted_reservations = 0
        if vehicles:
            if ParkingTransaction.objects.filter(vehicle__in=vehicles, status=ParkingTransaction.Status.ACTIVE).exists():
                raise ValueError(ACTIVE_PARKING)
            _, res_counts = Reservation.objects.filter(vehicle__in=vehicles).delete()
            deleted_reservations = res_counts.get(Reservation._meta.label, 0)
            _, txn_counts = ParkingTransaction.objects.filter(vehicle__in=vehicles).delete()
            deleted_txns = txn_counts.get(ParkingTransaction._meta.label, 0)
            Vehicle.objects.filter(pk__in=[v.pk for v in vehicles]).delete()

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
        previous = snapshot(user, USER_FIELDS)
        if plates:
            previous["vehicles"] = plates
        if deleted_txns:
            previous["parking_records"] = deleted_txns
        summary = {
            "email": user.email,
            "plates": plates,
            "deleted_transactions": deleted_txns,
            "deleted_reservations": deleted_reservations,
            "pending_registration_removed": bool(pending),
            "emailed": notice is not None,
        }
        audit(request, "ACCOUNT_DELETED", user, previous, None, reason)
        close_user_connections(user.pk)
        user.delete()  # notifications and phone alert subscriptions go with it; logs keep the actor's name
        log_activity(request.user, "USER_DELETE", f"Deleted account {summary['email']}.", request)
    return summary
