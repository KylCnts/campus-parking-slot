"""Phone notifications (Web Push): who can subscribe, what gets pushed, and cleanup of dead devices."""
import json
from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from pywebpush import WebPushException
from rest_framework.test import APIClient

from parking.models import Category, Notification, ParkingArea, ParkingSpace, PushSubscription
from parking.services import notify

User = get_user_model()
PW = "Str0ng!Passw0rd"
KEYS = dict(VAPID_PUBLIC_KEY="BPublicKeyForTests", VAPID_PRIVATE_KEY="private-key-for-tests", VAPID_SUBJECT="mailto:test@example.com")
SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/device-1", "keys": {"p256dh": "BKey123", "auth": "auth123"}}


def gone(code):
    response = MagicMock(status_code=code)
    return WebPushException("push failed", response=response)


@override_settings(PUSH_SYNC=True, EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", **KEYS)
class PushTests(TransactionTestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(email="admin@x.edu", password=PW)
        self.sa = User.objects.create_user(email="sa@x.edu", password=PW, full_name="Sa", role="STUDENT", id_number="S1")
        self.fac = User.objects.create_user(email="fac@x.edu", password=PW, full_name="Fac", role="FACULTY", id_number="F1")

    def api(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def subscribe(self, user, sub=SUB):
        return self.api(user).post("/api/push/subscribe/", sub, format="json")

    def test_config_is_only_offered_to_sa_and_faculty(self):
        self.assertEqual(self.api(self.sa).get("/api/push/config/").data, {"available": True, "public_key": "BPublicKeyForTests"})
        self.assertEqual(self.api(self.admin).get("/api/push/config/").data, {"available": False, "public_key": ""})
        with override_settings(VAPID_PRIVATE_KEY=""):
            self.assertFalse(self.api(self.sa).get("/api/push/config/").data["available"])

    def test_subscribe_and_unsubscribe(self):
        self.assertEqual(self.subscribe(self.sa).status_code, 201)
        sub = PushSubscription.objects.get()
        self.assertEqual((sub.user, sub.p256dh, sub.auth), (self.sa, "BKey123", "auth123"))
        self.assertEqual(self.subscribe(self.sa).status_code, 201)  # idempotent
        self.assertEqual(PushSubscription.objects.count(), 1)
        # someone else cannot remove another user's device
        self.api(self.fac).post("/api/push/unsubscribe/", {"endpoint": SUB["endpoint"]}, format="json")
        self.assertEqual(PushSubscription.objects.count(), 1)
        self.api(self.sa).post("/api/push/unsubscribe/", {"endpoint": SUB["endpoint"]}, format="json")
        self.assertFalse(PushSubscription.objects.exists())

    def test_admins_and_pending_accounts_cannot_subscribe(self):
        self.assertEqual(self.subscribe(self.admin).status_code, 403)
        pending = User.objects.create_user(email="p@x.edu", password=PW, full_name="P", role="STUDENT", id_number="S9", account_status="PENDING")
        self.assertEqual(self.subscribe(pending).status_code, 403)
        self.assertEqual(self.subscribe(self.sa, {**SUB, "endpoint": "http://insecure.example/x"}).status_code, 400)

    def test_a_shared_device_follows_the_last_user(self):
        self.subscribe(self.sa)
        self.subscribe(self.fac)
        self.assertEqual(PushSubscription.objects.get().user, self.fac)

    @patch("pywebpush.webpush")
    def test_pushed_notice_reaches_every_device_of_the_user(self, webpush):
        self.subscribe(self.sa)
        self.subscribe(self.sa, {**SUB, "endpoint": "https://web.push.apple.com/device-2"})
        notify(self.sa, "Campus event today", "Foundation Day is today.", Notification.Level.WARNING, "/parking-map", push=True)
        self.assertEqual(webpush.call_count, 2)
        kwargs = webpush.call_args.kwargs
        self.assertEqual(json.loads(kwargs["data"])["title"], "Campus event today")
        self.assertEqual(json.loads(kwargs["data"])["url"], "/parking-map")
        self.assertEqual(kwargs["vapid_claims"]["sub"], "mailto:test@example.com")
        self.assertIsNotNone(PushSubscription.objects.first().last_success_at)

    @patch("pywebpush.webpush")
    def test_bell_only_notices_are_not_pushed(self, webpush):
        self.subscribe(self.sa)
        notify(self.sa, "Vehicle entry recorded", "Your vehicle ABC 123 entered.")  # plate numbers stay off lock screens
        webpush.assert_not_called()

    @patch("pywebpush.webpush", side_effect=gone(410))
    def test_expired_device_is_removed(self, _webpush):
        self.subscribe(self.sa)
        notify(self.sa, "t", "m", push=True)
        self.assertFalse(PushSubscription.objects.exists())

    @patch("pywebpush.webpush", side_effect=gone(500))
    def test_temporary_failure_keeps_the_device(self, _webpush):
        self.subscribe(self.sa)
        notify(self.sa, "t", "m", push=True)
        self.assertEqual(PushSubscription.objects.get().failures, 1)

    @patch("pywebpush.webpush")
    def test_deactivated_account_gets_nothing(self, webpush):
        self.subscribe(self.sa)
        User.objects.filter(pk=self.sa.pk).update(is_active=False)
        self.sa.refresh_from_db()
        notify(self.sa, "t", "m", push=True)
        webpush.assert_not_called()

    @patch("pywebpush.webpush")
    def test_publishing_an_event_pushes_to_members(self, webpush):
        self.subscribe(self.sa)
        area = ParkingArea.objects.create(name="Center", code="B")
        space = ParkingSpace.objects.create(slot_number="B-01", area=area, category=Category.FACULTY)
        day = timezone.localdate() + timedelta(days=3)
        body = {"name": "Foundation Day", "event_date": day.isoformat(), "start_time": "08:00", "end_time": "17:00", "space_ids": [space.pk], "publish": True}
        self.assertEqual(self.api(self.admin).post("/api/events/", body, format="json").status_code, 201)
        self.assertEqual(webpush.call_count, 1)
        payload = json.loads(webpush.call_args.kwargs["data"])
        self.assertEqual(payload["title"], "Upcoming campus event")
        self.assertIn("B-01", payload["body"])
