"""Marks of several exams, cached in memory so reports don't pull thousands of rows from the database every time.

Analytics, My Progress and report cards each read whole classes' (or the whole year's) marks; doing that on every
page view was the biggest share of the database's outgoing data (Supabase egress). The cache key is the exams; it is
reused only while a cheap one-row check — the marks count, the newest mark id and the exams' `marks_changed_at`
(set whenever a mark is written) — is unchanged, so a saved mark shows straight away, whichever server process saved it.
"""
from collections import OrderedDict, namedtuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.entities import Assessment, Mark

MarkRow = namedtuple("MarkRow", "id student_id assessment_id subject score maximum_score absent components")
_COLUMNS = (Mark.id, Mark.student_id, Mark.assessment_id, Mark.subject, Mark.score, Mark.maximum_score, Mark.absent, Mark.components)
_MAX_ENTRIES = 300
_cache: "OrderedDict[tuple, tuple]" = OrderedDict()


def load_marks(db: Session, assessment_ids) -> list[MarkRow]:
    """Every mark of these exams (read-only rows with the Mark fields reports use)."""
    ids = tuple(sorted(set(assessment_ids)))
    if not ids: return []
    count, max_id = db.query(func.count(Mark.id), func.max(Mark.id)).filter(Mark.assessment_id.in_(ids)).one()
    changed = db.query(func.max(Assessment.marks_changed_at)).filter(Assessment.id.in_(ids)).scalar()
    version = (count, max_id, changed)
    hit = _cache.get(ids)
    if hit and hit[0] == version:
        _cache.move_to_end(ids)
        return hit[1]
    rows = [MarkRow(*r) for r in db.query(*_COLUMNS).filter(Mark.assessment_id.in_(ids)).all()]
    _cache[ids] = (version, rows)
    _cache.move_to_end(ids)
    while len(_cache) > _MAX_ENTRIES: _cache.popitem(last=False)
    return rows
