from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import audit, current_user, user_from_token
from ..models import User, new_token_key
from ..schemas import Credentials, RefreshIn, TokenPair, UserOut, UserPrefs
from ..security import (auth_limiter, check_account_attempts, create_access_token, create_refresh_token, hash_password,
                        verify_password)

router = APIRouter(prefix="/auth", tags=["auth"])
_DUMMY_HASH = hash_password("dummy-password-for-timing")


def _pair(user: User) -> TokenPair:
    return TokenPair(access_token=create_access_token(user.id, user.token_key),
                     refresh_token=create_refresh_token(user.id, user.token_key))


@router.post("/register", response_model=TokenPair, status_code=201, dependencies=[Depends(auth_limiter)])
def register(body: Credentials, db: Session = Depends(get_db)):
    user = User(email=body.email.lower(), password_hash=hash_password(body.password), token_key=new_token_key())
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    audit(db, user.id, "register")
    return _pair(user)


@router.post("/login", response_model=TokenPair, dependencies=[Depends(auth_limiter)])
def login(body: Credentials, db: Session = Depends(get_db)):
    check_account_attempts(body.email)
    user = db.query(User).filter_by(email=body.email.lower()).first()
    ok = verify_password(body.password, user.password_hash if user else _DUMMY_HASH)  # constant-ish time
    if not user or not ok:
        audit(db, user.id if user else None, "login_failed")
        raise HTTPException(401, "Incorrect email or password")
    if not user.token_key:
        user.token_key = new_token_key()
        db.commit()
    audit(db, user.id, "login")
    return _pair(user)


@router.post("/refresh", response_model=TokenPair, dependencies=[Depends(auth_limiter)])
def refresh(body: RefreshIn, db: Session = Depends(get_db)):
    return _pair(user_from_token(db, body.refresh_token, "refresh"))


@router.post("/logout-all")
def logout_all(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Signs this account out on every device (all existing tokens stop working)."""
    user.token_key = new_token_key()
    db.commit()
    audit(db, user.id, "logout_all")
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.patch("/me", response_model=UserOut)
def prefs(body: UserPrefs, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.email_notifications is not None:
        user.email_notifications = body.email_notifications
    if body.ai_enabled is not None and body.ai_enabled != user.ai_enabled:
        user.ai_enabled = body.ai_enabled
        audit(db, user.id, "ai_consent", "on" if body.ai_enabled else "off")
    if body.learn_categories is not None:
        user.learn_categories = body.learn_categories
    db.commit()
    return user
