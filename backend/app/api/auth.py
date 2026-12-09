import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import current_account, require_roles
from app.core.security import create_access_token, hash_password, verify_password
from app.models.entities import Account, EmailOtp, LoginLock
from app.models.entities import Student
from app.schemas.common import (
    ChangePasswordIn, ChangeUsernameIn, EmailCodeIn, EmailVerifyIn, ForgotPasswordIn, LoginIn, ResetPasswordIn, TokenOut,
)
from app.services.mailer import email_enabled, send_mail
from app.services.turnstile import require_human

router = APIRouter(prefix="/auth", tags=["Authentication"])


def normalize_name(name: str) -> str:
    """Names compare ignoring case and extra spaces: "  Sathya  b " == "SATHYA B"."""
    return " ".join((name or "").split()).lower()


def teachers_named(db: Session, name: str) -> list[Account]:
    """Active teacher accounts whose full name matches — teachers sign in with their name."""
    wanted = normalize_name(name)
    return [a for a in db.query(Account).filter_by(role="teacher", is_active=True) if normalize_name(a.full_name) == wanted]


LOCK_AFTER = 3  # wrong passwords in a row
LOCK_MINUTES = 10


def _locked_message(until: datetime) -> str:
    minutes = max(1, -(-int((until - datetime.utcnow()).total_seconds()) // 60))
    return f"Too many wrong passwords. This account is locked — try again in {minutes} minute{'s' if minutes != 1 else ''}."


def _check_not_locked(db: Session, account: Account) -> None:
    lock = db.get(LoginLock, account.id)
    if lock and lock.locked_until and datetime.utcnow() < lock.locked_until:
        raise HTTPException(status_code=429, detail=_locked_message(lock.locked_until))


def _wrong_password(db: Session, account: Account) -> None:
    """Count a wrong password; the 3rd in a row locks the account for 10 minutes."""
    now = datetime.utcnow()
    lock = db.get(LoginLock, account.id) or LoginLock(account_id=account.id, failed=0)
    if lock.locked_until and now >= lock.locked_until:
        lock.failed, lock.locked_until = 0, None
    lock.failed = (lock.failed or 0) + 1
    if lock.failed >= LOCK_AFTER:
        lock.failed, lock.locked_until = 0, now + timedelta(minutes=LOCK_MINUTES)
    db.add(lock)
    db.commit()
    if lock.locked_until:
        raise HTTPException(status_code=429, detail=_locked_message(lock.locked_until))
    left = LOCK_AFTER - lock.failed
    raise HTTPException(status_code=401, detail=f"Invalid username or password. {left} tr{'y' if left == 1 else 'ies'} left before the account is locked for {LOCK_MINUTES} minutes.")


def clear_login_lock(db: Session, account: Account) -> None:
    """Right password or a password reset: start counting from zero (caller commits)."""
    db.query(LoginLock).filter_by(account_id=account.id).delete()


@router.post("/login", response_model=TokenOut, summary="Sign in and receive a JWT")
def login(data: LoginIn, db: Session = Depends(get_db)):
    require_human(data.turnstile_token)
    # Postgres compares case-sensitively (MySQL did not), so keep logins case-insensitive explicitly.
    login_id = data.username.strip()
    account = db.query(Account).filter(func.lower(Account.username) == login_id.lower()).first()
    if not account:
        # Teachers sign in with their name (their Staff ID still works too).
        named = teachers_named(db, login_id)
        if len(named) > 1:
            raise HTTPException(status_code=401, detail="More than one teacher has this name. Sign in with your Staff ID instead.")
        account = named[0] if named else None
    if not account:
        # Students may also sign in with their admission number, which is shorter than the register number.
        student = db.query(Student).filter(func.lower(Student.admission_no) == login_id.lower()).first()
        account = student.account if student else None
    if not account:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    # While locked even the right password is refused, so guessing can't continue.
    _check_not_locked(db, account)
    if not verify_password(data.password, account.password_hash):
        _wrong_password(db, account)
    if db.get(LoginLock, account.id):
        clear_login_lock(db, account)
        db.commit()
    if not account.is_active:
        # Only after the right password, so the message never tells strangers which logins exist.
        from app.api.student_blocks import BLOCKED_LOGIN_MESSAGE, is_login_blocked
        if is_login_blocked(db, account): raise HTTPException(status_code=403, detail=BLOCKED_LOGIN_MESSAGE)
        raise HTTPException(status_code=401, detail="Invalid username or password")
    # Each login page is for its own role only (admin page: HM, teacher page: teachers, student page: students).
    if data.role and account.role != data.role:
        page = {"admin": "Admin", "teacher": "Teacher", "student": "Student"}
        raise HTTPException(status_code=403, detail=f"This is the {page[data.role]} login. Please sign in from the {page.get(account.role, account.role)} login page.")
    if account.role == "student" and data.class_code:
        student = db.query(Student).filter_by(account_id=account.id).first()
        if not student or student.school_class.code != data.class_code:
            raise HTTPException(status_code=401, detail="Student registration and selected class do not match")
    token = create_access_token(subject=str(account.id), role=account.role)
    return {"access_token": token, "user": account_out(account)}


def account_out(account: Account) -> dict:
    return {"id": account.id, "username": account.username, "role": account.role, "full_name": account.full_name,
            "is_active": account.is_active, "password_is_default": bool(account.password_is_default),
            "email": account.email}


@router.get("/me", summary="Get the signed-in account")
def me(account: Account = Depends(current_account)):
    return account_out(account)


@router.post("/logout", summary="Sign out from the client")
def logout(_: Account = Depends(current_account)):
    # JWTs are stateless; clients must discard the token. It expires automatically.
    return {"logged_out": True, "message": "Discard the access token on the client."}


@router.post("/change-username", summary="HM changes their own Staff ID (sign-in ID)")
def change_username(data: ChangeUsernameIn, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin"))):
    if not verify_password(data.password, account.password_hash):
        raise HTTPException(status_code=400, detail="Password is incorrect")
    new = data.new_username.strip()
    if new.lower() == account.username.lower():
        raise HTTPException(status_code=422, detail="That is already your Staff ID")
    if db.query(Account).filter(func.lower(Account.username) == new.lower(), Account.id != account.id).first() or teachers_named(db, new):
        raise HTTPException(status_code=409, detail=f"{new} is already used by another account")
    account.username = new
    db.commit()
    return {"changed": True, "user": account_out(account)}


@router.post("/change-password", summary="Change your own password")
def change_password(data: ChangePasswordIn, db: Session = Depends(get_db), account: Account = Depends(current_account)):
    # 400 (not 401): a wrong current password must not sign the user out of the portal.
    if not verify_password(data.old_password, account.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if data.new_password == data.old_password:
        raise HTTPException(status_code=422, detail="The new password must be different from the current one")
    account.password_hash = hash_password(data.new_password)
    account.password_is_default = False
    db.commit()
    return {"changed": True, "user": account_out(account)}


# ---- Email one-time codes: HM / teachers reset a forgotten password, and verify the email they add ----
OTP_MINUTES = 10
OTP_TRIES = 5
OTP_RESEND_SECONDS = 60


def _code_hash(account_id: int, code: str) -> str:
    return hmac.new(settings.jwt_secret_key.encode(), f"{account_id}:{code}".encode(), hashlib.sha256).hexdigest()


def mask_email(email: str) -> str:
    """jawahar200114@gmail.com -> ja***14@gmail.com, so the login page never shows the full address."""
    name, _, domain = email.partition("@")
    return f"{name[:2]}***{name[-2:] if len(name) > 4 else ''}@{domain}"


def _send_code(db: Session, account: Account, purpose: str, email: str) -> None:
    if not email_enabled():
        raise HTTPException(status_code=503, detail="Email sending is not set up yet. Please contact the HM.")
    now = datetime.utcnow()
    last = (db.query(EmailOtp).filter_by(account_id=account.id, purpose=purpose)
            .order_by(EmailOtp.created_at.desc()).first())
    if last and not last.used_at and (now - last.created_at).total_seconds() < OTP_RESEND_SECONDS:
        raise HTTPException(status_code=429, detail="A code was just sent. Please wait a minute before asking again.")
    # Only the newest code works.
    db.query(EmailOtp).filter_by(account_id=account.id, purpose=purpose, used_at=None).update({"used_at": now})
    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(EmailOtp(account_id=account.id, purpose=purpose, email=email, code_hash=_code_hash(account.id, code),
                    attempts=0, expires_at=now + timedelta(minutes=OTP_MINUTES), created_at=now))
    db.commit()
    what = "reset your portal password" if purpose == "reset" else "confirm this email for your portal account"
    body = (f"Dear {account.full_name},\n\n"
            f"Your code to {what} is: {code}\n\n"
            f"It is valid for {OTP_MINUTES} minutes. Do not share it with anyone.\n"
            f"If you did not ask for this, you can ignore this mail.\n\n"
            f"GHSS Kangayampalayam school portal")
    if not send_mail(email, f"{code} is your GHSS portal code", body):
        raise HTTPException(status_code=502, detail="Could not send the email right now. Please try again in a few minutes.")


def _check_code(db: Session, account: Account, purpose: str, code: str, email: str | None = None) -> EmailOtp:
    """400 (never 401, so a signed-in user isn't logged out) for a missing, expired, used-up or wrong code."""
    otp = (db.query(EmailOtp).filter_by(account_id=account.id, purpose=purpose, used_at=None)
           .order_by(EmailOtp.created_at.desc()).first())
    if not otp or (email and otp.email != email):
        raise HTTPException(status_code=400, detail="No code was sent for this. Ask for a new code.")
    if datetime.utcnow() > otp.expires_at:
        raise HTTPException(status_code=400, detail="This code has expired. Ask for a new code.")
    if otp.attempts >= OTP_TRIES:
        raise HTTPException(status_code=400, detail="Too many wrong tries. Ask for a new code.")
    if not hmac.compare_digest(otp.code_hash, _code_hash(account.id, code.strip())):
        otp.attempts += 1
        db.commit()
        left = OTP_TRIES - otp.attempts
        raise HTTPException(status_code=400, detail=f"Wrong code. {left} tr{'y' if left == 1 else 'ies'} left." if left else "Too many wrong tries. Ask for a new code.")
    return otp


def _staff_account(db: Session, login_id: str, role: str) -> Account:
    """The HM / teacher a "Forgot password?" is for: Staff ID, or a teacher's name (same as sign-in)."""
    login_id = login_id.strip()
    account = db.query(Account).filter(func.lower(Account.username) == login_id.lower()).first()
    if not account and role == "teacher":
        named = teachers_named(db, login_id)
        if len(named) > 1:
            raise HTTPException(status_code=400, detail="More than one teacher has this name. Use your Staff ID instead.")
        account = named[0] if named else None
    if not account or not account.is_active or account.role != role:
        who = "teacher with this name or Staff ID" if role == "teacher" else "admin account with this Staff ID"
        raise HTTPException(status_code=404, detail=f"No {who}.")
    return account


@router.post("/forgot-password", summary="HM / teacher: email a code to reset a forgotten password")
def forgot_password(data: ForgotPasswordIn, db: Session = Depends(get_db)):
    require_human(data.turnstile_token)
    account =_staff_account(db, data.login, data.role)
    if not account.email:
        help_ = "Please contact the HM." if data.role == "teacher" else "Please contact the portal support."
        raise HTTPException(status_code=400, detail=f"No email is saved for this account. {help_}")
    _send_code(db, account, "reset", account.email)
    return {"sent_to": mask_email(account.email), "minutes": OTP_MINUTES}


@router.post("/reset-password", summary="HM / teacher: set a new password with the emailed code")
def reset_password(data: ResetPasswordIn, db: Session = Depends(get_db)):
    account = _staff_account(db, data.login, data.role)
    otp = _check_code(db, account, "reset", data.code)
    otp.used_at = datetime.utcnow()
    account.password_hash = hash_password(data.new_password)
    account.password_is_default = False
    clear_login_lock(db, account)  # a locked-out HM / teacher can sign in again straight after resetting
    db.commit()
    return {"changed": True}


def _clean_email(db: Session, account: Account, email: str) -> str:
    email = email.strip().lower()
    taken = db.query(Account).filter(func.lower(Account.email) == email, Account.id != account.id).first()
    if taken:
        raise HTTPException(status_code=409, detail="This email is already used by another account.")
    return email


@router.post("/email/send-code", summary="HM / teacher: email a code to confirm the email being added")
def email_send_code(data: EmailCodeIn, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    email = _clean_email(db, account, data.email)
    _send_code(db, account, "verify", email)
    return {"sent_to": email, "minutes": OTP_MINUTES}


@router.post("/email/verify", summary="HM / teacher: save the email after entering its code")
def email_verify(data: EmailVerifyIn, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    email = _clean_email(db, account, data.email)
    otp = _check_code(db, account, "verify", data.code, email=email)
    otp.used_at = datetime.utcnow()
    account.email = email
    db.commit()
    return {"saved": True, "user": account_out(account)}
