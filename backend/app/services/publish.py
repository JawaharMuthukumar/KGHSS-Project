"""Which exams' results a student may see: the class teacher publishes an exam to the whole class or to chosen students."""
from sqlalchemy.orm import Session

from app.models.entities import AcademicClass, Assessment


def visible_to(assessment: Assessment | None, student_id: int) -> bool:
    if not assessment or not assessment.published_at: return False
    chosen = assessment.published_students
    return chosen is None or student_id in chosen


def published_exams(db: Session, cls: AcademicClass, student_id: int) -> list[Assessment]:
    """This year's exams of the class that are published to this student."""
    exams = db.query(Assessment).filter(Assessment.class_id == cls.id, Assessment.academic_year == cls.academic_year,
                                        Assessment.published_at.isnot(None)).all()
    return [a for a in exams if visible_to(a, student_id)]
