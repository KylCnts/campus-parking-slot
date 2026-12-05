"""Lock an email address after repeated wrong passwords, wherever the attempts come from.

The per-IP rate limit stops one machine; this stops guessing one account's password from many machines.
Any address can be locked, registered or not, so the response never reveals whether an account exists.
A lock ends by itself after LOGIN_LOCK_MINUTES; a correct password before that clears the count.
"""
import hashlib
import math
import time

from django.conf import settings
from django.core.cache import cache


def _key(email):
    return "login-failures:" + hashlib.sha256(email.strip().lower().encode()).hexdigest()


def locked_for(email):
    """Seconds until this address may try again, or 0."""
    state = cache.get(_key(email))
    if not state or state["count"] < settings.LOGIN_MAX_FAILURES:
        return 0
    return max(0, math.ceil(state["until"] - time.time()))


def record_failure(email):
    key = _key(email)
    window = settings.LOGIN_LOCK_MINUTES * 60
    state = cache.get(key) or {"count": 0}
    state["count"] += 1
    # The count lasts one lock period from the latest failure; reaching the limit starts the lock.
    state["until"] = time.time() + window
    cache.set(key, state, window)
    return state["count"]


def clear(email):
    cache.delete(_key(email))


def lock_message(seconds):
    minutes = max(1, math.ceil(seconds / 60))
    return (
        f"Too many incorrect sign-in attempts for this account. Try again in {minutes} minute{'s' if minutes != 1 else ''}, "
        "or reset your password."
    )
