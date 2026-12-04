"""Django email backend that sends through Brevo's HTTPS API instead of SMTP.

Render's free web services block outbound SMTP ports (25, 465, 587), so SMTP that works locally fails in
production. Brevo's API uses ordinary HTTPS (port 443). Every existing `send_mail` / `EmailMessage` call in the
project goes through this backend unchanged once BREVO_API_KEY is set.
"""
import json
import logging
import urllib.error
import urllib.request
from email.utils import parseaddr

from django.conf import settings
from django.core.mail.backends.base import BaseEmailBackend

log = logging.getLogger(__name__)
BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email"


class BrevoError(Exception):
    """Brevo refused the message or could not be reached. The message never contains the API key."""


def _contact(address):
    name, email = parseaddr(address)
    return {"email": email, "name": name} if name else {"email": email}


def _payload(message):
    payload = {
        "sender": _contact(message.from_email or settings.DEFAULT_FROM_EMAIL),
        "to": [_contact(a) for a in message.to],
        "subject": message.subject,
    }
    if message.cc:
        payload["cc"] = [_contact(a) for a in message.cc]
    if message.bcc:
        payload["bcc"] = [_contact(a) for a in message.bcc]
    if message.reply_to:
        payload["replyTo"] = _contact(message.reply_to[0])
    html = next((content for content, mimetype in getattr(message, "alternatives", []) if mimetype == "text/html"), None)
    if getattr(message, "content_subtype", "plain") == "html":
        payload["htmlContent"] = message.body
    else:
        payload["textContent"] = message.body
        if html:
            payload["htmlContent"] = html
    return payload


def _error_text(exc):
    try:
        data = json.loads(exc.read().decode("utf-8", "replace"))
        detail = data.get("message") or data.get("code") or ""
    except Exception:
        detail = ""
    hints = {
        401: "the API key is wrong or was revoked",
        400: "Brevo rejected the message",
        402: "the Brevo plan has no email credits left (free plan: 300 emails per day)",
        403: "the sender address is not verified in Brevo, or this IP is not authorised",
        429: "Brevo rate limit reached",
    }
    hint = hints.get(exc.code, "Brevo returned an error")
    return f"HTTP {exc.code}: {hint}" + (f" ({detail})" if detail else "")


class BrevoEmailBackend(BaseEmailBackend):
    def __init__(self, fail_silently=False, api_key=None, timeout=None, **kwargs):
        super().__init__(fail_silently=fail_silently, **kwargs)
        self.api_key = api_key or getattr(settings, "BREVO_API_KEY", "")
        self.timeout = timeout or getattr(settings, "EMAIL_TIMEOUT", 15)

    def _send(self, message):
        if not message.recipients():
            return False
        request = urllib.request.Request(
            BREVO_SEND_URL,
            data=json.dumps(_payload(message)).encode("utf-8"),
            headers={"api-key": self.api_key, "accept": "application/json", "content-type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                response.read()
        except urllib.error.HTTPError as exc:
            raise BrevoError(_error_text(exc)) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            reason = getattr(exc, "reason", exc)
            raise BrevoError(f"Could not reach Brevo: {reason}") from None
        return True

    def send_messages(self, email_messages):
        if not self.api_key:
            if self.fail_silently:
                return 0
            raise BrevoError("BREVO_API_KEY is not set in backend/.env.")
        sent = 0
        for message in email_messages:
            try:
                if self._send(message):
                    sent += 1
            except BrevoError:
                if not self.fail_silently:
                    raise
                log.warning("Brevo email to %s failed", message.to, exc_info=True)
        return sent
