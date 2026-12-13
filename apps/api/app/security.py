import threading
import time
from collections import deque
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import HTTPException, Request

from .config import get_settings

_ph = PasswordHasher()
ALGO = "HS256"
ISSUER = "fintrack"


def hash_password(pw: str) -> str:
    return _ph.hash(pw)


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return _ph.verify(hashed, pw)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def _token(sub: int, token_key: str, kind: str, delta: timedelta) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": str(sub), "tk": token_key, "type": kind, "iss": ISSUER, "iat": now, "exp": now + delta}
    return jwt.encode(payload, get_settings().secret_key, algorithm=ALGO)


def create_access_token(uid: int, token_key: str) -> str:
    return _token(uid, token_key, "access", timedelta(minutes=get_settings().access_token_minutes))


def create_refresh_token(uid: int, token_key: str) -> str:
    return _token(uid, token_key, "refresh", timedelta(days=get_settings().refresh_token_days))


def decode_token(token: str, expected: str) -> tuple[int, str]:
    """Returns (user id, token key). The caller must compare the key with the user's current token_key."""
    try:
        data = jwt.decode(token, get_settings().secret_key, algorithms=[ALGO], issuer=ISSUER,
                          options={"require": ["exp", "iat", "sub", "iss"]})
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token")
    if data.get("type") != expected or not isinstance(data.get("tk"), str):
        raise HTTPException(401, "Wrong token type")
    try:
        return int(data["sub"]), data["tk"]
    except (TypeError, ValueError):
        raise HTTPException(401, "Invalid token")


def client_ip(request: Request) -> str:
    """Real client address. Behind N trusted proxies the Nth-from-last X-Forwarded-For entry was written by our own
    proxy, so it cannot be forged by the client; anything further left can be."""
    hops = get_settings().trusted_proxy_hops
    if hops > 0:
        parts = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
        if len(parts) >= hops:
            return parts[-hops]
    return request.client.host if request.client else "unknown"


class _Window:
    """Thread-safe sliding-window counter per key with bounded memory. Per process: use Redis for >1 instance."""

    MAX_KEYS = 50_000

    def __init__(self):
        self.hits: dict[str, deque] = {}
        self.lock = threading.Lock()

    def hit(self, key: str, limit: int, window_s: float) -> bool:
        now = time.monotonic()
        with self.lock:
            q = self.hits.get(key)
            if q is None:
                if len(self.hits) >= self.MAX_KEYS:  # drop keys whose window has passed
                    for k in [k for k, v in self.hits.items() if not v or now - v[-1] > window_s]:
                        del self.hits[k]
                    if len(self.hits) >= self.MAX_KEYS:
                        self.hits.clear()
                q = self.hits[key] = deque()
            while q and now - q[0] > window_s:
                q.popleft()
            if len(q) >= limit:
                return False
            q.append(now)
            return True

    def reset(self):
        with self.lock:
            self.hits.clear()


class RateLimiter:
    """Per-client-IP limit for unauthenticated routes (login/register/refresh)."""

    def __init__(self, per_minute_attr: str):
        self.attr = per_minute_attr
        self.win = _Window()

    def __call__(self, request: Request):
        if not self.win.hit(client_ip(request), getattr(get_settings(), self.attr), 60):
            raise HTTPException(429, "Too many attempts, slow down")

    def reset(self):
        self.win.reset()


auth_limiter = RateLimiter("rate_limit_auth_per_min")
_account_window = _Window()


def check_account_attempts(email: str) -> None:
    """Also limit login attempts per account, so a password can't be guessed from many IPs at once."""
    if not _account_window.hit(email.lower(), max(5, get_settings().rate_limit_auth_per_min), 60):
        raise HTTPException(429, "Too many attempts for this account, wait a minute")


_user_windows: dict[str, _Window] = {}


def user_quota(user_id: int, name: str, per_min: int | None = None, per_day: int | None = None, message: str | None = None) -> None:
    """Per-user limits for expensive (AI) endpoints. Raises 429 when exceeded."""
    w = _user_windows.setdefault(name, _Window())
    if per_min is not None and not w.hit(f"{user_id}:m", per_min, 60):
        raise HTTPException(429, message or "You're going a bit fast - try again in a minute")
    if per_day is not None and not w.hit(f"{user_id}:d", per_day, 86_400):
        raise HTTPException(429, message or "Daily limit reached for this feature - try again tomorrow")


def quota_available(user_id: int, name: str, per_day: int) -> bool:
    """Non-raising variant: consumes one unit if available."""
    w = _user_windows.setdefault(name, _Window())
    return w.hit(f"{user_id}:d", per_day, 86_400)


class FailureLock:
    """Counts FAILED attempts per key; once `limit` failures fall inside `window_s`, the key is locked until the
    oldest of them ages out. Successful attempts are not counted."""

    def __init__(self, limit: int, window_s: float):
        self.limit, self.window_s = limit, window_s
        self.fails: dict[str, deque] = {}
        self.lock = threading.Lock()

    def _live(self, key: str, now: float) -> deque:
        q = self.fails.get(key)
        if q is None:
            if len(self.fails) >= _Window.MAX_KEYS:
                for k in [k for k, v in self.fails.items() if not v or now - v[-1] > self.window_s]:
                    del self.fails[k]
            q = self.fails[key] = deque()
        while q and now - q[0] > self.window_s:
            q.popleft()
        return q

    def locked(self, *keys: str) -> bool:
        now = time.monotonic()
        with self.lock:
            return any(len(self._live(k, now)) >= self.limit for k in keys)

    def fail(self, *keys: str) -> None:
        now = time.monotonic()
        with self.lock:
            for k in keys:
                self._live(k, now).append(now)

    def reset(self):
        with self.lock:
            self.fails.clear()


# "Record this phone's payments for my account instead": 5 wrong owner passwords per phone owner (and per asking
# account) lock the switch for 15 minutes, so the owner's password can't be guessed this way.
handover_lock = FailureLock(5, 15 * 60)


def reset_limits() -> None:
    auth_limiter.reset()
    _account_window.reset()
    handover_lock.reset()
    for w in _user_windows.values():
        w.reset()
