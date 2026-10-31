from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, User
from .security import decode_token

bearer = HTTPBearer(auto_error=False)


def current_user(
    request: Request, creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)
) -> User:
    if not creds:
        raise HTTPException(401, "Not authenticated")
    uid = decode_token(creds.credentials, "access")
    user = db.get(User, uid)
    if not user:
        raise HTTPException(401, "User no longer exists")
    request.state.user_id = user.id
    return user


def audit(db: Session, user_id: int | None, action: str, detail: str | None = None) -> None:
    db.add(AuditLog(user_id=user_id, action=action, detail=(detail or "")[:300]))
    db.commit()
