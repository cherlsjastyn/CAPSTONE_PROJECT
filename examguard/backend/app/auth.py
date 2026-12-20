import os
from datetime import timedelta
from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from .database import get_db
from .models import AuditLog, AuthSession, Section, StudentProfile, User, now
from .security import check_password, current_user, digest, hasher, start_session

router = APIRouter(prefix="/api/auth", tags=["auth"])


class Register(BaseModel):
    student_no: str = Field(min_length=3, max_length=30)
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=8, max_length=128)
    section_id: int


class Login(BaseModel):
    login_id: str = Field(max_length=100)
    password: str = Field(max_length=128)


def public(user: User):
    return {"id": user.id, "login_id": user.login_id, "full_name": user.full_name,
            "role": user.role, "status": user.status}


@router.get("/sections")
def sections(db: Session = Depends(get_db)):
    return [{"id": s.id, "name": s.name, "school_year": s.school_year}
            for s in db.scalars(select(Section))]


@router.post("/register", status_code=201)
def register(data: Register, db: Session = Depends(get_db)):
    if not db.get(Section, data.section_id):
        raise HTTPException(400, "Unknown section")
    user = User(login_id=data.student_no.strip(), full_name=data.full_name.strip(),
                password_hash=hasher.hash(data.password), role="student")
    try:
        db.add(user)
        db.flush()
        db.add(StudentProfile(user_id=user.id, section_id=data.section_id))
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "That student number is already registered")
    return public(user)


@router.post("/login")
def login(data: Login, response: Response, db: Session = Depends(get_db)):
    failures = db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.actor == data.login_id, AuditLog.action == "login_failed",
        AuditLog.created_at > now() - timedelta(minutes=15)))
    if failures >= 5:
        raise HTTPException(429, "Too many attempts. Try again in 15 minutes")
    user = db.scalar(select(User).where(User.login_id == data.login_id))
    if not user or not check_password(user.password_hash, data.password):
        db.add(AuditLog(actor=data.login_id, action="login_failed"))
        db.commit()
        raise HTTPException(401, "Wrong ID or password")
    if user.status != "active":
        raise HTTPException(403, f"Account is {user.status}")
    token = start_session(db, user)
    db.add(AuditLog(actor=user.login_id, action="login"))
    db.commit()
    response.set_cookie("session", token, httponly=True, samesite="lax", max_age=8 * 3600,
                        secure=os.getenv("COOKIE_SECURE") == "true")
    return public(user)


@router.get("/me")
def me(user: User = Depends(current_user)):
    return public(user)


@router.post("/logout", status_code=204)
def logout(response: Response, session: str | None = Cookie(None), db: Session = Depends(get_db)):
    row = db.get(AuthSession, digest(session)) if session else None
    if row:
        db.delete(row)
        db.commit()
    response.delete_cookie("session")
