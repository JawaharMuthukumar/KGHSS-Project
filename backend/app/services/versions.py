"""Change counters ("data versions"): a number per kind of data, raised automatically by any write to it.

Why: the portal asks "anything new?" every 30 seconds from every open tab. Answering used to run ~20 queries each
time, though the answer rarely changes — the largest share of the database's outgoing data (Supabase egress).
Now `/portal/alerts` reads these ~15 numbers (one tiny query) and reuses its last answer for the user while the
numbers that matter to them are unchanged; list pages get an ETag built from them, so the browser's next request for
an unchanged list is answered 304 without reading the list at all.

How the numbers rise: SQLAlchemy session events. Every flush (insert / update / delete of tracked rows) and every bulk
`query(...).update()/.delete()` raises the counters of the tables involved, inside the same transaction — so a rolled
back write never raises them, and no endpoint has to remember to do it. Every cache built on them also expires after
2 minutes, so even a write made outside the ORM shows up within that time.
"""
import hashlib
import time
from datetime import datetime

from fastapi import Request, Response
from sqlalchemy import event, text
from sqlalchemy.orm import Session

# table -> topic; tables not listed count as "other" (and a few are ignored: they change often and matter to no page)
TABLE_TOPICS = {
    "certificate_requests": "certificates",
    "leave_requests": "leave",
    "notices": "notices", "notice_files": "notices", "notice_dismissals": "notices",
    "homework": "homework", "homework_files": "homework",
    "lesson_plans": "notes",
    "student_blocks": "blocks",
    "accounts": "accounts", "students": "accounts", "teachers": "accounts",
    "marks": "marks", "assessments": "marks", "mark_submissions": "marks",
    "classes": "school", "class_teacher_assignments": "school", "subject_teacher_assignments": "school",
    "subject_co_teachers": "school", "timetable_entries": "school", "academic_years": "school", "subject_groups": "school",
    "attendance_months": "attendance", "attendance_records": "attendance",
    "complaint_threads": "complaints", "complaint_messages": "complaints",
}
IGNORED = {"data_versions", "push_subscriptions", "email_otps", "login_locks", "report_card_views"}
TOPICS = sorted(set(TABLE_TOPICS.values()) | {"other"})

# What the portal's alert check depends on, by role (marks / attendance never appear in alerts)
ALERT_TOPICS = {
    "student": ("accounts", "certificates", "homework", "leave", "notices", "school"),
    "teacher": ("accounts", "blocks", "certificates", "homework", "leave", "notes", "notices", "school"),
    "admin": ("accounts", "blocks", "certificates", "homework", "leave", "notes", "notices", "school"),
}
CACHE_SECONDS = 120


def _bump(connection, tables) -> None:
    topics = {TABLE_TOPICS.get(t, "other") for t in tables if t not in IGNORED}
    if not topics: return
    connection.execute(text("UPDATE data_versions SET version = version + 1, changed_at = :now WHERE topic = ANY(:topics)"),
                       {"now": datetime.utcnow(), "topics": sorted(topics)})


def _table(obj) -> str | None:
    table = getattr(getattr(obj, "__table__", None), "name", None)
    return table


def install() -> None:
    """Hook the counters into every SQLAlchemy session (called once at startup)."""
    if getattr(install, "done", False): return
    install.done = True

    @event.listens_for(Session, "after_flush")
    def _after_flush(session, _ctx):
        tables = {_table(o) for o in session.new} | {_table(o) for o in session.deleted}
        tables |= {_table(o) for o in session.dirty if session.is_modified(o, include_collections=False)}
        tables.discard(None)
        if tables: _bump(session.connection(), tables)

    @event.listens_for(Session, "do_orm_execute")
    def _bulk(state):
        # query(...).update() / .delete() don't pass through the flush above
        if (state.is_update or state.is_delete) and state.bind_mapper is not None:
            _bump(state.session.connection(), {state.bind_mapper.local_table.name})


def ensure_rows(connection) -> None:
    """One row per topic (startup)."""
    for topic in TOPICS:
        connection.execute(text("INSERT INTO data_versions (topic, version) VALUES (:t, 0) ON CONFLICT (topic) DO NOTHING"), {"t": topic})


def read_versions(db: Session) -> dict[str, int]:
    return dict(db.execute(text("SELECT topic, version FROM data_versions")).all())


# Changes on every server start (each deploy restarts it): a list whose data is unchanged but whose code changed — e.g. a
# new sort order — must not be answered 304 from the browser's old copy. Costs one full fetch per list after a restart.
BOOT_ID = str(int(time.time()))


def etag_for(db: Session, account, topics, extra: str = "") -> str:
    """ETag of a list page for this user: changes when any of its topics changes (and with `extra`, e.g. today's date),
    and after every deploy (BOOT_ID)."""
    versions = read_versions(db)
    key = f"{BOOT_ID}|{account.id}|{account.role}|{extra}|" + "|".join(f"{t}:{versions.get(t, 0)}" for t in topics)
    return f'"{hashlib.sha1(key.encode()).hexdigest()}"'


def not_modified(request: Request, response: Response, etag: str) -> bool:
    """Set the ETag on the response; True when the browser already has this exact version (answer 304)."""
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "private, no-cache"
    return etag in [t.strip() for t in (request.headers.get("if-none-match") or "").split(",")]
