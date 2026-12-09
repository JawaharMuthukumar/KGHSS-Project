import re
from datetime import date, datetime
from typing import Annotated, Any

from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from pydantic import EmailStr


def _check_mobile(value: str | None) -> str | None:
    """Mobile numbers are exactly 10 digits; a blank value means "not given"."""
    if value is None or not value.strip(): return None
    value = value.strip()
    if not re.fullmatch(r"\d{10}", value): raise ValueError("Mobile number must be exactly 10 digits")
    return value


MobileNo = Annotated[str | None, AfterValidator(_check_mobile)]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=128)
    class_code: str | None = None
    # The login page used; when given, only accounts of that role may sign in there.
    role: str | None = Field(default=None, pattern=r"^(admin|teacher|student)$")
    turnstile_token: str | None = Field(default=None, max_length=4096)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict[str, Any]


class TeacherCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    subject: str = Field(min_length=1, max_length=100)
    phone: MobileNo = None
    password: str = Field(min_length=8, max_length=128)


class TeacherUpdate(BaseModel):
    full_name: str | None = None
    subject: str | None = None
    phone: MobileNo = None
    is_active: bool | None = None


class StudentCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    class_code: str
    password: str = Field(min_length=8, max_length=128)
    registration_no: str | None = None
    admission_no: str | None = None
    emis_no: str | None = None
    umis_no: str | None = None
    gender: str | None = None
    date_of_birth: date | None = None
    community: str | None = None
    medium: str | None = None
    blood_group: str | None = None
    father_name: str | None = None
    mother_name: str | None = None
    father_phone: MobileNo = None
    mother_phone: MobileNo = None
    guardian_phone: MobileNo = None
    address: str | None = None


class StudentUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    admission_no: str | None = None
    emis_no: str | None = None
    gender: str | None = None
    date_of_birth: date | None = None
    community: str | None = None
    medium: str | None = None
    blood_group: str | None = None
    father_name: str | None = None
    mother_name: str | None = None
    father_phone: MobileNo = None
    mother_phone: MobileNo = None
    address: str | None = None


class StudentSelfUpdate(BaseModel):
    """The few profile fields a student may correct themselves; everything else stays with the school."""
    date_of_birth: date | None = None
    blood_group: str | None = Field(default=None, max_length=10)
    father_name: str | None = Field(default=None, max_length=160)
    mother_name: str | None = Field(default=None, max_length=160)
    address: str | None = Field(default=None, max_length=500)


class ClassIn(BaseModel):
    code: str = Field(min_length=2, max_length=12)
    grade: int = Field(ge=1, le=12)
    section: str = Field(min_length=1, max_length=40)
    group_name: str | None = None
    academic_year: str = Field(min_length=4, max_length=9)


class ClassTeacherIn(BaseModel):
    teacher_id: int


class SubjectTeacherIn(BaseModel):
    teacher_id: int
    subject: str


class MarksIn(BaseModel):
    academic_year: str = Field(min_length=4, max_length=9)
    students: dict[str, dict[str, dict[str, Any]]]
    # Exam attendance (optional): working days of the exam period and present days per student id.
    working_days: int | None = Field(default=None, ge=1, le=366)
    present_days: dict[str, int | None] | None = None


class AttendanceIn(BaseModel):
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    total_days: int = Field(ge=1, le=31)
    records: dict[int, int]


class TimetableEntryIn(BaseModel):
    weekday: int = Field(ge=0, le=4)  # Mon-Fri only
    period: int = Field(ge=1, le=8)
    subject: str | None = None
    teacher_id: int | None = None
    class_code: str | None = None
    room: str | None = None


class TimetableIn(BaseModel):
    academic_year: str
    entries: list[TimetableEntryIn]


class NoticeTarget(BaseModel):
    class_code: str
    subject: str | None = None  # a subject teacher's notice: the title is prefixed "Subject: "


class NoticeIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    body: str = Field(min_length=1)
    audience: str = "all"
    class_code: str | None = None
    # Several classes at once: one class notice per class (students of those classes only)
    targets: list[NoticeTarget] | None = Field(default=None, max_length=40)
    # HM only: particular teachers (Teacher ids) — each gets the notice privately
    teacher_ids: list[int] | None = Field(default=None, max_length=100)
    # Uploaded notice files (POST /notices/files), at most 3; not for website notices
    file_ids: list[int] | None = Field(default=None, max_length=3)


class NoticeUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    body: str | None = Field(default=None, min_length=1)
    audience: str | None = None
    class_code: str | None = None
    file_ids: list[int] | None = Field(default=None, max_length=3)


class CertificateIn(BaseModel):
    certificate_type: str = Field(pattern=r"^(attendance|bonafide|conduct)$")
    note: str | None = None


class DecisionIn(BaseModel):
    approve: bool
    note: str | None = None


class LeaveRequestIn(BaseModel):
    # Students: normal | od.  Teachers: personal | sick | od.  Checked per role in the handler.
    leave_type: str = Field(pattern=r"^(normal|od|personal|sick)$")
    from_date: date
    to_date: date
    reason: str = Field(min_length=3, max_length=2000)


class ComplaintMessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


class EventIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    description: str | None = None
    academic_year: str
    event_date: date | None = None
    is_published: bool = True


class EventUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = None
    academic_year: str | None = None
    event_date: date | None = None
    is_published: bool | None = None


class GalleryIn(BaseModel):
    event_id: int | None = None
    title: str = Field(min_length=1, max_length=200)
    category: str = "General"
    media_type: str = "image"
    media_url: str = Field(min_length=1, max_length=1000)
    is_published: bool = True


class PublicContactIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: MobileNo = None
    subject: str | None = Field(default=None, max_length=200)
    message: str = Field(min_length=5, max_length=5000)
    turnstile_token: str | None = Field(default=None, max_length=4096)


class ChangeUsernameIn(BaseModel):
    # Letters, digits and - / _ . only, so it is easy to type on a phone.
    new_username: str = Field(min_length=3, max_length=40, pattern=r"^\s*[A-Za-z0-9][A-Za-z0-9/_.-]*\s*$")
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordIn(BaseModel):
    old_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


OTP_PATTERN = r"^\s*\d{6}\s*$"


class ForgotPasswordIn(BaseModel):
    """HM / teacher login page "Forgot password?": login = Staff ID or (teachers) name."""
    login: str = Field(min_length=1, max_length=160)
    role: str = Field(pattern=r"^(admin|teacher)$")
    # Only checked on /forgot-password (it sends the mail); /reset-password is guarded by the emailed code.
    turnstile_token: str | None = Field(default=None, max_length=4096)


class ResetPasswordIn(ForgotPasswordIn):
    code: str = Field(pattern=OTP_PATTERN)
    new_password: str = Field(min_length=8, max_length=128)


class EmailCodeIn(BaseModel):
    email: EmailStr


class EmailVerifyIn(EmailCodeIn):
    code: str = Field(pattern=OTP_PATTERN)


class HealthOut(BaseModel):
    status: str
    database: str
