from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import audit, current_user
from ..models import User
from ..schemas import Credentials, RefreshIn, TokenPair, UserOut, UserPrefs
from ..security import (auth_limiter, create_access_token, create_refresh_token, decode_token, hash_password,
                        verify_password)

router = APIRouter(prefix="/auth", tags=["auth"])
_DUMMY_HASH = hash_password("dummy-password-for-timing")


def _pair(uid: int) -> TokenPair:
    return TokenPair(access_token=create_access_token(uid), refresh_token=create_refresh_token(uid))


@router.post("/register", response_model=TokenPair, status_code=201, dependencies=[Depends(auth_limiter)])
def register(body: Credentials, db: Session = Depends(get_db)):
    user = User(email=body.email.lower(), password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    audit(db, user.id, "register")
    return _pair(user.id)


@router.post("/login", response_model=TokenPair, dependencies=[Depends(auth_limiter)])
def login(body: Credentials, db: Session = Depends(get_db)):
    user = db.query(User).filter_by(email=body.email.lower()).first()
    ok = verify_password(body.password, user.password_hash if user else _DUMMY_HASH)  # constant-ish time
    if not user or not ok:
        audit(db, user.id if user else None, "login_failed")
        raise HTTPException(401, "Incorrect email or password")
    audit(db, user.id, "login")
    return _pair(user.id)


@router.post("/refresh", response_model=TokenPair, dependencies=[Depends(auth_limiter)])
def refresh(body: RefreshIn, db: Session = Depends(get_db)):
    uid = decode_token(body.refresh_token, "refresh")
    if not db.get(User, uid):
        raise HTTPException(401, "User no longer exists")
    return _pair(uid)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.patch("/me", response_model=UserOut)
def prefs(body: UserPrefs, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.email_notifications = body.email_notifications
    db.commit()
    return user
