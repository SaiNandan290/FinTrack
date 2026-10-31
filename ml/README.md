# ML pipeline

## Dataset (genuine, public)
**Daily Household Transactions** (Kaggle, Indian personal transactions with UPI/cash/card modes).
Download `Daily Household Transactions.csv` from Kaggle (needs a free Kaggle login), put it in `ml/data/`, and **check the dataset's licence on its page before redistributing**.
Columns: `Date, Mode, Category, Subcategory, Note, Amount, Income/Expense, Currency`.

## Run
```bash
pip install -r ml/requirements.txt          # inside the repo venv (the API deps are needed by forecast.py)
cd ml
python eda.py                 --data "data/Daily Household Transactions.csv"
python train_categorizer.py   --data "data/Daily Household Transactions.csv"   # writes artifacts/categorizer.joblib
python train_anomaly.py       --data "data/Daily Household Transactions.csv"
python forecast.py            --data "data/Daily Household Transactions.csv"
```
Outputs land in `ml/reports/` (`eda.md`, `*_metrics.json`, `figures/`).
To use the trained categoriser in the API set `CATEGORIZER_MODEL_PATH=../../ml/artifacts/categorizer.joblib`
(requires `scikit-learn` + `joblib` in the API environment, otherwise the API silently uses keyword rules only).

## Smoke test without the dataset
`python make_synthetic.py` writes a **synthetic** file in the same schema. Use it only to check the scripts run;
numbers from it are not results and must not appear in a report.

## Honest limitations
* Categoriser uses only the free-text note; Kaggle notes are short and sometimes empty, so expect modest macro-F1 on rare classes.
* No anomaly labels exist; evaluation uses injected anomalies.
* Monthly series are short (often < 3 years), so seasonal models may not beat simple baselines - the script reports that either way.
