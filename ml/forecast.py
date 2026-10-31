"""Monthly expense forecasting with rolling-origin (expanding window) one-step-ahead evaluation.

Models: naive, seasonal naive (12), 3-month moving average, the production forecaster used by the API
(app.services.analytics.forecast), Holt damped trend, and Holt-Winters / SARIMA when enough history exists.
"""
import argparse
import json
import sys
import warnings
from pathlib import Path

import numpy as np

from common import REPORTS, clean, load_raw, monthly_expense

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps" / "api"))
from app.services.analytics import forecast as api_forecast  # noqa: E402  (evaluate the real production code)


def smape(a, f):
    a, f = np.array(a), np.array(f)
    return float(np.mean(2 * np.abs(f - a) / (np.abs(a) + np.abs(f) + 1e-9)) * 100)


def mape(a, f):
    a, f = np.array(a), np.array(f)
    return float(np.mean(np.abs((a - f) / np.maximum(a, 1e-9))) * 100)


def models(hist: list[float]) -> dict[str, float]:
    from statsmodels.tsa.holtwinters import ExponentialSmoothing
    from statsmodels.tsa.statespace.sarimax import SARIMAX

    out = {"naive": hist[-1], "moving_avg_3": float(np.mean(hist[-3:])),
           "api_wma_trend": api_forecast(hist, "2000-01")["expense"]}
    if len(hist) >= 12:
        out["seasonal_naive_12"] = hist[-12]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            out["holt_damped"] = float(ExponentialSmoothing(hist, trend="add", damped_trend=True).fit().forecast(1)[0])
        except Exception:
            pass
        if len(hist) >= 24:
            try:
                out["holt_winters_seasonal"] = float(ExponentialSmoothing(hist, trend="add", damped_trend=True, seasonal="add", seasonal_periods=12).fit().forecast(1)[0])
            except Exception:
                pass
            try:
                out["sarima_111_011_12"] = float(SARIMAX(hist, order=(1, 1, 1), seasonal_order=(0, 1, 1, 12)).fit(disp=False).forecast(1)[0])
            except Exception:
                pass
    return out


def main(path: str, min_train: int):
    df, _ = clean(load_raw(path))
    s = monthly_expense(df)
    series = s.values.astype(float)
    if len(series) < min_train + 3:
        raise SystemExit(f"Need at least {min_train + 3} months of history, found {len(series)}")
    preds: dict[str, list[float]] = {}
    actual = []
    for t in range(min_train, len(series)):
        actual.append(series[t])
        for name, f in models(list(series[:t])).items():
            preds.setdefault(name, []).append(f)
    res = {}
    for name, f in preds.items():
        if len(f) == len(actual):
            res[name] = {"MAE": round(float(np.mean(np.abs(np.array(actual) - f))), 1),
                         "RMSE": round(float(np.sqrt(np.mean((np.array(actual) - f) ** 2))), 1),
                         "sMAPE_%": round(smape(actual, f), 2), "MAPE_%": round(mape(actual, f), 2)}
    out = {"months": len(series), "evaluated_points": len(actual), "results": dict(sorted(res.items(), key=lambda kv: kv[1]["sMAPE_%"]))}
    (REPORTS / "forecast_metrics.json").write_text(json.dumps(out, indent=2))
    for k, v in out["results"].items():
        print(f"{k:24s} {v}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--data", required=True); ap.add_argument("--min-train", type=int, default=18)
    a = ap.parse_args(); main(a.data, a.min_train)
