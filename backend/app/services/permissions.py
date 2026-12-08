"""School-scope authorization rules shared by API controllers."""
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.entities import (Account, AcademicClass, Teacher, Student, ClassTeacherAssignment, SubjectCoTeacher,
    SubjectTeacherAssignment)


def teacher_profile(db: Session, account: Account) -> Teacher:
    teacher = db.query(Teacher).filter(Teacher.account_id == account.id).first()
    if not teacher:
        raise HTTPException(403, "Teacher profile is not configured")
    return teacher


def student_profile(db: Session, account: Account) -> Student:
    student = db.query(Student).filter(Student.account_id == account.id).first()
    if not student:
        raise HTTPException(403, "Student profile is not configured")
    return student


def assigned_classes(db: Session, teacher: Teacher) -> list[AcademicClass]:
    """Every class this teacher is Class Teacher of (a teacher may hold several sections)."""
    rows = (db.query(AcademicClass).join(ClassTeacherAssignment, AcademicClass.id == ClassTeacherAssignment.class_id)
            .filter(ClassTeacherAssignment.teacher_id == teacher.id, ClassTeacherAssignment.academic_year == AcademicClass.academic_year)
            .order_by(AcademicClass.grade, AcademicClass.code).all())
    return rows


def assigned_class(db: Session, teacher: Teacher, class_code: str | None = None) -> AcademicClass | None:
    """The teacher's class matching `class_code`, or their first class when no code is given."""
    classes = assigned_classes(db, teacher)
    if class_code:
        return next((c for c in classes if c.code == class_code), None)
    return classes[0] if classes else None


def is_class_teacher_of(db: Session, teacher: Teacher, cls: AcademicClass) -> bool:
    return db.query(ClassTeacherAssignment).filter_by(class_id=cls.id, teacher_id=teacher.id, academic_year=cls.academic_year).first() is not None


def can_access_class(db: Session, account: Account, cls: AcademicClass, *, allow_subject: bool = True) -> bool:
    if account.role == "admin":
        return True
    if account.role == "student":
        return student_profile(db, account).class_id == cls.id
    if account.role == "teacher":
        teacher = teacher_profile(db, account)
        class_assignment = db.query(ClassTeacherAssignment).filter_by(class_id=cls.id, teacher_id=teacher.id, academic_year=cls.academic_year).first()
        subject_assignment = (db.query(SubjectTeacherAssignment).filter_by(class_id=cls.id, teacher_id=teacher.id, academic_year=cls.academic_year).first()
                              or db.query(SubjectCoTeacher).filter_by(class_id=cls.id, teacher_id=teacher.id, academic_year=cls.academic_year).first()) if allow_subject else None
        return bool(class_assignment or subject_assignment)
    return False


# ---- a class + subject can have a main teacher (marks) and more teachers sharing its periods ----

def teaches_subject(db: Session, teacher_id: int, class_id: int, subject: str, year: str) -> bool:
    """Main or additional teacher of this class + subject (homework, Notes of Lessons, timetable)."""
    return bool(db.query(SubjectTeacherAssignment).filter_by(class_id=class_id, subject=subject, teacher_id=teacher_id, academic_year=year).first()
                or db.query(SubjectCoTeacher).filter_by(class_id=class_id, subject=subject, teacher_id=teacher_id, academic_year=year).first())


def teacher_subject_pairs(db: Session, teacher_id: int, year: str) -> list[tuple[AcademicClass, str, bool]]:
    """(class, subject, is_main) for every active class + subject the teacher takes, main ones and shared ones."""
    main = (db.query(AcademicClass, SubjectTeacherAssignment.subject).join(SubjectTeacherAssignment, SubjectTeacherAssignment.class_id == AcademicClass.id)
            .filter(SubjectTeacherAssignment.teacher_id == teacher_id, SubjectTeacherAssignment.academic_year == year, AcademicClass.is_active.is_(True)).all())
    co = (db.query(AcademicClass, SubjectCoTeacher.subject).join(SubjectCoTeacher, SubjectCoTeacher.class_id == AcademicClass.id)
          .filter(SubjectCoTeacher.teacher_id == teacher_id, SubjectCoTeacher.academic_year == year, AcademicClass.is_active.is_(True)).all())
    pairs = {(c.id, s): (c, s, True) for c, s in main}
    for c, s in co: pairs.setdefault((c.id, s), (c, s, False))
    return sorted(pairs.values(), key=lambda p: (p[0].grade, p[0].code, p[1]))


def subject_teacher_map(db: Session, year: str) -> dict[tuple[int, str], list[int]]:
    """(class_id, subject) -> teacher ids, the main teacher first."""
    out: dict[tuple[int, str], list[int]] = {}
    for a in db.query(SubjectTeacherAssignment).filter_by(academic_year=year).all(): out.setdefault((a.class_id, a.subject), []).insert(0, a.teacher_id)
    for a in db.query(SubjectCoTeacher).filter_by(academic_year=year).order_by(SubjectCoTeacher.id).all():
        ids = out.setdefault((a.class_id, a.subject), [])
        if a.teacher_id not in ids: ids.append(a.teacher_id)
    return out


def require_teacher_class_scope(db: Session, account: Account, cls: AcademicClass, subject: str | None = None):
    if account.role == "admin":
        return
    if account.role != "teacher":
        raise HTTPException(403, "Teacher or admin access required")
    teacher = teacher_profile(db, account)
    class_assignment = db.query(ClassTeacherAssignment).filter_by(class_id=cls.id, teacher_id=teacher.id, academic_year=cls.academic_year).first()
    subject_query = db.query(SubjectTeacherAssignment).filter_by(class_id=cls.id, teacher_id=teacher.id, academic_year=cls.academic_year)
    if subject:
        # A subject's own work (marks) is for its main teacher only
        subject_query = subject_query.filter_by(subject=subject)
        shared = None
    else:
        # Class-level work (e.g. class notices) is open to teachers sharing a subject too
        shared = db.query(SubjectCoTeacher).filter_by(class_id=cls.id, teacher_id=teacher.id, academic_year=cls.academic_year).first()
    if not class_assignment and not subject_query.first() and not shared:
        raise HTTPException(403, "You are not assigned to this class/subject")
