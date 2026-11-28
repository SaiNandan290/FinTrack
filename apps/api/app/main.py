import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import get_settings
from .db import Base, SessionLocal, engine
from sqlalchemy import func

from .models import AppLog, Transaction, utcnow
from .routers import account, analytics, auth, chat, imports, plan, transactions, upi
from .services import scheduler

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


s = get_settings()
app = FastAPI(title="FinTrack API", version="1.0.0", lifespan=lifespan,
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
        _write_log("ERROR", rid, request.state.user_id, request.method, request.url.path, 500, ms, f"{type(e).__name__}: {e}")
        return JSONResponse({"detail": "Internal server error", "request_id": rid}, status_code=500,
                            headers={"X-Request-ID": rid})
    ms = (time.perf_counter() - t0) * 1000
    response.headers.update({"X-Request-ID": rid, "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                             "Referrer-Policy": "no-referrer", "Cache-Control": "no-store"})
    if request.url.path != "/health":
        _write_log("INFO" if response.status_code < 400 else "WARN", rid, request.state.user_id, request.method,
                   request.url.path, response.status_code, ms)
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    errs = [{"field": ".".join(str(p) for p in e["loc"][1:]) or str(e["loc"][0]), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse({"detail": "Validation failed", "errors": errs}, status_code=422)


@app.get("/health", tags=["meta"])
def health():
    return {"status": "ok", "app": "fintrack"}


for r in (auth, transactions, imports, plan, analytics, upi, chat, account):
    app.include_router(r.router)
