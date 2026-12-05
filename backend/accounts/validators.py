"""Rules for the Gmail address and the Philippine mobile number users give when they register."""
import re

from django.core.exceptions import ValidationError

GMAIL_DOMAIN = "gmail.com"
# Gmail usernames are letters, digits and single periods, never at the start or end.
GMAIL_LOCAL_RE = re.compile(r"^[a-z0-9]+(?:\.[a-z0-9]+)*$")

# A Philippine mobile number: 9 followed by 9 more digits after the +63 country code.
# Network prefixes (0917, 0998...) are deliberately not checked: numbers move between networks and new prefixes appear.
PH_MOBILE_RE = re.compile(r"^\+639\d{9}$")


def clean_gmail(value):
    """Return the address in lowercase, or raise if it is not a plain @gmail.com address."""
    email = str(value or "").strip().lower()
    local, _, domain = email.rpartition("@")
    if domain == "googlemail.com":  # Google's older name for the same mailboxes
        domain = GMAIL_DOMAIN
    if domain != GMAIL_DOMAIN:
        raise ValidationError("Use your Gmail address (ending in @gmail.com).")
    if "+" in local:
        raise ValidationError("Use your Gmail address without the + part, e.g. juan.delacruz@gmail.com.")
    if not GMAIL_LOCAL_RE.match(local) or len(local) > 64:
        raise ValidationError("Enter a valid Gmail address.")
    return f"{local}@{GMAIL_DOMAIN}"


def gmail_lookalike_regex(email):
    """A case-insensitive regex matching every spelling of this Gmail inbox.

    Gmail ignores periods in the username, so juan.dc@gmail.com and juandc@gmail.com reach the same person.
    """
    local = email.split("@", 1)[0].replace(".", "")
    return "^" + r"\.?".join(re.escape(c) for c in local) + r"@(gmail|googlemail)\.com$"


def normalize_ph_mobile(value):
    """Return "" for an empty number, otherwise the number as +639XXXXXXXXX.

    Accepts the forms people actually type: 09171234567, +639171234567, 639171234567, 9171234567,
    with or without spaces, dashes, periods or parentheses.
    """
    raw = str(value or "").strip()
    if not raw:
        return ""
    if re.search(r"[^\d\s\-().+]", raw) or raw.count("+") > 1 or ("+" in raw and not raw.startswith("+")):
        raise ValidationError("Enter digits only, e.g. 0917 123 4567.")
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("63"):
        digits = digits[2:]
    elif digits.startswith("0"):
        digits = digits[1:]
    number = f"+63{digits}"
    if not PH_MOBILE_RE.match(number):
        raise ValidationError("Enter a valid Philippine mobile number, e.g. 0917 123 4567.")
    return number
