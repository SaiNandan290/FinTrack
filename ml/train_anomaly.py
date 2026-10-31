"""Anomaly detection for unusually large spends.

The real dataset has no anomaly labels, so evaluation uses *injected* anomalies (amount x 5-10 on a random 2% of
expense rows). This measures detection ability on a controlled signal; it is not a claim about real-world fraud.
Compares IsolationForest against the per-category robust z-score (MAD) used in production by the API.
"""
import argparse
import json

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.metrics import average_precision_score, f1_score, precision_score, recall_score

from common import REPORTS, clean, load_raw


def mad_scores(df: pd.DataFrame) -> np.ndarray:
    z = np.zeros(len(df))
    for _, idx in df.groupby("category").indices.items():
        a = df["amount"].values[idx]
        med = np.median(a)
        mad = np.median(np.abs(a - med)) or 1e-9
        z[idx] = 0.6745 * (a - med) / mad
    return z


def iforest_scores(df: pd.DataFrame, seed: int) -> np.ndarray:
    cat = df["category"].astype("category").cat.codes
    X = np.c_[df["log_amount"], cat, df["date"].dt.dayofweek, df["date"].dt.day]
    # per-category amount z in log space helps the forest see "large for this category"
    g = df.groupby("category")["log_amount"]
    rel = (df["log_amount"] - g.transform("median")) / (g.transform("std").fillna(1) + 1e-6)
    X = np.c_[X, rel]
    m = IsolationForest(n_estimators=300, contamination="auto", random_state=seed).fit(X)
    return -m.score_samples(X)


def main(path: str, seed: int):
    rng = np.random.default_rng(seed)
    df, _ = clean(load_raw(path))
    df = df[df["kind"] == "expense"].reset_index(drop=True)
    n_anom = max(int(0.02 * len(df)), 5)
    idx = rng.choice(len(df), n_anom, replace=False)
    y = np.zeros(len(df), dtype=int); y[idx] = 1
    df.loc[idx, "amount"] = df.loc[idx, "amount"] * rng.uniform(5, 10, n_anom)
    df["log_amount"] = np.log1p(df["amount"])

    out = {"n_rows": len(df), "n_injected": int(n_anom)}
    for name, s, thr in (("mad_zscore", mad_scores(df), 3.5), ("isolation_forest", iforest_scores(df, seed), None)):
        if thr is None:
            thr = np.quantile(s, 1 - n_anom / len(df))  # flag the same number of rows as injected (top-k)
        pred = (s > thr).astype(int)
        out[name] = {"precision": round(float(precision_score(y, pred, zero_division=0)), 4),
                     "recall": round(float(recall_score(y, pred, zero_division=0)), 4),
                     "f1": round(float(f1_score(y, pred, zero_division=0)), 4),
                     "average_precision": round(float(average_precision_score(y, s)), 4), "flagged": int(pred.sum())}
        print(name, out[name])
    (REPORTS / "anomaly_metrics.json").write_text(json.dumps(out, indent=2))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--data", required=True); ap.add_argument("--seed", type=int, default=42)
    a = ap.parse_args(); main(a.data, a.seed)
