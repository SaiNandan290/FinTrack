"""Provider-agnostic LLM client (Gemini / Groq) with function calling. No SDKs - plain HTTPS via httpx."""
import json
import logging
import re
import threading
from datetime import datetime, timezone

import httpx

from ..config import get_settings

log = logging.getLogger("fintrack.llm")
MAX_TOOL_ROUNDS = 5


class LLMError(Exception):
    pass


def provider() -> str:
    s = get_settings()
    p = s.llm_provider
    if p == "none":
        return "none"
    if p in ("auto", "gemini") and s.gemini_api_key:
        return "gemini"
    if p in ("auto", "groq") and s.groq_api_key:
        return "groq"
    return "none"


_cap_lock = threading.Lock()
_cap = {"day": None, "n": 0}


def _spend_one() -> None:
    """Server-wide daily budget of provider calls (protects a free quota / billing from abuse)."""
    day = datetime.now(timezone.utc).date()
    with _cap_lock:
        if _cap["day"] != day:
            _cap["day"], _cap["n"] = day, 0
        if _cap["n"] >= get_settings().llm_daily_cap:
            raise LLMError("the server's daily AI limit has been reached - answers come from your data only until tomorrow")
        _cap["n"] += 1


def calls_today() -> int:
    return _cap["n"] if _cap["day"] == datetime.now(timezone.utc).date() else 0


def _post(url: str, headers: dict, body: dict) -> dict:
    _spend_one()
    try:
        r = httpx.post(url, headers=headers, json=body, timeout=get_settings().llm_timeout_s)
    except httpx.HTTPError as e:
        raise LLMError(f"network error: {type(e).__name__}") from e
    if r.status_code == 429:
        raise LLMError("The AI provider's free-tier rate limit was hit. Try again in a minute.")
    if r.status_code >= 400:
        log.error("LLM HTTP %s", r.status_code)  # body not logged: providers may echo the prompt (user data)
        try:
            detail = r.json().get("error", {})
            detail = detail.get("message", "") if isinstance(detail, dict) else str(detail)
        except ValueError:
            detail = ""
        hint = " - check your API key" if r.status_code in (400, 401, 403) else ""
        raise LLMError(f"provider returned HTTP {r.status_code}{hint}: {detail[:160]}".strip(": "))
    return r.json()


def _clean(obj):
    """Make tool results JSON-safe (dates, Decimals...) before sending them to a provider."""
    return json.loads(json.dumps(obj, default=str))


def status() -> dict:
    s = get_settings()
    p = provider()
    return {
        "provider": p, "configured": p != "none",
        "model": s.gemini_model if p == "gemini" else s.groq_model if p == "groq" else None,
        "gemini_key_set": bool(s.gemini_api_key), "groq_key_set": bool(s.groq_api_key), "llm_provider_setting": s.llm_provider,
    }


def ping() -> dict:
    """Makes one real, tiny call so you can confirm the key and model work."""
    if provider() == "none":
        return {"ok": False, "error": "No API key configured. Set GEMINI_API_KEY in apps/api/.env and restart the server."}
    try:
        text = complete_text("Reply with the single word: pong")
        return {"ok": bool(text), "reply": text}
    except LLMError as e:
        return {"ok": False, "error": str(e)}


def run_chat(system: str, history: list[dict], user_msg: str, tools: list[dict], execute) -> tuple[str, list[dict]]:
    """Return (answer_text, tool_calls). `execute(name, args) -> dict`."""
    p = provider()
    if p == "gemini":
        return _gemini(system, history, user_msg, tools, execute)
    if p == "groq":
        return _groq(system, history, user_msg, tools, execute)
    raise LLMError("no provider configured")


def _gemini(system, history, user_msg, tools, execute):
    s = get_settings()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{s.gemini_model}:generateContent"
    headers = {"x-goog-api-key": s.gemini_api_key, "Content-Type": "application/json"}
    contents = [
        {"role": "model" if h.get("role") == "assistant" else "user", "parts": [{"text": str(h.get("content", ""))[:2000]}]}
        for h in history[-10:] if h.get("role") in ("user", "assistant")
    ]
    contents.append({"role": "user", "parts": [{"text": user_msg}]})
    decls = [{"name": t["name"], "description": t["description"], "parameters": t["parameters"]} for t in tools]
    calls: list[dict] = []
    for _ in range(MAX_TOOL_ROUNDS):
        data = _post(url, headers, {
            "systemInstruction": {"parts": [{"text": system}]}, "contents": contents,
            "tools": [{"functionDeclarations": decls}], "generationConfig": {"temperature": 0.2},
        })
        cands = data.get("candidates") or []
        if not cands:
            raise LLMError("empty response (possibly blocked by safety filters)")
        parts = cands[0].get("content", {}).get("parts", [])
        fcs = [p["functionCall"] for p in parts if "functionCall" in p]
        if not fcs:
            return "".join(p.get("text", "") for p in parts).strip(), calls
        contents.append({"role": "model", "parts": parts})
        responses = []
        for fc in fcs:
            result = _clean(execute(fc["name"], fc.get("args", {}) or {}))
            calls.append({"name": fc["name"], "args": fc.get("args", {}), "result": result})
            responses.append({"functionResponse": {"name": fc["name"], "response": {"result": result}}})
        contents.append({"role": "user", "parts": responses})
    raise LLMError("too many tool rounds")


def _groq(system, history, user_msg, tools, execute):
    s = get_settings()
    url = "https://api.groq.com/openai/v1/chat/completions"
    headers = {"Authorization": f"Bearer {s.groq_api_key}"}
    msgs = [{"role": "system", "content": system}]
    msgs += [{"role": h["role"], "content": str(h.get("content", ""))[:2000]} for h in history[-10:] if h.get("role") in ("user", "assistant")]
    msgs.append({"role": "user", "content": user_msg})
    oa_tools = [{"type": "function", "function": t} for t in tools]
    calls: list[dict] = []
    for _ in range(MAX_TOOL_ROUNDS):
        data = _post(url, headers, {"model": s.groq_model, "messages": msgs, "tools": oa_tools, "temperature": 0.2})
        msg = data["choices"][0]["message"]
        tcs = msg.get("tool_calls") or []
        if not tcs:
            return (msg.get("content") or "").strip(), calls
        msgs.append({"role": "assistant", "content": msg.get("content"), "tool_calls": tcs})
        for tc in tcs:
            try:
                args = json.loads(tc["function"]["arguments"] or "{}")
            except json.JSONDecodeError:
                args = {}
            result = _clean(execute(tc["function"]["name"], args))
            calls.append({"name": tc["function"]["name"], "args": args, "result": result})
            msgs.append({"role": "tool", "tool_call_id": tc["id"], "content": json.dumps(result, default=str)[:12000]})
    raise LLMError("too many tool rounds")


def complete_text(prompt: str) -> str | None:
    """Single-shot completion without tools (used for column mapping and explanations)."""
    p, s = provider(), get_settings()
    if p == "gemini":
        data = _post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{s.gemini_model}:generateContent",
            {"x-goog-api-key": s.gemini_api_key},
            {"contents": [{"role": "user", "parts": [{"text": prompt}]}], "generationConfig": {"temperature": 0.1}},
        )
        parts = (data.get("candidates") or [{}])[0].get("content", {}).get("parts", [])
        return "".join(x.get("text", "") for x in parts).strip() or None
    if p == "groq":
        data = _post(
            "https://api.groq.com/openai/v1/chat/completions", {"Authorization": f"Bearer {s.groq_api_key}"},
            {"model": s.groq_model, "messages": [{"role": "user", "content": prompt}], "temperature": 0.1},
        )
        return (data["choices"][0]["message"].get("content") or "").strip() or None
    return None


def complete_json(prompt: str) -> dict | None:
    text = complete_text(prompt)
    if not text:
        return None
    m = re.search(r"\{.*\}", text, re.S)
    return json.loads(m.group(0)) if m else None
