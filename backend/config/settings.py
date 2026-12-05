"""
Django settings for the Campus Parking Space Monitoring System.

Configuration is read from environment variables (see .env.example).
PostgreSQL is the application's database. Credentials and secrets must come
from the environment; none are hardcoded here.
"""
import os
import sys
import tempfile
from datetime import timedelta
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name, default=False):
    return os.getenv(name, str(default)).lower() in ("1", "true", "yes", "on")


def env_required(name):
    value = os.getenv(name)
    if not value:
        raise ImproperlyConfigured(f"{name} is not set. Copy backend/.env.example to backend/.env and fill it in.")
    return value


SECRET_KEY = env_required("DJANGO_SECRET_KEY")
# Off unless the environment turns it on: a forgotten setting must never show error pages with code and settings
# to the public. Local development sets DJANGO_DEBUG=True in backend/.env.
DEBUG = env_bool("DJANGO_DEBUG", False)
if not DEBUG and SECRET_KEY.startswith("replace-with"):
    raise ImproperlyConfigured("DJANGO_SECRET_KEY is still the example value. Generate one with: python -c \"import secrets; print(secrets.token_urlsafe(50))\"")
ALLOWED_HOSTS = os.getenv("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")

INSTALLED_APPS = [
    "daphne",  # makes `runserver` serve ASGI (HTTP + WebSockets)
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "django_filters",
    "channels",
    "accounts",
    "parking",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "config.middleware.SecurityHeadersMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# ---------------------------------------------------------------------------
# Database — PostgreSQL (primary)
# ---------------------------------------------------------------------------
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": env_required("DB_NAME"),
        "USER": env_required("DB_USER"),
        "PASSWORD": env_required("DB_PASSWORD"),
        "HOST": os.getenv("DB_HOST", "127.0.0.1"),
        "PORT": os.getenv("DB_PORT", "5432"),
        "OPTIONS": {
            "connect_timeout": 10,
            # "prefer" works for local PostgreSQL; set DB_SSLMODE=require for Supabase.
            "sslmode": os.getenv("DB_SSLMODE", "prefer"),
            "pool": {
                "min_size": int(os.getenv("DB_POOL_MIN", "2")),
                "max_size": int(os.getenv("DB_POOL_MAX", "12")),
                "timeout": 20,
            },
        },
        # Test each pooled connection before use, so a PostgreSQL restart never surfaces as an error.
        "CONN_HEALTH_CHECKS": True,
    }
}


# ---------------------------------------------------------------------------
# Channels — Redis for WebSocket messaging (in-memory fallback for dev only)
# ---------------------------------------------------------------------------
REDIS_URL = os.getenv("REDIS_URL", "")
if REDIS_URL:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {"hosts": [REDIS_URL]},
        }
    }
else:
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = os.getenv("TIME_ZONE", "Asia/Manila")
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ---------------------------------------------------------------------------
# REST framework / JWT
# ---------------------------------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "accounts.authentication.AccountJWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_FILTER_BACKENDS": (
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ),
    "DEFAULT_PAGINATION_CLASS": "config.pagination.StandardPagination",
    "PAGE_SIZE": 10,
    "EXCEPTION_HANDLER": "config.exceptions.api_exception_handler",
    "DEFAULT_THROTTLE_RATES": {
        "login": "30/min", "register": "20/min", "password_reset": "10/min", "email_code": "10/min", "email_verify": "30/min",
    } if "test" not in sys.argv else {"login": None, "register": None, "password_reset": None, "email_code": None, "email_verify": None},
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=int(os.getenv("JWT_ACCESS_MINUTES", "30"))),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=int(os.getenv("JWT_REFRESH_DAYS", "1"))),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
}

# ---------------------------------------------------------------------------
# Client IP behind the hosting proxy
# ---------------------------------------------------------------------------
# How many proxies in front of Django add themselves to X-Forwarded-For. The client address is read that many
# entries from the right, where a visitor cannot forge it (anything they send themselves sits further left).
# Render puts one proxy in front of the app and sets RENDER=true, so 1 is assumed there; 0 (local) uses the
# direct connection address. Rate limits per IP and the IPs in Logs & Audit depend on this being right.
TRUSTED_PROXY_COUNT = int(os.getenv("TRUSTED_PROXY_COUNT", "1" if os.getenv("RENDER") else "0"))
REST_FRAMEWORK["NUM_PROXIES"] = TRUSTED_PROXY_COUNT

# Failed sign-ins per email address before that address is locked for a while, whatever IP they come from.
LOGIN_MAX_FAILURES = int(os.getenv("LOGIN_MAX_FAILURES", "10"))
LOGIN_LOCK_MINUTES = int(os.getenv("LOGIN_LOCK_MINUTES", "15"))

# Sign-in lockouts and rate limits are kept here. One server process (Render's setup) shares it; a restart clears it.
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "campus-parking"}}

# ---------------------------------------------------------------------------
# HTTPS and browser security headers (production: DEBUG off)
# ---------------------------------------------------------------------------
SECURE_HTTPS = env_bool("DJANGO_SECURE_HTTPS", not DEBUG)
if SECURE_HTTPS:
    # Render ends HTTPS at its proxy and tells Django the original scheme in this header.
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = True
    SECURE_HSTS_SECONDS = 60 * 60 * 24 * 365
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_HTTPONLY = True
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

# Django's built-in admin site (/admin/). The app has its own administrator pages, so it is off in production
# unless turned on: it is one more public sign-in page to attack.
DJANGO_ADMIN_ENABLED = env_bool("DJANGO_ADMIN_ENABLED", DEBUG)

# ---------------------------------------------------------------------------
# CORS
# ---------------------------------------------------------------------------
CORS_ALLOWED_ORIGINS = os.getenv(
    "CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
).split(",")

# ---------------------------------------------------------------------------
# Email (password reset). Console backend prints emails to the server log.
# ---------------------------------------------------------------------------
# School ID photos are private: outside the project folder and never served by a public URL.
_default_private_root = (
    Path(tempfile.gettempdir()) / "campus_parking_test_media"
    if "test" in sys.argv
    else Path(os.getenv("LOCALAPPDATA", str(BASE_DIR))) / "CampusParking" / "private_media"
)
PRIVATE_MEDIA_ROOT = Path(os.getenv("PRIVATE_MEDIA_ROOT", str(_default_private_root)))
DATA_UPLOAD_MAX_MEMORY_SIZE = 6 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 6 * 1024 * 1024

EMAIL_HOST = os.getenv("EMAIL_HOST", "")
# Brevo's HTTPS API is preferred: it works on hosts that block SMTP ports (such as Render's free tier).
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "").strip()
EMAIL_BACKEND = os.getenv("EMAIL_BACKEND") or (
    "config.brevo.BrevoEmailBackend"
    if BREVO_API_KEY
    else "django.core.mail.backends.smtp.EmailBackend" if EMAIL_HOST else "django.core.mail.backends.console.EmailBackend"
)
# Web Push (phone notifications). Generate the pair once with: python manage.py generate_vapid_keys
# Leave empty to turn phone notifications off.
VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "").strip()
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "").strip()
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "").strip() or "mailto:no-reply@campus.local"
# Secret for /api/cron/run/, called by an outside scheduler so reminders go out even while the server sleeps.
# Leave empty to turn the endpoint off.
CRON_SECRET = os.getenv("CRON_SECRET", "").strip()
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "").replace(" ", "")  # app passwords are often shown with spaces
EMAIL_USE_SSL = env_bool("EMAIL_USE_SSL", False)
EMAIL_USE_TLS = False if EMAIL_USE_SSL else env_bool("EMAIL_USE_TLS", True)
EMAIL_TIMEOUT = int(os.getenv("EMAIL_TIMEOUT", "15"))
# Demo or placeholder address domains that must never receive real email.
EMAIL_BLOCKED_DOMAINS = [d.strip().lower() for d in os.getenv("EMAIL_BLOCKED_DOMAINS", "").split(",") if d.strip()]
DEFAULT_FROM_EMAIL = os.getenv(
    "DEFAULT_FROM_EMAIL", f"Campus Parking Management System <{EMAIL_HOST_USER or 'no-reply@campus.local'}>"
)
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")
# Optional office phone, email or room shown in account notices ("visit or contact the Campus Parking Office").
PARKING_OFFICE_CONTACT = os.getenv("PARKING_OFFICE_CONTACT", "").strip()
# Privacy Notice (Data Privacy Act of 2012): who runs the system and who answers privacy requests.
PRIVACY_CONTROLLER = os.getenv("PRIVACY_CONTROLLER", "").strip()  # e.g. the school's full name
PRIVACY_CONTACT = os.getenv("PRIVACY_CONTACT", "").strip()  # the school's Data Protection Officer email
# Change when the Privacy Notice changes; each registration records the version the person agreed to.
PRIVACY_NOTICE_VERSION = "2026-12-05"
# Registration verification codes allowed per 24 hours across all users. Keeps room in the email provider's
# daily quota (Brevo free plan: 300/day) for event notices and reminders.
EMAIL_CODE_DAILY_LIMIT = int(os.getenv("EMAIL_CODE_DAILY_LIMIT", "100"))
