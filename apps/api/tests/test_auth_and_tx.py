import uuid
from datetime import date

from sqlalchemy import text

from app.db import engine
from tests.conftest import register


def tx(**kw):
    base = {"amount": 100, "category": "Groceries", "payment_method": "UPI", "date": date.today().isoformat()}
    return {**base, **kw}


def test_auth_flow(client):
    h = register(client)
    assert client.get("/auth/me", headers=h).json()["email"] == "a@example.com"
    assert client.post("/auth/register", json={"email": "a@example.com", "password": "another-pass-1"}).status_code == 409
    assert client.post("/auth/login", json={"email": "a@example.com", "password": "wrong-password"}).status_code == 401
    r = client.post("/auth/login", json={"email": "A@Example.com", "password": "correct-horse-1"})
    assert r.status_code == 200
    tokens = r.json()
    assert client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]}).status_code == 200
    # an access token must not work as a refresh token and vice versa
    assert client.post("/auth/refresh", json={"refresh_token": tokens["access_token"]}).status_code == 401
    bad = {"Authorization": f"Bearer {tokens['refresh_token']}"}
    assert client.get("/auth/me", headers=bad).status_code == 401


def test_auth_required_and_validation(client):
    assert client.get("/transactions").status_code == 401
    r = client.post("/auth/register", json={"email": "not-an-email", "password": "short"})
    assert r.status_code == 422 and r.json()["detail"] == "Validation failed" and r.json()["errors"]


def test_auto_priority_and_override(client, auth):
    rent = client.post("/transactions", json=tx(category="house rent", amount=15000), headers=auth).json()
    fun = client.post("/transactions", json=tx(category="Entertainment"), headers=auth).json()
    unknown = client.post("/transactions", json=tx(category="Zzxqv"), headers=auth).json()
    assert (rent["priority"], fun["priority"], unknown["priority"]) == ("critical", "low", "medium")
    assert rent["category"] == "House Rent"

    r = client.patch(f"/transactions/{fun['id']}", json={"priority": "high"}, headers=auth).json()
    assert r["priority"] == "high" and r["priority_overridden"] is True

    # apply to whole category: existing and future spends follow the rule
    a = client.post("/transactions", json=tx(category="Gym Gear"), headers=auth).json()
    client.patch(f"/transactions/{a['id']}", json={"priority": "low", "apply_priority_to_category": True}, headers=auth)
    b = client.post("/transactions", json=tx(category="gym gear"), headers=auth).json()
    assert b["priority"] == "low"
    rules = client.get("/plan/categories", headers=auth).json()
    assert {"category": "Gym Gear", "priority": "low", "user_rule": True} in rules


def test_idempotent_create_and_isolation(client, auth, auth2):
    tid = str(uuid.uuid4())
    r1 = client.post("/transactions", json=tx(id=tid), headers=auth)
    r2 = client.post("/transactions", json=tx(id=tid, amount=250), headers=auth)
    assert r1.status_code == 201 and r2.status_code == 200
    assert len(client.get("/transactions", headers=auth).json()) == 1
    assert client.get("/transactions", headers=auth).json()[0]["amount"] == 250
    assert client.get(f"/transactions/{tid}", headers=auth2).status_code == 404
    assert client.post("/transactions", json=tx(id=tid), headers=auth2).status_code == 409
    assert client.delete(f"/transactions/{tid}", headers=auth2).status_code == 404


def test_validation(client, auth):
    for bad in ({"amount": -5}, {"amount": 0}, {"date": "2024-13-45"}, {"category": "   "}, {"unknown": 1}, {"amount": 1e12}):
        assert client.post("/transactions", json=tx(**bad), headers=auth).status_code == 422, bad


def test_soft_delete_and_sync(client, auth):
    a = client.post("/transactions", json=tx(), headers=auth).json()
    first = client.get("/transactions/sync", headers=auth).json()
    assert len(first["items"]) == 1
    client.post("/transactions", json=tx(category="Food"), headers=auth)
    client.delete(f"/transactions/{a['id']}", headers=auth)
    delta = client.get("/transactions/sync", params={"since": first["cursor"]}, headers=auth).json()
    assert {i["deleted"] for i in delta["items"]} == {True, False}
    assert len(client.get("/transactions", headers=auth).json()) == 1


def test_description_encrypted_at_rest(client, auth):
    client.post("/transactions", json=tx(description="secret note for landlord"), headers=auth)
    with engine.connect() as c:
        raw = c.execute(text("select description from transactions")).scalar()
    assert "landlord" not in raw
    assert client.get("/transactions", params={"q": "landlord"}, headers=auth).json()[0]["description"] == "secret note for landlord"


def test_account_export_and_delete(client, auth):
    client.post("/transactions", json=tx(), headers=auth)
    assert len(client.get("/account/export", headers=auth).json()["transactions"]) == 1
    assert client.post("/account/delete", json={"password": "nope-nope-1"}, headers=auth).status_code == 403
    assert client.post("/account/delete", json={"password": "correct-horse-1"}, headers=auth).status_code == 200
    assert client.post("/auth/login", json={"email": "a@example.com", "password": "correct-horse-1"}).status_code == 401


def test_error_handling_never_leaks(client, auth):
    assert client.get("/transactions", params={"month": "2024-99"}, headers=auth).status_code == 422
    r = client.get("/health")
    assert r.json() == {"status": "ok", "app": "fintrack"} and r.headers["x-content-type-options"] == "nosniff"
