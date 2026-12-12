import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func
from starlette.concurrency import run_in_threadpool

from . import migrate
from .config import get_settings
from .db import Base, SessionLocal, engine
from .models import AppLog, Transaction, utcnow
from .routers import account, admin, analytics, auth, chat, compare, imports, plan, transactions, upi
from .services import identity, scheduler

log = logging.getLogger("fintrack")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


def migrate_misc_category() -> int:
    """Old rows labelled Uncategorized / Other / Misc become Miscellaneous (idempotent)."""
    with SessionLocal() as db:
        n = db.query(Transaction).filter(func.lower(Transaction.category).in_(["uncategorized", "uncategorised", "other", "others", "misc", "unknown", "general"])) \
            .update({"category": "Miscellaneous", "updated_at": utcnow()}, synchronize_session=False)
        db.commit()
        return n


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    migrate.run(engine)
    migrate_misc_category()
    scheduler.start()
    yield
    scheduler.stop()


def _write_log(level, rid, user_id, method, path, status, ms, message=None):
    try:
        with SessionLocal() as db:
            db.add(AppLog(level=level, request_id=rid, user_id=user_id, method=method, path=path[:200], status=status,
                          latency_ms=round(ms, 1), message=(message or "")[:500]))
            db.commit()
    except Exception:  # logging must never break a request
        log.exception("could not persist log")


class BodyLimit:
    """Rejects request bodies above MAX_BODY_MB (413) - checks Content-Length and also counts streamed bytes."""

    def __init__(self, app, max_bytes: int):
        self.app, self.max = app, max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        for k, v in scope.get("headers", []):
            if k == b"content-length":
                try:
                    too_big = int(v) > self.max
                except ValueError:
                    too_big = True
                if too_big:
                    return await JSONResponse({"detail": "Request is too large"}, status_code=413)(scope, receive, send)
        seen = 0

        async def limited():
            nonlocal seen
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > self.max:
                    raise HTTPException(413, "Request is too large")
            return msg

        return await self.app(scope, limited, send)


s = get_settings()
app = FastAPI(title="FinTrack API", version="1.1.0", lifespan=lifespan,
              docs_url=None if s.is_prod else "/docs", redoc_url=None, openapi_url=None if s.is_prod else "/openapi.json")
app.add_middleware(CORSMiddleware, allow_origins=s.cors_list, allow_methods=["*"], allow_headers=["*"], max_age=600)


@app.middleware("http")
async def request_context(request: Request, call_next):
    rid, t0 = str(uuid.uuid4()), time.perf_counter()
    request.state.user_id = None
    try:
        response = await call_next(request)
    except Exception as e:
        ms = (time.perf_counter() - t0) * 1000
        log.exception("unhandled error rid=%s", rid)
        # only the exception type is stored: messages can contain SQL parameters or user data
        await run_in_threadpool(_write_log, "ERROR", rid, request.state.user_id, request.method, request.url.path, 500, ms,
                                type(e).__name__)
        return JSONResponse({"detail": "Internal server error", "request_id": rid}, status_code=500,
                            headers={"X-Request-ID": rid})
    ms = (time.perf_counter() - t0) * 1000
    response.headers.update({"X-Request-ID": rid, "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                             "Referrer-Policy": "no-referrer", "Cache-Control": "no-store"})
    if get_settings().is_prod:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    path = request.url.path
    uid = request.state.user_id
    # Persist: everything a signed-in user does, server errors, and sign-in activity. Anonymous noise (scanners,
    # 404s, CORS preflights) only goes to stdout, so nobody can fill the database without an account.
    # Anonymous requests are stored only for the three sign-in endpoints (POST, rate-limited per IP) and server
    # errors - not for other /auth/... paths or CORS preflights, which have no rate limit.
    signin = request.method == "POST" and path in ("/auth/login", "/auth/register", "/auth/refresh")
    if path != "/health" and not path.startswith("/health/") and request.method != "OPTIONS" and (
            uid is not None or response.status_code >= 500 or signin):
        await run_in_threadpool(_write_log, "INFO" if response.status_code < 400 else "WARN", rid, uid, request.method,
                                path, response.status_code, ms)
    elif response.status_code >= 400 and path != "/health":
        log.info("anon %s %s -> %s (%.0f ms)", request.method, path, response.status_code, ms)
    return response


app.add_middleware(BodyLimit, max_bytes=int(s.max_body_mb * 1024 * 1024))


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    errs = [{"field": ".".join(str(p) for p in e["loc"][1:]) or str(e["loc"][0]), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse({"detail": "Validation failed", "errors": errs}, status_code=422)


@app.get("/health", tags=["meta"])
def health():
    return {"status": "ok", "app": "fintrack"}


@app.get("/health/identity", tags=["meta"])
def health_identity(nonce: str = Query(..., min_length=32, max_length=128)):
    """Proves this is the same server the app logged in to (see services/identity.py)."""
    if not identity.NONCE_RE.match(nonce):
        raise HTTPException(422, "nonce must be 32-128 lowercase hex characters")
    return {"key": identity.public_key_b64(), "sig": identity.sign(nonce)}


for r in (auth, transactions, imports, plan, analytics, upi, chat, account, admin, compare):
    app.include_router(r.router)
