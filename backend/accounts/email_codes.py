"""Gmail ownership check for public registration.

1. POST /api/auth/register/email-code/   {email}        emails a 6-digit code.
2. POST /api/auth/register/verify-email/ {email, code}  returns a signed `email_proof`.
3. POST /api/auth/register/              {..., email_proof} creates the account (see RegisterSerializer).

The limits below protect both the inboxes of other people and the daily email quota (Brevo's free plan
sends 300 emails a day, shared with event notices and reminders).
"""
import hashlib
import hmac
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import EmailMessage
from django.db import transaction
from django.utils import timezone
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from parking.services import client_ip

from .models import EmailVerificationCode, User
from .validators import clean_gmail, gmail_lookalike_regex

log = logging.getLogger(__name__)

CODE_TTL = timedelta(minutes=10)
RESEND_AFTER = timedelta(seconds=60)
MAX_ATTEMPTS = 5
CODES_PER_EMAIL_PER_HOUR = 5
CODES_PER_IP_PER_HOUR = 10
PROOF_MAX_AGE = timedelta(minutes=60)  # time allowed to fill in the rest of the form
PROOF_SALT = "accounts.email-proof"


def _hash(code):
    return hmac.new(settings.SECRET_KEY.encode(), code.encode(), hashlib.sha256).hexdigest()


def gmail_is_registered(email):
    return User.objects.filter(email__iregex=gmail_lookalike_regex(email)).exists()


def issue_email_proof(email, code_row=None):
    """Sign a proof that `email` was verified. Tests call this directly with no code row."""
    if code_row is None:
        now = timezone.now()
        code_row = EmailVerificationCode.objects.create(email=email, code_hash="", expires_at=now, verified_at=now)
    return signing.dumps({"email": email, "id": code_row.pk}, salt=PROOF_SALT)


def check_email_proof(token, email, lock=False):
    """Return the verified code row the proof refers to, or raise a DRF ValidationError keyed on email_proof."""
    expired = serializers.ValidationError({"email_proof": "Your email verification expired. Verify your Gmail again."})
    try:
        data = signing.loads(token or "", salt=PROOF_SALT, max_age=PROOF_MAX_AGE)
    except signing.SignatureExpired:
        raise expired
    except signing.BadSignature:
        raise serializers.ValidationError({"email_proof": "Verify your Gmail address before registering."})
    if data.get("email") != email:
        raise serializers.ValidationError({"email_proof": "This email address has not been verified."})
    rows = EmailVerificationCode.objects.select_for_update() if lock else EmailVerificationCode.objects
    row = rows.filter(pk=data.get("id"), email=email).first()
    if not row or not row.verified_at or row.used_at:
        raise expired
    return row


def _wait(seconds):
    return max(1, int(seconds.total_seconds()) if isinstance(seconds, timedelta) else int(seconds))


def _too_many(message, retry_after):
    retry_after = _wait(retry_after)
    response = Response({"detail": message, "retry_after": retry_after}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    response["Retry-After"] = str(retry_after)
    return response


class EmailSerializer(serializers.Serializer):
    email = serializers.CharField(max_length=254)

    def validate_email(self, value):
        try:
            return clean_gmail(value)
        except DjangoValidationError as e:
            raise serializers.ValidationError(e.messages)


class VerifySerializer(EmailSerializer):
    code = serializers.RegexField(r"^\s*\d{6}\s*$", error_messages={"invalid": "Enter the 6-digit code from the email."})


class SendEmailCodeView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "email_code"

    def post(self, request):
        s = EmailSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        email = s.validated_data["email"]
        ip = client_ip(request)
        now = timezone.now()
        hour_ago = now - timedelta(hours=1)
        EmailVerificationCode.objects.filter(created_at__lt=now - timedelta(days=2)).delete()

        recent = EmailVerificationCode.objects.filter(email=email, created_at__gte=hour_ago, code_hash__gt="")
        last = recent.first()
        if last and now - last.created_at < RESEND_AFTER:
            return _too_many("Please wait before requesting another code.", RESEND_AFTER - (now - last.created_at))
        if recent.count() >= CODES_PER_EMAIL_PER_HOUR:
            oldest = recent.order_by("created_at").first()
            return _too_many("Too many codes were requested for this email. Try again later.", oldest.created_at + timedelta(hours=1) - now)
        if ip and EmailVerificationCode.objects.filter(ip_address=ip, created_at__gte=hour_ago).count() >= CODES_PER_IP_PER_HOUR:
            return _too_many("Too many codes were requested from this network. Try again later.", timedelta(minutes=15))
        if EmailVerificationCode.objects.filter(created_at__gte=now - timedelta(days=1), code_hash__gt="").count() >= settings.EMAIL_CODE_DAILY_LIMIT:
            log.warning("Daily email verification limit (%s) reached", settings.EMAIL_CODE_DAILY_LIMIT)
            return _too_many("Registration is very busy right now. Please try again in a few hours.", timedelta(hours=1))

        code = f"{secrets.randbelow(1_000_000):06d}"
        row = EmailVerificationCode.objects.create(email=email, code_hash=_hash(code), ip_address=ip, expires_at=now + CODE_TTL)
        if gmail_is_registered(email):
            # Same response as a new address, so this form cannot be used to find out who has an account.
            # The owner learns what happened and how to get back in.
            subject = "CampusPark - You already have an account"
            body = (
                "Someone, probably you, tried to register on CampusPark with this email address.\n\n"
                "You already have an account. Sign in, or use \"Forgot password\" on the sign-in page if you cannot "
                f"remember your password:\n{settings.FRONTEND_URL}/login\n\n"
                "If this was not you, you can ignore this email. Your account has not been changed.\n\n"
                "Parking Management System\n"
            )
        else:
            subject = f"{code} is your CampusPark verification code"
            body = (
                f"Your CampusPark verification code is:\n\n    {code}\n\n"
                f"Enter it on the registration page to confirm this Gmail address. It expires in {int(CODE_TTL.total_seconds() // 60)} minutes.\n\n"
                "Never share this code. CampusPark staff will never ask you for it.\n"
                "If you did not try to register, you can ignore this email.\n\n"
                "Parking Management System\n"
            )
        try:
            EmailMessage(subject, body, settings.DEFAULT_FROM_EMAIL, [email]).send(fail_silently=False)
        except Exception:
            log.exception("Could not send the verification code email")
            row.delete()  # a code that never arrived must not count against the person's limits
            return Response(
                {"detail": "We could not send the code right now. Please try again in a minute."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response({
            "detail": f"We sent a 6-digit code to {email}.",
            "email": email,
            "expires_in": int(CODE_TTL.total_seconds()),
            "resend_in": int(RESEND_AFTER.total_seconds()),
        })


class VerifyEmailCodeView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "email_verify"

    def post(self, request):
        s = VerifySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        email, code = s.validated_data["email"], s.validated_data["code"].strip()
        now = timezone.now()
        with transaction.atomic():
            # Lock the newest code so parallel guesses cannot get past the attempt limit.
            row = (
                EmailVerificationCode.objects.select_for_update()
                .filter(email=email, code_hash__gt="", verified_at__isnull=True)
                .order_by("-created_at")
                .first()
            )
            if not row or row.expires_at <= now:
                return Response({"code": ["This code has expired. Request a new one."]}, status=status.HTTP_400_BAD_REQUEST)
            if row.attempts >= MAX_ATTEMPTS:
                return Response({"code": ["Too many incorrect attempts. Request a new code."]}, status=status.HTTP_400_BAD_REQUEST)
            if not hmac.compare_digest(row.code_hash, _hash(code)):
                row.attempts += 1
                row.save(update_fields=["attempts"])
                left = MAX_ATTEMPTS - row.attempts
                message = f"Incorrect code. {left} attempt{'s' if left != 1 else ''} left." if left else "Too many incorrect attempts. Request a new code."
                return Response({"code": [message]}, status=status.HTTP_400_BAD_REQUEST)
            if gmail_is_registered(email):
                # Only someone who can read this inbox gets here, so telling them is safe.
                return Response(
                    {"email": ["An account with this Gmail already exists. Sign in or reset your password instead."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            row.verified_at = now
            row.save(update_fields=["verified_at"])
        return Response({"email": email, "email_proof": issue_email_proof(email, row), "expires_in": int(PROOF_MAX_AGE.total_seconds())})
