"""CEO forms: the result-analysis reports the school submits to the Chief Educational Office after every exam —
Form-I for SSLC (10th, all sections together) and Form-II for HSC second year (12th, all sections together).

Every number is calculated from the marks teachers entered for that exam (same pass rule as the rest of the portal).
The HM may still correct any cell (e.g. a mark a teacher typed wrongly) — corrections are saved separately per exam,
so the calculated value is never lost and "reset" brings it back. Last year's public-exam figures are not in the
portal, so the HM types them once a year (per grade). The PDF repeats the school's paper form (A4 landscape).
"""
from collections import defaultdict
from datetime import datetime
from io import BytesIO

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.api.school import class_students, current_academic_year
from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models.entities import Account, AcademicClass, Assessment, CeoForm, Mark, Student, SubjectTeacherAssignment, Teacher
from app.services.mark_scheme import PUBLIC_EXAMS, mark_passed, subject_components, subjects_for_class, terms_for_grade

router = APIRouter(prefix="/ceo-forms", tags=["CEO forms"])

SCHOOL = "GHSS KANGAYAMPALAYAM"
UDISE = "33122100402"
DISTRICT = {10: "COIMBATORE  DIST.", 12: "COIMBATORE  DISTRICT"}
SUBJECTS_10 = ["Tamil", "English", "Maths", "Science", "Social Science"]
# Form-II "subject wise failed" columns; subjects the school doesn't teach stay 0. Anything else → "All other Sub."
COLS_12 = ["Tamil", "English", "Maths", "Physics", "Chemistry", "Biology", "Botany", "Zoology", "Computer Science", "Computer Applications",
           "Employability Skills", "History", "Economics", "Commerce", "Accountancy", "All other"]
SUBJECT_ORDER = ["Tamil", "English", "Maths", "Science", "Social Science", "Physics", "Chemistry", "Biology", "Computer Science"]
FORM_SUBJECT = {"Maths": "MATHEMATICS"}  # how a subject is written on the form


def years(label: str) -> tuple[int, int]:
    a, b = label.split("-")
    return int(a), int(b)


def fmt(v) -> str:
    """Numbers as the form writes them: 97.8, 100 (no trailing .0)."""
    if v is None or v == "": return ""
    if isinstance(v, float):
        v = round(v, 1)
        return str(int(v)) if v == int(v) else str(v)
    return str(v)


def pct(part: int, whole: int):
    return round(part * 100 / whole, 1) if whole else None


def _record(db: Session, year: str, grade: int, term: str) -> CeoForm | None:
    return db.query(CeoForm).filter_by(academic_year=year, grade=grade, term=term).first()


def calculate(db: Session, grade: int, term: str, year: str) -> dict:
    """The form's numbers for one exam, as flat keys (see the frontend / PDF for where each one goes)."""
    # Class rows are reused every year, so an earlier year (last year's public exam) is read from its marks
    classes = [c for c in db.query(AcademicClass).filter(AcademicClass.grade == grade, AcademicClass.is_active.is_(True)).order_by(AcademicClass.code)]
    v: dict = {}
    roll = defaultdict(int); appeared = defaultdict(int); passed = defaultdict(int)
    medium_failed = defaultdict(int); n_failed = defaultdict(int); subject_failed = defaultdict(int)
    centum = 0; totals = []; first_by_stream = defaultdict(int)
    per_slot = defaultdict(list)  # (class_id, subject) -> [(student_id, mark or None if absent, passed)]
    failed_subjects_of = {}  # student_id -> set of failed subjects
    n_subjects = 0
    for cls in classes:
        subjects = subjects_for_class(cls); n_subjects = max(n_subjects, len(subjects))
        assessment = db.query(Assessment).filter_by(class_id=cls.id, term=term, academic_year=year).first()
        marks = defaultdict(dict)
        if assessment:
            for m in db.query(Mark).filter_by(assessment_id=assessment.id).all(): marks[m.student_id][m.subject] = m
        medium = "TM" if (cls.medium or "").lower().startswith("tamil") else "EM"
        if cls.academic_year == year: roster = class_students(db, cls).all()
        else: roster = db.query(Student).filter(Student.id.in_(marks.keys())).all() if marks else []  # that year's students: those with marks
        for s in roster:
            g = "M" if (s.gender or "").lower() == "male" else "F"
            roll[g] += 1
            sm = marks.get(s.id, {})
            written = [m for m in sm.values() if not m.absent]
            if not written: continue  # did not write the exam → absent
            appeared[g] += 1
            failed = set()
            for subj in subjects:
                m = sm.get(subj)
                ok = bool(m) and mark_passed(m.score, m.maximum_score, m.absent, m.components)
                if not ok: failed.add(subj)
                if m and not m.absent and m.score >= m.maximum_score: centum += 1
                per_slot[(cls.id, subj)].append((s.id, None if not m or m.absent else m.score, ok))
            failed_subjects_of[s.id] = failed
            total = sum(m.score for m in written); totals.append(total)
            first_by_stream["science"] = max(first_by_stream["science"], total)  # every 11th/12th group here is a science group
            if failed:
                medium_failed[medium] += 1
                n_failed["all" if len(failed) >= len(subjects) else len(failed)] += 1
                for subj in failed:
                    col = subj if grade == 10 or subj in COLS_12 else "All other"
                    subject_failed[col] += 1
            else:
                passed[g] += 1

    for g in ("M", "F"):
        v[f"roll.{g}"] = roll[g]; v[f"absent.{g}"] = roll[g] - appeared[g]; v[f"appeared.{g}"] = appeared[g]
        v[f"passed.{g}"] = passed[g]; v[f"failed.{g}"] = appeared[g] - passed[g]; v[f"pass.{g}"] = pct(passed[g], appeared[g])
    for k in ("roll", "absent", "appeared", "passed", "failed"):
        v[f"{k}.T"] = v[f"{k}.M"] + v[f"{k}.F"]
    v["pass.T"] = pct(v["passed.T"], v["appeared.T"])
    v["cur_pass"] = v["pass.T"]
    v["cur_avg"] = round(sum(totals) / len(totals)) if totals else None
    v["medfail.TM"] = medium_failed["TM"]; v["medfail.EM"] = medium_failed["EM"]; v["medfail.T"] = medium_failed["TM"] + medium_failed["EM"]
    for k in range(1, (6 if grade == 12 else 5)):
        v[f"nfail.{k}"] = n_failed[k]
    v["nfail.all"] = n_failed["all"]
    v["centum"] = centum
    for col in (SUBJECTS_10 if grade == 10 else COLS_12):
        v[f"subfail.{col}"] = subject_failed[col]
    if grade == 10:
        v["first"] = max(totals) if totals else None
    else:
        v["first.science"] = first_by_stream["science"] or None; v["first.arts"] = None; v["first.vocational"] = None

    # Teachers' performance: every subject teacher of these classes, their classes taken together
    codes = {c.id for c in classes}
    assigned = (db.query(SubjectTeacherAssignment).filter(SubjectTeacherAssignment.class_id.in_(codes), SubjectTeacherAssignment.academic_year == year)
                .all()) if codes else []
    groups = defaultdict(list)
    for a in assigned:
        if (a.class_id, a.subject) in per_slot or a.subject in SUBJECT_ORDER: groups[(a.teacher_id, a.subject)].append(a.class_id)
    names = dict(db.query(Teacher.id, Account.full_name).join(Account, Account.id == Teacher.account_id).filter(Teacher.id.in_({t for t, _ in groups})).all()) if groups else {}
    rows = []
    for (tid, subj), class_ids in groups.items():
        entries = [e for cid in class_ids for e in per_slot.get((cid, subj), [])]
        if not entries: continue
        scores = [sc for _, sc, _ in entries if sc is not None]
        ok = sum(1 for _, _, p in entries if p)
        rows.append({"id": f"{tid}|{subj}", "teacher_id": tid, "subject": subj, "name": (names.get(tid) or "").upper(),
                     "subject_label": FORM_SUBJECT.get(subj, subj).upper(), "appeared": len(entries), "passed": ok, "failed": len(entries) - ok,
                     "pass": pct(ok, len(entries)), "centum": sum(1 for sc in scores if sc >= 100),
                     "only": sum(1 for sid, _, p in entries if not p and failed_subjects_of.get(sid) == {subj}),
                     "avg": round(sum(scores) / len(scores), 1) if scores else None, "low": min(scores) if scores else None,
                     "high": max(scores) if scores else None})
    rows.sort(key=lambda r: (SUBJECT_ORDER.index(r["subject"]) if r["subject"] in SUBJECT_ORDER else 99, r["name"]))
    return {"values": v, "teachers": rows, "classes": [c.code for c in classes], "has_marks": bool(totals)}


def merged(db: Session, grade: int, term: str, year: str) -> dict:
    """Calculated values + the year's typed history + this exam's corrections (corrections win)."""
    calc = calculate(db, grade, term, year)
    history = dict((_record(db, year, grade, "") or CeoForm(data={})).data or {})
    # Last year's public exam, when its marks are in the portal, fills whatever the HM hasn't typed
    y1, y2 = years(year)
    last = calculate(db, grade, PUBLIC_EXAMS[grade], f"{y1 - 1}-{y1}")
    if last["has_marks"]:
        history.setdefault("prev_pass", None); history.setdefault("prev_avg", None)
        if history["prev_pass"] is None: history["prev_pass"] = last["values"]["pass.T"]
        if history["prev_avg"] is None: history["prev_avg"] = last["values"]["cur_avg"]
        history["teacher_prev"] = {**{r["id"]: r["pass"] for r in last["teachers"]}, **(history.get("teacher_prev") or {})}
    edits = (_record(db, year, grade, term) or CeoForm(data={})).data or {}
    values = dict(calc["values"])
    values["prev_pass"] = history.get("prev_pass"); values["prev_avg"] = history.get("prev_avg")
    for r in calc["teachers"]:
        for f in ("name", "subject_label", "appeared", "passed", "failed", "pass", "centum", "only", "avg", "low", "high"):
            values[f"t.{r['id']}.{f}"] = r[f]
        values[f"t.{r['id']}.prev"] = (history.get("teacher_prev") or {}).get(r["id"], history.get("prev_pass"))
        values[f"t.{r['id']}.cur"] = r["pass"]
    final = {**values, **{k: val for k, val in edits.items() if k in values}}
    return {"grade": grade, "term": term, "academic_year": year, "terms": terms_for_grade(grade), "classes": calc["classes"],
            "has_marks": calc["has_marks"], "teacher_rows": [r["id"] for r in calc["teachers"]],
            "calculated": values, "values": final, "edited": sorted(k for k in edits if k in values),
            "history": {"prev_pass": history.get("prev_pass"), "prev_avg": history.get("prev_avg"), "teacher_prev": history.get("teacher_prev") or {}},
            "labels": labels(grade, term, y1, y2), "school": SCHOOL, "udise": UDISE}


def labels(grade: int, term: str, y1: int, y2: int) -> dict:
    if term == PUBLIC_EXAMS[grade]:
        # The board exam: the form exactly as the CEO's paper has it
        return {"district": DISTRICT[grade], "form": "FORM - I" if grade == 10 else "FORM - II",
                "title": f"SSLC - {y1}-{y2}  -  RESULT ANALYSIS REPORT" if grade == 10
                else f"HSE II YEAR - {y1}-{y2}  -  RESULT ANALYSIS REPORT  -  HSC SECOND YEAR ( +2 )",
                "roll": "No.of Students as per Attendance" if grade == 10 else "No.of Students as per Nominal Roll / Attendance",
                "prev_pass": f"PUBLIC EXAM {y1 - 1}-{y1} Pass %", "cur_pass": f"PUBLIC EXAM {y1}-{y2} Pass %",
                "prev_avg": f"PUBLIC EXAM {y1}", "cur_avg": f"PUBLIC EXAM {y2}", "t_prev": f"Mar {y1} Pass %", "t_cur": f"Mar {y2} Pass %"}
    exam = term.upper()
    return {"district": DISTRICT[grade], "form": "FORM - I" if grade == 10 else "FORM - II",
            "title": f"SSLC - {y1}-{y2}  -  {exam}  -  RESULT ANALYSIS REPORT" if grade == 10
            else f"HSE II YEAR - {y1}-{y2}  -  {exam}  -  RESULT ANALYSIS REPORT  -  HSC SECOND YEAR ( +2 )",
            "roll": "No.of Students as per Attendance" if grade == 10 else "No.of Students as per Nominal Roll / Attendance",
            "prev_pass": f"PUBLIC EXAM {y1 - 1}-{y1} Pass %", "cur_pass": f"{exam} {y1}-{y2} Pass %",
            "prev_avg": f"PUBLIC EXAM {y1}", "cur_avg": f"{exam} {y2}",
            "t_prev": f"Mar {y1} Pass %", "t_cur": f"{exam} {y2} Pass %"}


def _check(grade: int, term: str) -> None:
    if grade not in (10, 12): raise HTTPException(404, "Only the 10th and 12th forms exist")
    if term not in terms_for_grade(grade): raise HTTPException(422, f"{term} is not a {grade}th exam")


@router.get("/{grade}", summary="One CEO form: calculated values, saved corrections and the typed public-exam history")
def get_form(grade: int, term: str = Query(...), db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    _check(grade, term)
    year = current_academic_year(db)
    form = merged(db, grade, term, year)
    # Exams of this grade that already have marks (the page opens on the latest of them)
    have = {t for (t,) in db.query(Assessment.term).join(AcademicClass, AcademicClass.id == Assessment.class_id)
            .join(Mark, Mark.assessment_id == Assessment.id)
            .filter(AcademicClass.grade == grade, AcademicClass.is_active.is_(True), Assessment.academic_year == year).distinct()}
    return {**form, "terms_with_marks": [t for t in form["terms"] if t in have]}


class EditsIn(BaseModel):
    values: dict[str, str | int | float | None]


@router.put("/{grade}/edits", summary="HM's corrections for one exam's form (replaces the saved set; {} = back to calculated)")
def save_edits(grade: int, data: EditsIn, term: str = Query(...), db: Session = Depends(get_db), account: Account = Depends(require_roles("admin"))):
    _check(grade, term)
    year = current_academic_year(db)
    calc = merged(db, grade, term, year)["calculated"]
    # Keep only real changes to known cells, so "corrected" badges show exactly what differs from the marks
    clean = {k: v for k, v in data.values.items() if k in calc and k not in ("prev_pass", "prev_avg") and not k.endswith(".prev")
             and fmt(v) != fmt(calc[k])}
    rec = _record(db, year, grade, term) or CeoForm(academic_year=year, grade=grade, term=term)
    rec.data = clean; rec.updated_by = account.id; rec.updated_at = datetime.utcnow()
    db.add(rec); db.commit()
    return merged(db, grade, term, year)


class HistoryIn(BaseModel):
    prev_pass: float | None = None
    prev_avg: float | None = None
    teacher_prev: dict[str, float | None] = {}


@router.put("/{grade}/history", summary="Last year's public-exam figures for this grade (typed once a year, used on every exam's form)")
def save_history(grade: int, data: HistoryIn, term: str = Query(...), db: Session = Depends(get_db), account: Account = Depends(require_roles("admin"))):
    _check(grade, term)
    year = current_academic_year(db)
    rec = _record(db, year, grade, "") or CeoForm(academic_year=year, grade=grade, term="")
    rec.data = {"prev_pass": data.prev_pass, "prev_avg": data.prev_avg, "teacher_prev": {k: v for k, v in data.teacher_prev.items() if v is not None}}
    rec.updated_by = account.id; rec.updated_at = datetime.utcnow()
    db.add(rec); db.commit()
    return merged(db, grade, term, year)


# ---------------- PDF (the paper form, A4 landscape) ----------------

GREY = colors.HexColor("#C8C8C8")


def _p(text, size=8, bold=False, align=TA_CENTER, leading=None):
    style = ParagraphStyle("c", fontName="Helvetica-Bold" if bold else "Helvetica", fontSize=size, leading=leading or size + 1.5, alignment=align)
    return Paragraph(str(text), style)


def _table(rows, widths, spans=(), shaded=(), bold_cells=(), heights=None, size=8):
    t = Table(rows, colWidths=widths, rowHeights=heights)
    style = [("GRID", (0, 0), (-1, -1), 0.6, colors.black), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("ALIGN", (0, 0), (-1, -1), "CENTER"),
             ("FONTNAME", (0, 0), (-1, -1), "Helvetica"), ("FONTSIZE", (0, 0), (-1, -1), size),
             ("LEFTPADDING", (0, 0), (-1, -1), 2), ("RIGHTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]
    style += [("SPAN", a, b) for a, b in spans]
    style += [("BACKGROUND", c, c, GREY) for c in shaded]
    style += [("FONTNAME", c, c, "Helvetica-Bold") for c in bold_cells]
    t.setStyle(TableStyle(style))
    return t


def build_pdf(form: dict) -> BytesIO:
    v = form["values"]; L = form["labels"]; grade = form["grade"]
    val = lambda k: fmt(v.get(k))
    W = landscape(A4)[0] - 50
    out = BytesIO()
    doc = SimpleDocTemplate(out, pagesize=landscape(A4), leftMargin=25, rightMargin=25, topMargin=25, bottomMargin=20,
                            title=f"{L['form']} {form['term']} {form['academic_year']}")
    story = []
    # Title + school
    story.append(_table([[_p(L["district"], 9, True), _p(L["title"], 9), _p(L["form"], 10, True)]], [W * 0.2, W * 0.66, W * 0.14]))
    story.append(_table([[_p("Name of the School", 9, True), _p(form["school"], 9, True), _p("Udise No :", 9), _p(form["udise"], 9, True)]],
                        [W * 0.13, W * 0.47, W * 0.09, W * 0.31]))
    story.append(Spacer(1, 4))

    # Summary block
    g3 = ["Male", "Female", "Total"]
    head1 = [_p(L["roll"], 7.5, True), "", "", _p("Absent", 8, True), "", "", _p("No.of Students Appeared", 8, True), "", "",
             _p("No.of Students Passed", 8, True), "", "", _p("Pass %", 8, True), "", "", _p("No.of Students Failed", 8, True), "", "",
             _p(L["prev_pass"], 6.5, True), _p(L["cur_pass"], 6.5, True), _p("School Average Mark (All Subjects)", 7.5, True), ""]
    head2 = [_p(x, 6.5) for x in g3 * 6] + ["", "", _p(L["prev_avg"], 6, True), _p(L["cur_avg"], 6, True)]
    body = [val(f"{k}.{g}") for k in ("roll", "absent", "appeared", "passed", "pass", "failed") for g in "MFT"] + [val("prev_pass"), val("cur_pass"), val("prev_avg"), val("cur_avg")]
    widths = [W * 0.036] * 18 + [W * 0.065, W * 0.065, W * 0.08, W * 0.142]
    spans = [((i, 0), (i + 2, 0)) for i in range(0, 18, 3)] + [((18, 0), (18, 1)), ((19, 0), (19, 1)), ((20, 0), (21, 0))]
    story.append(_table([head1, head2, body], widths, spans, shaded=[(c, 2) for c in range(2, 18, 3)], bold_cells=[(c, 2) for c in range(2, 18, 3)]))

    if grade == 10:
        cols = SUBJECTS_10
        h1 = [_p("Medium wise Failed Students", 8, True), "", "", _p("No.of Students Failed", 8, True), "", "", "", "",
              _p("No. of Centum", 8, True), _p("SUBJECT WISE FAILED STUDENTS", 8, True), "", "", "", "", _p("School First Mark", 8, True)]
        h2 = [_p(x, 7.5) for x in ("Tamil Medium", "English Medium", "Total", "Single Subject", "Two Subject", "Three Subject", "Four Subject", "All Subject")] + \
             ["", *[_p(c, 7.5) for c in cols], ""]
        b = [val("medfail.TM"), val("medfail.EM"), val("medfail.T"), *[val(f"nfail.{k}") for k in (1, 2, 3, 4, "all")], val("centum"),
             *[val(f"subfail.{c}") for c in cols], val("first")]
        widths = [W * 0.055] * 3 + [W * 0.07] * 5 + [W * 0.07] + [W * 0.06] * 5 + [W * 0.115]
        spans = [((0, 0), (2, 0)), ((3, 0), (7, 0)), ((8, 0), (8, 1)), ((9, 0), (13, 0)), ((14, 0), (14, 1))]
        story.append(_table([h1, h2, b], widths, spans, shaded=[(c, 2) for c in range(2, 8)], bold_cells=[(14, 2)]))
    else:
        h1 = [_p("Medium wise Failed Students", 8, True), "", "", _p("No.of Students Failed", 8, True), "", "", "", "", "",
              _p("School First Mark", 8, True), "", ""]
        h2 = [_p(x, 7.5) for x in ("Tamil Medium", "English Medium", "Total", "Single Subject", "Two Subject", "Three Subject", "Four Subject",
                                   "Five Subject", "All Subject", "Science Stream", "Arts Stream", "Vocational Stream")]
        b = [val("medfail.TM"), val("medfail.EM"), val("medfail.T"), *[val(f"nfail.{k}") for k in (1, 2, 3, 4, 5, "all")],
             val("first.science") or "_", val("first.arts") or "_", val("first.vocational") or "_"]
        widths = [W * 0.06] * 3 + [W * 0.075] * 6 + [W * 0.37 / 3] * 3
        story.append(Spacer(1, 4))
        story.append(_table([h1, h2, b], widths, [((0, 0), (2, 0)), ((3, 0), (8, 0)), ((9, 0), (11, 0))], shaded=[(2, 2)]))
        story.append(Spacer(1, 2))
        heads = ["Tamil", "English", "Maths", "Physics", "Chemistry", "Biology", "Botany", "Zoology", "COMPUTER", "", "Emp. Skill", "History",
                 "Economics", "Commerce", "Accountancy", "All other Sub."]
        sub = ["", "", "", "", "", "", "", "", "Sci.", "App.", "", "", "", "", "", ""]
        h0 = [_p("SUBJECT WISE FAILED STUDENTS", 8, True)] + [""] * 15
        widths = [W / 16] * 16
        spans = [((0, 0), (15, 0)), ((8, 1), (9, 1))] + [((i, 1), (i, 2)) for i in range(16) if i not in (8, 9)]
        story.append(_table([h0, [_p(h, 7.5) for h in heads], [_p(s, 7.5) for s in sub], [val(f"subfail.{c}") for c in COLS_12]], widths, spans))

    # Teachers' performance
    story.append(Spacer(1, 4))
    story.append(_p("TEACHERS PERFORMANCE", 9, True))
    story.append(Spacer(1, 2))
    th1 = [_p("S. No", 8, True), _p("Name of the Teacher", 8, True), _p("Subject", 8, True), _p("No.of Students", 8, True), "", "",
           _p("Pass %", 8, True), _p("No.of Centum", 7, True), _p("Fail only this subject", 7, True), _p("Average Mark", 8, True),
           _p("Lowest Mark", 7, True), _p("Highest Mark", 7, True), _p(L["t_prev"], 6.5, True)]
    # (No "this exam Pass %" column: it was always the same number as Pass % — removed at the HM's request.)
    th2 = ["", "", "", _p("Appeared", 8, True), _p("Passed", 8, True), _p("Failed", 8, True)] + [""] * 7
    rows = [th1, th2]
    for i, rid in enumerate(form["teacher_rows"], 1):
        k = lambda f: val(f"t.{rid}.{f}")
        rows.append([str(i), _p(k("name"), 8, align=0), _p(k("subject_label"), 8, align=0), k("appeared"), k("passed"), k("failed"), k("pass"),
                     k("centum"), k("only"), k("avg"), k("low"), k("high"), k("prev")])
    # Blank numbered rows like the paper form, as many as still fit on the one page
    for i in range(len(form["teacher_rows"]) + 1, max(len(form["teacher_rows"]), 18 if grade == 10 else 14) + 1):
        rows.append([str(i)] + [""] * 12)
    widths = [W * 0.035, W * 0.2, W * 0.1525, W * 0.07, W * 0.07, W * 0.06, W * 0.055, W * 0.05, W * 0.055, W * 0.07, W * 0.06, W * 0.06, W * 0.0625]
    spans = [((c, 0), (c, 1)) for c in (0, 1, 2, 6, 7, 8, 9, 10, 11, 12)] + [((3, 0), (5, 0))]
    story.append(_table(rows, widths, spans, heights=[18, 18] + [16] * (len(rows) - 2)))
    doc.build(story)
    out.seek(0)
    return out


@router.get("/{grade}/pdf", summary="The form as a PDF (A4 landscape) to print or send")
def form_pdf(grade: int, term: str = Query(...), db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    _check(grade, term)
    form = merged(db, grade, term, current_academic_year(db))
    name = f"{'SSLC Form-I' if grade == 10 else 'HSC Form-II'} {term} {form['academic_year']}.pdf"
    return StreamingResponse(build_pdf(form), media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{name}"'})


# ---------------- Public exam results: Excel template → upload ----------------

def _grade_classes(db: Session, grade: int) -> list[AcademicClass]:
    return db.query(AcademicClass).filter(AcademicClass.grade == grade, AcademicClass.is_active.is_(True)).order_by(AcademicClass.code).all()


def _columns(classes: list[AcademicClass], term: str) -> list[tuple[str, str, str, int]]:
    """Template columns: (header, subject, part key, max) for every subject part of these classes, in subject order."""
    seen = {}
    for cls in classes:
        for subj in subjects_for_class(cls):
            for key, label, mx in subject_components(cls, subj, term):
                multi = len(subject_components(cls, subj, term)) > 1
                seen.setdefault((subj, key), (f"{subj} - {label} ({mx})" if multi else f"{subj} ({mx})", subj, key, mx))
    order = lambda s: SUBJECT_ORDER.index(s) if s in SUBJECT_ORDER else 99
    return sorted(seen.values(), key=lambda c: (order(c[1]), c[1]))


@router.get("/{grade}/public-exam/template", summary="Excel sheet of every 10th / 12th student to fill with the public exam marks")
def public_template(grade: int, db: Session = Depends(get_db), _: Account = Depends(require_roles("admin"))):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    from app.services.excel import fit_columns, style_header, workbook_bytes, xlsx_response
    if grade not in PUBLIC_EXAMS: raise HTTPException(404, "Only 10th and 12th have a public exam")
    term = PUBLIC_EXAMS[grade]; classes = _grade_classes(db, grade); cols = _columns(classes, term)
    wb = Workbook(); ws = wb.active; ws.title = "Marks"
    ws.append(["Reg No", "Name", "Class", *(c[0] for c in cols)]); style_header(ws, 1); ws.freeze_panes = "D2"
    grey = PatternFill("solid", fgColor="D9D9D9")
    for cls in classes:
        mine = set(subjects_for_class(cls))
        for s in class_students(db, cls).order_by(Student.registration_no).all():
            ws.append([s.registration_no, s.account.full_name, cls.code])
            for i, c in enumerate(cols, start=4):
                if c[1] not in mine: ws.cell(ws.max_row, i).fill = grey  # not this student's subject
    fit_columns(ws, max_width=28)
    help_ws = wb.create_sheet("How to fill")
    for line in (f"{term} {grade}th — fill the marks from the result and upload this file on CEO Form Submit.",
                 "One row per student. Do not change the Reg No, Class or the column headings.",
                 "Type the mark in each column (the maximum is in brackets). Grey cells are not that student's subject — leave them empty.",
                 "Absent for a subject: type AB in that subject's column.",
                 "Leave a student's row empty if the result is not available yet; nothing is saved for them."):
        help_ws.append([line])
    help_ws["A1"].font = Font(bold=True); help_ws.column_dimensions["A"].width = 110
    return xlsx_response(workbook_bytes(wb), f"{term} {grade}th marks.xlsx")


@router.post("/{grade}/public-exam/upload", summary="Upload the filled public exam sheet: checked first (preview), saved with confirm=true")
async def public_upload(grade: int, file: UploadFile = File(...), confirm: bool = Form(False), db: Session = Depends(get_db),
                        account: Account = Depends(require_roles("admin"))):
    from app.api.school import clean_mark, term_assessment, upsert_mark
    from app.services.excel import read_rows
    if grade not in PUBLIC_EXAMS: raise HTTPException(404, "Only 10th and 12th have a public exam")
    raw = await file.read()
    if len(raw) > 3_000_000: raise HTTPException(413, "The file is too large")
    rows = read_rows(raw)
    head_at = next((i for i, r in enumerate(rows) if r and r[0].strip().lower() == "reg no"), None)
    if head_at is None: raise HTTPException(422, "Use the template from “Download Excel template” — the Reg No column is missing")
    header = [h.strip() for h in rows[head_at]]
    term = PUBLIC_EXAMS[grade]; classes = _grade_classes(db, grade)
    by_header = {c[0].lower(): c for c in _columns(classes, term)}
    col_of = {i: by_header[h.lower()] for i, h in enumerate(header) if h.lower() in by_header}
    if not col_of: raise HTTPException(422, "No subject columns found — use the template from “Download Excel template”")
    students = {}
    for cls in classes:
        for s in class_students(db, cls).all(): students[s.registration_no.strip().lower()] = (s, cls)
    problems, unknown, plan = [], [], []  # plan: (student, class, subject, cleaned)
    for n, r in enumerate(rows[head_at + 1:], start=head_at + 2):
        if not r or not r[0].strip(): continue
        hit = students.get(r[0].strip().lower())
        if not hit: unknown.append(r[0].strip()); continue
        s, cls = hit
        parts = defaultdict(dict)
        for i, (_, subj, key, _mx) in col_of.items():
            cell = r[i].strip() if i < len(r) else ""
            if cell: parts[subj][key] = cell
        for subj, given in parts.items():
            if subj not in subjects_for_class(cls):
                problems.append(f"Row {n} ({s.registration_no}): {subj} is not a subject of {cls.code}"); continue
            absent = any(v.upper() in ("AB", "A", "ABSENT") for v in given.values())
            scheme = subject_components(cls, subj, term)
            missing = [label for key, label, _ in scheme if key not in given]
            if not absent and missing:  # half-filled subject: never save the blanks as 0
                problems.append(f"Row {n} ({s.registration_no}): {subj} {', '.join(missing)} is empty"); continue
            try:
                cleaned = clean_mark(subj, subject_components(cls, subj, term), {"absent": absent, "components": {} if absent else given},
                                     who=f"Row {n} ({s.registration_no}) ")
            except HTTPException as exc:
                problems.append(str(exc.detail)); continue
            plan.append((s, cls, subj, cleaned))
    if unknown: problems.insert(0, f"Register numbers not in {grade}th: {', '.join(unknown[:8])}{'…' if len(unknown) > 8 else ''}")
    per_class = defaultdict(set)
    for s, cls, _, _ in plan: per_class[cls.code].add(s.id)
    summary = {"students": len({s.id for s, _, _, _ in plan}), "marks": len(plan), "absent": sum(1 for *_, c in plan if c["absent"]),
               "classes": {k: len(v) for k, v in sorted(per_class.items())}, "problems": problems[:30], "problem_count": len(problems)}
    if problems or not confirm:
        return {"confirmed": False, "term": term, **summary}
    for s, cls, subj, cleaned in plan:
        upsert_mark(db, s.id, term_assessment(db, cls, term, create=True), subj, cleaned, account)
    db.commit()
    return {"confirmed": True, "term": term, **summary}
