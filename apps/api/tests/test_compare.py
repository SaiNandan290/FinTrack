"""Compare-before-you-buy context: budget left and this month's spend per quick-commerce / food app."""
import uuid
from datetime import date


def ev(amount, merchant):
    return {"id": str(uuid.uuid4()), "amount": amount, "timestamp": f"{date.today().isoformat()}T10:00:00",
            "merchant": merchant, "mode": "UPI", "channel": "sms"}


def test_grocery_context_budget_and_platforms(client, auth):
    client.put("/plan/budgets", json={"category": "Groceries", "monthly_limit": 6000}, headers=auth)
    client.post("/upi/ingest", json={"events": [
        ev(412, "Blinkit"), ev(300, "Zepto Marketplace"), ev(250, "KiranaKart Technologies"),
        ev(199, "Swiggy Instamart"), ev(380, "Swiggy"),  # Swiggy alone = food (+ Instamart), not grocery
        ev(120, "Chai Point"),
    ]}, headers=auth)
    r = client.get("/compare/context?kind=grocery", headers=auth)
    assert r.status_code == 200
    c = r.json()
    assert c["category"] == "Groceries" and c["budget"]["limit"] == 6000
    assert c["budget"]["spent"] == 412 + 300 + 250 + 199 and c["budget"]["left"] == 6000 - 1161
    assert {p["name"]: (p["total"], p["orders"]) for p in c["platforms"]} == {
        "Blinkit": (412, 1), "Zepto": (550, 2), "Instamart": (199, 1)}
    assert c["platforms"][0]["name"] == "Zepto" and c["platform_orders"] == 4 and c["tips"]


def test_food_context_without_budget(client, auth):
    client.post("/upi/ingest", json={"events": [
        ev(380, "Swiggy"), ev(420, "Bundl Technologies"), ev(300, "Zomato Ltd"), ev(199, "Swiggy Instamart")]}, headers=auth)
    c = client.get("/compare/context?kind=food", headers=auth).json()
    assert c["budget"]["limit"] is None and c["budget"]["left"] is None
    names = {p["name"]: p for p in c["platforms"]}
    assert names["Swiggy (food + Instamart)"]["orders"] == 2 and names["Zomato"]["total"] == 300
    assert "Instamart" not in names  # grocery app, reported only under kind=grocery


def test_context_is_private_and_validated(client, auth, auth2):
    client.post("/upi/ingest", json={"events": [ev(412, "Blinkit")]}, headers=auth)
    assert client.get("/compare/context?kind=grocery", headers=auth2).json()["platforms"] == []
    assert client.get("/compare/context?kind=grocery").status_code == 401
    for bad in ("", "Grocery", "hotel", "grocery&x=1", "' or 1=1 --"):
        assert client.get("/compare/context", params={"kind": bad}, headers=auth).status_code == 422, bad
    # the item being compared is never accepted by the server
    assert client.get("/compare/context", params={"kind": "food", "q": "biryani"}, headers=auth).json().get("query") is None


def test_only_confirmed_spends_count(client, auth):
    e = ev(500, "Blinkit") | {"review": "new_sender"}
    client.post("/upi/ingest", json={"events": [e]}, headers=auth)
    c = client.get("/compare/context?kind=grocery", headers=auth).json()
    assert c["platforms"] == [] and c["budget"]["spent"] == 0
