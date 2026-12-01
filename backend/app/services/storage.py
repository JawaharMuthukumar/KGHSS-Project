"""Public website images in Supabase Storage (a public bucket), so they survive Render redeploys and restarts.

Render's disk is wiped on every deploy and whenever the free server sleeps, so images saved under uploads/ vanished.
Images are shrunk (≤ 1600 px, JPEG) before upload and served straight from Supabase's CDN. Without the two settings
(SUPABASE_URL, SUPABASE_SERVICE_KEY) uploads fall back to the local disk (development).
"""
import io
import logging
import uuid

import requests
from fastapi import HTTPException
from PIL import Image, ImageOps

from app.core.config import settings

log = logging.getLogger(__name__)
BUCKET = "school-images"
_bucket_ready = [False]


def storage_enabled() -> bool:
    return bool(settings.supabase_url and settings.supabase_service_key)


def _headers(extra: dict | None = None) -> dict:
    key = settings.supabase_service_key
    h = {"apikey": key}
    if key.startswith("eyJ"):  # a legacy service_role JWT also goes in Authorization; new sb_secret_ keys need only apikey
        h["Authorization"] = f"Bearer {key}"
    return {**h, **(extra or {})}


def _base() -> str:
    return settings.supabase_url.rstrip("/") + "/storage/v1"


def ensure_bucket() -> None:
    """Create the public bucket the first time (once per server start)."""
    if _bucket_ready[0]: return
    r = requests.get(f"{_base()}/bucket/{BUCKET}", headers=_headers(), timeout=20)
    if r.status_code != 200:
        c = requests.post(f"{_base()}/bucket", headers=_headers({"Content-Type": "application/json"}),
                          json={"id": BUCKET, "name": BUCKET, "public": True, "file_size_limit": 5 * 1024 * 1024,
                                "allowed_mime_types": ["image/jpeg", "image/png", "image/webp"]}, timeout=20)
        if c.status_code not in (200, 201) and "already exists" not in c.text.lower():
            log.error("Could not create storage bucket: %s %s", c.status_code, c.text[:200])
            raise HTTPException(502, "Image storage is not reachable. Please try again.")
    _bucket_ready[0] = True


def shrink(raw: bytes) -> bytes:
    """A photo as a web-sized JPEG (long side ≤ 1600 px, turned upright), usually 150–400 KB."""
    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
    except Exception as exc:
        raise HTTPException(422, "That file is not an image") from exc
    img = img.convert("RGB")
    img.thumbnail((1600, 1600))
    out = io.BytesIO(); img.save(out, "JPEG", quality=82, optimize=True, progressive=True)
    return out.getvalue()


def upload_image(raw: bytes, folder: str) -> str:
    """Store an image and return its public URL (https://…supabase.co/storage/v1/object/public/…)."""
    ensure_bucket()
    path = f"{folder}/{uuid.uuid4().hex}.jpg"
    r = requests.post(f"{_base()}/object/{BUCKET}/{path}", data=shrink(raw),
                      headers=_headers({"Content-Type": "image/jpeg", "x-upsert": "true", "Cache-Control": "max-age=31536000"}), timeout=60)
    if r.status_code not in (200, 201):
        log.error("Image upload failed: %s %s", r.status_code, r.text[:200])
        raise HTTPException(502, "The image could not be saved. Please try again.")
    return f"{_base()}/object/public/{BUCKET}/{path}"


def delete_images(urls: list[str]) -> None:
    """Remove stored images (best effort; anything not in our bucket is ignored)."""
    marker = f"/object/public/{BUCKET}/"
    paths = [u.split(marker, 1)[1] for u in urls if u and marker in u]
    if not paths or not storage_enabled(): return
    try:
        requests.delete(f"{_base()}/object/{BUCKET}", headers=_headers({"Content-Type": "application/json"}), json={"prefixes": paths}, timeout=20)
    except requests.RequestException as exc:
        log.warning("Could not delete images: %s", exc)
