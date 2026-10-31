"""Generate a SYNTHETIC file in the Kaggle schema so the pipeline can be smoke-tested offline.

!!  Metrics computed on this file are NOT results. For the report use the real dataset (see README). !!
"""
import argparse

import numpy as np
import pandas as pd

CATS = {
    "Food": (["swiggy order", "zomato dinner", "lunch at canteen", "chai and snacks", "restaurant bill", "pizza night"], 250, 0.6),
    "Transportation": (["uber ride", "metro recharge", "petrol pump", "auto fare", "bus pass", "ola cab"], 180, 0.6),
    "Household": (["bigbasket groceries", "vegetables market", "milk and eggs", "dmart monthly stock", "cleaning supplies"], 900, 0.5),
    "Entertainment": (["netflix subscription", "movie tickets pvr", "bookmyshow", "spotify premium", "gaming topup"], 400, 0.6),
    "Health": (["apollo pharmacy", "doctor consultation", "medplus medicines", "dental checkup", "lab tests"], 700, 0.7),
    "Bills": (["electricity bill", "airtel broadband", "jio recharge", "water bill", "gas cylinder"], 1100, 0.4),
    "Shopping": (["amazon order", "myntra clothes", "flipkart sale", "ikea shelf", "shoes"], 1500, 0.8),
    "Rent": (["monthly house rent"], 18000, 0.02),
}


def main(out: str, months: int, seed: int):
    rng = np.random.default_rng(seed)
    rows = []
    start = pd.Timestamp("2022-01-01")
    for m in range(months):
        base = start + pd.DateOffset(months=m)
        season = 1 + 0.25 * np.sin(2 * np.pi * (base.month - 10) / 12)  # festive-season bump
        for cat, (notes, mean, sigma) in CATS.items():
            n = 1 if cat == "Rent" else rng.poisson(8 if cat in ("Food", "Transportation") else 3)
            for _ in range(n):
                d = base + pd.Timedelta(days=int(rng.integers(0, 28)), hours=int(rng.integers(8, 22)))
                amt = round(float(rng.lognormal(np.log(mean), sigma)) * season, 2)
                if rng.random() < 0.01:
                    amt *= 6  # rare real-looking spike
                rows.append([d.strftime("%d/%m/%Y %H:%M:%S"), rng.choice(["UPI", "Cash", "Credit Card", "Debit Card"], p=[.55, .15, .2, .1]),
                             cat, "", rng.choice(notes) if rng.random() > 0.15 else "", amt, "Expense", "INR"])
        rows.append([(base + pd.Timedelta(days=0)).strftime("%d/%m/%Y 09:00:00"), "Net Banking", "Salary", "", "salary credited", 85000.0, "Income", "INR"])
    pd.DataFrame(rows, columns=["Date", "Mode", "Category", "Subcategory", "Note", "Amount", "Income/Expense", "Currency"]).to_csv(out, index=False)
    print(f"wrote {len(rows)} synthetic rows to {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="data/synthetic_demo.csv")
    ap.add_argument("--months", type=int, default=36)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    main(a.out, a.months, a.seed)
