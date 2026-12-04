"""Send mail from the school Gmail through the Gmail API (HTTPS).

Render's free plan blocks SMTP ports, so this uses the OAuth refresh token of support.kghss2026@gmail.com
(GMAIL_* settings; made once with secrets/get_gmail_token.py outside the repo). Blank settings = email off.
"""
import base64
import logging
import time
from email.mime.text import MIMEText
from email.utils import formataddr

import requests

from app.core.config import settings

log = logging.getLogger(__name__)
SCHOOL_NAME = "GHSS Kangayampalayam"
_token = {"value": "", "expires": 0.0}


def email_enabled() -> bool:
    return bool(settings.gmail_client_id and settings.gmail_client_secret and settings.gmail_refresh_token and settings.gmail_sender)


def _access_token() -> str:
    if _token["value"] and time.time() < _token["expires"] - 60:
        return _token["value"]
    r = requests.post("https://oauth2.googleapis.com/token", timeout=15, data={
        "client_id": settings.gmail_client_id,
        "client_secret": settings.gmail_client_secret,
        "refresh_token": settings.gmail_refresh_token,
        "grant_type": "refresh_token",
    })
    r.raise_for_status()
    data = r.json()
    _token.update(value=data["access_token"], expires=time.time() + int(data.get("expires_in", 3600)))
    return _token["value"]


def send_mail(to: str, subject: str, body: str) -> bool:
    """Plain-text mail from the school Gmail. Returns False (and logs) instead of raising."""
    if not email_enabled():
        log.warning("Email is not configured (GMAIL_* settings); mail to %s not sent", to)
        return False
    msg = MIMEText(body, "plain", "utf-8")
    msg["To"] = to
    msg["From"] = formataddr((SCHOOL_NAME, settings.gmail_sender))
    msg["Subject"] = subject
    try:
        r = requests.post(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            headers={"Authorization": f"Bearer {_access_token()}"},
            json={"raw": base64.urlsafe_b64encode(msg.as_bytes()).decode()},
            timeout=20,
        )
        r.raise_for_status()
        return True
    except requests.RequestException as e:
        log.error("Gmail send failed: %s", getattr(e.response, "text", e))
        return False
