"""Admin area: only administrators reach logs and testing tools; granting admin is not possible through normal use."""
from app.config import get_settings
from app.security import reset_limits

from .conftest import register

ADMIN_ONLY = [("get", "/admin/stats"), ("get", "/admin/logs"), ("get", "/admin/audit"), ("get", "/admin/ai/status"),
              ("post", "/admin/ai/ping"), ("post", "/admin/ai/eval"), ("get", "/admin/ai/eval/latest"),
              ("post", "/admin/learning/evaluate")]
REMOVED_FROM_USERS = [("post", "/chat/ping"), ("post", "/chat/eval"), ("get", "/chat/eval/latest"),
                      ("post", "/plan/learning/evaluate"), ("get", "/account/audit")]


def test_regular_users_cannot_reach_admin_tools(client, auth):
    for method, path in ADMIN_ONLY:
        assert getattr(client, method)(path, headers=auth).status_code == 403, path
    for method, path in REMOVED_FROM_USERS:
        assert getattr(client, method)(path, headers=auth).status_code in (404, 405), path
    for method, path in ADMIN_ONLY:
        assert getattr(client, method)(path).status_code == 401, path  # and nothing without a login


def test_admin_flag_cannot_be_set_through_the_api(client, auth):
    assert client.patch("/auth/me", json={"is_admin": True}, headers=auth).status_code == 422
    assert client.get("/auth/me", headers=auth).json()["is_admin"] is False
    assert client.post("/auth/register", json={"email": "x@x.io", "password": "password-123", "is_admin": True}).status_code == 422


def test_admin_sees_logs_and_audit_but_no_private_data(client, auth, admin):
    client.post("/transactions", json={"amount": 99, "category": "Food", "date": "2026-11-01", "description": "secret dinner note"}, headers=auth)
    client.post("/auth/login", json={"email": "a@example.com", "password": "wrong-password"})
    st = client.get("/admin/stats", headers=admin).json()
    assert st["users"] == 2 and st["admins"] == 1 and st["failed_logins_24h"] >= 1
    logs = client.get("/admin/logs", params={"path": "/transactions"}, headers=admin).json()
    assert logs and all(r["path"].startswith("/transactions") for r in logs)
    aud = client.get("/admin/audit", params={"action": "login_failed"}, headers=admin).json()
    assert aud and all(r["action"] == "login_failed" for r in aud)
    everything = str(client.get("/admin/logs", headers=admin).json()) + str(client.get("/admin/audit", headers=admin).json()) + str(st)
    assert "secret dinner note" not in everything and "a@example.com" not in everything
    # filters are validated (no injection / wildcard tricks)
    assert client.get("/admin/logs", params={"level": "x' OR 1=1"}, headers=admin).status_code == 422
    assert client.get("/admin/audit", params={"action": "%"}, headers=admin).status_code == 422
    # admins still cannot read another user's transactions
    tx = client.get("/transactions", headers=auth).json()[0]
    assert client.get(f"/transactions/{tx['id']}", headers=admin).status_code == 404


def test_bootstrap_claim(client, monkeypatch):
    user = register(client, "first@x.io", "short-pass1")
    strong = register(client, "owner@x.io", "a-long-admin-password")
    assert client.get("/admin/bootstrap", headers=strong).json()["available"] is False  # no token configured
    assert client.post("/admin/claim", json={"token": "x", "password": "a-long-admin-password"}, headers=strong).status_code == 404
    monkeypatch.setattr(get_settings(), "admin_bootstrap_token", "t" * 10)  # too short -> disabled
    assert client.get("/admin/bootstrap", headers=strong).json()["available"] is False
    token = "bootstrap-token-0123456789-abcdefgh"
    monkeypatch.setattr(get_settings(), "admin_bootstrap_token", token)
    assert client.get("/admin/bootstrap", headers=strong).json()["available"] is True
    assert client.post("/admin/claim", json={"token": "wrong-token-0123456789-abcdefgh", "password": "a-long-admin-password"}, headers=strong).status_code == 403
    assert client.post("/admin/claim", json={"token": token, "password": "not-my-password"}, headers=strong).status_code == 403
    assert client.post("/admin/claim", json={"token": token, "password": "short-pass1"}, headers=user).status_code == 422  # < 12 chars
    reset_limits()  # the attempts above used up this minute's claim quota (that limit is tested separately)
    r = client.post("/admin/claim", json={"token": token, "password": "a-long-admin-password"}, headers=strong)
    assert r.status_code == 200 and client.get("/auth/me", headers=strong).json()["is_admin"] is True
    assert client.get("/admin/stats", headers=strong).status_code == 200
    # once an admin exists, the code is useless
    other = register(client, "late@x.io", "another-long-password")
    assert client.get("/admin/bootstrap", headers=other).json()["available"] is False
    assert client.post("/admin/claim", json={"token": token, "password": "another-long-password"}, headers=other).status_code == 404
    acts = [a["action"] for a in client.get("/admin/audit", headers=strong).json()]
    assert "admin_granted" in acts and "admin_claim_failed" in acts


def test_claim_is_rate_limited(client, monkeypatch):
    h = register(client, "brute@x.io", "a-long-admin-password")
    monkeypatch.setattr(get_settings(), "admin_bootstrap_token", "bootstrap-token-0123456789-abcdefgh")
    codes = [client.post("/admin/claim", json={"token": f"guess-{i:030d}", "password": "a-long-admin-password"}, headers=h).status_code for i in range(6)]
    assert 429 in codes


def test_users_keep_their_features(client, auth):
    st = client.get("/chat/status", headers=auth).json()
    assert set(st) == {"configured", "provider", "user_enabled"}  # enough for the consent prompt, no key details
    assert client.get("/plan/learning", headers=auth).status_code == 200
    assert client.get("/account/export", headers=auth).status_code == 200
