from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, JSON, LargeBinary, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class DataVersion(Base):
    """A counter per kind of data (leave, notices, homework, …), raised in the same transaction as any write to it
    (services/versions.py). The portal's frequent checks compare these few numbers and reuse their last answer when
    nothing changed, instead of querying everything again (Supabase egress)."""
    __tablename__ = "data_versions"
    topic: Mapped[str] = mapped_column(String(30), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, default=0)
    changed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    role: Mapped[str] = mapped_column(String(20), index=True)
    full_name: Mapped[str] = mapped_column(String(160))
    # Deferred: every request loads the signed-in account, and the hash is only needed when a password is checked
    password_hash: Mapped[str] = mapped_column(String(255), deferred=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # True while the account still uses a password someone else set (default/temporary); the portal reminds them to change it.
    password_is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    # HM / teachers: verified email that "Forgot password?" OTPs are sent to.
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class ReportCardView(Base):
    """When a student / parent first opened their report card with this exam published (the screen-only tick in the
    card's Parent Sign box for the student, class teacher and HM — never printed)."""
    __tablename__ = "report_card_views"
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), primary_key=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessments.id", ondelete="CASCADE"), primary_key=True)
    seen_at: Mapped[datetime] = mapped_column(DateTime)


class LoginLock(Base):
    """Wrong-password count per account; 3 in a row lock its sign-in for 10 minutes (kept out of `accounts` so a
    failed login doesn't touch that table and its change counter)."""
    __tablename__ = "login_locks"
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)
    failed: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class EmailOtp(Base):
    """A one-time code mailed to an account: purpose "reset" (forgot password) or "verify" (adding an email).
    Only a hash of the code is kept; each code expires, allows a few tries and works once."""
    __tablename__ = "email_otps"
    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(10))
    email: Mapped[str] = mapped_column(String(254))
    code_hash: Mapped[str] = mapped_column(String(64))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class AcademicClass(Base):
    __tablename__ = "classes"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, index=True)
    grade: Mapped[int] = mapped_column(Integer)
    section: Mapped[str] = mapped_column(String(40))
    group_name: Mapped[str | None] = mapped_column(String(60), nullable=True)
    medium: Mapped[str | None] = mapped_column(String(20), nullable=True)  # "Tamil" / "English"
    strength: Mapped[int | None] = mapped_column(Integer, nullable=True)  # sanctioned class strength
    academic_year: Mapped[str] = mapped_column(String(9), default="2026-2027")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # 11th only: whether 10th students may choose this group class at promotion (existing students are unaffected).
    intake_open: Mapped[bool] = mapped_column(Boolean, default=True)


class Teacher(Base):
    __tablename__ = "teachers"
    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), unique=True)
    employee_id: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    subject: Mapped[str] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    photo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    account: Mapped[Account] = relationship()


class TeacherSignature(Base):
    """A teacher's signature (PNG data URL, transparent background) for signed report cards.
    Kept in its own table so teacher listings never carry it; only report-card printing reads it."""
    __tablename__ = "teacher_signatures"
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), primary_key=True)
    image: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class AccountSignature(Base):
    """The HM's signature (PNG data URL) — stamped on Notes of Lessons PDFs when they approve them.
    Teachers' signatures stay in teacher_signatures."""
    __tablename__ = "account_signatures"
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)
    image: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class AcademicYear(Base):
    """The school year the HM runs: its label (e.g. 2026-2027) and the start / end dates the HM sets.
    Exactly one row is current; closing it (Academic Year page) promotes students, clears that year's
    Notes of Lessons PDFs and makes the next year current."""
    __tablename__ = "academic_years"
    id: Mapped[int] = mapped_column(primary_key=True)
    label: Mapped[str] = mapped_column(String(9), unique=True)
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    is_current: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class LessonPlan(Base):
    """'Notes of Lessons': a teacher's weekly lesson plan (PDF) for one class + subject, approved by the HM.
    The PDF bytes live in the DB (Render's disk is wiped on redeploy) and are deferred so lists never load them."""
    __tablename__ = "lesson_plans"
    # One plan per teacher: a subject shared by two teachers gets a plan from each
    __table_args__ = (UniqueConstraint("class_id", "subject", "week_start", "teacher_id", name="lesson_plans_class_subject_week_teacher_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    subject: Mapped[str] = mapped_column(String(100))
    academic_year: Mapped[str] = mapped_column(String(9), index=True)
    week_start: Mapped[date] = mapped_column(Date, index=True)  # the Monday of the week
    topic: Mapped[str] = mapped_column(String(200))
    file_name: Mapped[str] = mapped_column(String(200))
    file_size: Mapped[int] = mapped_column(Integer)
    pdf: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)  # pending / approved / returned
    note: Mapped[str | None] = mapped_column(Text, nullable=True)  # HM's reason when returning it
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    # One upload sent to several classes (e.g. the TM and EM sections) shares a batch id, so the HM approves them together
    batch: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)


class Homework(Base):
    """Homework a subject teacher gives one class on a school day; the HM checks it against that day's timetable."""
    __tablename__ = "homework"
    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    subject: Mapped[str] = mapped_column(String(100))
    academic_year: Mapped[str] = mapped_column(String(9), index=True)
    given_on: Mapped[date] = mapped_column(Date, index=True)
    due_on: Mapped[date] = mapped_column(Date)
    details: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    file_ids: Mapped[list | None] = mapped_column(JSON, nullable=True)  # HomeworkFile ids (shared when given to several classes)


class HomeworkFile(Base):
    """An image or PDF attached to homework. Kept until the day after the submit date, at least 2 days (free database
    plan): after that the file bytes are
    deleted (removed_at set) — the homework text stays — and the teacher is told."""
    __tablename__ = "homework_files"
    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    mime: Mapped[str] = mapped_column(String(60))
    size: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True, deferred=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), index=True)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)


class PushSubscription(Base):
    """One device/browser that allowed phone notifications for an account (Web Push)."""
    __tablename__ = "push_subscriptions"
    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    user_agent: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class CeoForm(Base):
    """HM's saved values for the CEO result-analysis forms (10th Form-I, 12th Form-II). Per exam (`term`): manual
    corrections over the calculated numbers. `term` "" holds the year's typed public-exam history for that grade."""
    __tablename__ = "ceo_forms"
    __table_args__ = (UniqueConstraint("academic_year", "grade", "term"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    academic_year: Mapped[str] = mapped_column(String(9), index=True)
    grade: Mapped[int] = mapped_column(Integer)
    term: Mapped[str] = mapped_column(String(40))
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Student(Base):
    __tablename__ = "students"
    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), unique=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="RESTRICT"), index=True)
    registration_no: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    admission_no: Mapped[str | None] = mapped_column(String(50), nullable=True, unique=True)
    emis_no: Mapped[str | None] = mapped_column(String(50), nullable=True)
    umis_no: Mapped[str | None] = mapped_column(String(50), nullable=True)
    gender: Mapped[str | None] = mapped_column(String(20), nullable=True)
    date_of_birth: Mapped[datetime | None] = mapped_column(Date, nullable=True)
    community: Mapped[str | None] = mapped_column(String(40), nullable=True)
    medium: Mapped[str | None] = mapped_column(String(40), nullable=True)
    blood_group: Mapped[str | None] = mapped_column(String(8), nullable=True)
    father_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    mother_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    father_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    mother_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    guardian_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    photo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # "active", or "left" (TC) / "passed_out" (12th) after a new academic year starts, or "blocked" once the HM
    # keeps a class teacher's block; those keep their records but drop out of class lists and lose their login.
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)
    account: Mapped[Account] = relationship()
    school_class: Mapped[AcademicClass] = relationship()


class ClassTeacherAssignment(Base):
    __tablename__ = "class_teacher_assignments"
    # One class teacher per class; a teacher may be class teacher of several classes.
    __table_args__ = (UniqueConstraint("class_id", "academic_year"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    academic_year: Mapped[str] = mapped_column(String(9))


class SubjectTeacherAssignment(Base):
    __tablename__ = "subject_teacher_assignments"
    __table_args__ = (UniqueConstraint("class_id", "subject", "academic_year"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    subject: Mapped[str] = mapped_column(String(100))
    academic_year: Mapped[str] = mapped_column(String(9))


class SubjectCoTeacher(Base):
    """More teachers for a class + subject besides its main subject teacher (SubjectTeacherAssignment), e.g. 6A Tamil
    taken by two teachers on different days. The HM gives each period to one of them in the timetable. Only the main
    teacher enters marks; each teacher gives homework for their own periods and sends their own Notes of Lessons."""
    __tablename__ = "subject_co_teachers"
    __table_args__ = (UniqueConstraint("class_id", "subject", "teacher_id", "academic_year"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    subject: Mapped[str] = mapped_column(String(100))
    academic_year: Mapped[str] = mapped_column(String(9))


class Assessment(Base):
    __tablename__ = "assessments"
    __table_args__ = (UniqueConstraint("class_id", "term", "academic_year"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    term: Mapped[str] = mapped_column(String(60))
    academic_year: Mapped[str] = mapped_column(String(9))
    # Last month (YYYY-MM) of attendance this exam's report shows, counted from June; blank = the month marks were first saved.
    attendance_until: Mapped[str | None] = mapped_column(String(7), nullable=True)
    # Per-exam attendance typed by the class teacher on Enter Marks: the exam period's working days and each
    # student's present days ({student_id: days}, never above working_days). When set, reports use these instead.
    working_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    present_days: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # Class teacher's sign-off for the report cards: who/when, and a fingerprint of the marks they signed.
    # If the marks change afterwards the fingerprint no longer matches and the signature stops showing.
    signed_by: Mapped[int | None] = mapped_column(ForeignKey("teachers.id", ondelete="SET NULL"), nullable=True)
    signed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    signed_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Students see this exam's marks only after the class teacher publishes it (staff always see them).
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    published_by: Mapped[int | None] = mapped_column(ForeignKey("teachers.id", ondelete="SET NULL"), nullable=True)
    # Published to only these student ids; None = the whole class.
    published_students: Mapped[list | None] = mapped_column(JSON, nullable=True)
    # When any of this exam's marks was last written (keeps the in-memory marks cache fresh, services/marks_cache.py)
    marks_changed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class Mark(Base):
    __tablename__ = "marks"
    __table_args__ = (UniqueConstraint("student_id", "assessment_id", "subject"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessments.id", ondelete="CASCADE"), index=True)
    subject: Mapped[str] = mapped_column(String(100))
    score: Mapped[int] = mapped_column(Integer)
    maximum_score: Mapped[int] = mapped_column(Integer, default=100)
    absent: Mapped[bool] = mapped_column(Boolean, default=False)
    # Per-component split of `score`, e.g. {"theory": 62, "practical": 18, "internal": 9}; see services/mark_scheme.py
    components: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    entered_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)


class AttendanceMonth(Base):
    __tablename__ = "attendance_months"
    __table_args__ = (UniqueConstraint("class_id", "month"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    month: Mapped[str] = mapped_column(String(7), index=True)
    total_days: Mapped[int] = mapped_column(Integer)
    locked: Mapped[bool] = mapped_column(Boolean, default=True)
    marked_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    marked_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class AttendanceRecord(Base):
    __tablename__ = "attendance_records"
    __table_args__ = (UniqueConstraint("attendance_month_id", "student_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    attendance_month_id: Mapped[int] = mapped_column(ForeignKey("attendance_months.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    present_days: Mapped[int] = mapped_column(Integer)


class TimetableEntry(Base):
    __tablename__ = "timetable_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    teacher_id: Mapped[int | None] = mapped_column(ForeignKey("teachers.id", ondelete="SET NULL"), nullable=True, index=True)
    weekday: Mapped[int] = mapped_column(Integer)
    period: Mapped[int] = mapped_column(Integer)
    subject: Mapped[str | None] = mapped_column(String(100), nullable=True)
    room: Mapped[str | None] = mapped_column(String(50), nullable=True)
    academic_year: Mapped[str] = mapped_column(String(9))


class Notice(Base):
    __tablename__ = "notices"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    audience: Mapped[str] = mapped_column(String(20), default="all", index=True)
    class_id: Mapped[int | None] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), nullable=True, index=True)
    author_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    # audience "teacher": a notice for one particular teacher (the HM picked them)
    recipient_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), nullable=True, index=True)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), index=True)
    # NoticeFile ids (images / PDFs, max 3); one upload can go with the same notice sent to several classes
    file_ids: Mapped[list | None] = mapped_column(JSON, nullable=True)


class NoticeFile(Base):
    """An image or PDF attached to a portal notice (e.g. an exam timetable). Kept 5 days: after that only the file
    bytes are deleted (removed_at set) — the notice text stays. Never on public website notices."""
    __tablename__ = "notice_files"
    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)  # who uploaded
    name: Mapped[str] = mapped_column(String(200))
    mime: Mapped[str] = mapped_column(String(60))
    size: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True, deferred=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), index=True)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)


class NoticeDismissal(Base):
    """A notice the user closed on their dashboard (it stays in Notices; it just stops showing as an alert)."""
    __tablename__ = "notice_dismissals"
    __table_args__ = (UniqueConstraint("account_id", "notice_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    notice_id: Mapped[int] = mapped_column(ForeignKey("notices.id", ondelete="CASCADE"), index=True)
    dismissed_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class CommitteeMember(Base):
    """An office bearer / member of a school committee shown on the public site (alumni, pta, smc)."""
    __tablename__ = "committee_members"
    id: Mapped[int] = mapped_column(primary_key=True)
    committee: Mapped[str] = mapped_column(String(20), index=True)
    name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(80))
    details: Mapped[str | None] = mapped_column(String(200), nullable=True)
    since: Mapped[date | None] = mapped_column(Date, nullable=True)
    photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class CommitteeInfo(Base):
    """A committee's About / Meetings text, when the HM has changed it from the default."""
    __tablename__ = "committee_info"
    committee: Mapped[str] = mapped_column(String(20), primary_key=True)
    about: Mapped[str | None] = mapped_column(Text, nullable=True)
    meetings: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class CertificateRequest(Base):
    __tablename__ = "certificate_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    certificate_type: Mapped[str] = mapped_column(String(40))
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    decision_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    downloaded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class LeaveRequest(Base):
    """Student leave goes to the class teacher; teacher leave goes to the admin (HM)."""
    __tablename__ = "leave_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    applicant_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    applicant_role: Mapped[str] = mapped_column(String(20), index=True)
    student_id: Mapped[int | None] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), nullable=True, index=True)
    teacher_id: Mapped[int | None] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), nullable=True, index=True)
    class_id: Mapped[int | None] = mapped_column(ForeignKey("classes.id", ondelete="SET NULL"), nullable=True, index=True)
    leave_type: Mapped[str] = mapped_column(String(20))
    from_date: Mapped[datetime] = mapped_column(Date, index=True)
    to_date: Mapped[datetime] = mapped_column(Date, index=True)
    days: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    decision_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Student leave the class teacher forwarded to the HM for advice: None → "with_hm" → "hm_replied"; the class
    # teacher still approves or rejects. Remarks are between the teacher and the HM (never shown to the student).
    forward_state: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    teacher_remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    forwarded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    hm_remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    hm_replied_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class StudentBlock(Base):
    """A student's login being blocked, and the log of who blocked / unblocked / deleted whom.

    The class teacher blocks (TC, long absent, …) → the login is locked at once and the HM decides:
    keep blocked (student leaves the class lists, records kept), unblock, or delete. The teacher may cancel
    while it is still pending. HM deletes made straight from a student's page are logged here too
    (status "deleted"). Name/number/class are copied so the row still reads after the student is deleted."""
    __tablename__ = "student_blocks"
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int | None] = mapped_column(ForeignKey("students.id", ondelete="SET NULL"), nullable=True, index=True)
    student_name: Mapped[str] = mapped_column(String(160))
    registration_no: Mapped[str] = mapped_column(String(50))
    class_code: Mapped[str] = mapped_column(String(12))
    reason: Mapped[str] = mapped_column(String(20))  # tc / long_absent / other / hm_delete
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # pending (with the HM) / kept / unblocked / cancelled (by the teacher) / deleted
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    requested_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    requested_by_name: Mapped[str] = mapped_column(String(160))
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    decided_by_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ComplaintThread(Base):
    __tablename__ = "complaint_threads"
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), unique=True, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class ComplaintMessage(Base):
    __tablename__ = "complaint_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    thread_id: Mapped[int] = mapped_column(ForeignKey("complaint_threads.id", ondelete="CASCADE"), index=True)
    sender_role: Mapped[str] = mapped_column(String(20))
    sender_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class SchoolEvent(Base):
    __tablename__ = "events"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    academic_year: Mapped[str] = mapped_column(String(9))
    event_date: Mapped[datetime | None] = mapped_column(Date, nullable=True)
    is_published: Mapped[bool] = mapped_column(Boolean, default=True)


class GalleryItem(Base):
    __tablename__ = "gallery_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(100), default="General")
    media_type: Mapped[str] = mapped_column(String(20), default="image")
    media_url: Mapped[str] = mapped_column(String(1000))
    is_published: Mapped[bool] = mapped_column(Boolean, default=True)


class PagePost(Base):
    """Admin-authored post shown on a chosen public page (e.g. quarterly exam toppers on Achievements)."""
    __tablename__ = "page_posts"
    id: Mapped[int] = mapped_column(primary_key=True)
    page: Mapped[str] = mapped_column(String(40), index=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Results posts only: the standard (e.g. "10") and the exam's total marks.
    class_label: Mapped[str | None] = mapped_column(String(20), nullable=True)
    total_marks: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_published: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), index=True)
    images: Mapped[list["PagePostImage"]] = relationship(order_by="PagePostImage.sort_order", cascade="all, delete-orphan", lazy="selectin")


class PagePostImage(Base):
    __tablename__ = "page_post_images"
    id: Mapped[int] = mapped_column(primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("page_posts.id", ondelete="CASCADE"), index=True)
    media_url: Mapped[str] = mapped_column(String(1000))
    caption: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # Results posts only: the topper's name and marks obtained.
    student_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    obtained_marks: Mapped[float | None] = mapped_column(Float, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


class ContactMessage(Base):
    __tablename__ = "contact_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    subject: Mapped[str | None] = mapped_column(String(200), nullable=True)
    message: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), index=True)
    read: Mapped[bool] = mapped_column(Boolean, default=False)


class PromotionList(Base):
    """A class teacher's year-end promotion decisions for one class, approved by the HM."""
    __tablename__ = "promotion_lists"
    __table_args__ = (UniqueConstraint("class_id", "academic_year"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    academic_year: Mapped[str] = mapped_column(String(9))  # the year being finished
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft / submitted / returned / approved
    submitted_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)  # HM's reason when sending a list back
    entries: Mapped[list["PromotionEntry"]] = relationship(cascade="all, delete-orphan")


class PromotionEntry(Base):
    __tablename__ = "promotion_entries"
    __table_args__ = (UniqueConstraint("list_id", "student_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    list_id: Mapped[int] = mapped_column(ForeignKey("promotion_lists.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    decision: Mapped[str] = mapped_column(String(20))  # promoted / not_promoted / left / passed_out
    target_class_id: Mapped[int | None] = mapped_column(ForeignKey("classes.id", ondelete="SET NULL"), nullable=True)


class SubjectGroup(Base):
    """A higher-secondary group (e.g. P/C/B/M) and its core subjects; Tamil and English are always added before them.
    `letter` is the section letter its classes use (A → 11A / 11A1, D → 11D / 11D1)."""
    __tablename__ = "subject_groups"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(60), unique=True)
    letter: Mapped[str] = mapped_column(String(2), unique=True)
    subjects: Mapped[list] = mapped_column(JSON)  # [{"subject": "Physics", "practical": true}, ...]
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class OtherSubject(Base):
    """Non-exam subjects/periods the HM adds (Physical Education, Library, Yoga, …) for teachers and timetables."""
    __tablename__ = "other_subjects"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(60), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class MarkSubmission(Base):
    """A subject teacher's verified marks for one class + subject + exam, waiting for the class teacher to accept."""
    __tablename__ = "mark_submissions"
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    academic_year: Mapped[str] = mapped_column(String(9))
    term: Mapped[str] = mapped_column(String(40))
    subject: Mapped[str] = mapped_column(String(60))
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)  # pending / accepted / returned
    entries: Mapped[dict] = mapped_column(JSON)  # {student_id: {"absent": bool, "components": {key: int}}}
    note: Mapped[str | None] = mapped_column(Text, nullable=True)  # class teacher's reason when returning
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
