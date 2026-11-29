# Evaluation

## How to produce the numbers for your report
1. Get the real dataset (see `ml/README.md`) and run `eda.py`, `train_categorizer.py`, `train_anomaly.py`, `forecast.py`. Metrics are written to `ml/reports/*.json`.
2. Seed a demo account: `python -m app.scripts.seed --file "<dataset>.csv"`, add income + a goal in the app.
3. Set `GEMINI_API_KEY` (or `GROQ_API_KEY`) and sign in as the administrator and press **Admin → Run quality check** (or `POST /admin/ai/eval`; it runs on the admin's own data). Results are stored in `llm_eval_results`.
4. Repeat step 3 with no key to get the offline rule-based baseline for comparison.

## Models and metrics
| Task | Models compared | Metrics |
|---|---|---|
| Category from note | LinearSVC, LogReg, ComplementNB on word+char TF-IDF | 5-fold CV macro-F1, held-out macro-F1/accuracy, majority baseline, confusion matrix |
| Anomalous spend | Per-category MAD z-score vs IsolationForest | Precision/recall/F1/AP on *injected* anomalies |
| Monthly forecast | naive, seasonal naive, 3-mo MA, production WMA+trend, Holt damped, Holt-Winters, SARIMA | MAE, RMSE, sMAPE, MAPE, rolling-origin one-step |
| Budget optimiser | LP | Property tests: critical never cut; cuts ≥ shortfall when feasible; infeasibility reported |

## LLM evaluation method
Golden questions are generated from the user's data; ground truth comes from the analytics code, not from an LLM.

| Metric | Definition |
|---|---|
| Accuracy | expected figure/category appears in the answer (±0.5 % or ₹1) |
| Groundedness | every significant number in the answer also appears in the tool outputs the model received |
| Hallucination rate | share of answers containing at least one number that no tool returned |
| Relevance | answer mentions the entity asked about (month/category/concept) |
| Refusal accuracy | off-topic prompt is declined |
| Sources | each answer lists the tools called and transaction ids used (shown in the chat UI) |

Limits: numbers the model *derives* (e.g. a difference of two tool values) are flagged as ungrounded (conservative); relevance is keyword-based, not a human judgement. For a stronger report add a manual review of ~30 answers and an LLM-as-judge pass.

## Results
**Not yet filled in.** The sandbox this repo was generated in had no access to the Kaggle dataset or to a live LLM key, so no real-data or real-LLM numbers exist. The pipelines were smoke-tested on synthetic data only (those numbers are meaningless and are not reported).
