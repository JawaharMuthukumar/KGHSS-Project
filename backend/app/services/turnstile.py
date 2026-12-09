"""Cloudflare Turnstile: proves a login / forgot-password / contact form was sent by a person's browser, not a bot.

The page shows Cloudflare's widget (site key, public) and sends its one-time token with the form; we ask Cloudflare
(secret key, TURNSTILE_SECRET_KEY) whether the token is real. Blank secret = check off (local dev without keys).
If Cloudflare itself can't be reached we let the request through (logged), so the school is never locked out by an
outage — but a missing, fake, used or expired token is always refused.
"""
import logging

import requests
from fastapi import HTTPException

from app.core.config import settings

log = logging.getLogger(__name__)
VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
FAILED = "Security check failed. Please tick the security check again and retry."


def turnstile_enabled() -> bool:
    return bool(settings.turnstile_secret_key)


def require_human(token: str | None) -> None:
    """422 unless Cloudflare confirms the token (call before doing anything else in the endpoint)."""
    if not turnstile_enabled():
        return
    if not token:
        raise HTTPException(status_code=422, detail=FAILED)
    try:
        r = requests.post(VERIFY_URL, timeout=8, data={"secret": settings.turnstile_secret_key, "response": token})
        r.raise_for_status()
        result = r.json()
    except (requests.RequestException, ValueError) as e:
        log.error("Turnstile siteverify unreachable, letting the request through: %s", e)
        return
    if not result.get("success"):
        log.info("Turnstile refused: %s", result.get("error-codes"))
        raise HTTPException(status_code=422, detail=FAILED)
