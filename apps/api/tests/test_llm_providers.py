"""Exercises the real Gemini / Groq request-response loops with a faked HTTP layer (no network, no key)."""
import pytest

from app.config import get_settings
from app.services import llm


@pytest.fixture()
def keys(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "gemini_api_key", "test-key", raising=False)
    monkeypatch.setattr(s, "llm_provider", "auto", raising=False)
    return s


def test_gemini_tool_loop(keys, monkeypatch):
    sent = []
    replies = [
        {"candidates": [{"content": {"parts": [{"functionCall": {"name": "get_month_summary", "args": {"month": "2026-10"}}}]}}]},
        {"candidates": [{"content": {"parts": [{"text": "You spent ₹100.00."}]}}]},
    ]

    def fake_post(url, headers, body):
        sent.append((url, headers, body))
        return replies[len(sent) - 1]

    monkeypatch.setattr(llm, "_post", fake_post)
    executed = []
    text, calls = llm.run_chat("sys", [{"role": "user", "content": "hi"}], "How much?", [
        {"name": "get_month_summary", "description": "d", "parameters": {"type": "object", "properties": {}}}],
        lambda n, a: executed.append((n, a)) or {"expense": 100.0})
    assert llm.provider() == "gemini" and text == "You spent ₹100.00."
    assert executed == [("get_month_summary", {"month": "2026-10"})] and calls[0]["result"] == {"expense": 100.0}
    url, headers, body = sent[0]
    assert "generativelanguage.googleapis.com" in url and keys.gemini_model in url
    assert headers["x-goog-api-key"] == "test-key" and "key=" not in url  # key goes in a header, never in the URL
    assert body["tools"][0]["functionDeclarations"][0]["name"] == "get_month_summary"
    fr = sent[1][2]["contents"][-1]["parts"][0]["functionResponse"]
    assert fr["name"] == "get_month_summary" and fr["response"]["result"] == {"expense": 100.0}


def test_groq_tool_loop(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "gemini_api_key", "", raising=False)
    monkeypatch.setattr(s, "groq_api_key", "g-key", raising=False)
    monkeypatch.setattr(s, "llm_provider", "auto", raising=False)
    replies = [
        {"choices": [{"message": {"content": None, "tool_calls": [{"id": "c1", "function": {"name": "t", "arguments": '{"x": 1}'}}]}}]},
        {"choices": [{"message": {"content": "done"}}]},
    ]
    sent = []
    monkeypatch.setattr(llm, "_post", lambda u, h, b: (sent.append((u, h, b)), replies[len(sent) - 1])[1])
    text, calls = llm.run_chat("sys", [], "q", [{"name": "t", "description": "d", "parameters": {"type": "object", "properties": {}}}], lambda n, a: {"ok": a})
    assert llm.provider() == "groq" and text == "done" and calls[0]["args"] == {"x": 1}
    assert sent[0][1]["Authorization"] == "Bearer g-key"


def test_status_ping_and_notice_without_key(client, auth, admin):
    st = client.get("/chat/status", headers=auth).json()
    assert st["configured"] is False and st["provider"] == "none" and "gemini_key_set" not in st
    assert client.post("/admin/ai/ping", headers=admin).json()["ok"] is False
    r = client.post("/chat", json={"message": "How much did I spend this month?"}, headers=auth).json()
    assert r["provider"] == "offline" and "not connected" in r["notice"]


def test_ping_ok_and_error(keys, monkeypatch):
    monkeypatch.setattr(llm, "complete_text", lambda p: "pong")
    assert llm.ping() == {"ok": True, "reply": "pong"}
    def boom(p): raise llm.LLMError("provider returned HTTP 400 - check your API key: API key not valid")
    monkeypatch.setattr(llm, "complete_text", boom)
    assert "API key" in llm.ping()["error"]
