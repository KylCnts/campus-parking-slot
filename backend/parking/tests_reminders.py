"""Brevo email delivery, event-day reminders and the cron wake-up endpoint."""
import io
import json
import urllib.error
from datetime import datetime, time, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.mail import EmailMultiAlternatives, send_mail
from django.test import SimpleTestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from config.brevo import BREVO_SEND_URL, BrevoError
from parking.events import eligible_recipients
from parking.models import Category, EventNotification, Notification, ParkingArea, ParkingEvent, ParkingSettings, ParkingSpace
from parking.scheduling import process_schedule

User = get_user_model()
PW = "Str0ng!Passw0rd"
BREVO = "config.brevo.BrevoEmailBackend"


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def http_error(code, body):
    return urllib.error.HTTPError(BREVO_SEND_URL, code, "error", {}, io.BytesIO(json.dumps(body).encode()))


@override_settings(EMAIL_BACKEND=BREVO, BREVO_API_KEY="test-key-123", DEFAULT_FROM_EMAIL="Campus Parking <sender@gmail.com>")
class BrevoBackendTests(SimpleTestCase):
    @patch("config.brevo.urllib.request.urlopen", return_value=FakeResponse(b'{"messageId": "<1@brevo>"}'))
    def test_sends_through_the_api(self, urlopen):
        sent = send_mail("Hello", "Plain body", None, ["Ana <ana@gmail.com>", "ben@gmail.com"])
        self.assertEqual(sent, 1)
        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, BREVO_SEND_URL)
        self.assertEqual(request.get_header("Api-key"), "test-key-123")
        payload = json.loads(request.data)
        self.assertEqual(payload["sender"], {"email": "sender@gmail.com", "name": "Campus Parking"})
        self.assertEqual(payload["to"], [{"email": "ana@gmail.com", "name": "Ana"}, {"email": "ben@gmail.com"}])
        self.assertEqual((payload["subject"], payload["textContent"]), ("Hello", "Plain body"))
        self.assertNotIn("htmlContent", payload)

    @patch("config.brevo.urllib.request.urlopen", return_value=FakeResponse(b"{}"))
    def test_html_alternative_is_included(self, urlopen):
        message = EmailMultiAlternatives("Hi", "text", None, ["a@gmail.com"], reply_to=["help@gmail.com"])
        message.attach_alternative("<p>html</p>", "text/html")
        message.send()
        payload = json.loads(urlopen.call_args.args[0].data)
        self.assertEqual((payload["textContent"], payload["htmlContent"]), ("text", "<p>html</p>"))
        self.assertEqual(payload["replyTo"], {"email": "help@gmail.com"})

    @patch("config.brevo.urllib.request.urlopen", side_effect=http_error(401, {"code": "unauthorized", "message": "Key not found"}))
    def test_api_error_explains_the_cause_without_leaking_the_key(self, _urlopen):
        with self.assertRaises(BrevoError) as ctx:
            send_mail("Hi", "x", None, ["a@gmail.com"])
        self.assertIn("HTTP 401", str(ctx.exception))
        self.assertIn("API key is wrong", str(ctx.exception))
        self.assertNotIn("test-key-123", str(ctx.exception))

    @patch("config.brevo.urllib.request.urlopen", side_effect=http_error(402, {"message": "Not enough credits"}))
    def test_fail_silently_returns_zero(self, _urlopen):
        self.assertEqual(send_mail("Hi", "x", None, ["a@gmail.com"], fail_silently=True), 0)

    @patch("config.brevo.urllib.request.urlopen", side_effect=urllib.error.URLError("timed out"))
    def test_network_failure(self, _urlopen):
        with self.assertRaisesMessage(BrevoError, "Could not reach Brevo"):
            send_mail("Hi", "x", None, ["a@gmail.com"])

    @override_settings(BREVO_API_KEY="")
    def test_missing_key_is_reported(self):
        with self.assertRaisesMessage(BrevoError, "BREVO_API_KEY is not set"):
            send_mail("Hi", "x", None, ["a@gmail.com"])


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", CRON_SECRET="")
class EventReminderTests(TransactionTestCase):
    def setUp(self):
        ParkingSpace.objects.all().delete()
        ParkingArea.objects.all().delete()
        self.admin = User.objects.create_superuser(email="admin@x.edu", password=PW)
        self.sa = User.objects.create_user(email="sa@x.edu", password=PW, full_name="Sa", role="STUDENT", id_number="S1")
        self.fac = User.objects.create_user(email="fac@x.edu", password=PW, full_name="Fac", role="FACULTY", id_number="F1")
        self.pending = User.objects.create_user(
            email="new@x.edu", password=PW, full_name="New", role="FACULTY", id_number="F2", account_status="PENDING"
        )
        area = ParkingArea.objects.create(name="Center", code="B")
        self.space = ParkingSpace.objects.create(slot_number="B-01", area=area, category=Category.FACULTY)
        self.day = timezone.localdate() + timedelta(days=3)

    def api(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def publish(self, day=None, start="08:00", end="17:00"):
        body = {
            "name": "Foundation Day", "description": "Program", "event_date": (day or self.day).isoformat(),
            "start_time": start, "end_time": end, "space_ids": [self.space.pk], "publish": True,
        }
        r = self.api(self.admin).post("/api/events/", body, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data["id"]

    def at(self, hour, minute=0, day=None):
        moment = timezone.make_aware(datetime.combine(day or self.day, time(hour, minute)))
        patcher = patch("django.utils.timezone.now", return_value=moment)
        patcher.start()
        self.addCleanup(patcher.stop)
        return moment

    def reminders(self):
        return EventNotification.objects.filter(kind=EventNotification.Kind.REMINDER)

    def test_publish_notifies_members_by_email_and_in_app(self):
        self.publish()
        members = eligible_recipients().count()
        self.assertEqual(members, 2)  # the pending registration is not notified
        self.assertEqual(len(mail.outbox), members)
        self.assertEqual(
            set(Notification.objects.filter(title="Upcoming campus event").values_list("user__email", flat=True)),
            {"sa@x.edu", "fac@x.edu"},
        )

    def test_reminder_is_sent_once_at_the_morning_reminder_time(self):
        eid = self.publish()
        mail.outbox.clear()

        self.at(6, 30)
        process_schedule()
        self.assertFalse(self.reminders().exists())  # before 7:00 AM

        patch.stopall()
        self.at(7, 0)
        process_schedule()
        self.assertEqual(self.reminders().count(), 2)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(mail.outbox[0].subject, "Campus Parking Reminder – Event Today")
        self.assertIn("happening today", mail.outbox[0].body)
        self.assertIn("B-01", mail.outbox[0].body)
        self.assertEqual(Notification.objects.filter(title="Campus event today").count(), 2)
        self.assertIsNotNone(ParkingEvent.objects.get(pk=eid).reminder_sent_at)

        patch.stopall()
        self.at(7, 20)
        process_schedule()
        self.assertEqual(self.reminders().count(), 2)  # never twice
        self.assertEqual(len(mail.outbox), 2)

    def test_reminder_catches_up_after_the_server_slept(self):
        self.publish()
        self.at(13, 15)  # nobody woke the server all morning; the event runs until 5 PM
        process_schedule()
        self.assertEqual(self.reminders().count(), 2)

    def test_no_reminder_for_an_event_that_already_ended(self):
        self.publish(end="09:00")
        self.at(9, 30)
        process_schedule()
        self.assertFalse(self.reminders().exists())

    def test_cancelled_event_gets_no_reminder(self):
        eid = self.publish()
        self.assertEqual(self.api(self.admin).post(f"/api/events/{eid}/cancel/").status_code, 200)
        self.at(7, 5)
        process_schedule()
        self.assertFalse(self.reminders().exists())

    def test_no_reminder_when_published_on_the_day_after_the_reminder_time(self):
        today = timezone.localdate()
        self.at(10, 0, day=today)
        self.publish(day=today, start="13:00", end="16:00")
        process_schedule()
        self.assertFalse(self.reminders().exists())  # the publish notice was just sent

    def test_moving_the_event_to_another_day_reminds_again_on_the_new_day(self):
        eid = self.publish()
        self.at(7, 5)
        process_schedule()
        self.assertEqual(self.reminders().count(), 2)
        patch.stopall()

        new_day = self.day + timedelta(days=2)
        self.at(9, 0)  # still on the original event day
        r = self.api(self.admin).patch(f"/api/events/{eid}/", {"event_date": new_day.isoformat()}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIsNone(ParkingEvent.objects.get(pk=eid).reminder_sent_at)
        patch.stopall()

        self.at(7, 5, day=new_day)
        process_schedule()
        self.assertEqual(self.reminders().count(), 4)  # one per member per revision

    def test_reminder_time_is_configurable(self):
        r = self.api(self.admin).put("/api/settings/", {**self.api(self.admin).get("/api/settings/").data, "event_reminder_time": "05:30"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(ParkingSettings.load().event_reminder_time, time(5, 30))
        self.publish()
        self.at(5, 45)
        process_schedule()
        self.assertEqual(self.reminders().count(), 2)

    def test_cron_endpoint_is_off_without_a_secret(self):
        self.assertEqual(self.client.post("/api/cron/run/").status_code, 404)

    @override_settings(CRON_SECRET="s3cret-token")
    def test_cron_endpoint_requires_the_token_and_sends_due_reminders(self):
        self.publish()
        self.assertEqual(self.client.post("/api/cron/run/").status_code, 401)
        self.assertEqual(self.client.post("/api/cron/run/", HTTP_AUTHORIZATION="Bearer wrong").status_code, 401)
        self.at(7, 5)
        r = self.client.post("/api/cron/run/", HTTP_AUTHORIZATION="Bearer s3cret-token")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["ok"])
        self.assertEqual(self.reminders().count(), 2)
