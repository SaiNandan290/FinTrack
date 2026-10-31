import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from fastapi import HTTPException, Request

from .config import get_settings

_ph = PasswordHasher()
ALGO = "HS256"


def hash_password(pw: str) -> str:
    return _ph.hash(pw)


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return _ph.verify(hashed, pw)
    except (VerifyMismatchError, InvalidHashError):
        return False


def _token(sub: int, kind: str, delta: timedelta) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": str(sub), "type": kind, "iat": now, "exp": now + delta}
    return jwt.encode(payload, get_settings().secret_key, algorithm=ALGO)


def create_access_token(uid: int) -> str:
    return _token(uid, "access", timedelta(minutes=get_settings().access_token_minutes))


def create_refresh_token(uid: int) -> str:
    return _token(uid, "refresh", timedelta(days=get_settings().refresh_token_days))


def decode_token(token: str, expected: str) -> int:
    try:
        data = jwt.decode(token, get_settings().secret_key, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token")
    if data.get("type") != expected:
        raise HTTPException(401, "Wrong token type")
    return int(data["sub"])


class RateLimiter:
    """Tiny in-memory sliding-window limiter (per client IP). Use Redis if you scale to >1 instance."""

    def __init__(self, per_minute_attr: str):
        self.attr = per_minute_attr
        self.hits: dict[str, deque] = defaultdict(deque)

    def __call__(self, request: Request):
        limit = getattr(get_settings(), self.attr)
        ip = request.client.host if request.client else "unknown"
        now = time.monotonic()
        q = self.hits[ip]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(429, "Too many attempts, slow down")
        q.append(now)

    def reset(self):
        self.hits.clear()


auth_limiter = RateLimiter("rate_limit_auth_per_min")
