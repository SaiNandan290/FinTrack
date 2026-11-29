import uuid
from datetime import date

from app.services import analytics as an
from app.services import llm_eval
from app.services.upi import sanitize_merchant


def add(client, auth, amount, category, month, day=5, **kw):
    d = f"{month}-{day:02d}"
    body = {"amount": amount, "category": category, "payment_method": "upi", "date": d, **kw}
    r = client.post("/transactions", json=body, headers=auth)
    assert r.status_code in (200, 201), r.text
    return r.json()


def seed(client, auth):
    cur = an.current_month()
    for k in (0, 1, 2):
        m = an.shift_month(cur, -k)
        add(client, auth, 20000, "Rent", m, 1, is_recurring=True)
        add(client, auth, 8000, "Groceries", m, 3)
        add(client, auth, 5000, "Entertainment", m, 8)
        add(client, auth, 4000, "Shopping", m, 12)
        add(client, auth, 2000, "Transport", m, 14)
    client.put("/plan/income", json={"month": cur, "amount": 50000}, headers=auth)
    return cur


def test_optimizer_protects_critical_and_hits_target(client, auth):
    cur = seed(client, auth)  # planned 39000, income 50000 -> 11000 spare
    client.post("/plan/goals", json={"name": "Trip", "target_amount": 90000, "months": 6, "start_month": cur}, headers=auth)
    r = client.get("/plan/optimize", params={"month": cur}, headers=auth).json()
    assert r["target_savings"] == 15000 and r["shortfall"] == 4000
    cuts = {p["category"]: p["cut"] for p in r["plan"]}
    assert cuts["Rent"] == 0 and cuts["Groceries"] == 0
    assert abs(r["total_cut"] - 4000) < 1 and r["projected_savings"] >= 14999
    # lowest priority absorbs cuts first (capped at 60%), then medium; high barely touched
    assert cuts["Entertainment"] == 3000 and cuts["Shopping"] == 1000 and cuts["Transport"] == 0 and r["feasible"]
    assert r["explanation"]


def test_optimizer_infeasible(client, auth):
    cur = seed(client, auth)
    client.post("/plan/goals", json={"name": "Huge", "target_amount": 600000, "months": 6, "start_month": cur}, headers=auth)
    r = client.get("/plan/optimize", params={"month": cur}, headers=auth).json()
    assert r["feasible"] is False and "short" in r["message"] and r["suggested_months"] > 6
    assert all(p["cut"] == 0 for p in r["plan"] if p["priority"] == "critical")


def test_rollover_pending_and_confirm(client, auth):
    cur = an.current_month()
    prev = an.shift_month(cur, -1)
    rent = add(client, auth, 20000, "Rent", prev, 1, is_recurring=True)
    add(client, auth, 500, "Entertainment", prev, 2, is_recurring=True)  # recurring but not critical -> not carried
    state = client.get("/plan/state", headers=auth).json()  # lazy rollover on first visit
    assert state["pending_count"] == 1
    assert client.post("/plan/rollover", headers=auth).json()["created"] == 0  # idempotent
    pend = client.get("/transactions", params={"month": cur, "status": "pending"}, headers=auth).json()
    assert pend[0]["category"] == "Rent" and pend[0]["amount"] == 20000 and pend[0]["source"] == "rollover"
    # pending items are excluded from actuals until confirmed
    assert client.get("/analytics/summary", headers=auth).json()["expense"] == 0
    c = client.post(f"/transactions/{pend[0]['id']}/confirm", json={"amount": 21000}, headers=auth).json()
    assert c["status"] == "confirmed" and c["amount"] == 21000
    assert client.get("/analytics/summary", headers=auth).json()["expense"] == 21000
    assert rent["id"] != c["id"]


def test_summary_trend_sankey(client, auth):
    cur = seed(client, auth)
    s = client.get("/analytics/summary", params={"month": cur}, headers=auth).json()
    assert s["expense"] == 39000 and s["savings"] == 11000 and s["by_category"][0]["category"] == "Rent"
    assert {p["name"] for p in s["by_priority"]} >= {"critical", "low"} and len(s["daily"]) >= 28
    t = client.get("/analytics/trend", params={"months": 3}, headers=auth).json()
    assert len(t["months"]) == 3 and t["forecast"]["expense"] > 0
    k = client.get("/analytics/sankey", params={"month": cur}, headers=auth).json()
    assert k["nodes"][0]["name"] == "Income" and sum(l["value"] for l in k["links"]) == 50000


def test_upi_sanitisation_and_ingest(client, auth):
    cleaned = sanitize_merchant("SWIGGY 9876543210 swiggy@icici UPI Ref 483920193812 xx1234")
    assert cleaned and "@" not in cleaned and not any(ch.isdigit() for ch in cleaned)
    assert sanitize_merchant("9876543210") is None
    ev = {"id": str(uuid.uuid4()), "amount": 349.0, "timestamp": f"{date.today().isoformat()}T12:30:00", "merchant": "Swiggy 98765432 ref 12345678", "mode": "UPI"}
    r = client.post("/upi/ingest", json={"events": [ev]}, headers=auth)
    assert r.status_code == 200, r.text
    t = r.json()[0]
    assert t["category"] == "Food" and t["payment_method"] == "upi" and t["source"] == "upi" and "98765" not in (t["description"] or "")
    assert len(client.post("/upi/ingest", json={"events": [ev]}, headers=auth).json()) == 1
    assert len(client.get("/transactions", headers=auth).json()) == 1  # idempotent
    leaky = {**ev, "id": str(uuid.uuid4()), "vpa": "someone@upi", "sms_body": "raw text"}
    assert client.post("/upi/ingest", json={"events": [leaky]}, headers=auth).status_code == 422  # extra fields rejected


def test_chat_offline_answers_with_sources_and_guardrail(client, auth):
    cur = seed(client, auth)
    r = client.post("/chat", json={"message": "How much did I spend this month?"}, headers=auth).json()
    assert r["provider"] == "offline" and "39,000.00" in r["answer"]
    assert r["sources"][0]["transaction_ids"], "answers must cite the transactions used"
    r2 = client.post("/chat", json={"message": "How much did I spend on Rent this month?"}, headers=auth).json()
    assert "20,000.00" in r2["answer"]
    r3 = client.post("/chat", json={"message": "Write me a poem about the moon"}, headers=auth).json()
    assert "only help with finance" in r3["answer"] and r3["sources"] == []
    assert len(client.get("/chat/history", headers=auth).json()) == 3
    r4 = client.post("/chat", json={"message": "x" * 1001}, headers=auth)
    assert r4.status_code == 422


def test_llm_eval_pipeline(client, admin):
    auth = admin  # the quality check runs on the admin's own data
    seed(client, auth)
    res = client.post("/admin/ai/eval", headers=auth).json()
    m = res["metrics"]
    by = {r["qtype"]: r for r in res["results"]}
    assert by["total_spend"]["accuracy"] and by["category_spend"]["accuracy"] and by["no_data"]["accuracy"] and by["off_topic"]["refusal"]
    assert m["hallucination_rate"] == 0 and m["groundedness"] == 1
    assert client.get("/admin/ai/eval/latest", headers=auth).json()["run_id"] == res["run_id"]


def test_eval_scoring_catches_hallucinations():
    item = {"qtype": "total_spend", "expected": 39000.0, "entity": "rent"}
    calls = [{"result": {"expense": 39000.0, "n": 3}}]
    good = llm_eval.score(item, "You spent ₹39,000.00 in total.", calls)
    bad = llm_eval.score(item, "You spent ₹39,000.00 and ₹12,345.00 on rent.", calls)
    assert good["accuracy"] and good["grounded"] and not good["hallucinated"]
    assert bad["hallucinated"] and bad["ungrounded_numbers"] == [12345.0]
    assert llm_eval.extract_numbers("In 2026 you saved 12% over 3 months: ₹1,500.50") == [1500.5]


def test_unknown_payees_go_to_miscellaneous(client, auth):
    import uuid as _u
    from datetime import date as _d

    def ev(merchant):
        return {"id": str(_u.uuid4()), "amount": 500.0, "timestamp": f"{_d.today().isoformat()}T10:00:00", "merchant": merchant, "mode": "UPI"}

    out = client.post("/upi/ingest", json={"events": [ev("Rahul Kumar"), ev(None), ev("Swiggy"), ev("9876543210@ybl")]}, headers=auth).json()
    cats = [t["category"] for t in out]
    assert cats == ["Miscellaneous", "Miscellaneous", "Food", "Miscellaneous"]
    assert out[0]["description"] == "Rahul Kumar" and out[0]["amount"] == 500.0 and out[3]["description"] is None
    assert all(t["priority"] in ("medium", "high", "critical", "low") for t in out)
    # chat tools must not leak payee names to the LLM provider
    from app.services import chat_tools
    from app.db import SessionLocal
    from app.models import User
    with SessionLocal() as db:
        u = db.query(User).first()
        res = chat_tools.execute(db, u, "search_transactions", {"text": "rahul"})
    assert res["match_count"] == 1 and all(t["note"] == "" for t in res["transactions"])


def test_blank_and_other_categories_become_miscellaneous(client, auth):
    from datetime import date as _d
    base = {"amount": 40, "payment_method": "cash", "date": _d.today().isoformat()}
    for cat in ("Other", "uncategorized", "  misc "):
        assert client.post("/transactions", json={**base, "category": cat}, headers=auth).json()["category"] == "Miscellaneous"
    assert client.post("/transactions", json={**base, "category": "Other", "description": "Zomato dinner"}, headers=auth).json()["category"] == "Food"
    csv = "Date,Amount,Note\n2024-05-01,99,mystery shop\n"
    r = client.post("/import/preview", files={"file": ("a.csv", csv)}, headers=auth).json()
    import json as _j
    client.post("/import/commit", files={"file": ("a.csv", csv)}, data={"payload": _j.dumps({"mode": "transactions", "mapping": r["mapping"]})}, headers=auth)
    got = client.get("/transactions", params={"month": "2024-05"}, headers=auth).json()
    assert got[0]["category"] == "Miscellaneous"


def test_old_labels_are_migrated(client, auth):
    from app.db import SessionLocal
    from app.main import migrate_misc_category
    from app.models import Transaction, User
    from datetime import date as _d
    with SessionLocal() as db:
        u = db.query(User).first()
        db.add(Transaction(user_id=u.id, amount=5, category="Uncategorized", date=_d.today(), payment_method="upi"))
        db.add(Transaction(user_id=u.id, amount=6, category="Food", date=_d.today(), payment_method="upi"))
        db.commit()
    assert migrate_misc_category() == 1 and migrate_misc_category() == 0
    cats = sorted(t["category"] for t in client.get("/transactions", headers=auth).json())
    assert cats == ["Food", "Miscellaneous"]


def test_user_chosen_category_is_never_overridden_by_the_merchant_name(client, auth):
    from datetime import date as _d
    base = {"amount": 649, "date": _d.today().isoformat(), "description": "Netflix"}
    t = client.post("/transactions", json={**base, "category": "Entertainment"}, headers=auth).json()
    # the bug: editing to Miscellaneous came back as Subscriptions because the note says Netflix
    r = client.patch(f"/transactions/{t['id']}", json={"category": "Miscellaneous"}, headers=auth).json()
    assert r["category"] == "Miscellaneous"
    assert client.get(f"/transactions/{t['id']}", headers=auth).json()["category"] == "Miscellaneous"
    for cat in ("Other", "Food", "misc"):  # edits keep the choice ("Other"/"misc" are spelled as the catch-all Miscellaneous)
        assert client.patch(f"/transactions/{t['id']}", json={"category": cat}, headers=auth).json()["category"] == ("Miscellaneous" if cat in ("misc", "Other") else cat)
    # a NEW spend where the user explicitly picks Miscellaneous keeps it too
    assert client.post("/transactions", json={**base, "category": "Miscellaneous"}, headers=auth).json()["category"] == "Miscellaneous"
    # offline replay of an edit (POST with an existing id) also keeps the choice
    assert client.post("/transactions", json={**base, "id": t["id"], "category": "Miscellaneous"}, headers=auth).json()["category"] == "Miscellaneous"
    # only "no real choice" on a new spend is auto-detected: Netflix now follows the user's own earlier choice...
    r = client.post("/transactions", json={**base, "category": "Uncategorized"}, headers=auth).json()
    assert (r["category"], r["category_source"]) == ("Miscellaneous", "learned")
    # ...while a receiver the user never categorised still uses the built-in rules
    r = client.post("/transactions", json={**base, "description": "Spotify", "category": "Uncategorized"}, headers=auth).json()
    assert (r["category"], r["category_source"]) == ("Subscriptions", "auto")
