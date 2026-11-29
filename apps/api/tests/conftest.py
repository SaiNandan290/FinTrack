import os
import tempfile

_tmp = tempfile.mkdtemp()
os.environ.update({
    "DATABASE_URL": f"sqlite:///{_tmp}/test.db", "SECRET_KEY": "test-secret-0123456789-0123456789-0123456789", "SCHEDULER_ENABLED": "false", "ENV": "dev",
    "LLM_PROVIDER": "none", "GEMINI_API_KEY": "", "GROQ_API_KEY": "", "RATE_LIMIT_AUTH_PER_MIN": "1000",
    "CATEGORIZER_MODEL_PATH": "/nonexistent.joblib",
})

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.security import reset_limits  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    reset_limits()
    with TestClient(app) as c:
        yield c


def register(client, email="a@example.com", password="correct-horse-1"):
    r = client.post("/auth/register", json={"email": email, "password": password})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture()
def auth(client):
    return register(client)


@pytest.fixture()
def auth2(client):
    return register(client, "b@example.com")


def make_admin(email):
    from app.db import SessionLocal
    from app.models import User
    with SessionLocal() as db:
        u = db.query(User).filter_by(email=email).first()
        u.is_admin = True
        db.commit()


@pytest.fixture()
def admin(client):
    h = register(client, "admin@example.com", "admin-password-long-1")
    make_admin("admin@example.com")
    return h
