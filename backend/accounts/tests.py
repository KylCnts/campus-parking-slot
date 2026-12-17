from datetime import timedelta
from unittest import mock

from django.core import mail
from django.core.exceptions import ValidationError
from django.test import SimpleTestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from parking.testing import school_id_png

from .email_codes import CODES_PER_EMAIL_PER_HOUR, MAX_ATTEMPTS
from .models import EmailVerificationCode, User
from .validators import clean_gmail, normalize_ph_mobile

PW = "Str0ng!Passw0rd"
SEND = "/api/auth/register/email-code/"
VERIFY = "/api/auth/register/verify-email/"
REGISTER = "/api/auth/register/"


class ValidatorTests(SimpleTestCase):
    def test_gmail_only(self):
        self.assertEqual(clean_gmail("  Juan.DelaCruz@Gmail.com "), "juan.delacruz@gmail.com")
        self.assertEqual(clean_gmail("juan@googlemail.com"), "juan@gmail.com")
        for bad in ["juan@yahoo.com", "juan@gmail.co", "juan@gmail.com.ph", "juan+parking@gmail.com", ".juan@gmail.com",
                    "ju..an@gmail.com", "juan_dc@gmail.com", "@gmail.com", "juan", ""]:
            with self.assertRaises(ValidationError, msg=bad):
                clean_gmail(bad)

    def test_ph_mobile(self):
        for raw in ["09171234567", "0917 123 4567", "0917-123-4567", "+639171234567", "+63 917 123 4567", "639171234567", "9171234567", "(0917) 123-4567"]:
            self.assertEqual(normalize_ph_mobile(raw), "+639171234567", raw)
        self.assertEqual(normalize_ph_mobile("   "), "")
        for bad in ["abc", "0917123456", "091712345678", "0287654321", "+1 917 123 4567", "08171234567", "0917l234567", "917+1234567", "1e10"]:
            with self.assertRaises(ValidationError, msg=bad):
                normalize_ph_mobile(bad)


def last_code():
    return mail.outbox[-1].subject.split(" ")[0]


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class EmailVerificationTests(TransactionTestCase):
    def setUp(self):
        self.c = APIClient()

    def body(self, proof, **over):
        return {
            "role": "FACULTY", "full_name": "Maria Santos", "id_number": "EMP-77", "email": "maria.santos@gmail.com",
            "email_proof": proof, "password": PW, "confirm_password": PW, "department": "College of Business",
            "vehicle_type": "CAR", "vehicle_color": "Red", "vehicle_brand_model": "Toyota Vios", "plate_number": "MSA 777",
            "school_id": school_id_png(), "accept_privacy": True, **over,
        }

    def verified_proof(self, email="maria.santos@gmail.com"):
        self.assertEqual(self.c.post(SEND, {"email": email}, format="json").status_code, 200)
        r = self.c.post(VERIFY, {"email": email, "code": last_code()}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["email_proof"]

    def test_full_flow(self):
        r = self.c.post(SEND, {"email": "Maria.Santos@Gmail.com"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data["email"], r.data["resend_in"]), ("maria.santos@gmail.com", 60))
        message = mail.outbox[-1]
        code = last_code()
        self.assertRegex(code, r"^\d{6}$")
        self.assertEqual(message.to, ["maria.santos@gmail.com"])
        self.assertIn(code, message.body)
        self.assertNotIn(code, EmailVerificationCode.objects.get().code_hash)  # only a hash is stored

        r = self.c.post(VERIFY, {"email": "maria.santos@gmail.com", "code": code}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        r = self.c.post(REGISTER, self.body(r.data["email_proof"], contact_number="0917 123 4567"), format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        user = User.objects.get(email="maria.santos@gmail.com")
        self.assertIsNotNone(user.email_verified_at)
        self.assertEqual((user.contact_number, user.account_status), ("+639171234567", "PENDING"))

    def test_only_gmail_is_accepted(self):
        r = self.c.post(SEND, {"email": "maria@yahoo.com"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Gmail", str(r.data["email"]))
        self.assertEqual(len(mail.outbox), 0)

    def test_register_requires_a_matching_unused_proof(self):
        self.assertIn("email_proof", self.c.post(REGISTER, self.body(""), format="multipart").data)
        self.assertIn("email_proof", self.c.post(REGISTER, self.body("forged"), format="multipart").data)
        other = self.verified_proof("someone.else@gmail.com")
        self.assertIn("email_proof", self.c.post(REGISTER, self.body(other), format="multipart").data)

        proof = self.verified_proof()
        self.assertEqual(self.c.post(REGISTER, self.body(proof), format="multipart").status_code, 201)
        reuse = self.c.post(REGISTER, self.body(proof, email="maria.santos@gmail.com", id_number="EMP-78", plate_number="MSA 778"), format="multipart")
        self.assertEqual(reuse.status_code, 400)

    def test_proof_expires(self):
        proof = self.verified_proof()
        with mock.patch("accounts.email_codes.PROOF_MAX_AGE", timedelta(seconds=-1)):
            r = self.c.post(REGISTER, self.body(proof), format="multipart")
        self.assertIn("expired", str(r.data["email_proof"]))

    def test_wrong_codes_lock_the_code(self):
        self.c.post(SEND, {"email": "maria.santos@gmail.com"}, format="json")
        code = last_code()
        wrong = "000000" if code != "000000" else "111111"
        r = self.c.post(VERIFY, {"email": "maria.santos@gmail.com", "code": wrong}, format="json")
        self.assertIn(f"{MAX_ATTEMPTS - 1} attempts left", str(r.data["code"]))
        for _ in range(MAX_ATTEMPTS - 1):
            self.c.post(VERIFY, {"email": "maria.santos@gmail.com", "code": wrong}, format="json")
        r = self.c.post(VERIFY, {"email": "maria.santos@gmail.com", "code": code}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Request a new code", str(r.data["code"]))
        self.assertIn("6-digit", str(self.c.post(VERIFY, {"email": "maria.santos@gmail.com", "code": "12ab56"}, format="json").data))

    def test_expired_code(self):
        self.c.post(SEND, {"email": "maria.santos@gmail.com"}, format="json")
        EmailVerificationCode.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        r = self.c.post(VERIFY, {"email": "maria.santos@gmail.com", "code": last_code()}, format="json")
        self.assertIn("expired", str(r.data["code"]))

    def test_resend_cooldown_and_hourly_limit(self):
        self.assertEqual(self.c.post(SEND, {"email": "maria.santos@gmail.com"}, format="json").status_code, 200)
        r = self.c.post(SEND, {"email": "maria.santos@gmail.com"}, format="json")
        self.assertEqual(r.status_code, 429)
        self.assertGreater(r.data["retry_after"], 0)
        for _ in range(CODES_PER_EMAIL_PER_HOUR):
            EmailVerificationCode.objects.update(created_at=timezone.now() - timedelta(minutes=2))
            self.c.post(SEND, {"email": "maria.santos@gmail.com"}, format="json")
        EmailVerificationCode.objects.update(created_at=timezone.now() - timedelta(minutes=2))
        r = self.c.post(SEND, {"email": "maria.santos@gmail.com"}, format="json")
        self.assertEqual(r.status_code, 429)
        self.assertIn("Too many codes", r.data["detail"])

    @override_settings(EMAIL_CODE_DAILY_LIMIT=2)
    def test_daily_limit_protects_the_email_quota(self):
        self.c.post(SEND, {"email": "one.person@gmail.com"}, format="json")
        self.c.post(SEND, {"email": "two.person@gmail.com"}, format="json")
        self.assertEqual(self.c.post(SEND, {"email": "three.person@gmail.com"}, format="json").status_code, 429)
        self.assertEqual(len(mail.outbox), 2)

    def test_registered_gmail_is_not_revealed(self):
        User.objects.create_user(email="juan.dc@gmail.com", password=PW, full_name="Juan")
        fresh = self.c.post(SEND, {"email": "new.person@gmail.com"}, format="json")
        taken = self.c.post(SEND, {"email": "juandc@gmail.com"}, format="json")  # same inbox, without the period
        self.assertEqual((fresh.status_code, taken.status_code), (200, 200))
        self.assertEqual(set(fresh.data), set(taken.data))
        self.assertIn("already have an account", mail.outbox[-1].subject)
        self.assertNotRegex(mail.outbox[-1].body, r"\b\d{6}\b")

    def test_failed_delivery_does_not_use_up_limits(self):
        with mock.patch("accounts.email_codes.EmailMessage.send", side_effect=OSError("down")):
            r = self.c.post(SEND, {"email": "maria.santos@gmail.com"}, format="json")
        self.assertEqual(r.status_code, 503)
        self.assertFalse(EmailVerificationCode.objects.exists())
        self.assertEqual(self.c.post(SEND, {"email": "maria.santos@gmail.com"}, format="json").status_code, 200)

    def test_phone_is_optional_and_mobile_only(self):
        proof = self.verified_proof()
        bad = self.c.post(REGISTER, self.body(proof, contact_number="(02) 8765 4321"), format="multipart")
        self.assertIn("contact_number", bad.data)
        r = self.c.post(REGISTER, self.body(proof), format="multipart")  # no contact_number at all
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(User.objects.get(email="maria.santos@gmail.com").contact_number, "")

    def test_profile_and_admin_store_the_same_format(self):
        admin = User.objects.create_superuser(email="admin@campus.edu", password=PW)
        member = User.objects.create_user(email="m@gmail.com", password=PW, full_name="Member", role="FACULTY", id_number="F1")
        self.c.force_authenticate(member)
        self.assertEqual(self.c.patch("/api/auth/me/", {"contact_number": "+63 998 765 4321"}, format="json").status_code, 200)
        member.refresh_from_db()
        self.assertEqual(member.contact_number, "+639987654321")
        self.assertIn("contact_number", self.c.patch("/api/auth/me/", {"contact_number": "12345"}, format="json").data)
        self.c.force_authenticate(admin)
        r = self.c.patch(f"/api/users/{member.pk}/", {"contact_number": "09181112222"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["contact_number"], "+639181112222")


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class AccountDeletionTests(TransactionTestCase):
    def setUp(self):
        from parking.models import ParkingArea, ParkingSpace

        ParkingSpace.objects.all().delete()
        ParkingArea.objects.all().delete()
        self.head = User.objects.create_superuser(email="head@campus.edu", password=PW, full_name="Head Admin")
        self.guard = User.objects.create_user(email="guard@campus.edu", password=PW, full_name="Gate Guard", role="ADMIN")
        area = ParkingArea.objects.create(name="Main Row", code="A")
        self.space = ParkingSpace.objects.create(slot_number="A-01", area=area, category="FACULTY")

    def api(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def member(self, i, **extra):
        from parking.models import Vehicle

        user = User.objects.create_user(email=f"m{i}@gmail.com", password=PW, full_name=f"Member {i}", role="FACULTY", id_number=f"F{i}", **extra)
        Vehicle.objects.create(plate_number=f"DEL {i}00", owner=user, category="FACULTY", vehicle_type="CAR", brand_model="Toyota Vios")
        return user

    def give_history(self, user, status="COMPLETED"):
        from parking.models import ParkingSessionLog, ParkingTransaction

        txn = ParkingTransaction.objects.create(vehicle=user.vehicles.get(), space=self.space, category="FACULTY", entry_time=timezone.now(), status=status)
        ParkingSessionLog.objects.create(session=txn, action="STARTED", actor=self.head, actor_name=self.head.full_name)
        return txn

    def test_rows_explain_who_can_delete(self):
        clean, used, parked = self.member(1), self.member(2), self.member(3)
        self.give_history(used, status="COMPLETED")
        self.give_history(parked, status="ACTIVE")
        rows = {u["email"]: u for u in self.api(self.head).get("/api/users/", {"page_size": 50}).data["results"]}
        self.assertIsNone(rows[clean.email]["delete_blocker"])
        self.assertIsNone(rows[used.email]["delete_blocker"])
        self.assertTrue(rows[used.email]["has_parking_history"])
        self.assertIn("parked vehicle", rows[parked.email]["delete_blocker"])
        self.assertIn("own account", rows["head@campus.edu"]["delete_blocker"])
        guard_rows = {u["email"]: u for u in self.api(self.guard).get("/api/users/", {"page_size": 50}).data["results"]}
        self.assertIn("Head Admin", guard_rows[clean.email]["delete_blocker"])
        self.assertTrue(self.api(self.head).get("/api/auth/me/").data["is_superuser"])

    def test_only_the_head_admin_can_delete(self):
        clean = self.member(1)
        self.assertEqual(self.api(self.guard).delete(f"/api/users/{clean.pk}/", {"reason": "Duplicate account"}, format="json").status_code, 403)
        self.assertTrue(User.objects.filter(pk=clean.pk).exists())
        self.assertEqual(self.api(self.head).delete(f"/api/users/{self.head.pk}/", {"reason": "Duplicate account"}, format="json").status_code, 400)

    def test_active_parking_blocks_delete(self):
        parked = self.member(2)
        self.give_history(parked, status="ACTIVE")
        r = self.api(self.head).delete(f"/api/users/{parked.pk}/", {"reason": "Duplicate account"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("parked", r.data["detail"])
        self.assertTrue(User.objects.filter(pk=parked.pk).exists())

    def test_delete_with_history_purges_records_and_frees_plate(self):
        from parking.models import AuditLog, ParkingSessionLog, ParkingTransaction, Reservation, Vehicle

        used = self.member(2, account_status="ARCHIVED")
        vehicle = used.vehicles.get()
        txn = self.give_history(used, status="COMPLETED")
        res = Reservation.objects.create(
            user=used,
            vehicle=vehicle,
            space=self.space,
            status="FULFILLED",
            arrival_time=timezone.now(),
            expires_at=timezone.now(),
            transaction=txn,
        )
        r = self.api(self.head).delete(f"/api/users/{used.pk}/", {"reason": "Purging old archived account"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual((r.data["plates"], r.data["deleted_transactions"], r.data["deleted_reservations"]), (["DEL 200"], 1, 1))
        self.assertFalse(User.objects.filter(pk=used.pk).exists())
        self.assertFalse(Vehicle.objects.filter(pk=vehicle.pk).exists())
        self.assertFalse(ParkingTransaction.objects.filter(pk=txn.pk).exists())
        self.assertFalse(ParkingSessionLog.objects.filter(session_id=txn.pk).exists())
        self.assertFalse(Reservation.objects.filter(pk=res.pk).exists())
        entry = AuditLog.objects.get(action="ACCOUNT_DELETED")
        self.assertEqual(entry.previous_value["parking_records"], 1)
        self.assertEqual(entry.previous_value["vehicles"], ["DEL 200"])

        # Re-registering the freed plate starts with clean parking history.
        from accounts.email_codes import issue_email_proof

        body = {
            "role": "FACULTY", "full_name": "Fresh Owner", "id_number": "EMP-FRESH", "email": "fresh.owner@gmail.com",
            "email_proof": issue_email_proof("fresh.owner@gmail.com"), "password": PW, "confirm_password": PW,
            "department": "College of Business", "vehicle_type": "CAR", "vehicle_color": "Red", "vehicle_brand_model": "Toyota Vios",
            "plate_number": "DEL 200", "school_id": school_id_png(), "accept_privacy": True,
        }
        self.assertEqual(APIClient().post(REGISTER, body, format="multipart").status_code, 201)
        fresh = User.objects.get(email="fresh.owner@gmail.com")
        self.assertEqual(ParkingTransaction.objects.filter(vehicle__owner=fresh).count(), 0)

    def test_delete_frees_the_plate_and_keeps_records(self):
        from parking.models import AuditLog, Vehicle

        clean = self.member(1)
        r = self.api(self.head).delete(f"/api/users/{clean.pk}/", {"reason": "Duplicate account"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["plates"], ["DEL 100"])
        self.assertFalse(User.objects.filter(pk=clean.pk).exists())
        self.assertFalse(Vehicle.objects.filter(plate_number="DEL 100").exists())
        entry = AuditLog.objects.get(action="ACCOUNT_DELETED")
        self.assertEqual((entry.actor_email, entry.previous_value["email"]), ("head@campus.edu", "m1@gmail.com"))

        # The same plate can be registered again by a new account.
        from accounts.email_codes import issue_email_proof

        body = {
            "role": "FACULTY", "full_name": "New Owner", "id_number": "EMP-NEW", "email": "new.owner@gmail.com",
            "email_proof": issue_email_proof("new.owner@gmail.com"), "password": PW, "confirm_password": PW,
            "department": "College of Business", "vehicle_type": "CAR", "vehicle_color": "Red", "vehicle_brand_model": "Toyota Vios",
            "plate_number": "DEL 100", "school_id": school_id_png(), "accept_privacy": True,
        }
        self.assertEqual(APIClient().post(REGISTER, body, format="multipart").status_code, 201)

    def test_deleting_a_pending_registration_removes_the_id_photo(self):
        from .models import AccountVerification

        clean = self.member(3, account_status="PENDING")
        v = AccountVerification.objects.create(user=clean, applicant_name=clean.full_name, applicant_email=clean.email, user_type="FACULTY", school_id_image=school_id_png())
        storage, name = v.school_id_image.storage, v.school_id_image.name
        self.assertTrue(storage.exists(name))
        r = self.api(self.head).delete(f"/api/users/{clean.pk}/", {"reason": "Duplicate account"}, format="json")
        self.assertTrue(r.data["pending_registration_removed"])
        self.assertFalse(AccountVerification.objects.filter(pk=v.pk).exists())
        self.assertFalse(storage.exists(name))

    def test_orphaned_registration_is_closed_instead_of_crashing(self):
        from .models import AccountVerification

        v = AccountVerification.objects.create(user=None, applicant_name="Gone", applicant_email="gone@gmail.com", user_type="FACULTY", school_id_image=school_id_png())
        storage, name = v.school_id_image.storage, v.school_id_image.name
        r = self.api(self.head).post(f"/api/verifications/{v.pk}/approve/")
        self.assertEqual(r.status_code, 400)
        self.assertIn("no longer exists", r.data["detail"])
        v.refresh_from_db()
        self.assertEqual(v.status, "REJECTED")
        self.assertFalse(storage.exists(name))


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", EMAIL_BLOCKED_DOMAINS=["campus.edu"])
class AccountNoticeTests(TransactionTestCase):
    def setUp(self):
        self.head = User.objects.create_superuser(email="head@campus.edu", password=PW, full_name="Head Admin")
        self.member = User.objects.create_user(email="ana.cruz@gmail.com", password=PW, full_name="Ana Cruz", role="FACULTY", id_number="F1")
        self.c = APIClient()
        self.c.force_authenticate(self.head)

    def notices(self):
        from parking.models import EventNotification

        return list(EventNotification.objects.filter(event__isnull=True).order_by("id"))

    def test_status_changes_email_the_user_with_the_reason(self):
        self.c.post(f"/api/users/{self.member.pk}/suspend/", {"reason": "Parked in a fire lane twice"}, format="json")
        self.c.post(f"/api/users/{self.member.pk}/reinstate/", {}, format="json")
        self.c.post(f"/api/users/{self.member.pk}/archive/", {"reason": "Graduated in 2026"}, format="json")
        self.c.post(f"/api/users/{self.member.pk}/restore/", {}, format="json")
        kinds = [n.kind for n in self.notices()]
        self.assertEqual(kinds, ["ACCOUNT_SUSPENDED", "ACCOUNT_REINSTATED", "ACCOUNT_ARCHIVED", "ACCOUNT_RESTORED"])
        self.assertEqual([n.status for n in self.notices()], ["SENT"] * 4)
        suspended = mail.outbox[0]
        self.assertEqual(suspended.to, ["ana.cruz@gmail.com"])
        self.assertIn("suspended", suspended.subject)
        self.assertIn("Reason: Parked in a fire lane twice", suspended.body)
        self.assertNotIn("Head Admin", suspended.body)  # signed by the administration, never by a person
        self.assertIn("/login", mail.outbox[1].body)
        # Back to approved: the bell gets a notice too.
        self.assertTrue(self.member.notifications.filter(title__icontains="active again").exists())

    def test_email_history_lists_account_notices(self):
        self.c.post(f"/api/users/{self.member.pk}/suspend/", {"reason": "Parked in a fire lane"}, format="json")
        rows = self.c.get("/api/event-notifications/", {"scope": "account"}).data["results"]
        self.assertEqual((rows[0]["kind"], rows[0]["event_name"], rows[0]["recipient_name"]), ("ACCOUNT_SUSPENDED", None, "Ana Cruz"))
        self.assertEqual(self.c.get("/api/event-notifications/", {"scope": "event"}).data["count"], 0)

    def test_delete_requires_a_reason_and_can_skip_the_email(self):
        r = self.c.delete(f"/api/users/{self.member.pk}/", {}, format="json")
        self.assertIn("reason", r.data)
        spam = User.objects.create_user(email="spam.bot@gmail.com", password=PW, full_name="Spam", role="FACULTY", id_number="F9")
        r = self.c.delete(f"/api/users/{spam.pk}/", {"reason": "Fake registration", "notify": False}, format="json")
        self.assertEqual((r.status_code, r.data["emailed"]), (200, False))
        r = self.c.delete(f"/api/users/{self.member.pk}/", {"reason": "Duplicate of another account"}, format="json")
        self.assertTrue(r.data["emailed"])
        self.assertEqual([m.to for m in mail.outbox], [["ana.cruz@gmail.com"]])
        self.assertIn("Reason: Duplicate of another account", mail.outbox[0].body)
        rows = self.c.get("/api/event-notifications/", {"scope": "account"}).data["results"]
        self.assertEqual((rows[0]["kind"], rows[0]["recipient_name"]), ("ACCOUNT_DELETED", "Ana Cruz"))  # name kept after deletion

    def test_demo_domains_never_get_email(self):
        guard = User.objects.create_user(email="guard@campus.edu", password=PW, full_name="Guard", role="ADMIN")
        self.c.post(f"/api/users/{guard.pk}/suspend/", {"reason": "Testing suspension"}, format="json")
        self.assertEqual((len(mail.outbox), len(self.notices())), (0, 0))


class SecurityTests(TransactionTestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.user = User.objects.create_user(email="ana.cruz@gmail.com", password=PW, full_name="Ana Cruz", role="FACULTY", id_number="F1")
        self.c = APIClient()

    def login(self, email, password):
        return self.c.post("/api/auth/login/", {"email": email, "password": password}, format="json")

    @override_settings(LOGIN_MAX_FAILURES=3)
    def test_repeated_wrong_passwords_lock_the_address(self):
        for _ in range(3):
            self.assertEqual(self.login("Ana.Cruz@gmail.com", "wrong-password").status_code, 401)
        r = self.login("ana.cruz@gmail.com", PW)  # even the right password waits out the lock
        self.assertEqual(r.status_code, 429)
        self.assertIn("Try again in 15 minutes", r.data["detail"])
        self.assertEqual(r["Retry-After"], "900")
        # Unknown addresses lock the same way, so the lock reveals nothing about which accounts exist.
        for _ in range(3):
            self.login("nobody@gmail.com", "x")
        self.assertEqual(self.login("nobody@gmail.com", "x").status_code, 429)

    @override_settings(LOGIN_MAX_FAILURES=3)
    def test_a_correct_password_clears_the_count(self):
        self.login("ana.cruz@gmail.com", "wrong-1")
        self.login("ana.cruz@gmail.com", "wrong-2")
        self.assertEqual(self.login("ana.cruz@gmail.com", PW).status_code, 200)
        self.login("ana.cruz@gmail.com", "wrong-3")
        self.assertEqual(self.login("ana.cruz@gmail.com", PW).status_code, 200)

    @override_settings(LOGIN_MAX_FAILURES=2)
    def test_pending_account_with_right_password_is_not_a_failure(self):
        User.objects.filter(pk=self.user.pk).update(account_status=User.AccountStatus.PENDING)
        for _ in range(3):
            self.assertIn("pending", str(self.login("ana.cruz@gmail.com", PW).data["detail"]))

    def test_client_ip_cannot_be_forged(self):
        from django.test import RequestFactory

        from parking.services import client_ip

        req = RequestFactory().get("/", HTTP_X_FORWARDED_FOR="6.6.6.6, 203.0.113.9", REMOTE_ADDR="10.0.0.2")
        with self.settings(TRUSTED_PROXY_COUNT=1):
            self.assertEqual(client_ip(req), "203.0.113.9")  # the address our proxy saw, not the forged one
        with self.settings(TRUSTED_PROXY_COUNT=0):
            self.assertEqual(client_ip(req), "10.0.0.2")

    def test_registration_needs_privacy_consent(self):
        from parking.testing import with_id

        body = with_id({"role": "FACULTY", "full_name": "Ben Tan", "id_number": "F-77", "email": "ben.tan@gmail.com", "password": PW,
                        "confirm_password": PW, "department": "CBA", "vehicle_type": "CAR", "plate_number": "ABC 1234",
                        "vehicle_color": "Red", "vehicle_brand_model": "Toyota Vios"})
        r = self.c.post(REGISTER, {**body, "accept_privacy": False}, format="multipart")
        self.assertEqual(r.status_code, 400)
        self.assertIn("accept_privacy", r.data)
        body["school_id"] = school_id_png()
        r = self.c.post(REGISTER, body, format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        ben = User.objects.get(email="ben.tan@gmail.com")
        self.assertIsNotNone(ben.privacy_accepted_at)
        self.assertEqual(ben.privacy_notice_version, "2026-12-05")

    def test_api_responses_carry_security_headers(self):
        r = self.c.get("/api/meta/")
        self.assertIn("default-src 'none'", r["Content-Security-Policy"])
        self.assertEqual((r["Cache-Control"], r["X-Content-Type-Options"], r["X-Frame-Options"]), ("no-store", "nosniff", "DENY"))
        self.assertIn("privacy", r.data)
