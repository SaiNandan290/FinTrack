"""Personal categoriser: learns from the user's own choices, never from automatic/captured labels, per-user only."""
import uuid
from datetime import date, datetime

from app.services import personal_categorizer as pc

from .conftest import register

TODAY = date.today().isoformat()


def add(client, h, desc, cat, **kw):
    r = client.post("/transactions", json={"amount": 100, "date": TODAY, "description": desc, "category": cat, **kw}, headers=h)
    assert r.status_code in (200, 201), r.text
    return r.json()


def ingest(client, h, *merchants):
    evs = [{"id": str(uuid.uuid4()), "amount": 50 + i, "merchant": m,
            "timestamp": datetime.now().replace(microsecond=0).isoformat()} for i, m in enumerate(merchants)]
    return client.post("/upi/ingest", json={"events": evs}, headers=h).json()


def test_one_correction_teaches_upi_capture(client, auth):
    first = ingest(client, auth, "Netflix")[0]
    assert (first["category"], first["category_source"]) == ("Subscriptions", "auto")  # built-in rule
    client.patch(f"/transactions/{first['id']}", json={"category": "Entertainment"}, headers=auth)
    nxt = ingest(client, auth, "NETFLIX")[0]
    assert (nxt["category"], nxt["category_source"]) == ("Entertainment", "learned")


def test_receiver_names_are_normalised(client, auth):
    add(client, auth, "Ramesh Kirana", "Groceries")
    out = ingest(client, auth, "RAMESH KIRANA PVT LTD", "ramesh kirana")
    assert [t["category"] for t in out] == ["Groceries", "Groceries"]


def test_model_generalises_to_unseen_receivers(client, auth):
    for name in ["Sri Murugan Tiffin Centre", "Anand Tiffin House", "Ganesh Tiffin Stall", "Lakshmi Tiffin Corner",
                 "Balaji Tiffin Point", "Saravana Tiffin", "Kumar Tiffin Shop"]:
        add(client, auth, name, "Breakfast")
    for name in ["Kumar Auto Stand", "Ravi Auto Rickshaw", "Station Auto Stand", "Murugan Auto"]:
        add(client, auth, name, "Commute")
    t = ingest(client, auth, "Velu Tiffin Centre")[0]  # never seen, but clearly like the others
    assert (t["category"], t["category_source"]) == ("Breakfast", "learned")


def test_never_learns_from_its_own_or_automatic_labels(client, auth):
    # captured payments are categorised automatically: they must not become training labels
    for _ in range(3):
        ingest(client, auth, "Mystery Shop")
    assert client.get("/plan/learning", headers=auth).json()["labels"] == 0
    # a fake SMS payment cannot teach a category unless the user edits it
    t = ingest(client, auth, "Attacker Store")[0]
    assert t["category_source"] == "auto" and client.get("/plan/learning", headers=auth).json()["labels"] == 0


def test_learning_is_per_user(client, auth, auth2):
    add(client, auth, "Zepto", "Snacks")
    assert ingest(client, auth2, "Zepto")[0]["category"] == "Groceries"  # user 2 still gets the built-in rule
    assert ingest(client, auth, "Zepto")[0]["category"] == "Snacks"


def test_switching_learning_off(client, auth):
    add(client, auth, "Zepto", "Snacks")
    client.patch("/auth/me", json={"learn_categories": False}, headers=auth)
    assert ingest(client, auth, "Zepto")[0]["category"] == "Groceries"
    client.patch("/auth/me", json={"learn_categories": True}, headers=auth)
    assert ingest(client, auth, "Zepto")[0]["category"] == "Snacks"


def test_evaluation_reports_counts_only(client, admin):
    auth = admin  # evaluation is an admin tool, run on the admin's own data
    for i in range(12):
        add(client, auth, f"Dosa Corner {i % 3}", "Breakfast")
        add(client, auth, f"Metro Card {i % 3}", "Commute")
    r = client.post("/admin/learning/evaluate", headers=auth).json()
    assert r["labels"] == 24 and r["personalised_accuracy"] > r["builtin_rules_accuracy"]
    text = str(r).lower()
    assert "dosa" not in text and "metro card" not in text  # no receiver names in the output


def test_import_labels_are_learned(client, auth):
    csv = "Date,Amount,Category,Note\n" + "\n".join(f"2026-11-0{i},100,Tuition,Brilliant Classes" for i in range(1, 4))
    r = client.post("/import/commit", files={"file": ("mine.csv", csv.encode())},
                    data={"payload": '{"mode":"transactions","mapping":{"date":"Date","amount":"Amount","category":"Category","description":"Note"}}'},
                    headers=auth)
    assert r.status_code == 200, r.text
    assert ingest(client, auth, "BRILLIANT CLASSES")[0]["category"] == "Tuition"


def test_receiver_key_and_bounded_model():
    assert pc.receiver_key("ZEPTO MARKETPLACE PVT LTD") == "zepto marketplace"
    assert pc.receiver_key("9876543210") == ""
    nb = pc.NaiveBayes()
    assert nb.predict("anything") == (None, 0.0)  # no guesses without enough data


def test_model_does_not_guess_for_unrelated_receivers(client, auth):
    # regression: with a few labels, an unrelated receiver was "guessed" from class priors (Swiggy -> Entertainment)
    for n, cat in [("Netflix", "Entertainment"), ("Ramesh Kirana", "Groceries"), ("Annapoorna Mess", "Food")] * 4:
        add(client, auth, n, cat)
    out = ingest(client, auth, "Swiggy", "Unknown Person")
    assert (out[0]["category"], out[0]["category_source"]) == ("Food", "auto")          # built-in rule
    assert (out[1]["category"], out[1]["category_source"]) == ("Miscellaneous", "auto")  # nothing known
    assert ingest(client, auth, "RAMESH KIRANA STORES")[0]["category"] == "Groceries"   # similar name still learned
