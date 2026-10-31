"""Cleaning audit + exploratory data analysis. Writes reports/eda.md and reports/figures/*.png"""
import argparse
import json

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

from common import REPORTS, clean, load_raw, monthly_expense


def main(path: str):
    df, audit = clean(load_raw(path))
    fig = REPORTS / "figures"
    exp = df[df["kind"] == "expense"]

    ax = exp.groupby("category")["amount"].sum().sort_values().plot.barh(figsize=(7, 5), color="#6C5CE7")
    ax.set_title("Total expense by category"); plt.tight_layout(); plt.savefig(fig / "eda_category_total.png", dpi=130); plt.close()

    monthly_expense(df).plot(figsize=(9, 3.5), marker="o", color="#00B894", title="Monthly expense")
    plt.tight_layout(); plt.savefig(fig / "eda_monthly_expense.png", dpi=130); plt.close()

    exp.boxplot(column="log_amount", by="category", rot=60, figsize=(9, 4.5))
    plt.suptitle(""); plt.title("log(1+amount) by category (outlier structure)"); plt.tight_layout()
    plt.savefig(fig / "eda_amount_boxplot.png", dpi=130); plt.close()

    pm = exp.groupby("mode")["amount"].agg(["count", "sum", "median"]).sort_values("sum", ascending=False)
    pm["sum"].plot.pie(figsize=(5, 5), autopct="%1.0f%%", ylabel="", title="Spend by payment mode")
    plt.tight_layout(); plt.savefig(fig / "eda_payment_mode.png", dpi=130); plt.close()

    dow = exp.groupby(exp["date"].dt.day_name())["amount"].sum()
    dow = dow.reindex(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"])
    dow.plot.bar(figsize=(7, 3.5), color="#FD79A8", title="Spend by weekday"); plt.tight_layout()
    plt.savefig(fig / "eda_weekday.png", dpi=130); plt.close()

    top = exp.groupby("category")["amount"].agg(["count", "sum", "mean", "median", "std"]).sort_values("sum", ascending=False).round(1)
    income = df[df["kind"] == "income"]["amount"].sum()
    md = [
        "# EDA report", "", "## Cleaning audit", "```json", json.dumps(audit, indent=2), "```", "",
        f"Date range: {df['date'].min().date()} to {df['date'].max().date()}  |  expense rows: {len(exp)}  |  income rows: {len(df) - len(exp)}",
        f"Total income {income:,.0f}, total expense {exp['amount'].sum():,.0f}, overall savings rate "
        f"{(income - exp['amount'].sum()) / income:.1%}" if income else "No income rows found.", "",
        "## Category statistics", top.to_string(), "",
        "## Payment modes", pm.round(1).to_string(), "",
        "Figures: reports/figures/eda_*.png",
    ]
    (REPORTS / "eda.md").write_text("\n".join(md))
    print("wrote reports/eda.md")
    print(json.dumps(audit, indent=2))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--data", required=True); main(ap.parse_args().data)
