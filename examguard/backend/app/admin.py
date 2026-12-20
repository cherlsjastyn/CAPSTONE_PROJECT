from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from .auth import public
from .database import get_db
from .models import AuditLog, AuthSession, Section, Setting, User
from .monitor import LIMITS, load_rules
from .security import hasher, require

router = APIRouter(prefix="/api/admin", tags=["admin"])
admin_only = require("admin")


class NewSection(BaseModel):
    name: str = Field(min_length=1, max_length=50)
    school_year: str = Field(min_length=9, max_length=9)


class NewStaff(BaseModel):
    email: str = Field(min_length=5, max_length=100)
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["faculty", "admin"]


class UserChange(BaseModel):
    status: Literal["active", "disabled"] | None = None
    new_password: str | None = Field(None, min_length=8, max_length=128)


def save(db: Session, row, admin: User, action: str, target: str):
    try:
        db.add(row)
        db.add(AuditLog(actor=admin.login_id, action=action, target=target))
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "Already exists")


@router.post("/sections", status_code=201)
def add_section(data: NewSection, admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    section = Section(**data.model_dump())
    save(db, section, admin, "add_section", data.name)
    return {"id": section.id}


@router.post("/staff", status_code=201)
def add_staff(data: NewStaff, admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    user = User(login_id=data.email, full_name=data.full_name, role=data.role,
                status="active", password_hash=hasher.hash(data.password))
    save(db, user, admin, "add_staff", data.email)
    return public(user)


@router.get("/users")
def users(status: str | None = None, page: int = 1,
          admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    query = select(User).order_by(User.created_at).offset((max(page, 1) - 1) * 50).limit(50)
    if status:
        query = query.where(User.status == status)
    return [public(u) for u in db.scalars(query)]


@router.patch("/users/{user_id}")
def change_user(user_id: str, data: UserChange,
                admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    if user.id == admin.id and data.status == "disabled":
        raise HTTPException(400, "You cannot disable yourself")
    if data.status:
        user.status = data.status
    if data.new_password:
        user.password_hash = hasher.hash(data.new_password)
    if data.status == "disabled" or data.new_password:
        db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
    save(db, user, admin, "change_user", user.login_id)
    return public(user)


class RulesIn(BaseModel):
    values: dict[str, int]


@router.get("/settings")
def get_settings(admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    return {"values": load_rules(db), "limits": LIMITS}


@router.put("/settings")
def put_settings(data: RulesIn, admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    for k, v in data.values.items():
        if k not in LIMITS or not LIMITS[k][0] <= v <= LIMITS[k][1]:
            raise HTTPException(400, f"{k} must be between {LIMITS.get(k, ('?', '?'))[0]} and {LIMITS.get(k, ('?', '?'))[1]}")
    merged = {**load_rules(db), **data.values}
    if merged["object_hits"] > merged["object_window"]:
        raise HTTPException(400, "object_hits cannot be larger than object_window")
    row = db.get(Setting, "rules") or Setting(key="rules")
    row.value = {k: merged[k] for k in LIMITS}
    save(db, row, admin, "change_settings", "rules")
    return {"values": row.value}


@router.get("/audit")
def audit(page: int = 1, admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    rows = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).offset((max(page, 1) - 1) * 50).limit(50))
    return [{"actor": r.actor, "action": r.action, "target": r.target, "created_at": r.created_at} for r in rows]
