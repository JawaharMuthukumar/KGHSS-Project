"""HM's results analytics: the whole school or one class for one exam, plus the exam-to-exam trend of the year.

A student "appeared" when they have at least one written (non-absent) mark; they "passed" when they appeared, were
absent in no subject and passed every subject (the same rule as the class term report): 35% of the subject's maximum,
or in 11th–12th split exams the Theory part alone (15/70 Physics/Chemistry/Biology/CS, 25/90 Tamil/English/Maths).
"""
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.school import current_academic_year, get_class
from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models.entities import Account, AcademicClass, Assessment, Mark, Student, SubjectTeacherAssignment, Teacher
from app.services.mark_scheme import ALL_TERMS, mark_passed, subjects_for_class, terms_for_grade
from app.services.permissions import is_class_teacher_of, student_profile, teacher_profile, teacher_subject_pairs
from app.services.publish import published_exams
from app.services.marks_cache import load_marks

router = APIRouter(prefix="/reports", tags=["Reports"])

BANDS = [("90–100", 90), ("75–89", 75), ("60–74", 60), ("35–59", 35), ("Below 35", 0)]


def _pct(part: float, whole: float) -> float | None:
    return round(part * 100 / whole, 1) if whole else None


def _gender(s) -> str:
    g = (s.gender or "").strip().lower()
    return "boys" if g == "male" else "girls" if g == "female" else "other"


def _year_rows(db: Session, classes: list[AcademicClass], year: str) -> dict[str, list[dict]]:
    """Every exam of the year at once: {term: one row per current student of `classes` who has marks in it}.
    Three queries in total, so the exam trend doesn't cost a database round trip per exam."""
    class_ids = [c.id for c in classes]
    term_of = dict(db.query(Assessment.id, Assessment.term).filter(Assessment.class_id.in_(class_ids), Assessment.academic_year == year).all())
    if not term_of: return {}
    marks = defaultdict(lambda: defaultdict(list))  # term -> student_id -> [Mark]
    for m in load_marks(db, term_of.keys()):  # cached: the whole year's marks are many rows
        marks[term_of[m.assessment_id]][m.student_id].append(m)
    code_of = {c.id: c.code for c in classes}
    # Plain columns only (no Account join per student): names are fetched later, just for the students listed.
    students = db.query(Student.id, Student.class_id, Student.gender).filter(Student.class_id.in_(class_ids), Student.status == "active").all()
    return {term: _rows(students, by_student, code_of) for term, by_student in marks.items()}


def _rows(students, marks_by_student: dict, code_of: dict) -> list[dict]:
    rows = []
    for s in students:
        ms = marks_by_student.get(s.id)
        if not ms: continue
        written = [m for m in ms if not m.absent]
        failed = [m.subject for m in written if not mark_passed(m.score, m.maximum_score, False, m.components)]
        absent = [m.subject for m in ms if m.absent]
        total = sum(m.score for m in written); maximum = sum(m.maximum_score for m in ms)
        rows.append({"student_id": s.id, "class_code": code_of[s.class_id], "gender": _gender(s),
                     "appeared": bool(written), "passed": bool(written) and not failed and not absent,
                     "percent": _pct(total, maximum) or 0.0, "failed_subjects": failed, "absent_subjects": absent, "marks": ms})
    return rows


def _summary(rows: list[dict], roll: int) -> dict:
    appeared = [r for r in rows if r["appeared"]]
    passed = [r for r in appeared if r["passed"]]
    out = {"roll": roll, "appeared": len(appeared), "passed": len(passed), "failed": len(appeared) - len(passed),
           "not_appeared": max(roll - len(appeared), 0), "pass_percent": _pct(len(passed), len(appeared)),
           "average_percent": round(sum(r["percent"] for r in appeared) / len(appeared), 1) if appeared else None}
    for g in ("boys", "girls"):
        ga = [r for r in appeared if r["gender"] == g]
        out[g] = {"appeared": len(ga), "passed": sum(1 for r in ga if r["passed"]), "pass_percent": _pct(sum(1 for r in ga if r["passed"]), len(ga)),
                  "average_percent": round(sum(r["percent"] for r in ga) / len(ga), 1) if ga else None}
    return out


def _bands(rows: list[dict]) -> list[dict]:
    counts = {label: 0 for label, _ in BANDS}
    for r in rows:
        if r["appeared"]: counts[next(label for label, floor in BANDS if r["percent"] >= floor)] += 1
    return [{"band": label, "count": n} for label, n in counts.items()]


def _subjects(rows: list[dict]) -> list[dict]:
    scores = defaultdict(list)  # subject -> [(score, max, passed)]
    for r in rows:
        for m in r["marks"]:
            if not m.absent: scores[m.subject].append((m.score, m.maximum_score, mark_passed(m.score, m.maximum_score, False, m.components)))
    order = ["Tamil", "English", "Maths", "Science", "Social Science", "Physics", "Chemistry", "Biology", "Computer Science"]
    out = []
    for subject, vals in scores.items():
        out.append({"subject": subject, "written": len(vals),
                    "average_percent": round(sum(s * 100 / mx for s, mx, _ in vals) / len(vals), 1),
                    "pass_percent": _pct(sum(1 for _, _, ok in vals if ok), len(vals))})
    return sorted(out, key=lambda x: (order.index(x["subject"]) if x["subject"] in order else len(order), x["subject"]))


def _failed_only(row: dict, subject: str) -> bool:
    """Failed this subject and passed every other one. With no other subject's mark entered yet we can't tell, so no."""
    return row["failed_subjects"] == [subject] and not row["absent_subjects"] and len(row["marks"]) > 1


def _subject_teacher_lines(db: Session, classes: list[AcademicClass], rows: list[dict], year: str) -> list[dict]:
    """Per class + subject: its subject teacher and how that subject went (written, failed, absent, pass %, average %)."""
    code_of = {c.id: c.code for c in classes}
    assigned = {(code_of[a.class_id], a.subject): a.teacher_id for a in db.query(SubjectTeacherAssignment)
                .filter(SubjectTeacherAssignment.class_id.in_(code_of.keys()), SubjectTeacherAssignment.academic_year == year).all()}
    ids = {t for t in assigned.values() if t}
    names = dict(db.query(Teacher.id, Account.full_name).join(Account, Account.id == Teacher.account_id).filter(Teacher.id.in_(ids)).all()) if ids else {}
    stats = defaultdict(lambda: {"written": 0, "failed": 0, "absent": 0, "only": 0, "sum": 0.0})
    for r in rows:
        for m in r["marks"]:
            s = stats[(r["class_code"], m.subject)]
            if m.absent: s["absent"] += 1; continue
            pct = m.score * 100 / m.maximum_score if m.maximum_score else 0
            s["written"] += 1; s["sum"] += pct
            if not mark_passed(m.score, m.maximum_score, False, m.components):
                s["failed"] += 1; s["only"] += _failed_only(r, m.subject)
    lines = []
    for (code, subject), s in stats.items():
        tid = assigned.get((code, subject))
        lines.append({"class_code": code, "subject": subject, "teacher_id": tid, "teacher_name": names.get(tid),
                      "written": s["written"], "failed": s["failed"], "only_this": s["only"], "absent": s["absent"],
                      "pass_percent": _pct(s["written"] - s["failed"], s["written"]),
                      "average_percent": round(s["sum"] / s["written"], 1) if s["written"] else None, "_sum": s["sum"]})
    return lines


def _by_teacher(lines: list[dict]) -> list[dict]:
    """School view: one row per subject teacher across every class they teach (unassigned subjects grouped per subject)."""
    groups = defaultdict(list)
    for l in lines: groups[l["teacher_id"] or f"none:{l['subject']}"].append(l)
    out = []
    for key, ls in groups.items():
        written = sum(l["written"] for l in ls); failed = sum(l["failed"] for l in ls)
        out.append({"teacher_id": ls[0]["teacher_id"], "teacher_name": ls[0]["teacher_name"],
                    "subjects": sorted({l["subject"] for l in ls}), "written": written, "failed": failed, "only_this": sum(l["only_this"] for l in ls), "absent": sum(l["absent"] for l in ls),
                    "pass_percent": _pct(written - failed, written), "average_percent": round(sum(l["_sum"] for l in ls) / written, 1) if written else None,
                    "classes": sorted(({k: v for k, v in l.items() if k != "_sum"} for l in ls), key=lambda l: l["class_code"])})
    return sorted(out, key=lambda t: (-t["failed"], t["pass_percent"] if t["pass_percent"] is not None else 101))


def _class_line(code: str, rows: list[dict], roll: int, cls: AcademicClass) -> dict:
    s = _summary(rows, roll)
    return {"class_code": code, "grade": cls.grade, "medium": cls.medium, "roll": roll, "appeared": s["appeared"], "passed": s["passed"],
            "pass_percent": s["pass_percent"], "average_percent": s["average_percent"]}


@router.get("/analytics", summary="Results analytics for one exam: school-wide or one class, with the year's exam trend")
def results_analytics(term: str = Query(...), class_code: str | None = None, db: Session = Depends(get_db),
                      account: Account = Depends(require_roles("admin", "teacher"))):
    """HM: the whole school or any class. Class teacher: only a class they are class teacher of.
    A class view also compares it with the other sections of its standard and adds improvement since the previous
    exam, the subjects students are failing (with names) and the full list of students who did not pass."""
    if account.role == "teacher":
        if not class_code: raise HTTPException(403, "Choose your class")
        if not is_class_teacher_of(db, teacher_profile(db, account), get_class(db, class_code)):
            raise HTTPException(403, "Only the class teacher can see this class's analytics")
    year = current_academic_year(db)
    if class_code:
        cls = get_class(db, class_code); year = cls.academic_year
        classes = [cls]
        # Load the other sections of the same standard too, for the section comparison
        loaded = (db.query(AcademicClass).filter_by(is_active=True, academic_year=year, grade=cls.grade)
                  .order_by(AcademicClass.code).all()) or [cls]
        exam_order = terms_for_grade(cls.grade)
    else:
        classes = loaded = db.query(AcademicClass).filter_by(is_active=True, academic_year=year).order_by(AcademicClass.grade, AcademicClass.code).all()
        exam_order = ALL_TERMS
    if not classes: raise HTTPException(404, "No classes found")
    counts = dict(db.query(Student.class_id, func.count(Student.id))
                  .filter(Student.class_id.in_([c.id for c in loaded]), Student.status == "active").group_by(Student.class_id).all())
    rolls = {c.code: counts.get(c.id, 0) for c in loaded}
    scope = {c.code for c in classes}
    roll = sum(rolls[c] for c in scope)
    all_rows = _year_rows(db, loaded, year)
    year_rows = {t: [r for r in rs if r["class_code"] in scope] for t, rs in all_rows.items()}
    rows = year_rows.get(term, [])

    by_class = defaultdict(list)
    for r in all_rows.get(term, []): by_class[r["class_code"]].append(r)
    class_lines = [_class_line(c.code, by_class.get(c.code, []), rolls[c.code], c) for c in loaded]

    # Sections of the same standard side by side (6A vs 6B, 11A vs 11A1 …), only where a standard has 2+ classes with marks
    by_grade = defaultdict(list)
    for line in class_lines:
        if line["appeared"]: by_grade[line["grade"]].append(line)
    sections = [{"grade": g, "classes": lines} for g, lines in sorted(by_grade.items()) if len(lines) > 1]

    # Exam-to-exam flow for the year (only exams that have marks)
    trend = []
    for t in exam_order:
        t_rows = year_rows.get(t, [])
        if any(r["appeared"] for r in t_rows):
            s = _summary(t_rows, roll)
            trend.append({"term": t, "appeared": s["appeared"], "pass_percent": s["pass_percent"], "average_percent": s["average_percent"]})

    top_rows = sorted((r for r in rows if r["appeared"]), key=lambda r: r["percent"], reverse=True)[:5]
    # School view: the top 2 of every class (class order), instead of one school-wide top 5
    toppers = [] if class_code else [
        (c.code, sorted((r for r in by_class.get(c.code, []) if r["appeared"]), key=lambda r: r["percent"], reverse=True)[:2]) for c in classes]
    # The last ranks, mirroring the toppers: most subjects not passed (failed + absent) first; same count → lower % first.
    # Class view: its bottom 5; school view: the bottom 2 of every class.
    weakest = lambda rs, n: sorted((r for r in rs if r["appeared"]),
                                  key=lambda r: (-(len(r["failed_subjects"]) + len(r["absent_subjects"])), r["percent"]))[:n]
    bottom_rows = weakest(rows, 5) if class_code else []
    bottoms = [] if class_code else [(c.code, weakest(by_class.get(c.code, []), 2)) for c in classes]
    needs_help = sorted((r for r in rows if r["appeared"] and not r["passed"]), key=lambda r: (-(len(r["failed_subjects"]) + len(r["absent_subjects"])), r["percent"]))
    needs_help = needs_help[:100 if class_code else 20] if needs_help else []
    attention_total = sum(1 for r in rows if r["appeared"] and not r["passed"])

    # Class view extras: change since the previous exam with marks, and who is failing which subject
    previous_term, improved, dropped, struggle = None, [], [], []
    if class_code:
        earlier = [t for t in exam_order[:exam_order.index(term)] if any(r["appeared"] for r in year_rows.get(t, []))] if term in exam_order else []
        if earlier:
            previous_term = earlier[-1]
            before = {r["student_id"]: r["percent"] for r in year_rows[previous_term] if r["appeared"]}
            changes = [(r, round(r["percent"] - before[r["student_id"]], 1)) for r in rows if r["appeared"] and r["student_id"] in before]
            improved = sorted((c for c in changes if c[1] > 0), key=lambda c: -c[1])[:5]
            dropped = sorted((c for c in changes if c[1] < 0), key=lambda c: c[1])[:5]
        failing = defaultdict(lambda: {"failed": [], "absent": []})
        for r in rows:
            for subj in r["failed_subjects"]: failing[subj]["failed"].append(r)
            for subj in r["absent_subjects"]: failing[subj]["absent"].append(r)
        struggle = sorted(failing.items(), key=lambda kv: -(len(kv[1]["failed"]) + len(kv[1]["absent"])))

    listed = top_rows + [r for _, rs in toppers for r in rs] + bottom_rows + [r for _, rs in bottoms for r in rs] + needs_help + [c[0] for c in improved + dropped] + [r for _, v in struggle for r in v["failed"] + v["absent"]]
    ids = {r["student_id"] for r in listed}
    names = dict(db.query(Student.id, Account.full_name).join(Account, Account.id == Student.account_id)
                 .filter(Student.id.in_(ids)).all()) if ids else {}
    who = lambda r: {"student_id": r["student_id"], "name": names.get(r["student_id"]), "class_code": r["class_code"], "percent": r["percent"]}
    low = lambda r: {**who(r), "failed": len(r["failed_subjects"]), "absent": len(r["absent_subjects"])}
    written = {s["subject"]: s["written"] for s in _subjects(rows)}
    teacher_lines = _subject_teacher_lines(db, classes, rows, year)

    return {"term": term, "academic_year": year, "scope": class_code or "school",
            "summary": _summary(rows, roll), "bands": _bands(rows), "subjects": _subjects(rows),
            "classes": class_lines if not class_code else [],
            "sections": sections if not class_code else [s for s in sections if s["grade"] == classes[0].grade],
            "trend": trend, "top_students": [who(r) for r in top_rows],
            "class_toppers": [{"class_code": code, "students": [who(r) for r in rs]} for code, rs in toppers if rs],
            "bottom_students": [low(r) for r in bottom_rows],
            "class_bottoms": [{"class_code": code, "students": [low(r) for r in rs]} for code, rs in bottoms if rs],
            "attention": [{**who(r), "failed_subjects": r["failed_subjects"], "absent_subjects": r["absent_subjects"]} for r in needs_help],
            "attention_total": attention_total,
            # School view: subject teachers ranked by students failed; class view: each subject with its teacher
            "teachers": _by_teacher(teacher_lines) if not class_code else [],
            "subject_teachers": sorted(({k: v for k, v in l.items() if k != "_sum"} for l in teacher_lines), key=lambda l: (-l["failed"], l["subject"])) if class_code else [],
            "previous_term": previous_term,
            "improved": [{**who(r), "change": ch} for r, ch in improved],
            "dropped": [{**who(r), "change": ch} for r, ch in dropped],
            "subject_struggle": [{"subject": subj, "written": written.get(subj, 0), "failed": len(v["failed"]), "absent": len(v["absent"]),
                                  "students": [{**who(r), "status": "failed"} for r in v["failed"]] + [{**who(r), "status": "absent"} for r in v["absent"]]}
                                 for subj, v in struggle]}


@router.get("/subject-failures", summary="HM: who failed one subject in a class, and how they did in their other subjects")
def subject_failures(term: str = Query(...), class_code: str = Query(...), subject: str = Query(...), db: Session = Depends(get_db),
                     _: Account = Depends(require_roles("admin"))):
    """The students behind a teacher's "Failed" figure. `not_passed` counts every subject failed or absent, this one
    included: 1 = passed everything else, so this subject alone needs attention; 3+ = struggling all round.
    Each student also has their mark in this subject in the last earlier exam that has it."""
    cls = get_class(db, class_code)
    year_rows = _year_rows(db, [cls], cls.academic_year)
    order = terms_for_grade(cls.grade)
    before = {}  # student -> their latest earlier mark in this subject
    for t in order[:order.index(term)] if term in order else []:
        for r in year_rows.get(t, []):
            for m in r["marks"]:
                if m.subject == subject and not m.absent:
                    before[r["student_id"]] = {"term": t, "score": m.score, "max": m.maximum_score, "percent": _pct(m.score, m.maximum_score)}
    failed = [r for r in year_rows.get(term, []) if subject in r["failed_subjects"]]
    names = dict(db.query(Student.id, Account.full_name).join(Account, Account.id == Student.account_id)
                 .filter(Student.id.in_([r["student_id"] for r in failed])).all()) if failed else {}
    subject_order = {s: i for i, s in enumerate(subjects_for_class(cls))}
    students = []
    for r in failed:
        mine = next(m for m in r["marks"] if m.subject == subject)
        others = sorted((m for m in r["marks"] if m.subject != subject), key=lambda m: subject_order.get(m.subject, len(subject_order)))
        written = [m for m in others if not m.absent]
        students.append({"student_id": r["student_id"], "name": names.get(r["student_id"]), "score": mine.score, "max": mine.maximum_score,
                         "percent": _pct(mine.score, mine.maximum_score), "previous": before.get(r["student_id"]),
                         "not_passed": len(r["failed_subjects"]) + len(r["absent_subjects"]), "only_this": _failed_only(r, subject),
                         "others_average": _pct(sum(m.score for m in written), sum(m.maximum_score for m in written)),
                         "others": [{"subject": m.subject, "score": m.score, "max": m.maximum_score, "absent": m.absent,
                                     "passed": mark_passed(m.score, m.maximum_score, m.absent, m.components)} for m in others]})
    # Best in their other subjects first: the widest gap is the clearest question to ask the subject teacher
    students.sort(key=lambda s: (-(s["others_average"] if s["others_average"] is not None else -1), s["name"] or ""))
    return {"term": term, "class_code": cls.code, "subject": subject, "students": students}


@router.get("/analytics/latest", summary="The latest exam with marks this year and its school-wide pass % (HM dashboard card)")
def latest_exam_summary(db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    year = current_academic_year(db)
    latest = (db.query(Assessment.term).join(Mark, Mark.assessment_id == Assessment.id)
              .filter(Assessment.academic_year == year).order_by(Assessment.created_at.desc()).first())
    if not latest: return {"term": None, "pass_percent": None}
    classes = db.query(AcademicClass).filter_by(is_active=True, academic_year=year).all()
    rows = _year_rows(db, classes, year).get(latest.term, [])
    s = _summary(rows, 0)
    return {"term": latest.term, "pass_percent": s["pass_percent"], "appeared": s["appeared"]}


# ---------------- Student: my progress across the year's exams ----------------

MID_TERM_EXAMS = {"1st Mid Term", "2nd Mid Term", "3rd Mid Term"}


def _target(pct: float) -> int:
    """Next exam's target: the pass mark if below it, else a reachable step up (rounded up to a multiple of 5)."""
    if pct < 35: return 35
    step = 10 if pct < 60 else 5 if pct < 90 else 0
    return min(100, int(-(-(pct + step) // 5) * 5)) if step else min(100, int(round(pct)))


def _subject_tip(subject: str, pct: float, change: float | None) -> str:
    if pct < 35:
        tip = (f"Below the pass mark. Revise {subject} basics every day, practise previous question papers, "
               f"and ask your {subject} teacher to go over the lessons you find hard.")
    elif pct < 50:
        tip = (f"Passed, but only just. Give {subject} 30 minutes a day: re-read the lessons, learn the key answers "
               "and write one practice test every week.")
    elif pct < 75:
        tip = "A good base. Look at the questions where you lost marks and practise those; aim for full marks in the short answers."
    elif pct < 90:
        tip = "Very good. Keep revising regularly and write neat, step-by-step answers to reach 90+."
    else:
        tip = "Excellent! Keep the same routine. Explaining a lesson to a classmate will make it stick even better."
    if change is not None and change >= 5: tip = f"Up {change:g}% since the last exam, so your effort is working. " + tip
    elif change is not None and change <= -5: tip = f"Down {abs(change):g}% since the last exam. Find which lessons changed and revise them first. " + tip
    return tip


def _topper_gap(by_student: dict, me: int, term: str) -> dict | None:
    """The student's marks beside the class's best in one exam, for motivation — the toppers' marks only, never names.
    Total: the class first mark; per subject: that subject's top mark, the gap, and where closing it helps most."""
    mine = {m.subject: m for m in by_student.get(me, [])}
    if not mine: return None
    total = lambda ms: sum(m.score for m in ms if not m.absent)
    my_total = total(mine.values())
    max_total = sum(m.maximum_score for m in mine.values())
    top_total = max(total(ms) for ms in by_student.values())
    subjects = []
    for subj, m in mine.items():
        written = [x.score for ms in by_student.values() for x in ms if x.subject == subj and not x.absent]
        if not written: continue
        top = max(written); score = None if m.absent else m.score
        subjects.append({"subject": subj, "score": score, "top": top, "max": m.maximum_score,
                         "gap": round(top - (score or 0), 1), "is_top": score is not None and score >= top})
    subjects.sort(key=lambda s: -s["gap"])
    gap = round(top_total - my_total, 1)
    focus = [s for s in subjects if s["gap"] > 0][:2]
    fmt = lambda v: f"{v:g}"
    if gap <= 0:
        msg = f"You have the class first mark in {term}! Keep revising every subject to stay on top."
        if focus:
            msg += " To stay first, catch up in " + " and ".join(f"{s['subject']} ({fmt(s['gap'])} marks behind its top mark)" for s in focus) + "."
    else:
        msg = f"The class first mark in {term} is {fmt(top_total)}/{fmt(max_total)}; you have {fmt(my_total)}. You need {fmt(gap)} more marks to reach it."
        if focus:
            parts = " and ".join(f"{s['subject']} ({fmt(s['gap'])} marks behind the top)" for s in focus)
            msg += f" Your biggest gaps are {parts} — give these the most time this week."
            half = sum(s["gap"] for s in focus) / 2
            if half >= 1: msg += f" Closing even half of these gaps adds about {fmt(round(half))} marks to your total."
    tops = [s["subject"] for s in subjects if s["is_top"]]
    if tops and gap > 0: msg += f" You already have the top mark in {', '.join(tops)}. Well done!"
    return {"term": term, "my_total": my_total, "top_total": top_total, "max_total": max_total, "gap": gap,
            "is_first": gap <= 0, "subjects": subjects, "focus": [s["subject"] for s in focus], "message": msg}


@router.get("/my-progress", summary="A student's own results across the year's exams, with per-subject improvement, tips and targets")
def my_progress(db: Session = Depends(get_db), account: Account = Depends(require_roles("student"))):
    return student_progress(db, student_profile(db, account), published_only=True)


def student_progress(db: Session, student: Student, published_only: bool = False) -> dict:
    """One student's exams this year (with class average and class rank), per-subject change, tips and targets.
    `published_only` (the student's own view): only exams the class teacher has published."""
    cls = student.school_class; year = cls.academic_year
    order = terms_for_grade(cls.grade)
    exam_q = db.query(Assessment.id, Assessment.term).filter(Assessment.class_id == cls.id, Assessment.academic_year == year)
    if published_only: exam_q = exam_q.filter(Assessment.id.in_([a.id for a in published_exams(db, cls, student.id)] or [-1]))
    term_of = dict(exam_q.all())
    marks = load_marks(db, term_of.keys())

    # Class averages (per exam overall, and per exam + subject), from every classmate's written marks
    per_student = defaultdict(lambda: defaultdict(list))  # term -> student -> [Mark]
    subj_pcts = defaultdict(list)  # (term, subject) -> [percent]
    for m in marks:
        t = term_of[m.assessment_id]; per_student[t][m.student_id].append(m)
        if not m.absent and m.maximum_score: subj_pcts[(t, m.subject)].append(m.score * 100 / m.maximum_score)
    class_avg = {}
    for t, by in per_student.items():
        pcts = [sum(x.score for x in ms if not x.absent) * 100 / sum(x.maximum_score for x in ms) for ms in by.values()
                if any(not x.absent for x in ms) and sum(x.maximum_score for x in ms)]
        class_avg[t] = round(sum(pcts) / len(pcts), 1) if pcts else None
    # Each classmate's overall % per exam, for the student's rank (ties share a rank)
    totals = {t: {sid: sum(x.score for x in ms if not x.absent) * 100 / sum(x.maximum_score for x in ms)
                  for sid, ms in by.items() if any(not x.absent for x in ms) and sum(x.maximum_score for x in ms)}
              for t, by in per_student.items()}
    avg = lambda vals: round(sum(vals) / len(vals), 1) if vals else None

    exams = []
    for t in order:
        mine = per_student.get(t, {}).get(student.id)
        if not mine: continue
        written = [m for m in mine if not m.absent]
        maximum = sum(m.maximum_score for m in mine)
        subjects = {m.subject: {"subject": m.subject, "score": m.score, "max": m.maximum_score, "absent": m.absent,
                                "percent": None if m.absent else round(m.score * 100 / m.maximum_score, 1),
                                "passed": mark_passed(m.score, m.maximum_score, m.absent, m.components),
                                "class_average": avg(subj_pcts[(t, m.subject)])} for m in mine}
        exams.append({"term": t, "group": "mid" if t in MID_TERM_EXAMS else "main",
                      "percent": round(sum(m.score for m in written) * 100 / maximum, 1) if maximum and written else None,
                      "passed": bool(written) and all(mark_passed(m.score, m.maximum_score, m.absent, m.components) for m in mine),
                      "class_average": class_avg.get(t), "subjects": subjects,
                      "rank": (1 + sum(1 for v in totals[t].values() if v > totals[t][student.id])) if student.id in totals.get(t, {}) else None,
                      "ranked_of": len(totals.get(t, {}))})

    # Per subject: latest written mark vs the exam before it, with a tip and the next target
    subjects = []
    for subj in subjects_for_class(cls):
        seen = [(e["term"], e["subjects"][subj]["percent"]) for e in exams if subj in e["subjects"] and e["subjects"][subj]["percent"] is not None]
        if not seen: continue
        latest_term, latest = seen[-1]
        latest_passed = next(e["subjects"][subj]["passed"] for e in exams if e["term"] == latest_term)
        prev_term, prev = seen[-2] if len(seen) > 1 else (None, None)
        change = round(latest - prev, 1) if prev is not None else None
        subjects.append({"subject": subj, "latest_term": latest_term, "latest": latest, "previous_term": prev_term, "previous": prev,
                         "passed": latest_passed, "change": change, "target": _target(latest), "tip": _subject_tip(subj, latest, change),
                         "history": [{"term": t, "percent": p} for t, p in seen]})

    overall = None
    scored = [e for e in exams if e["percent"] is not None]
    if scored:
        last = scored[-1]; before = scored[-2] if len(scored) > 1 else None
        change = round(last["percent"] - before["percent"], 1) if before else None
        ranked = sorted(subjects, key=lambda s: s["latest"])
        weakest, strongest = (ranked[0], ranked[-1]) if ranked else (None, None)
        if change is None:
            msg = f"You scored {last['percent']}% in {last['term']}. After your next exam this page will show how much you improved."
        elif change >= 3:
            msg = f"Well done! You improved by {change:g}% from {before['term']} to {last['term']}. Keep up the same effort."
        elif change <= -3:
            msg = f"Your score dropped by {abs(change):g}% from {before['term']} to {last['term']}. Plan a little study every day and you can bring it back up."
        else:
            msg = f"Your score stayed about the same ({before['percent']}% → {last['percent']}%). A focused push on your weakest subject will lift your total."
        if weakest and weakest["latest"] < 35:
            msg += f" Most important now: {weakest['subject']} ({weakest['latest']}%). Clear the pass mark first."
        overall = {"latest_term": last["term"], "latest": last["percent"], "previous_term": before["term"] if before else None,
                   "previous": before["percent"] if before else None, "change": change, "passed": last["passed"],
                   "class_average": last["class_average"], "message": msg, "target": _target(last["percent"]),
                   "rank": last.get("rank"), "ranked_of": last.get("ranked_of"),
                   "strongest": {"subject": strongest["subject"], "percent": strongest["latest"]} if strongest else None,
                   "weakest": {"subject": weakest["subject"], "percent": weakest["latest"]} if weakest else None,
                   "topper": _topper_gap(per_student.get(last["term"], {}), student.id, last["term"])}

    return {"name": student.account.full_name, "class_code": cls.code, "academic_year": year, "exams": exams, "subjects": subjects, "overall": overall}


def student_attendance(db: Session, student: Student) -> dict:
    """Month by month this academic year: working days, present, absent (blank month = not entered yet), and the year's totals."""
    from app.api.school import year_months
    from app.models.entities import AttendanceMonth, AttendanceRecord
    cls = student.school_class
    first, last = year_months(cls.academic_year)
    months = (db.query(AttendanceMonth).filter(AttendanceMonth.class_id == cls.id, AttendanceMonth.month >= first, AttendanceMonth.month <= last)
              .order_by(AttendanceMonth.month).all())
    present = dict(db.query(AttendanceRecord.attendance_month_id, AttendanceRecord.present_days)
                   .filter(AttendanceRecord.student_id == student.id, AttendanceRecord.attendance_month_id.in_([m.id for m in months])).all()) if months else {}
    rows = [{"month": m.month, "working": m.total_days, "present": present.get(m.id),
             "absent": max(0, m.total_days - present[m.id]) if present.get(m.id) is not None else None} for m in months]
    done = [r for r in rows if r["present"] is not None]
    worked = sum(r["working"] for r in done); came = sum(r["present"] for r in done)
    return {"months": rows, "working": worked, "present": came, "absent": max(0, worked - came), "percent": round(came * 100 / worked, 1) if worked else None}


@router.get("/my-attendance", summary="A student's own attendance by month (parents see it from the student login)")
def my_attendance(db: Session = Depends(get_db), account: Account = Depends(require_roles("student"))):
    return student_attendance(db, student_profile(db, account))


@router.get("/student/{student_id}", summary="HM / class teacher: one student's full report — progress, rank, attendance by month")
def student_overview(student_id: int, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    from app.services.permissions import can_access_class
    student = db.get(Student, student_id)
    if not student: raise HTTPException(404, "Student not found")
    if not can_access_class(db, account, student.school_class, allow_subject=False): raise HTTPException(403, "Only the HM or the class teacher can see this report")
    return {**student_progress(db, student), "student_id": student.id, "attendance": student_attendance(db, student)}


# ---------------- HM: one teacher's subject results + timetable, and the school's allocation table ----------------

def _timetable(db: Session, teacher_ids: list[int]) -> dict[int, list[dict]]:
    """Each teacher's weekly periods this year: [{weekday, period, class_code, subject}]."""
    from app.models.entities import TimetableEntry
    rows = (db.query(TimetableEntry.teacher_id, TimetableEntry.weekday, TimetableEntry.period, AcademicClass.code, TimetableEntry.subject)
            .join(AcademicClass, AcademicClass.id == TimetableEntry.class_id)
            .filter(TimetableEntry.teacher_id.in_(teacher_ids), TimetableEntry.academic_year == AcademicClass.academic_year,
                    AcademicClass.is_active.is_(True))
            .order_by(TimetableEntry.weekday, TimetableEntry.period, AcademicClass.code).all()) if teacher_ids else []
    out = defaultdict(list)
    for tid, wd, period, code, subj in rows:
        out[tid].append({"weekday": wd, "period": period, "class_code": code, "subject": subj})
    # A combined class ("12A + 12B" in one period) counts as one period
    from app.services.timetable import merge_combined
    return defaultdict(list, {tid: merge_combined(es) for tid, es in out.items()})


@router.get("/teacher/{teacher_id}", summary="HM: one teacher's classes, subject results per exam (with failing students) and timetable")
def teacher_overview(teacher_id: int, term: str | None = None, db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    teacher = db.get(Teacher, teacher_id)
    if not teacher: raise HTTPException(404, "Teacher not found")
    return build_teacher_overview(db, teacher, term)


@router.get("/my-subject-results", summary="Teacher: their own subjects' results in every class they teach (My Subject Results)")
def my_subject_results(term: str | None = None, db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    return build_teacher_overview(db, teacher_profile(db, account), term)


def build_teacher_overview(db: Session, teacher: Teacher, term: str | None) -> dict:
    """One teacher's subject results per class (picked exam, or each class's latest), pass % and average mark % exam to
    exam, the students who failed, and their timetable. The HM's teacher page and the teacher's own page."""
    from app.models.entities import ClassTeacherAssignment
    year = current_academic_year(db)
    slots = (db.query(AcademicClass, SubjectTeacherAssignment.subject)
             .join(SubjectTeacherAssignment, SubjectTeacherAssignment.class_id == AcademicClass.id)
             .filter(SubjectTeacherAssignment.teacher_id == teacher.id, SubjectTeacherAssignment.academic_year == year,
                     AcademicClass.is_active.is_(True))
             .order_by(AcademicClass.grade, AcademicClass.code).all())
    classes = list({c.id: c for c, _ in slots}.values())
    year_rows = _year_rows(db, classes, year) if classes else {}
    order = ALL_TERMS
    wanted = {(c.code, subj) for c, subj in slots}

    def slot_stats(rows: list[dict]) -> dict:
        stats = {k: {"written": 0, "passed": 0, "absent": 0, "sum": 0.0, "failing": []} for k in wanted}
        for r in rows:
            for m in r["marks"]:
                s = stats.get((r["class_code"], m.subject))
                if s is None: continue
                if m.absent: s["absent"] += 1; s["failing"].append((r, m)); continue
                pct = m.score * 100 / m.maximum_score if m.maximum_score else 0
                s["written"] += 1; s["sum"] += pct
                if mark_passed(m.score, m.maximum_score, False, m.components): s["passed"] += 1
                else: s["failing"].append((r, m))
        return stats

    terms = [t for t in order if any((r["class_code"], m.subject) in wanted for r in year_rows.get(t, []) for m in r["marks"])]
    term = term if term in terms else None  # None = each class's own latest exam (6th–9th and 10th–12th exams differ)
    trend = {t: slot_stats(year_rows.get(t, [])) for t in terms}

    def chosen(key):
        """(exam, stats) shown for one class + subject: the picked exam, or that class's latest exam with marks."""
        if term: return term, trend[term][key]
        for t in reversed(terms):
            if trend[t][key]["written"] or trend[t][key]["absent"]: return t, trend[t][key]
        return None, None
    current = {(c.code, subj): chosen((c.code, subj)) for c, subj in slots}

    failing_ids = {r["student_id"] for _, s in current.values() if s for r, _ in s["failing"]}
    names = dict(db.query(Student.id, Account.full_name).join(Account, Account.id == Student.account_id)
                 .filter(Student.id.in_(failing_ids)).all()) if failing_ids else {}
    out_slots = []
    for c, subj in slots:
        exam, s = current[(c.code, subj)]
        line = {"class_code": c.code, "grade": c.grade, "medium": c.medium, "subject": subj, "exam": exam}
        if s and (s["written"] or s["absent"]):
            line.update({"written": s["written"], "passed": s["passed"], "failed": s["written"] - s["passed"], "absent": s["absent"],
                         "pass_percent": _pct(s["passed"], s["written"]),
                         "average_percent": round(s["sum"] / s["written"], 1) if s["written"] else None,
                         "failing": sorted(({"name": names.get(r["student_id"]), "score": None if m.absent else m.score,
                                             "max": m.maximum_score, "absent": m.absent} for r, m in s["failing"]),
                                           key=lambda x: (x["score"] is not None, x["score"] or 0))})
        line["trend"] = [{"term": t, "pass_percent": _pct(s["passed"], s["written"]), "average_percent": round(s["sum"] / s["written"], 1)}
                         for t in terms for s in [trend[t][(c.code, subj)]] if s["written"]]
        out_slots.append(line)
    tt = _timetable(db, [teacher.id]).get(teacher.id, [])
    class_teacher_of = [code for (code,) in db.query(AcademicClass.code)
                        .join(ClassTeacherAssignment, ClassTeacherAssignment.class_id == AcademicClass.id)
                        .filter(ClassTeacherAssignment.teacher_id == teacher.id,
                                ClassTeacherAssignment.academic_year == AcademicClass.academic_year).all()]
    return {"teacher": {"id": teacher.id, "full_name": teacher.account.full_name, "employee_id": teacher.employee_id,
                        "username": teacher.account.username, "subject": teacher.subject, "phone": teacher.phone,
                        "is_active": teacher.account.is_active, "class_teacher_of": class_teacher_of},
            "academic_year": year, "terms": terms, "term": term, "slots": out_slots, "timetable": tt, "periods_per_week": len(tt)}


@router.get("/teacher-allocation", summary="HM: every teacher's classes, subjects and periods per week (printable), with timetables")
def teacher_allocation(db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    year = current_academic_year(db)
    teachers = (db.query(Teacher).join(Account, Account.id == Teacher.account_id).filter(Account.is_active.is_(True))
                .order_by(Account.full_name).all())
    assign = defaultdict(list)
    # Main subjects and subjects shared with another teacher both count as the teacher's classes
    for t in teachers:
        assign[t.id] = [(c.code, s) for c, s, _ in teacher_subject_pairs(db, t.id, year)]
    tts = _timetable(db, [t.id for t in teachers])
    rows = []
    for t in teachers:
        subjects = list(dict.fromkeys(s for _, s in assign[t.id])) or ([t.subject] if t.subject else [])
        rows.append({"teacher_id": t.id, "name": t.account.full_name, "employee_id": t.employee_id, "subjects": subjects,
                     "classes_by_subject": {s: [c for c, sj in assign[t.id] if sj == s] for s in subjects},
                     "periods_per_week": len(tts.get(t.id, [])), "timetable": tts.get(t.id, [])})
    return {"academic_year": year, "teachers": rows}
