import hmac

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, User
from .security import decode_token

bearer = HTTPBearer(auto_error=False)


def user_from_token(db: Session, token: str, kind: str) -> User:
    uid, tk = decode_token(token, kind)
    user = db.get(User, uid)
    # The token must carry this user's *current* token key: tokens of a deleted account (whose id might be
    # reused), or issued before "log out everywhere", are rejected.
    if not user or not user.token_key or not hmac.compare_digest(user.token_key, tk):
        raise HTTPException(401, "Session expired - please log in again")
    return user


def current_user(
    request: Request, creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)
) -> User:
    if not creds:
        raise HTTPException(401, "Not authenticated")
    user = user_from_token(db, creds.credentials, "access")
    request.state.user_id = user.id
    return user


def require_admin(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Administrators only")
    return user


def audit(db: Session, user_id: int | None, action: str, detail: str | None = None) -> None:
    db.add(AuditLog(user_id=user_id, action=action, detail=(detail or "")[:300]))
    db.commit()
