"""Homework: subject teachers give homework to the classes they teach, students see it, and the HM checks who gave it.

A class + subject is *expected* to get homework on a school day when that class has a period of that subject in the
timetable that day (non-academic periods such as PET, Drawing, Craft, Library and Value Education are never expected).
Dates are India dates (IST), whatever the server's clock zone.
"""
from collections import defaultdict
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, undefer

from app.api.school import current_academic_year, get_class
from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models.entities import Account, AcademicClass, Homework, HomeworkFile, Teacher, TimetableEntry
from app.services.permissions import student_profile, subject_teacher_map, teacher_profile, teacher_subject_pairs, teaches_subject
from app.services.push import notify, students_of
from app.services.http import content_disposition
from app.services.versions import etag_for, not_modified

router = APIRouter(prefix="/homework", tags=["Homework"])

NO_HOMEWORK = {"PET", "Drawing", "Craft", "Library", "Value Education"}
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def today_ist() -> date:
    return (datetime.utcnow() + timedelta(hours=5, minutes=30)).date()


def teacher_names(db: Session, ids) -> dict:
    ids = {i for i in ids if i}
    return dict(db.query(Teacher.id, Account.full_name).join(Account, Account.id == Teacher.account_id).filter(Teacher.id.in_(ids)).all()) if ids else {}


def out_many(db: Session, items: list[Homework]) -> list[dict]:
    codes = dict(db.query(AcademicClass.id, AcademicClass.code).filter(AcademicClass.id.in_({h.class_id for h in items})).all()) if items else {}
    names = teacher_names(db, {h.teacher_id for h in items})
    fids = {f for h in items for f in (h.file_ids or [])}
    due = file_due_dates(db, fids)
    files = {f.id: file_out(f, due.get(f.id)) for f in db.query(HomeworkFile).filter(HomeworkFile.id.in_(fids)).all()} if fids else {}
    return [{"id": h.id, "class_code": codes.get(h.class_id), "subject": h.subject, "teacher_id": h.teacher_id, "teacher_name": names.get(h.teacher_id),
             "given_on": h.given_on, "due_on": h.due_on, "details": h.details, "created_at": h.created_at, "updated_at": h.updated_at,
             "files": [files[f] for f in (h.file_ids or []) if f in files]} for h in items]


# ---- attachments: images / PDFs, 2 MB each, kept until the day after the submit date (at least 2 days) ----

MAX_FILE = 2 * 1024 * 1024
KEEP = timedelta(days=2)  # minimum
IST = timedelta(hours=5, minutes=30)
FILE_TYPES = {"application/pdf": b"%PDF", "image/jpeg": b"\xff\xd8", "image/png": b"\x89PNG", "image/webp": b"RIFF"}


def file_due_dates(db: Session, file_ids) -> dict[int, date]:
    """Latest submit date of the homework each file is attached to (one file can be shared by several classes)."""
    wanted = set(file_ids)
    if not wanted: return {}
    due: dict[int, date] = {}
    since = today_ist() - timedelta(days=120)
    for fids, due_on in db.query(Homework.file_ids, Homework.due_on).filter(Homework.file_ids.isnot(None), Homework.given_on >= since).all():
        for fid in (fids or []):
            if fid in wanted and (fid not in due or due_on > due[fid]): due[fid] = due_on
    return due


def file_expires_at(f: HomeworkFile, due_on: date | None) -> datetime | None:
    """UTC time the file is removed: the end of the day after the submit date (IST), but never before 2 days.
    E.g. given Friday, submit Monday → kept all of Tuesday."""
    if not f.created_at: return None
    keep = f.created_at + KEEP
    if due_on: keep = max(keep, datetime.combine(due_on + timedelta(days=2), datetime.min.time()) - IST)
    return keep


def file_out(f: HomeworkFile, due_on: date | None = None) -> dict:
    return {"id": f.id, "name": f.name, "mime": f.mime, "size": f.size, "created_at": f.created_at, "removed": f.removed_at is not None,
            "removed_at": f.removed_at, "expires_at": file_expires_at(f, due_on)}


_last_purge = [datetime.min]


def purge_old_files(db: Session, force: bool = False) -> int:
    """Delete the bytes of files past their keep time (at most every 10 minutes); tell each teacher which files went."""
    now = datetime.utcnow()
    if not force and now - _last_purge[0] < timedelta(minutes=10): return 0
    _last_purge[0] = now
    candidates = db.query(HomeworkFile).filter(HomeworkFile.removed_at.is_(None), HomeworkFile.created_at < now - KEEP).all()
    due = file_due_dates(db, (f.id for f in candidates))
    old = [f for f in candidates if file_expires_at(f, due.get(f.id)) <= now]
    if not old: return 0
    by_teacher = defaultdict(list)
    for f in old:
        f.data = None; f.removed_at = now; by_teacher[f.teacher_id].append(f)
    db.commit()
    accounts = dict(db.query(Teacher.id, Teacher.account_id).filter(Teacher.id.in_(by_teacher)).all())
    for tid, fs in by_teacher.items():
        notify(db, [accounts.get(tid)], "Homework files removed",
               f"{len(fs)} file{'s' if len(fs) != 1 else ''} you uploaded on {fs[0].created_at + timedelta(hours=5, minutes=30):%d/%m/%Y} "
               f"({', '.join(f.name for f in fs[:3])}{'…' if len(fs) > 3 else ''}) removed after the submit date. The homework text stays.",
               "/teacher/homework", "homework-files")
    return len(old)


def teacher_slots(db: Session, teacher: Teacher, year: str) -> list[dict]:
    """The class + subject pairs this teacher can give homework for (main subjects and subjects shared with others)."""
    return [{"class_code": c.code, "class_id": c.id, "subject": s} for c, s, _ in teacher_subject_pairs(db, teacher.id, year) if s not in NO_HOMEWORK]


def expected_slots(db: Session, year: str, teacher_id: int | None = None, weekday: int | None = None) -> dict:
    """weekday -> {(class_id, subject): {"periods": [..], "teacher_id": ..}} from the timetable. The teacher the HM gave
    the period to is expected to give the homework when they teach that class + subject (a subject can be shared by
    several teachers on different days); otherwise its main subject teacher, else the timetable's teacher."""
    teachers = subject_teacher_map(db, year)
    out = defaultdict(dict)
    entries = db.query(TimetableEntry).filter_by(academic_year=year)
    if weekday is not None: entries = entries.filter(TimetableEntry.weekday == weekday)
    for e in entries.all():
        if not e.subject or e.subject in NO_HOMEWORK: continue
        ids = teachers.get((e.class_id, e.subject), [])
        tid = e.teacher_id if e.teacher_id in ids else (ids[0] if ids else e.teacher_id)
        if teacher_id is not None and tid != teacher_id: continue
        slot = out[e.weekday].setdefault((e.class_id, e.subject), {"periods": [], "teacher_id": tid})
        slot["periods"].append(e.period)
    return out


@router.post("/files", status_code=201, summary="Teacher uploads an image or PDF (2 MB max) to attach to homework; kept until the day after the submit date")
async def upload_file(file: UploadFile = File(...), db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    teacher = teacher_profile(db, account)
    data = await file.read(MAX_FILE + 1)
    if len(data) > MAX_FILE: raise HTTPException(413, f"{file.filename}: each file must be 2 MB or smaller")
    mime = next((m for m, magic in FILE_TYPES.items() if data.startswith(magic)), None)
    if not mime: raise HTTPException(422, f"{file.filename}: only images (JPG, PNG, WEBP) and PDF files can be attached")
    f = HomeworkFile(teacher_id=teacher.id, name=(file.filename or "file")[:200], mime=mime, size=len(data), data=data)
    db.add(f); db.commit(); db.refresh(f)
    purge_old_files(db)
    return file_out(f)


@router.get("/files/{file_id}", summary="One attached file (the teacher, the HM, or a student of a class it was given to)")
def get_file(file_id: int, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher", "student"))):
    f = db.query(HomeworkFile).options(undefer(HomeworkFile.data)).filter(HomeworkFile.id == file_id).first()
    if not f: raise HTTPException(404, "File not found")
    if account.role == "teacher" and f.teacher_id != teacher_profile(db, account).id:
        raise HTTPException(403, "Not your file")
    if account.role == "student":
        class_id = student_profile(db, account).class_id
        if not any(file_id in (h.file_ids or []) for h in db.query(Homework).filter_by(class_id=class_id, teacher_id=f.teacher_id).all()):
            raise HTTPException(403, "This file is not for your class")
    if f.removed_at or f.data is None: raise HTTPException(410, "This file was removed after the submit date")
    return Response(f.data, media_type=f.mime, headers={"Content-Disposition": content_disposition(f.name), "Cache-Control": "private, max-age=3600"})


class HomeworkIn(BaseModel):
    # One or more of the teacher's classes (e.g. the TM and EM sections of the same subject) get the same homework
    slots: list["Slot"] = Field(min_length=1, max_length=20)
    details: str = Field(min_length=2, max_length=2000)
    due_on: date
    given_on: date | None = None
    file_ids: list[int] = Field(default_factory=list, max_length=50)


class Slot(BaseModel):
    class_code: str
    subject: str


HomeworkIn.model_rebuild()


class HomeworkPatch(BaseModel):
    details: str | None = Field(default=None, min_length=2, max_length=2000)
    due_on: date | None = None


@router.get("/setup", summary="Teacher: the class + subject pairs they give homework for, and today's periods")
def setup(db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    teacher = teacher_profile(db, account); year = current_academic_year(db); today = today_ist()
    slots = teacher_slots(db, teacher, year)
    today_slots = expected_slots(db, year, teacher.id, today.weekday()).get(today.weekday(), {})
    given = {(h.class_id, h.subject) for h in db.query(Homework).filter_by(teacher_id=teacher.id, given_on=today).all()}
    for s in slots:
        key = (s["class_id"], s["subject"])
        s["periods_today"] = sorted(today_slots[key]["periods"]) if key in today_slots else []
        s["given_today"] = key in given
    return {"today": today, "weekday": WEEKDAYS[today.weekday()], "slots": slots}


@router.get("", summary="Homework list: a teacher's own, or (HM) filtered by class / teacher / dates")
def list_homework(class_code: str | None = None, subject: str | None = None, teacher_id: int | None = None,
                  date_from: date | None = None, date_to: date | None = None, limit: int = Query(200, le=1000),
                  db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    q = db.query(Homework).filter(Homework.academic_year == current_academic_year(db))
    if account.role == "teacher": q = q.filter(Homework.teacher_id == teacher_profile(db, account).id)
    elif teacher_id: q = q.filter(Homework.teacher_id == teacher_id)
    if class_code: q = q.filter(Homework.class_id == get_class(db, class_code).id)
    if subject: q = q.filter(Homework.subject == subject)
    if date_from: q = q.filter(Homework.given_on >= date_from)
    if date_to: q = q.filter(Homework.given_on <= date_to)
    return out_many(db, q.order_by(Homework.given_on.desc(), Homework.id.desc()).limit(limit).all())


@router.get("/mine", summary="Student: their class's homework (given in the last two weeks, or not yet due)")
def my_homework(request: Request, response: Response, db: Session = Depends(get_db), account: Account = Depends(require_roles("student"))):
    # Same homework (and the same day) → the browser's copy is still right
    etag = etag_for(db, account, ("homework", "accounts"), today_ist().isoformat())
    if not_modified(request, response, etag): return Response(status_code=304, headers={"ETag": etag})
    student = student_profile(db, account); today = today_ist()
    items = (db.query(Homework).filter(Homework.class_id == student.class_id,
                                       (Homework.given_on >= today - timedelta(days=14)) | (Homework.due_on >= today))
             .order_by(Homework.given_on.desc(), Homework.id.desc()).all())
    return {"today": today, "items": out_many(db, items)}


def _own(db: Session, account: Account, homework_id: int) -> Homework:
    h = db.get(Homework, homework_id)
    if not h: raise HTTPException(404, "Homework not found")
    if h.teacher_id != teacher_profile(db, account).id: raise HTTPException(403, "Not your homework")
    return h


@router.post("", status_code=201, summary="Teacher gives homework to one of their classes")
def give_homework(data: HomeworkIn, db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    teacher = teacher_profile(db, account); year = current_academic_year(db)
    today = today_ist(); given = data.given_on or today
    if given > today: raise HTTPException(422, "Homework can't be dated in the future")
    if given < today - timedelta(days=7): raise HTTPException(422, "Homework can be added for the last 7 days only")
    if data.due_on < given: raise HTTPException(422, "The due date can't be before the day it is given")
    targets = []
    for s in {(x.class_code, x.subject): x for x in data.slots}.values():
        cls = get_class(db, s.class_code)
        if s.subject in NO_HOMEWORK or not teaches_subject(db, teacher.id, cls.id, s.subject, year):
            raise HTTPException(403, f"You are not the {s.subject} teacher of {cls.code}")
        targets.append((cls, s.subject))
    # Attached files must be the teacher's own and not yet removed; one copy is shared by every class
    file_ids = list(dict.fromkeys(data.file_ids))
    if file_ids:
        ok = {i for (i,) in db.query(HomeworkFile.id).filter(HomeworkFile.id.in_(file_ids), HomeworkFile.teacher_id == teacher.id, HomeworkFile.removed_at.is_(None))}
        if ok != set(file_ids): raise HTTPException(422, "An attached file is missing or was already removed — attach it again")
    # Each class gets its own homework record, so the HM's day check, reminders and edits stay per class
    items = [Homework(teacher_id=teacher.id, class_id=cls.id, subject=subj, academic_year=year, given_on=given, due_on=data.due_on, details=data.details.strip(),
                      file_ids=file_ids or None)
             for cls, subj in targets]
    db.add_all(items); db.commit()
    for (cls, _), h in zip(targets, items):
        notify(db, students_of(db, cls.id), f"New homework · {h.subject}", h.details, "/student/homework", f"homework-{h.id}")
    return out_many(db, items)


@router.patch("/{homework_id}", summary="Teacher edits their homework")
def edit_homework(homework_id: int, data: HomeworkPatch, db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    h = _own(db, account, homework_id)
    if data.details is not None: h.details = data.details.strip()
    if data.due_on is not None:
        if data.due_on < h.given_on: raise HTTPException(422, "The due date can't be before the day it is given")
        h.due_on = data.due_on
    h.updated_at = datetime.utcnow(); db.commit(); db.refresh(h)
    return out_many(db, [h])[0]


@router.delete("/{homework_id}", status_code=204, summary="Teacher deletes their homework")
def delete_homework(homework_id: int, db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    db.delete(_own(db, account, homework_id)); db.commit()


@router.get("/check", summary="HM: one day's timetable periods (class + subject) and whether homework was given")
def day_check(day: date | None = None, db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    day = day or today_ist(); year = current_academic_year(db)
    expected = expected_slots(db, year, weekday=day.weekday()).get(day.weekday(), {})
    given = defaultdict(list)
    for h in out_many(db, db.query(Homework).filter_by(academic_year=year, given_on=day).all()):
        given[(h["class_code"], h["subject"])].append(h)
    classes = {c.id: c for c in db.query(AcademicClass).filter(AcademicClass.id.in_({cid for cid, _ in expected})).all()} if expected else {}
    names = teacher_names(db, {s["teacher_id"] for s in expected.values()})
    rows = []
    for (cid, subj), s in expected.items():
        cls = classes.get(cid)
        if not cls or not cls.is_active: continue
        hw = given.pop((cls.code, subj), [])
        rows.append({"class_code": cls.code, "grade": cls.grade, "subject": subj, "periods": sorted(s["periods"]), "teacher_id": s["teacher_id"],
                     "teacher_name": names.get(s["teacher_id"]), "status": "given" if hw else "missing", "homework": hw})
    # Homework given on a day without a period of that subject still counts (shown as extra).
    for (code, subj), hw in given.items():
        cls = get_class(db, code)
        rows.append({"class_code": code, "grade": cls.grade, "subject": subj, "periods": [], "teacher_id": hw[0]["teacher_id"],
                     "teacher_name": hw[0]["teacher_name"], "status": "extra", "homework": hw})
    rows.sort(key=lambda r: (r["grade"], r["class_code"], r["subject"]))
    expected_n = sum(1 for r in rows if r["status"] != "extra"); given_n = sum(1 for r in rows if r["status"] == "given")
    return {"day": day, "weekday": WEEKDAYS[day.weekday()], "today": today_ist(), "expected": expected_n, "given": given_n,
            "missing": expected_n - given_n, "rows": rows}


def now_ist() -> datetime:
    return datetime.utcnow() + timedelta(hours=5, minutes=30)


TEACHER_REMIND_HOUR = 13  # teachers are reminded from 1 PM (after most periods are over)
HM_REMIND_HOUR = 15  # the HM is told how many were missed from 3 PM


_EXPECTED_TTL = timedelta(minutes=10)
_expected_cache: dict = {}


def _expected_today(db: Session, year: str, teacher_id: int | None, weekday: int) -> dict:
    """expected_slots for one day, kept 10 minutes: the alert poll asks for it every few seconds per open portal,
    and reading the whole timetable each time was a large part of the database's outgoing data."""
    key = (year, teacher_id, weekday)
    hit = _expected_cache.get(key)
    now = datetime.utcnow()
    if hit and now - hit[0] < _EXPECTED_TTL: return hit[1]
    value = expected_slots(db, year, teacher_id, weekday).get(weekday, {})
    if len(_expected_cache) > 500: _expected_cache.clear()
    _expected_cache[key] = (now, value)
    return value


def missing_today(db: Session, teacher_id: int | None = None) -> list[dict]:
    """Today's class + subject periods (Mon–Fri) still without homework: [{class_code, subject, teacher_id}]."""
    today = today_ist()
    if today.weekday() > 4: return []
    year = current_academic_year(db)
    expected = _expected_today(db, year, teacher_id, today.weekday())
    if not expected: return []
    q = db.query(Homework.class_id, Homework.subject).filter_by(academic_year=year, given_on=today)
    if teacher_id is not None: q = q.filter(Homework.teacher_id == teacher_id)
    given = set(q.all())
    active = dict(db.query(AcademicClass.id, AcademicClass.code).filter(AcademicClass.id.in_({c for c, _ in expected}), AcademicClass.is_active.is_(True)).all())
    return [{"class_code": active[cid], "subject": subj, "teacher_id": s["teacher_id"]}
            for (cid, subj), s in sorted(expected.items(), key=lambda kv: (active.get(kv[0][0], ""), kv[0][1]))
            if cid in active and (cid, subj) not in given]


@router.get("/teachers", summary="HM: per teacher, homework given vs. the periods they had (a date range, default this week)")
def teacher_summary(date_from: date | None = None, date_to: date | None = None, db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    today = today_ist(); year = current_academic_year(db)
    date_to = min(date_to or today, today)
    date_from = date_from or (date_to - timedelta(days=date_to.weekday()))
    if date_from > date_to: raise HTTPException(422, "The start date is after the end date")
    if (date_to - date_from).days > 366: raise HTTPException(422, "Pick a range of one year or less")
    by_day = expected_slots(db, year)
    given = defaultdict(set); last = {}; total = defaultdict(int)
    for h in db.query(Homework).filter(Homework.academic_year == year, Homework.given_on >= date_from, Homework.given_on <= date_to).all():
        given[h.teacher_id].add((h.given_on, h.class_id, h.subject)); total[h.teacher_id] += 1
    for tid, d in db.query(Homework.teacher_id, Homework.given_on).filter(Homework.academic_year == year).all():
        if tid not in last or d > last[tid]: last[tid] = d
    stats = defaultdict(lambda: {"expected": 0, "given": 0, "missed": []})
    codes = dict(db.query(AcademicClass.id, AcademicClass.code).all())
    d = date_from
    while d <= date_to:
        for (cid, subj), s in by_day.get(d.weekday(), {}).items():
            if not s["teacher_id"]: continue
            st = stats[s["teacher_id"]]; st["expected"] += 1
            if (d, cid, subj) in given[s["teacher_id"]]: st["given"] += 1
            else: st["missed"].append({"day": d, "class_code": codes.get(cid), "subject": subj})
        d += timedelta(days=1)
    ids = set(stats) | set(total)
    names = teacher_names(db, ids)
    rows = [{"teacher_id": tid, "teacher_name": names.get(tid), "expected": stats[tid]["expected"], "given": stats[tid]["given"],
             "missing": stats[tid]["expected"] - stats[tid]["given"], "homework_count": total[tid],
             "given_percent": round(stats[tid]["given"] * 100 / stats[tid]["expected"]) if stats[tid]["expected"] else None,
             "last_given": last.get(tid), "missed": sorted(stats[tid]["missed"], key=lambda m: m["day"], reverse=True)[:30]}
            for tid in ids if names.get(tid)]
    rows.sort(key=lambda r: (r["given_percent"] if r["given_percent"] is not None else 101, r["teacher_name"]))
    return {"date_from": date_from, "date_to": date_to, "rows": rows}
