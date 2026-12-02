"""Money received, captured from bank SMS / UPI notifications, is stored as income."""
import uuid
from datetime import date


def ev(amount, merchant=None, **kw):
    return {"id": str(uuid.uuid4()), "amount": amount, "timestamp": f"{date.today().isoformat()}T10:00:00",
            "merchant": merchant, "mode": "UPI", "channel": "sms", **kw}


def month():
    return date.today().strftime("%Y-%m")


def test_credit_is_stored_as_income_with_a_type_category(client, auth):
    out = client.post("/upi/ingest", json={"events": [
        ev(45000, "Acme Technologies Pvt Ltd", direction="credit", hint="salary"),
        ev(349, "Swiggy", direction="credit", hint="refund"),
        ev(500, "Rahul Kumar", direction="credit"),
        ev(120, "Chai Point"),  # no direction = a spend (older app versions)
    ]}, headers=auth).json()
    assert [(t["kind"], t["category"]) for t in out] == [
        ("income", "Salary"), ("income", "Refund"), ("income", "Income"), ("expense", "Food")]
    assert all(t["status"] == "confirmed" and t["source"] == "upi" for t in out)
    s = client.get(f"/analytics/summary?month={month()}", headers=auth).json()
    # captured income counts when no income was declared for the month; spends are unaffected by credits
    assert s["income"] == 45849.0 and s["income_source"] == "transactions" and s["expense"] == 120.0


def test_credit_needing_review_waits_and_does_not_count(client, auth):
    client.post("/upi/ingest", json={"events": [
        ev(2000, None, direction="credit", review="possible_self_transfer"),
        ev(700, "Priya", direction="credit", review="new_sender"),
    ]}, headers=auth)
    s = client.get(f"/analytics/summary?month={month()}", headers=auth).json()
    assert s["income"] == 0 and s["pending_count"] == 2 and s["pending_total"] == 0  # pending_total = spends only
    txs = client.get("/transactions?status=pending", headers=auth).json()
    assert {t["review_reason"] for t in txs} == {"possible_self_transfer", "new_sender"}


def test_hint_and_direction_are_validated(client, auth):
    bad = [
        ev(10, direction="refund"),             # unknown direction
        ev(10, direction="credit", hint="loan"),  # unknown hint
        ev(10, hint="salary"),                   # hint on a spend
        ev(10, direction="credit", note="x"),    # extra field
    ]
    for e in bad:
        assert client.post("/upi/ingest", json={"events": [e]}, headers=auth).status_code == 422, e


def test_income_learning_is_separate_from_spend_learning(client, auth):
    today = date.today().isoformat()
    # you pay Rahul for food, and Rahul pays you your share of the rent
    client.post("/transactions", json={"kind": "expense", "amount": 300, "category": "Food", "payment_method": "upi",
                                       "date": today, "description": "Rahul Kumar"}, headers=auth)
    client.post("/transactions", json={"kind": "income", "amount": 6000, "category": "Rent share", "payment_method": "upi",
                                       "date": today, "description": "Rahul Kumar"}, headers=auth)
    out = client.post("/upi/ingest", json={"events": [
        ev(6000, "Rahul Kumar", direction="credit"), ev(250, "Rahul Kumar")]}, headers=auth).json()
    assert [(t["kind"], t["category"], t["category_source"]) for t in out] == [
        ("income", "Rent Share", "learned"), ("expense", "Food", "learned")]


def test_credits_are_scrubbed_and_owned_like_spends(client, auth, auth2):
    e = ev(500, "RAHUL 9876543210 rahul@okaxis Ref 428112345690", direction="credit")
    t = client.post("/upi/ingest", json={"events": [e]}, headers=auth).json()[0]
    assert t["description"] and "@" not in t["description"] and not any(c.isdigit() for c in t["description"])
    # another account replaying the same id gets nothing back and cannot overwrite it
    assert client.post("/upi/ingest", json={"events": [e]}, headers=auth2).json() == []
    assert client.get("/transactions", headers=auth2).json() == []


def test_payment_method_comes_from_the_phone_mode_code(client, auth):
    modes = ["UPI", "NEFT", "IMPS", "RTGS", "NETBANKING", "AUTOPAY", "CREDIT_CARD", "DEBIT_CARD", "ATM", "OTHER"]
    out = client.post("/upi/ingest", json={"events": [ev(100 + i, "Airtel", mode=m) for i, m in enumerate(modes)]}, headers=auth).json()
    assert [t["payment_method"] for t in out] == ["upi", "net banking", "net banking", "net banking", "net banking",
                                                 "net banking", "credit card", "debit card", "cash", "other"]
    # a NEFT salary credit keeps both its direction and its method
    t = client.post("/upi/ingest", json={"events": [ev(45000, "Acme Ltd", mode="NEFT", direction="credit", hint="salary")]},
                    headers=auth).json()[0]
    assert (t["kind"], t["category"], t["payment_method"]) == ("income", "Salary", "net banking")
    # only the fixed codes are accepted - no free text in this field
    for bad in ("upi", "neft", "Card XX1234", "NEFT to Rahul 9876543210", ""):
        assert client.post("/upi/ingest", json={"events": [ev(10, mode=bad)]}, headers=auth).status_code == 422, bad
