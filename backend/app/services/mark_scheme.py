"""Grade-wise exam terms, subjects and mark-entry components.

Every subject totals 100; what differs per grade/subject (and for 10th–12th, per exam) is how that 100 is split
(e.g. one mark for grades 6-9 and for 10th–12th mid terms, Theory 70 + Practical 20 + Internal 10 for higher-secondary science).
Mark entry is validated against this scheme.
"""
from sqlalchemy.orm import object_session

from app.models.entities import AcademicClass, SubjectGroup

TERMS_MIDDLE = ["1st Mid Term", "Quarterly", "2nd Mid Term", "Half Yearly", "3rd Mid Term", "Annual Exam"]  # 6th–9th
TERMS_SENIOR = ["1st Mid Term", "Quarterly", "2nd Mid Term", "Half Yearly", "3rd Mid Term", "Revision 1", "Revision 2", "Revision 3"]  # 10th
TERMS_HSC = [t for t in TERMS_SENIOR if t != "3rd Mid Term"]  # 11th–12th: no 3rd Mid Term
# The board (public) exam in March, entered after the results (Excel upload by the HM, or Enter Marks). 10th and 12th only.
PUBLIC_EXAMS = {10: "SSLC Public Exam", 12: "HSC Public Exam"}
# Every exam name in the order they happen, for lists that mix grades
ALL_TERMS = list(dict.fromkeys(TERMS_MIDDLE + TERMS_SENIOR + list(PUBLIC_EXAMS.values())))

SINGLE = [("total", "Mark", 100)]
THEORY_INTERNAL = [("theory", "Theory", 90), ("internal", "Internal", 10)]
THEORY_PRACTICAL = [("theory", "Theory", 75), ("practical", "Practical", 25)]
THEORY_PRACTICAL_INTERNAL = [("theory", "Theory", 70), ("practical", "Practical", 20), ("internal", "Internal", 10)]

HSC_PRACTICAL_SUBJECTS = {"Physics", "Chemistry", "Biology", "Computer Science"}


def terms_for_grade(grade: int) -> list[str]:
    base = TERMS_HSC if grade >= 11 else TERMS_SENIOR if grade == 10 else TERMS_MIDDLE
    return base + [PUBLIC_EXAMS[grade]] if grade in PUBLIC_EXAMS else base


# The school's original higher-secondary groups (P/C/B/M = Physics, Chemistry, Biology, Maths, …) and their
# core subjects. These seed the `subject_groups` table, where the HM can add more; the table is the source of truth.
GROUP_SUBJECTS = {
    "P/C/B/M": ["Biology", "Chemistry", "Physics", "Maths"],
    "P/C/M/CS": ["Computer Science", "Chemistry", "Physics", "Maths"],
    "P/C/B/CS": ["Biology", "Computer Science", "Chemistry", "Physics"],
}


LANGUAGES = ["Tamil", "English"]


def group_core(cls: AcademicClass) -> list[dict]:
    """The class's group subjects as [{subject, practical}], from the class's own DB session."""
    db = object_session(cls)
    group = db.query(SubjectGroup).filter_by(name=cls.group_name).first() if db and cls.group_name else None
    if group and group.subjects:
        return group.subjects
    core = GROUP_SUBJECTS.get(cls.group_name, GROUP_SUBJECTS["P/C/M/CS"])
    return [{"subject": s, "practical": s in HSC_PRACTICAL_SUBJECTS} for s in core]


def subjects_for_class(cls: AcademicClass) -> list[str]:
    if cls.grade >= 11:
        return [*LANGUAGES, *(s["subject"] for s in group_core(cls))]
    return ["Tamil", "English", "Maths", "Science", "Social Science"]


MID_TERMS = {"1st Mid Term", "2nd Mid Term", "3rd Mid Term"}


def subject_components(cls: AcademicClass, subject: str, term: str) -> list[tuple[str, str, int]]:
    grade = cls.grade
    if grade <= 9:
        # 6th–9th: every exam is one mark out of 100 (no SA/FA split).
        return SINGLE
    if grade == 10:
        # 10th: mid terms are one mark out of 100; the other exams too, except Science (Theory 75 + Practical 25).
        return THEORY_PRACTICAL if subject == "Science" and term not in MID_TERMS else SINGLE
    # 11th–12th: mid terms are one mark out of 100. Quarterly, Half Yearly and Revisions: practical subjects
    # (Physics, Chemistry, Biology, Computer Science, …) Theory 70 + Practical 20 + Internal 10; the rest Theory 90 + Internal 10.
    if term in MID_TERMS:
        return SINGLE
    practical = any(s["subject"] == subject and s.get("practical") for s in group_core(cls))
    return THEORY_PRACTICAL_INTERNAL if practical else THEORY_INTERNAL


PASS_PERCENT = 35


def theory_pass_mark(components: dict | None) -> int | None:
    """11th–12th split exams are passed on Theory alone: 15/70 for practical subjects (Physics, Chemistry, Biology,
    CS), 25/90 for the rest (Tamil, English, Maths). Practical and Internal are never pass/fail. None otherwise."""
    c = components or {}
    if "theory" in c and "internal" in c:
        return 15 if "practical" in c else 25
    return None


def mark_passed(score, maximum, absent: bool, components: dict | None = None) -> bool:
    """Pass/fail for one subject mark: the 11th–12th Theory rule above, else 35% of the subject total."""
    if absent or score is None:
        return False
    theory_pass = theory_pass_mark(components)
    if theory_pass is not None:
        return (components.get("theory") or 0) >= theory_pass
    return score >= (maximum or 100) * PASS_PERCENT / 100


def class_scheme(cls: AcademicClass) -> dict:
    """Terms plus, per term, each subject's components (10th's split differs between mid terms and the other exams)."""
    terms = terms_for_grade(cls.grade)
    return {
        "class_code": cls.code,
        "grade": cls.grade,
        "terms": terms,
        "term_subjects": {
            term: [
                {"subject": s, "components": [{"key": k, "label": label, "max": m} for k, label, m in subject_components(cls, s, term)]}
                for s in subjects_for_class(cls)
            ]
            for term in terms
        },
    }
