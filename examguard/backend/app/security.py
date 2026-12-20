import hashlib
import secrets
from datetime import timedelta
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Cookie, Depends, HTTPException
from sqlalchemy.orm import Session
from .database import get_db
from .models import AuthSession, User, now

hasher = PasswordHasher()


def check_password(stored: str, password: str) -> bool:
    try:
        return hasher.verify(stored, password)
    except VerificationError:
        return False


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, user: User) -> str:
    token = secrets.token_urlsafe(32)  # only its hash is stored
    db.add(AuthSession(token_hash=digest(token), user_id=user.id,
                       expires_at=now() + timedelta(hours=8)))
    return token


def current_user(session: str | None = Cookie(None), db: Session = Depends(get_db)) -> User:
    row = db.get(AuthSession, digest(session)) if session else None
    user = db.get(User, row.user_id) if row and row.expires_at > now() else None
    if not user or user.status != "active":
        raise HTTPException(401, "Please log in")
    return user


def require(*roles: str):
    def guard(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(403, "Not allowed")
        return user
    return guard
