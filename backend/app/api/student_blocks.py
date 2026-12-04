"""Blocking a student's login: the class teacher blocks (TC, long absent, …), the HM decides.

A block locks the login straight away (the student sees "contact your class teacher" at sign-in) while the
student stays in the class lists. The HM then keeps the block (student leaves the class lists, records kept),
unblocks, or deletes the student. Only the HM can delete; every block/unblock/delete is kept in `student_blocks`.
"""
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models.entities import Account, AcademicClass, Student, StudentBlock
from app.services.permissions import assigned_classes, is_class_teacher_of, teacher_profile
from app.services.push import admins, class_teachers_of, notify

router = APIRouter(tags=["Student blocks"])

REASONS = {"tc": "TC taken", "long_absent": "Long absent", "other": "Other", "hm_delete": "Deleted by HM"}
OPEN = ("pending", "kept")  # statuses that keep the login locked
BLOCKED_LOGIN_MESSAGE = "You do not have access. Please contact your class teacher."


class BlockIn(BaseModel):
    reason: Literal["tc", "long_absent", "other"]
    note: str | None = Field(default=None, max_length=500)


class BlockDecisionIn(BaseModel):
    decision: Literal["keep", "unblock", "delete"]
    note: str | None = Field(default=None, max_length=500)


def open_block(db: Session, student_id: int) -> StudentBlock | None:
    return db.query(StudentBlock).filter(StudentBlock.student_id == student_id, StudentBlock.status.in_(OPEN)).first()


def is_login_blocked(db: Session, account: Account) -> bool:
    """A student whose login is locked by a block (the login page shows BLOCKED_LOGIN_MESSAGE)."""
    if account.role != "student" or account.is_active: return False
    student = db.query(Student).filter_by(account_id=account.id).first()
    return bool(student and open_block(db, student.id))


def open_blocks_by_student(db: Session, student_ids) -> dict[int, StudentBlock]:
    ids = list(student_ids)
    if not ids: return {}
    return {b.student_id: b for b in db.query(StudentBlock).filter(StudentBlock.student_id.in_(ids), StudentBlock.status.in_(OPEN))}


def block_brief(block: StudentBlock | None) -> dict | None:
    if not block: return None
    return {"id": block.id, "status": block.status, "reason": block.reason, "reason_label": REASONS.get(block.reason, block.reason),
            "note": block.note, "requested_by_name": block.requested_by_name, "created_at": block.created_at}


def block_out(block: StudentBlock) -> dict:
    return {**block_brief(block), "student_id": block.student_id, "student_name": block.student_name,
            "registration_no": block.registration_no, "class_code": block.class_code,
            "decided_by_name": block.decided_by_name, "decision_note": block.decision_note, "decided_at": block.decided_at}


def log_block(student: Student, account: Account, reason: str, note: str | None, status: str) -> StudentBlock:
    return StudentBlock(student_id=student.id, student_name=student.account.full_name, registration_no=student.registration_no,
                        class_code=student.school_class.code, reason=reason, note=(note or "").strip() or None, status=status,
                        requested_by=account.id, requested_by_name=account.full_name)


def remove_student(db: Session, student: Student) -> None:
    """Delete a student with their login; marks, attendance and requests go via ON DELETE CASCADE."""
    login = student.account
    db.delete(student); db.flush(); db.delete(login)


def own_class_teacher(db: Session, account: Account, cls: AcademicClass) -> None:
    if account.role == "teacher" and not is_class_teacher_of(db, teacher_profile(db, account), cls):
        raise HTTPException(403, "Only the class teacher can do this")


@router.get("/student-blocks", summary="Blocked students and the block/delete log (HM: all; class teacher: own classes)")
def list_blocks(status: str | None = None, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    query = db.query(StudentBlock)
    if account.role == "teacher":
        codes = [c.code for c in assigned_classes(db, teacher_profile(db, account))] or ["-"]
        query = query.filter(StudentBlock.class_code.in_(codes))
    if status: query = query.filter(StudentBlock.status.in_(status.split(",")))
    return [block_out(b) for b in query.order_by(StudentBlock.id.desc()).limit(500).all()]


@router.post("/students/{student_id}/block", status_code=201, summary="Block a student's login (class teacher → HM decides)")
def block_student(student_id: int, data: BlockIn, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin", "teacher"))):
    student = db.get(Student, student_id)
    if not student or student.status != "active": raise HTTPException(404, "Student not found")
    own_class_teacher(db, account, student.school_class)
    if open_block(db, student.id): raise HTTPException(409, "This student is already blocked")
    if data.reason == "other" and not (data.note or "").strip(): raise HTTPException(422, "Please write the reason")
    # The HM's own block needs no approval, so it is kept straight away.
    by_hm = account.role == "admin"
    block = log_block(student, account, data.reason, data.note, "kept" if by_hm else "pending")
    if by_hm:
        block.decided_by, block.decided_by_name, block.decided_at = account.id, account.full_name, datetime.utcnow()
        student.status = "blocked"
    student.account.is_active = False
    db.add(block); db.commit()
    if not by_hm:
        notify(db, admins(db), "Student blocked — your decision", f"{block.student_name} ({block.class_code}) · {REASONS[block.reason]}"
               + (f" · {block.note}" if block.note else ""), "/admin/blocked-students", tag=f"block-{block.id}")
    return block_out(block)


@router.post("/student-blocks/{block_id}/cancel", summary="Class teacher takes back a block the HM has not decided yet")
def cancel_block(block_id: int, db: Session = Depends(get_db), account: Account = Depends(require_roles("teacher"))):
    block = db.get(StudentBlock, block_id)
    student = db.get(Student, block.student_id) if block and block.student_id else None
    if not block or not student: raise HTTPException(404, "Block not found")
    own_class_teacher(db, account, student.school_class)
    if block.status != "pending": raise HTTPException(409, "The HM has already decided on this block")
    block.status = "cancelled"; block.decided_by, block.decided_by_name, block.decided_at = account.id, account.full_name, datetime.utcnow()
    student.account.is_active = True
    db.commit()
    return block_out(block)


@router.post("/student-blocks/{block_id}/decision", summary="HM: keep blocked, unblock, or delete the student")
def decide_block(block_id: int, data: BlockDecisionIn, db: Session = Depends(get_db), account: Account = Depends(require_roles("admin"))):
    block = db.get(StudentBlock, block_id)
    student = db.get(Student, block.student_id) if block and block.student_id else None
    if not block or not student: raise HTTPException(404, "Block not found")
    if block.status not in OPEN: raise HTTPException(409, "This block is already closed")
    if data.decision == "keep" and block.status == "kept": raise HTTPException(409, "Already kept blocked")
    class_id = student.class_id
    block.decided_by, block.decided_by_name, block.decided_at = account.id, account.full_name, datetime.utcnow()
    block.decision_note = (data.note or "").strip() or None
    if data.decision == "keep":
        block.status = "kept"; student.status = "blocked"
    elif data.decision == "unblock":
        block.status = "unblocked"; student.status = "active"; student.account.is_active = True
    else:
        block.status = "deleted"; block.student_id = None; remove_student(db, student)
    db.commit()
    verb = {"keep": "kept blocked", "unblock": "unblocked", "delete": "deleted"}[data.decision]
    notify(db, class_teachers_of(db, class_id), f"HM {verb} a student", f"{block.student_name} ({block.class_code})", "/teacher/students", tag=f"block-{block.id}")
    return block_out(block)
