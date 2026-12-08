"""Images / PDFs attached to portal notices: 2 MB each, at most 3 per notice, kept 5 days (then only the file bytes go)."""
from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.entities import Account, NoticeFile

MAX_FILE = 2 * 1024 * 1024
MAX_FILES = 3
KEEP = timedelta(days=5)
FILE_TYPES = {"application/pdf": b"%PDF", "image/jpeg": b"\xff\xd8", "image/png": b"\x89PNG", "image/webp": b"RIFF"}

_last_purge = [datetime.min]


def file_out(f: NoticeFile) -> dict:
    return {"id": f.id, "name": f.name, "mime": f.mime, "size": f.size, "created_at": f.created_at,
            "removed": f.removed_at is not None, "removed_at": f.removed_at,
            "expires_at": f.created_at + KEEP if f.created_at else None}


def files_for(db: Session, notices) -> dict[int, dict]:
    """{file id: file_out} for every file of these notices, in one query."""
    ids = {i for n in notices for i in (n.file_ids or [])}
    return {f.id: file_out(f) for f in db.query(NoticeFile).filter(NoticeFile.id.in_(ids)).all()} if ids else {}


def checked_file_ids(db: Session, account: Account, file_ids: list[int] | None) -> list[int] | None:
    """The uploader's own, not-yet-removed files, in order; None when there are none."""
    ids = list(dict.fromkeys(file_ids or []))
    if not ids: return None
    if len(ids) > MAX_FILES: raise HTTPException(422, f"Attach at most {MAX_FILES} files to a notice")
    found = {f.id: f for f in db.query(NoticeFile).filter(NoticeFile.id.in_(ids)).all()}
    for i in ids:
        f = found.get(i)
        if not f or f.account_id != account.id: raise HTTPException(404, "An attached file was not found")
        if f.removed_at: raise HTTPException(410, f"{f.name} was already removed — attach it again")
    return ids


def purge_old_files(db: Session, force: bool = False) -> int:
    """Delete the bytes of notice files older than 5 days (checked at most every 10 minutes). The notice text stays."""
    now = datetime.utcnow()
    if not force and now - _last_purge[0] < timedelta(minutes=10): return 0
    _last_purge[0] = now
    old = db.query(NoticeFile).filter(NoticeFile.removed_at.is_(None), NoticeFile.created_at < now - KEEP).all()
    for f in old:
        f.data = None; f.removed_at = now
    if old: db.commit()
    return len(old)
