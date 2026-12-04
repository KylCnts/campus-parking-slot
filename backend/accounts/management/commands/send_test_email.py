from django.conf import settings
from django.core.mail import EmailMessage
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Send one test message through the configured email provider (Brevo or SMTP)."

    def add_arguments(self, parser):
        parser.add_argument("recipient")

    def handle(self, *args, **options):
        backend = settings.EMAIL_BACKEND
        if backend.endswith("console.EmailBackend"):
            raise CommandError(
                "No email provider is configured. Set BREVO_API_KEY (recommended) or the EMAIL_HOST settings in backend/.env."
            )
        if backend.endswith("BrevoEmailBackend"):
            self.stdout.write(f"Sending through the Brevo API as {settings.DEFAULT_FROM_EMAIL}...")
        else:
            self.stdout.write(f"Connecting to {settings.EMAIL_HOST}:{settings.EMAIL_PORT} as {settings.EMAIL_HOST_USER or 'anonymous'}...")
        message = EmailMessage(
            "Campus Parking - Email Test",
            "This message confirms that the Campus Parking Management System can send email.",
            settings.DEFAULT_FROM_EMAIL,
            [options["recipient"]],
        )
        try:
            message.send(fail_silently=False)
        except Exception as exc:
            raise CommandError(f"Email could not be sent ({exc.__class__.__name__}): {exc}")
        self.stdout.write(self.style.SUCCESS(f"Test email accepted for {options['recipient']}. Check the inbox and the spam folder."))
