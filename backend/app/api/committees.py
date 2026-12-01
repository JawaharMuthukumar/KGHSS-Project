"""School committees on the public website — Alumni Association, PTA and SMC (School Management Committee).

The HM keeps each committee's office bearers (photo, name, role, serving since, a short line about them) and its
"About" / "Meetings" text; the three public pages show them in the same layout. Photos go to Supabase Storage.
"""
from datetime import date, datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models.entities import Account, CommitteeInfo, CommitteeMember
from app.services.storage import delete_images, storage_enabled, upload_image

router = APIRouter(tags=["Committees"])

COMMITTEES = {
    "alumni": {
        "name": "Alumni Association",
        "about": "The Old Students Association connects generations of students who studied at GHSS Kangayampalayam since 1927. "
                 "Alumni support the school through scholarships, prizes for toppers, infrastructure help and by guiding "
                 "today's students about higher studies and careers.",
        "meetings": "The association meets once a year at the school, with a special alumni meet planned for the centenary. "
                    "Former students can reach the office bearers below or the school office to join.",
    },
    "pta": {
        "name": "Parent-Teacher Association",
        "about": "The PTA brings parents and teachers together for the progress of every child — improving communication "
                 "between families and the school, supporting school events and helping meet the school's needs.",
        "meetings": "The PTA meets at the start of the academic year and after each major exam, and whenever the school "
                    "needs the parents' support. Parents are informed through notices and class teachers.",
    },
    "smc": {
        "name": "School Management Committee",
        "about": "The SMC, formed under the Right of Children to Free and Compulsory Education Act, 2009, monitors the "
                 "working of the school, prepares the School Development Plan and keeps watch on the use of grants. "
                 "Three-fourths of its members are parents; it is chaired by a parent, with the Head Master as member convener, "
                 "along with teacher, local body and student representatives.",
        "meetings": "The SMC meets every month at the school. Decisions on school development, safety, enrolment and the "
                    "welfare of students are recorded in the SMC minutes.",
    },
}


def _check(key: str) -> str:
    if key not in COMMITTEES: raise HTTPException(404, "Unknown committee")
    return key


def member_out(m: CommitteeMember) -> dict:
    return {"id": m.id, "name": m.name, "role": m.role, "details": m.details, "since": m.since, "photo_url": m.photo_url, "sort_order": m.sort_order}


def page(db: Session, key: str) -> dict:
    info = db.get(CommitteeInfo, key)
    members = db.query(CommitteeMember).filter_by(committee=key).order_by(CommitteeMember.sort_order, CommitteeMember.id).all()
    base = COMMITTEES[key]
    return {"key": key, "name": base["name"], "about": (info.about if info and info.about else base["about"]),
            "meetings": (info.meetings if info and info.meetings else base["meetings"]), "members": [member_out(m) for m in members]}


@router.get("/public/committees/{key}", summary="A committee's page for the public website")
def public_committee(key: str, db: Session = Depends(get_db)):
    return page(db, _check(key))


@router.get("/committees/{key}", summary="HM: a committee with its members, for editing")
def admin_committee(key: str, db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    return page(db, _check(key))


class InfoIn(BaseModel):
    about: str = Field(default="", max_length=3000)
    meetings: str = Field(default="", max_length=2000)


@router.put("/committees/{key}/info", summary="HM: the committee's About / Meetings text (blank = the default text)")
def save_info(key: str, data: InfoIn, db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    info = db.get(CommitteeInfo, _check(key)) or CommitteeInfo(committee=key)
    info.about = data.about.strip() or None; info.meetings = data.meetings.strip() or None; info.updated_at = datetime.utcnow()
    db.add(info); db.commit()
    return page(db, key)


async def _photo(photo: UploadFile | None) -> str | None:
    if not photo or not photo.filename: return None
    raw = await photo.read(10 * 1024 * 1024 + 1)
    if len(raw) > 10 * 1024 * 1024: raise HTTPException(413, "The photo must be 10 MB or smaller")
    if not storage_enabled(): raise HTTPException(503, "Photo storage is not set up on the server")
    return upload_image(raw, "committees")


def _since(value: str | None) -> date | None:
    if not value: return None
    try: return date.fromisoformat(value)
    except ValueError as exc: raise HTTPException(422, "Serving since must be a date") from exc


@router.post("/committees/{key}/members", status_code=201, summary="HM: add an office bearer / member (with an optional photo)")
async def add_member(key: str, name: str = Form(..., min_length=2, max_length=120), role: str = Form(..., min_length=2, max_length=80),
                     details: str = Form("", max_length=200), since: str = Form(""), photo: UploadFile | None = File(None),
                     db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    _check(key)
    last = db.query(CommitteeMember).filter_by(committee=key).order_by(CommitteeMember.sort_order.desc()).first()
    m = CommitteeMember(committee=key, name=name.strip(), role=role.strip(), details=details.strip() or None, since=_since(since),
                        photo_url=await _photo(photo), sort_order=(last.sort_order + 1) if last else 0)
    db.add(m); db.commit(); db.refresh(m)
    return member_out(m)


@router.put("/committees/{key}/members/{member_id}", summary="HM: edit a member (a new photo replaces the old one; remove_photo clears it)")
async def edit_member(key: str, member_id: int, name: str = Form(..., min_length=2, max_length=120), role: str = Form(..., min_length=2, max_length=80),
                      details: str = Form("", max_length=200), since: str = Form(""), remove_photo: bool = Form(False),
                      photo: UploadFile | None = File(None), db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    m = db.get(CommitteeMember, member_id)
    if not m or m.committee != _check(key): raise HTTPException(404, "Member not found")
    new_photo = await _photo(photo)
    if new_photo or remove_photo:
        delete_images([m.photo_url]); m.photo_url = new_photo
    m.name = name.strip(); m.role = role.strip(); m.details = details.strip() or None; m.since = _since(since)
    db.commit()
    return member_out(m)


@router.delete("/committees/{key}/members/{member_id}", status_code=204, response_class=Response, summary="HM: remove a member")
def delete_member(key: str, member_id: int, db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    m = db.get(CommitteeMember, member_id)
    if not m or m.committee != _check(key): raise HTTPException(404, "Member not found")
    delete_images([m.photo_url]); db.delete(m); db.commit()


class OrderIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=100)


@router.put("/committees/{key}/order", summary="HM: the order members are shown in (the first is the committee's head)")
def reorder(key: str, data: OrderIn, db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    members = {m.id: m for m in db.query(CommitteeMember).filter_by(committee=_check(key)).all()}
    for i, mid in enumerate(data.ids):
        if mid in members: members[mid].sort_order = i
    db.commit()
    return page(db, key)
