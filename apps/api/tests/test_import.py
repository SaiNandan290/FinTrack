import io
import json

import openpyxl

from app.services import importer as imp


def post_preview(client, auth, name, content):
    return client.post("/import/preview", files={"file": (name, content)}, headers=auth)


def commit(client, auth, name, content, mode, mapping):
    return client.post("/import/commit", files={"file": (name, content)},
                       data={"payload": json.dumps({"mode": mode, "mapping": mapping})}, headers=auth)


KAGGLE = (
    "Date,Mode,Category,Subcategory,Note,Amount,Income/Expense,Currency\n"
    "20/09/2018 12:04:08,Cash,Transportation,Train,2 Place 5 to Place 0,30.0,Expense,INR\n"
    "19/09/2018 07:30:00,Credit Card,Food,snacks,Hungry,120.5,Expense,INR\n"
    "01/09/2018 09:00:00,Saving Bank account 1,Salary,Monthly,Salary,50000,Income,INR\n"
)


def test_kaggle_format_autodetect(client, auth):
    p = post_preview(client, auth, "daily.csv", KAGGLE).json()
    m = p["mapping"]
    assert (m["date"], m["amount"], m["kind"], m["category"], m["payment_method"]) == (
        "Date", "Amount", "Income/Expense", "Category", "Mode")
    assert p["suggested_mode"] == "transactions"
    r = commit(client, auth, "daily.csv", KAGGLE, "transactions", m).json()
    assert r["imported"] == 3
    txs = client.get("/transactions", headers=auth).json()
    assert {t["kind"] for t in txs} == {"expense", "income"}
    assert any(t["date"] == "2018-09-20" for t in txs)  # day-first dates
    # importing the same file again must not duplicate
    again = commit(client, auth, "daily.csv", KAGGLE, "transactions", m).json()
    assert again["imported"] == 0 and again["duplicates_skipped"] == 3


def test_bank_statement_debit_credit_and_currency_symbols(client, auth):
    csv = ("Txn Date;Narration;Withdrawal Amt.;Deposit Amt.\n"
           "05-03-2024;SWIGGY ORDER;\"₹1,250.50\";\n"
           "06-03-2024;SALARY ACME;;\"₹80,000.00\"\n"
           "07-03-2024;BIGBASKET;(300.00);\n")
    m = post_preview(client, auth, "bank.csv", csv).json()["mapping"]
    assert m["debit"] == "Withdrawal Amt." and m["credit"] == "Deposit Amt."
    r = commit(client, auth, "bank.csv", csv, "transactions", m).json()
    assert r["imported"] == 3
    cats = {t["description"]: t["category"] for t in client.get("/transactions", headers=auth).json()}
    assert cats["SWIGGY ORDER"] == "Food" and cats["BIGBASKET"] == "Groceries"  # auto-categorised from merchant


def test_excel_with_title_rows_and_budget_file(client, auth):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["My Household Budget 2024"])
    ws.append([])
    ws.append(["Category", "Monthly Budget"])
    for row in (["Rent", 20000], ["Groceries", 8000], ["Entertainment", 3000], ["Rent", 0]):
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    p = post_preview(client, auth, "budget.xlsx", buf.getvalue()).json()
    assert p["suggested_mode"] == "budget" and p["mapping"]["category"] == "Category"
    r = commit(client, auth, "budget.xlsx", buf.getvalue(), "budget", p["mapping"]).json()
    assert r["imported"] == 3
    state = client.get("/plan/state", headers=auth).json()
    assert {b["category"]: b["monthly_limit"] for b in state["budgets"]}["Rent"] == 20000


def test_json_and_errors(client, auth):
    data = json.dumps({"expenses": [{"date": "2024-02-01", "amount": 99, "category": "Food", "mode": "UPI"},
                                    {"date": "garbage", "amount": 5, "category": "Food", "mode": "UPI"}]})
    p = post_preview(client, auth, "x.json", data).json()
    r = commit(client, auth, "x.json", data, "transactions", p["mapping"]).json()
    assert r["imported"] == 1 and r["skipped"] == 1 and "unreadable date" in r["errors"][0]
    assert post_preview(client, auth, "x.exe", b"MZ").status_code == 422
    assert post_preview(client, auth, "x.csv", b"").status_code == 422
    assert commit(client, auth, "x.json", data, "transactions", {"date": "nope", "amount": "amount"}).status_code == 422


def test_header_detection_and_numbers():
    assert imp.to_number(__import__("pandas").Series(["₹1,234.50", "(20)", "abc", "Rs. 99"])).tolist()[0] == 1234.5
