"""Notes of Lessons: teachers upload a weekly lesson plan PDF per class + subject; the HM approves or returns it.

Weeks run Monday–Friday and are identified by their Monday. The weeks follow the start and end dates the HM sets on the
Academic Year page. Any number of plans can be merged into one PDF (e.g. three weeks, or the
whole year) for printing or for the government report.
"""
import hashlib
from collections import defaultdict
from datetime import date, datetime, timedelta
from io import BytesIO
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from pypdf import PdfReader, PdfWriter
from pypdf.errors import PdfReadError
from sqlalchemy.orm import Session, undefer

from app.api.school import current_academic_year, get_class
from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models.entities import Account, AcademicClass, LessonPlan, Teacher
from app.services.permissions import subject_teacher_map, teacher_profile, teacher_subject_pairs, teaches_subject
from app.services.pdf_stamp import stamp_approval
from app.api.signatures import hm_signature
from app.services.academic_year import current_year, monday, year_weeks
from app.services.push import admins, notify
from app.services.http import content_disposition
from app.services.versions import etag_for, not_modified

router = APIRouter(prefix="/lesson-plans", tags=["Notes of Lessons"])

MAX_BYTES = 3 * 1024 * 1024


def this_monday() -> date:
    """Monday of the current week in India (the server clock is UTC, which is still Sunday until 5:30 AM IST Monday)."""
    return monday((datetime.utcnow() + timedelta(hours=5, minutes=30)).date())


def current_week() -> date:
    """The week the school is working on: this week, or the coming week on Saturday/Sunday (IST), when
    teachers upload next week's plans."""
    ist = (datetime.utcnow() + timedelta(hours=5, minutes=30)).date()
    return this_monday() + timedelta(days=7) if ist.weekday() >= 5 else this_monday()


def weeks_now(db: Session) -> list[date]:
    """Mondays of the running year, from the start/end dates the HM set on the Academic Year page."""
    return year_weeks(current_year(db))


def week_label(m: date) -> str:
    fri = m + timedelta(days=4)
    return f"{m:%d/%m/%Y} – {fri:%d/%m/%Y}"


def plan_out(p: LessonPlan, codes: dict, teachers: dict, deciders: dict) -> dict:
    return {"id": p.id, "teacher_id": p.teacher_id, "teacher_name": teachers.get(p.teacher_id), "class_code": codes.get(p.class_id),
            "subject": p.subject, "week_start": p.week_start, "week_label": week_label(p.week_start), "topic": p.topic,
            "file_name": p.file_name, "file_size": p.file_size, "status": p.status, "note": p.note,
            "decided_by_name": deciders.get(p.decided_by), "decided_at": p.decided_at, "uploaded_at": p.uploaded_at, "batch": p.batch}


def out_many(db: Session, plans: list[LessonPlan]) -> list[dict]:
    codes = dict(db.query(AcademicClass.id, AcademicClass.code).filter(AcademicClass.id.in_({p.class_id for p in plans})).all()) if plans else {}
    teachers = dict(db.query(Teacher.id, Account.full_name).join(Account, Account.id == Teacher.account_id)
                    .filter(Teacher.id.in_({p.teacher_id for p in plans})).all()) if plans else {}
    ids = {p.decided_by for p in plans if p.decided_by}
    deciders = dict(db.query(Account.id, Account.full_name).filter(Account.id.in_(ids)).all()) if ids else {}
    return [plan_out(p, codes, teachers, deciders) for p in plans]


def teacher_slots(db: Session, teacher: Teacher, year: str) -> list[dict]:
    """The class + subject pairs this teacher teaches this year (main subjects and subjects shared with others)."""
    return [{"class_code": c.code, "class_id": c.id, "subject": s} for c, s, _ in teacher_subject_pairs(db, teacher.id, year)]


def _filtered(db: Session, account: Account, year: str, teacher_id: int | None, class_code: str | None, subject: str | None,
              week_from: date | None, week_to: date | None, status: str | None):
    q = db.query(LessonPlan).filter(LessonPlan.academic_year == year)
    if account.role == "teacher": q = q.filter(LessonPlan.teacher_id == teacher_profile(db, account).id)
    elif teacher_id: q = q.filter(LessonPlan.teacher_id == teacher_id)
    if class_code: q = q.filter(LessonPlan.class_id == get_class(db, class_code).id)
    if subject: q = q.filter(LessonPlan.subject == subject)
    if week_from: q = q.filter(LessonPlan.week_start >= monday(week_from))
    if week_to: q = q.filter(LessonPlan.week_start <= monday(week_to))
    if status: q = q.filter(LessonPlan.status == status)
    return q


@router.get("/setup", summary="Weeks of the academic year (and, for a teacher, the class + subject pairs they upload for)")
def setup(db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    year = current_academic_year(db)
    today = this_monday()
    # On Saturday/Sunday (IST) teachers prepare the coming week, so that week is the default
    current = current_week()
    weeks = [{"week_start": w, "label": week_label(w)} for w in weeks_now(db) if w <= today + timedelta(days=21)]
    out = {"academic_year": year, "current_week": current, "weeks": weeks}
    if account.role == "teacher":
        out["slots"] = [{"class_code": s["class_code"], "subject": s["subject"]} for s in teacher_slots(db, teacher_profile(db, account), year)]
    else:
        out["teachers"] = [{"id": t, "name": n} for t, n in db.query(Teacher.id, Account.full_name).join(Account, Account.id == Teacher.account_id)
                           .filter(Account.is_active.is_(True)).order_by(Account.full_name).all()]
    return out


@router.get("", summary="Lesson plans (teacher: their own; HM: everyone's), newest week first")
def list_plans(request: Request, response: Response, teacher_id: int | None = None, class_code: str | None = None, subject: str | None = None,
               week_from: date | None = None, week_to: date | None = None, status: str | None = Query(None, pattern="^(pending|approved|returned)$"),
               db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    etag = etag_for(db, account, ("notes", "accounts", "school"))
    if not_modified(request, response, etag): return Response(status_code=304, headers={"ETag": etag})
    year = current_academic_year(db)
    plans = (_filtered(db, account, year, teacher_id, class_code, subject, week_from, week_to, status)
             .order_by(LessonPlan.week_start.desc(), LessonPlan.class_id, LessonPlan.subject).all())
    return out_many(db, plans)


@router.post("", status_code=201, summary="Teacher uploads (or replaces) a week's lesson plan PDF for one or more of their classes")
async def upload_plan(slots: str = Form(..., description='Comma-separated "class_code|subject" pairs, e.g. "9A|Science,9B|Science"'),
                      week_start: date = Form(...), topic: str = Form(..., min_length=2, max_length=200), file: UploadFile = File(...),
                      db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    teacher = teacher_profile(db, account); year = current_academic_year(db)
    pairs = list(dict.fromkeys(tuple(x.split("|", 1)) for x in slots.split(",") if "|" in x))
    if not pairs: raise HTTPException(422, "Choose at least one class")
    targets = []
    for class_code, subject in pairs:
        cls = get_class(db, class_code)
        if not teaches_subject(db, teacher.id, cls.id, subject, year):
            raise HTTPException(403, f"You are not the {subject} teacher of {cls.code}")
        targets.append((cls, subject))
    week = monday(week_start)
    if week not in weeks_now(db): raise HTTPException(422, f"Pick a week of the {year} school year")
    if week > this_monday() + timedelta(days=21): raise HTTPException(422, "You can upload up to three weeks ahead only")
    data = await file.read()
    if len(data) > MAX_BYTES: raise HTTPException(422, "The PDF must be 3 MB or smaller")
    if not data.startswith(b"%PDF"): raise HTTPException(422, "Upload a PDF file")
    try: PdfReader(BytesIO(data))
    except (PdfReadError, ValueError) as exc: raise HTTPException(422, "That PDF could not be read. Save it again as PDF and retry.") from exc

    # Check every class first, so nothing is saved when one of them can't take the upload. Each teacher has their own
    # plan per class + subject + week (a subject shared by two teachers gets one from each).
    existing = {}
    for cls, subject in targets:
        plan = db.query(LessonPlan).filter_by(class_id=cls.id, subject=subject, week_start=week, teacher_id=teacher.id).first()
        if plan and plan.status == "approved": raise HTTPException(409, f"{cls.code} {subject}: this week's plan is already approved by the HM")
        existing[(cls.id, subject)] = plan
    batch = str(uuid4()) if len(targets) > 1 else None
    now = datetime.utcnow(); saved = []
    for cls, subject in targets:
        plan = existing[(cls.id, subject)]
        if not plan:
            plan = LessonPlan(teacher_id=teacher.id, class_id=cls.id, subject=subject, academic_year=year, week_start=week); db.add(plan)
        plan.topic = topic.strip(); plan.file_name = (file.filename or "lesson-plan.pdf")[:200]; plan.file_size = len(data); plan.pdf = data
        plan.status = "pending"; plan.note = None; plan.decided_by = None; plan.decided_at = None; plan.uploaded_at = now; plan.batch = batch
        saved.append(plan)
    db.commit()
    label = ", ".join(c.code for c, _ in targets) + " " + " / ".join(dict.fromkeys(s for _, s in targets))
    notify(db, admins(db), "Lesson plan to approve", f"{account.full_name} · {label}", "/admin/notes-of-lessons", f"notes-{saved[0].id}")
    return out_many(db, saved)


def _readable(db: Session, account: Account, plan_id: int) -> LessonPlan:
    plan = db.get(LessonPlan, plan_id)
    if not plan: raise HTTPException(404, "Lesson plan not found")
    if account.role == "teacher" and plan.teacher_id != teacher_profile(db, account).id: raise HTTPException(403, "Not your lesson plan")
    return plan


@router.delete("/{plan_id}", summary="Teacher deletes their own plan (not once approved)")
def delete_plan(plan_id: int, db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    plan = _readable(db, account, plan_id)
    if plan.status == "approved": raise HTTPException(409, "An approved plan can't be deleted")
    db.delete(plan); db.commit()
    return Response(status_code=204)


class DecisionIn(BaseModel):
    approve: bool
    note: str | None = Field(default=None, max_length=500)


class BatchDecisionIn(DecisionIn):
    ids: list[int] = Field(min_length=1, max_length=300)


@router.patch("/decision", summary="HM approves or returns several lesson plans at once (one upload sent to several classes)")
def decide_plans(data: BatchDecisionIn, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin"))):
    plans = db.query(LessonPlan).filter(LessonPlan.id.in_(data.ids)).order_by(LessonPlan.id).all()
    if not plans: raise HTTPException(404, "Lesson plans not found")
    if not data.approve and not (data.note or "").strip(): raise HTTPException(422, "Give the teacher a reason for returning it")
    for plan in plans:
        if not (data.approve and plan.status == "approved"): _decide(db, account, plan, data, datetime.utcnow())
    db.commit()
    _notify_decision(db, plans)
    return out_many(db, plans)


def _notify_decision(db: Session, plans: list[LessonPlan]) -> None:
    """One notification per teacher, naming every class decided together."""
    by_teacher = defaultdict(list)
    for p in plans: by_teacher[p.teacher_id].append(p)
    for tid, ps in by_teacher.items():
        teacher = db.get(Teacher, tid); p = ps[0]
        label = ", ".join(db.get(AcademicClass, x.class_id).code for x in ps) + f" {p.subject}"
        if p.status == "approved": notify(db, [teacher.account_id], "Lesson plan approved", f"{label} · {week_label(p.week_start)}", "/teacher/notes-of-lessons", f"notes-{p.id}")
        else: notify(db, [teacher.account_id], "Lesson plan returned by HM", f"{label} · {p.note}", "/teacher/notes-of-lessons", f"notes-{p.id}")


@router.patch("/{plan_id}/decision", summary="HM approves or returns a lesson plan")
def decide_plan(plan_id: int, data: DecisionIn, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin"))):
    plan = db.get(LessonPlan, plan_id)
    if not plan: raise HTTPException(404, "Lesson plan not found")
    if not data.approve and not (data.note or "").strip(): raise HTTPException(422, "Give the teacher a reason for returning it")
    if data.approve and plan.status == "approved": raise HTTPException(409, "This plan is already approved")
    _decide(db, account, plan, data, datetime.utcnow())
    db.commit()
    _notify_decision(db, [plan])
    return out_many(db, [plan])[0]


def _decide(db: Session, account: Account, plan: LessonPlan, data: DecisionIn, now: datetime) -> None:
    if data.approve:
        # Approving stamps the HM's signature, "APPROVED" and the date/time (IST) on the PDF's last page; the stamped
        # PDF replaces the upload (no second copy kept), so the signature it was approved with never changes.
        signature = hm_signature(db, account)
        if not signature: raise HTTPException(409, "Add your signature first (profile menu → My Signature) — it is stamped on approved plans")
        original = db.query(LessonPlan.pdf).filter(LessonPlan.id == plan.id).scalar()
        try:
            stamped = stamp_approval(original, signature, now + timedelta(hours=5, minutes=30))
        except (PdfReadError, ValueError) as exc:
            raise HTTPException(422, "This PDF could not be stamped. Return it and ask the teacher to upload it again.") from exc
        plan.pdf = stamped; plan.file_size = len(stamped)
    plan.status = "approved" if data.approve else "returned"; plan.note = None if data.approve else data.note.strip()
    plan.decided_by = account.id; plan.decided_at = now


def _pdf_response(data: bytes, filename: str, etag: str | None = None) -> StreamingResponse:
    # Teachers' file names are often Tamil, which a plain header can't carry (it crashed with "Failed to fetch")
    headers = {"Content-Disposition": content_disposition(filename)}
    if etag: headers.update({"ETag": etag, "Cache-Control": "private, no-cache"})
    return StreamingResponse(BytesIO(data), media_type="application/pdf", headers=headers)


def _etag(plans) -> str:
    """Changes whenever any of these PDFs could have changed (re-upload, HM stamp) — worked out without loading them."""
    key = "|".join(f"{p.id}:{p.uploaded_at}:{p.decided_at}:{p.file_size}:{p.status}" for p in plans)
    return f'"{hashlib.sha1(key.encode()).hexdigest()}"'


def _not_modified(request: Request, etag: str) -> bool:
    """The browser already holds this exact PDF: answer 304 so the PDF isn't sent from the database again."""
    return etag in [t.strip() for t in (request.headers.get("if-none-match") or "").split(",")]


@router.get("/{plan_id}/file", summary="One lesson plan PDF")
def plan_file(plan_id: int, request: Request, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    plan = _readable(db, account, plan_id)
    etag = _etag([plan])
    if _not_modified(request, etag): return Response(status_code=304, headers={"ETag": etag})
    pdf = db.query(LessonPlan.pdf).filter(LessonPlan.id == plan.id).scalar()
    return _pdf_response(pdf, plan.file_name, etag)


@router.get("/merged", summary="Several lesson plans merged into one PDF (oldest week first) for printing / submission")
def merged_file(request: Request, ids: str = Query(..., description="Comma-separated plan ids"), db: Session = Depends(get_db),
                account: Account = Depends(require_roles("admin", "teacher"))):
    try: wanted = [int(x) for x in ids.split(",") if x.strip()]
    except ValueError as exc: raise HTTPException(422, "ids must be numbers") from exc
    if not wanted: raise HTTPException(422, "Choose at least one plan")
    if len(wanted) > 300: raise HTTPException(422, "Choose at most 300 plans at a time")
    q = db.query(LessonPlan).filter(LessonPlan.id.in_(wanted))
    if account.role == "teacher": q = q.filter(LessonPlan.teacher_id == teacher_profile(db, account).id)
    codes = dict(db.query(AcademicClass.id, AcademicClass.code).all())
    plans = sorted(q.all(), key=lambda p: (p.week_start, codes.get(p.class_id, ""), p.subject))
    if not plans: raise HTTPException(404, "No lesson plans found")
    etag = _etag(plans)
    if _not_modified(request, etag): return Response(status_code=304, headers={"ETag": etag})
    pdfs = dict(db.query(LessonPlan.id, LessonPlan.pdf).filter(LessonPlan.id.in_([p.id for p in plans])).all())
    writer = PdfWriter()
    for p in plans:
        try: writer.append(BytesIO(pdfs[p.id]), outline_item=f"{week_label(p.week_start)} · {codes.get(p.class_id)} {p.subject}")
        except (PdfReadError, ValueError): continue  # a damaged file never blocks the rest
    out = BytesIO(); writer.write(out)
    first, last = plans[0].week_start, plans[-1].week_start
    return _pdf_response(out.getvalue(), f"Notes of Lessons {first:%d-%m-%Y} to {last + timedelta(days=4):%d-%m-%Y}.pdf", etag)


@router.get("/overview", summary="HM: week-by-week upload and approval status of every teacher's classes this year")
def overview(db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    year = current_academic_year(db)
    # Up to the week being worked on (IST): on Saturday/Sunday the coming week is listed first
    last = current_week()
    # Expected: one plan per teacher of each class + subject (a shared subject expects one from each of its teachers)
    codes = dict(db.query(AcademicClass.id, AcademicClass.code).filter(AcademicClass.is_active.is_(True)).all())
    slots = [(t, cid, codes[cid], subj) for (cid, subj), ids in subject_teacher_map(db, year).items() if cid in codes for t in ids]
    names = dict(db.query(Teacher.id, Account.full_name).join(Account, Account.id == Teacher.account_id).all())
    by_week = defaultdict(dict)
    for p in db.query(LessonPlan).filter(LessonPlan.academic_year == year).all():
        by_week[p.week_start][(p.class_id, p.subject, p.teacher_id)] = p
    weeks = []
    for w in reversed([w for w in weeks_now(db) if w <= last]):
        plans = by_week.get(w, {})
        missing = [{"teacher_name": names.get(t), "class_code": code, "subject": subj} for t, cid, code, subj in slots if (cid, subj, t) not in plans]
        weeks.append({"week_start": w, "label": week_label(w), "expected": len(slots), "uploaded": len(plans),
                      "approved": sum(1 for p in plans.values() if p.status == "approved"),
                      "pending": sum(1 for p in plans.values() if p.status == "pending"),
                      "returned": sum(1 for p in plans.values() if p.status == "returned"),
                      "missing": sorted(missing, key=lambda m: (m["teacher_name"] or "", m["class_code"], m["subject"]))})
    return {"academic_year": year, "weeks": weeks}
