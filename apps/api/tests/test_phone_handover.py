"""'This phone': switching which account a phone records payments for needs the current owner's password."""
from tests.conftest import register

A_PW = "correct-horse-1"


def account_id(client, h):
    return client.get("/auth/me", headers=h).json()["account_id"]


def handover(client, h, email, password, acc):
    return client.post("/upi/phone-handover", json={"email": email, "password": password, "account_id": acc}, headers=h)


def test_owner_password_hands_the_phone_over_and_tells_the_owner(client, auth, auth2):
    a_id = account_id(client, auth)
    r = handover(client, auth2, "a@example.com", A_PW, a_id)
    assert r.status_code == 200 and r.json() == {"ok": True}  # a yes/no only: no sign-in tokens are ever issued
    a_notes = client.get("/upi/phone-handovers", headers=auth).json()["handovers"]
    b_notes = client.get("/upi/phone-handovers", headers=auth2).json()["handovers"]
    assert len(a_notes) == 1 and b_notes == []  # only the owner who lost the phone is told


def test_every_failure_gets_the_same_answer(client, auth, auth2):
    a_id = account_id(client, auth)
    c = register(client, "c@example.com")
    c_id = account_id(client, c)
    answers = [
        handover(client, auth2, "a@example.com", "wrong-password", a_id),      # wrong password
        handover(client, auth2, "nobody@example.com", A_PW, a_id),             # unknown email
        handover(client, auth2, "c@example.com", A_PW, a_id),                  # someone else's email
        handover(client, auth2, "a@example.com", A_PW, c_id),                  # right login, but not this phone's owner
    ]
    assert {r.status_code for r in answers} == {403}
    assert len({r.json()["detail"] for r in answers}) == 1
    assert client.get("/upi/phone-handovers", headers=auth).json()["handovers"] == []


def test_five_wrong_passwords_lock_the_switch_for_that_owner(client, auth, auth2):
    a_id = account_id(client, auth)
    for _ in range(5):
        assert handover(client, auth2, "a@example.com", "guess-guess", a_id).status_code == 403
    assert handover(client, auth2, "a@example.com", A_PW, a_id).status_code == 429  # even the right one now waits
    d = register(client, "d@example.com")
    assert handover(client, d, "a@example.com", A_PW, a_id).status_code == 429      # another account can't bypass it
    assert client.get("/upi/phone-handovers", headers=auth).json()["handovers"] == []


def test_one_account_cannot_spray_guesses_at_many_owners(client, auth, auth2):
    ids = [account_id(client, register(client, f"o{i}@example.com")) for i in range(5)]
    for i, acc in enumerate(ids):
        assert handover(client, auth2, f"o{i}@example.com", "guess-guess", acc).status_code == 403
    a_id = account_id(client, auth)
    assert handover(client, auth2, "a@example.com", A_PW, a_id).status_code == 429


def test_handover_input_rules(client, auth, auth2):
    a_id = account_id(client, auth)
    assert client.post("/upi/phone-handover", json={"email": "a@example.com", "password": A_PW, "account_id": a_id}).status_code == 401
    assert handover(client, auth, "a@example.com", A_PW, a_id).status_code == 400  # already yours
    bad = [{"email": "a@example.com", "password": A_PW, "account_id": "not-an-id"},
           {"email": "a@example.com", "password": A_PW, "account_id": a_id, "name": "My phone"},  # the phone name never reaches the server
           {"email": "not-an-email", "password": A_PW, "account_id": a_id},
           {"email": "a@example.com", "password": "x" * 129, "account_id": a_id}]
    for body in bad:
        assert client.post("/upi/phone-handover", json=body, headers=auth2).status_code == 422
    assert client.get("/upi/phone-handovers").status_code == 401


def test_phone_of_a_deleted_account_can_be_taken_without_a_password(client, auth, auth2):
    a_id = account_id(client, auth)
    orphan = lambda acc: client.post("/upi/phone-orphan", json={"account_id": acc}, headers=auth2)
    r = orphan(a_id)
    assert r.status_code == 403 and "still exists" in r.json()["detail"]  # A exists: A must confirm
    assert client.post("/account/delete", json={"password": A_PW}, headers=auth).json() == {"deleted": True}
    assert orphan(a_id).status_code == 200                                 # A is gone: nobody to ask
    assert client.post("/upi/phone-orphan", json={"account_id": account_id(client, auth2)}, headers=auth2).status_code == 400
    assert client.post("/upi/phone-orphan", json={"account_id": "x"}, headers=auth2).status_code == 422
    assert client.post("/upi/phone-orphan", json={"account_id": a_id}).status_code == 401
