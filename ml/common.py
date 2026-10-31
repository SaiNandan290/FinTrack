"""Shared loading + cleaning for the Kaggle 'Daily Household Transactions' schema:
Date, Mode, Category, Subcategory, Note, Amount, Income/Expense, Currency
"""
import re
import warnings
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).parent
DATA = ROOT / "data"
REPORTS = ROOT / "reports"
ARTIFACTS = ROOT / "artifacts"
for d in (DATA, REPORTS / "figures", ARTIFACTS):
    d.mkdir(parents=True, exist_ok=True)


def load_raw(path: str | Path) -> pd.DataFrame:
    return pd.read_csv(path, dtype=str)


def clean(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Return (clean_df, audit) where audit counts every row removed/changed and why."""
    audit = {"rows_raw": len(df)}
    df = df.copy()
    df.columns = [c.strip().lower().replace("/", "_").replace(" ", "_") for c in df.columns]
    df = df.rename(columns={"income_expense": "kind"})

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        parsed = pd.to_datetime(df["date"], dayfirst=True, errors="coerce", format="mixed")
    audit["bad_date"] = int(parsed.isna().sum())
    df["date"] = parsed
    df["amount"] = pd.to_numeric(df["amount"].str.replace(",", "", regex=False), errors="coerce")
    audit["bad_amount"] = int((df["amount"].isna() | (df["amount"] <= 0)).sum())
    df = df.dropna(subset=["date", "amount"])
    df = df[df["amount"] > 0]

    if "currency" in df:
        audit["non_inr_dropped"] = int((df["currency"].fillna("INR") != "INR").sum())
        df = df[df["currency"].fillna("INR") == "INR"]

    before = len(df)
    df = df.drop_duplicates()
    audit["exact_duplicates_dropped"] = before - len(df)

    for c in ("mode", "category", "subcategory", "note"):
        if c in df:
            df[c] = df[c].fillna("").str.strip()
    df["category"] = df["category"].replace("", "Uncategorized").str.title()
    df["note_clean"] = df["note"].str.lower().str.replace(r"[^a-z0-9 ]+", " ", regex=True).str.replace(r"\s+", " ", regex=True).str.strip()
    df["kind"] = df["kind"].str.lower().map(lambda x: "income" if "income" in str(x) else "expense")

    # outlier flag per category (log-IQR); flagged, not dropped - large spends are real
    df["log_amount"] = np.log1p(df["amount"])
    q1 = df.groupby("category")["log_amount"].transform(lambda s: s.quantile(0.25))
    q3 = df.groupby("category")["log_amount"].transform(lambda s: s.quantile(0.75))
    df["is_outlier"] = df["log_amount"] > q3 + 1.5 * (q3 - q1)
    audit["outliers_flagged"] = int(df["is_outlier"].sum())
    df["month"] = df["date"].dt.to_period("M")
    audit["rows_clean"] = len(df)
    return df.sort_values("date").reset_index(drop=True), audit


def monthly_expense(df: pd.DataFrame) -> pd.Series:
    s = df[df["kind"] == "expense"].groupby("month")["amount"].sum()
    return s.reindex(pd.period_range(s.index.min(), s.index.max(), freq="M"), fill_value=0.0)
