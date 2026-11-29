"""Import any tabular budgeting file (CSV / XLSX / JSON / PDF) into the canonical schema.

Pipeline: read -> locate header row -> heuristic column mapping (names + content sniffing)
          -> optional LLM refinement (headers + 3 sample rows only) -> user confirms -> validate & load.
"""
import csv
import io
import json
import re
import warnings
import zipfile
from datetime import date

import pandas as pd

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 20_000
FIELDS = ["date", "amount", "debit", "credit", "kind", "category", "payment_method", "description"]

SYN = {
    "date": ["date", "transaction date", "txn date", "value date", "posted", "posting date", "booking date", "day", "when", "timestamp", "datetime", "time"],
    "amount": ["amount", "amt", "transaction amount", "value", "cost", "price", "spent", "total", "sum", "inr", "rs", "budget", "limit", "planned"],
    "debit": ["debit", "withdrawal", "withdrawals", "dr", "paid out", "money out", "withdrawal amt"],
    "credit": ["credit", "deposit", "deposits", "cr", "paid in", "money in", "deposit amt"],
    "kind": ["income/expense", "income expense", "type", "transaction type", "txn type", "kind", "dr/cr", "cr/dr", "direction"],
    "category": ["category", "categories", "cat", "head", "expense category", "spend category", "budget category", "bucket"],
    "payment_method": ["mode", "payment method", "payment mode", "method", "paid via", "paid with", "account", "payment", "via", "instrument", "card"],
    "description": ["description", "note", "notes", "narration", "details", "memo", "remarks", "merchant", "payee", "particulars", "title", "name", "item"],
}
KIND_VALUES = {"income", "expense", "debit", "credit", "dr", "cr", "deposit", "withdrawal", "spend", "salary", "received", "paid"}
PAYMENT_VALUES = {"upi", "cash", "card", "credit card", "debit card", "net banking", "netbanking", "wallet", "bank", "cheque", "neft", "imps"}


class ImportError_(ValueError):
    pass


def norm(h) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9/ ]+", " ", str(h).lower())).strip()


# ---------- reading
def _guess_header(df: pd.DataFrame) -> pd.DataFrame:
    df = df.dropna(how="all").dropna(axis=1, how="all").reset_index(drop=True)
    if df.empty:
        raise ImportError_("The file has no data")
    hdr = 0
    for i in range(min(15, len(df))):
        vals = [v for v in df.iloc[i].tolist() if pd.notna(v) and str(v).strip() != ""]
        if len(vals) >= max(2, 0.6 * df.shape[1]) and all(not re.fullmatch(r"[-+()₹$,.\d\s]+", str(v)) for v in vals):
            hdr = i
            break
    cols, seen = [], {}
    for j, v in enumerate(df.iloc[hdr].tolist()):
        name = str(v).strip() if pd.notna(v) and str(v).strip() else f"column_{j + 1}"
        seen[name] = seen.get(name, 0) + 1
        cols.append(name if seen[name] == 1 else f"{name}_{seen[name]}")
    out = df.iloc[hdr + 1:].copy()
    out.columns = cols
    return out.reset_index(drop=True)


MAX_XLSX_UNZIPPED = 60 * 1024 * 1024
MAX_XLSX_ENTRIES = 2000


def _check_xlsx(content: bytes) -> None:
    """Reject 'zip bombs': an .xlsx is a zip file, and a few MB can unpack to gigabytes and exhaust the server's memory."""
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            infos = z.infolist()
    except zipfile.BadZipFile:
        raise ImportError_("This .xlsx file is damaged or is not really an Excel file")
    total = sum(i.file_size for i in infos)
    if len(infos) > MAX_XLSX_ENTRIES or total > MAX_XLSX_UNZIPPED or any(
            i.compress_size and i.file_size / i.compress_size > 200 for i in infos):
        raise ImportError_("This spreadsheet is too large when unpacked - save it as .csv and import that instead")


def read_table(content: bytes, filename: str) -> pd.DataFrame:
    if len(content) > MAX_BYTES:
        raise ImportError_("File too large (limit 5 MB)")
    ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    try:
        if ext in ("csv", "tsv", "txt"):
            text = content.decode("utf-8-sig", errors="replace")
            try:
                delim = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|").delimiter
            except csv.Error:
                delim = ","
            df = pd.read_csv(io.StringIO(text), sep=delim, header=None, dtype=str, engine="python", on_bad_lines="skip")
        elif ext in ("xlsx", "xlsm"):
            _check_xlsx(content)
            sheets = pd.read_excel(io.BytesIO(content), sheet_name=None, header=None, dtype=object)
            if not sheets:
                raise ImportError_("The workbook has no sheets")
            df = max(sheets.values(), key=lambda d: d.size)
        elif ext == "xls":
            raise ImportError_("Legacy .xls is not supported - save the file as .xlsx or .csv")
        elif ext == "json":
            data = json.loads(content.decode("utf-8-sig"))
            if isinstance(data, dict):
                lists = [v for v in data.values() if isinstance(v, list)]
                data = max(lists, key=len) if lists else [data]
            df = pd.json_normalize(data).astype(object)
            df = pd.concat([pd.DataFrame([df.columns], columns=df.columns), df], ignore_index=True)
        elif ext == "pdf":
            import pdfplumber

            rows = []
            with pdfplumber.open(io.BytesIO(content)) as pdf:
                for page in pdf.pages[:30]:
                    for table in page.extract_tables():
                        rows.extend(table)
            if not rows:
                raise ImportError_("No table found in this PDF - export the statement as CSV or Excel instead")
            df = pd.DataFrame(rows).astype(object)
        else:
            raise ImportError_("Unsupported file type. Use CSV, XLSX, JSON or PDF")
    except ImportError_:
        raise
    except Exception as e:
        raise ImportError_(f"Could not read the file: {type(e).__name__}") from e
    df = _guess_header(df)
    if len(df) > MAX_ROWS:
        raise ImportError_(f"Too many rows (limit {MAX_ROWS:,})")
    return df


# ---------- parsing helpers
def to_number(s: pd.Series) -> pd.Series:
    """Strict numeric parser: handles ₹/Rs/INR/$, thousands separators, (negatives). Dates/words -> NaN."""

    def conv(v):
        if v is None or (isinstance(v, float) and pd.isna(v)):
            return float("nan")
        if isinstance(v, (int, float)):
            return float(v)
        t = str(v).strip()
        neg = t.startswith("(") and t.endswith(")")
        t = re.sub(r"(?i)\b(rs|inr|usd)\b\.?|[₹$€£]", "", t.strip("()"))
        t = re.sub(r"(?i)\s*(cr|dr)\.?$", "", t).replace(",", "").replace(" ", "")
        if not re.fullmatch(r"[-+]?(\d+(\.\d*)?|\.\d+)", t):
            return float("nan")
        x = float(t)
        return -abs(x) if neg else x

    return s.map(conv)


def to_dates(s: pd.Series) -> pd.Series:
    num = to_number(s)
    if num.notna().mean() > 0.9 and num.between(20000, 80000).all():  # Excel serial dates
        return pd.to_datetime(num, unit="D", origin="1899-12-30", errors="coerce")
    txt = s.astype(str).str.strip()
    best = None
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for dayfirst in (True, False):  # tie -> day-first (India)
            d = pd.to_datetime(txt, errors="coerce", dayfirst=dayfirst, format="mixed")
            if best is None or d.notna().sum() > best.notna().sum():
                best = d
    return best


def _rate_numeric(s):
    return to_number(s.dropna()).notna().mean() if s.notna().any() else 0.0


def _rate_date(s):
    sn = s.dropna()
    if sn.empty or _rate_numeric(sn) > 0.95 and not to_number(sn).between(20000, 80000).all():
        return 0.0
    return to_dates(sn).notna().mean()


def _score(field: str, col: str, s: pd.Series) -> float:
    n, sc = norm(col), 0.0
    for syn in SYN[field]:
        if n == syn:
            sc = max(sc, 10)
        elif syn in n.split() or (len(syn) > 3 and syn in n):
            sc = max(sc, 5)
    vals = s.dropna().astype(str).str.strip().str.lower()
    if vals.empty:
        return sc - 5
    if field == "date":
        r = _rate_date(s)
        sc += 8 * r if r > 0.8 else -6 * (1 - r)
    elif field in ("amount", "debit", "credit"):
        r = _rate_numeric(s)
        sc += 4 * r if r > 0.8 else -8 * (1 - r)
        if field == "amount" and _rate_date(s) > 0.8:
            sc -= 10
    elif field == "kind":
        sc += 8 if vals.isin(KIND_VALUES).mean() > 0.9 else -3
    elif field == "payment_method":
        sc += 6 if vals.isin(PAYMENT_VALUES).mean() > 0.5 else 0
    elif field == "category":
        textual = _rate_numeric(s) < 0.5
        low_card = vals.nunique() <= max(40, 0.3 * len(vals))
        sc += 2 if (textual and low_card) else -4
    elif field == "description":
        sc += 1 if _rate_numeric(s) < 0.5 else -4
    return sc


def detect_mapping(df: pd.DataFrame) -> dict:
    used: set[str] = set()
    mapping: dict[str, str | None] = {f: None for f in FIELDS}

    def best(field, threshold=5.0):
        cands = [(_score(field, c, df[c]), c) for c in df.columns if c not in used]
        cands = [x for x in cands if x[0] >= threshold]
        return max(cands)[1] if cands else None

    for f in ("date", "debit", "credit"):
        pick = best(f, 9 if f != "date" else 5)
        if pick:
            mapping[f] = pick
            used.add(pick)
    if not (mapping["debit"] and mapping["credit"]):  # need both, else treat as plain amount
        for f in ("debit", "credit"):
            if mapping[f]:
                used.discard(mapping[f])
                mapping[f] = None
        mapping["amount"] = best("amount")
        if mapping["amount"]:
            used.add(mapping["amount"])
    for f in ("kind", "payment_method", "category", "description"):
        pick = best(f)
        if pick:
            mapping[f] = pick
            used.add(pick)
    return mapping


def suggest_mode(mapping: dict) -> str:
    has_amt = mapping["amount"] or (mapping["debit"] and mapping["credit"])
    return "transactions" if mapping["date"] and has_amt else "budget"


# ---------- optional LLM-assisted mapping
def refine_with_llm(df: pd.DataFrame, heuristic: dict, complete_json) -> dict:
    sample = df.head(3).astype(str).values.tolist()  # privacy: headers + 3 rows only
    prompt = (
        "Map spreadsheet columns to a personal-finance schema. Reply with JSON only, keys: "
        f"{FIELDS}, values: the exact column header or null.\n"
        f"Headers: {list(df.columns)}\nSample rows: {sample}\nHeuristic guess: {heuristic}"
    )
    try:
        out = complete_json(prompt)
    except Exception:
        return heuristic
    if not isinstance(out, dict):
        return heuristic
    cols = set(df.columns)
    merged = {f: (out.get(f) if out.get(f) in cols else heuristic[f]) for f in FIELDS}
    return merged


# ---------- normalisation
def canonical_payment(v) -> str:
    t = norm(v) if v is not None and not (isinstance(v, float) and pd.isna(v)) else ""
    if not t:
        return "other"
    if re.search(r"upi|gpay|google pay|phonepe|paytm|bhim", t):
        return "upi"
    if "cash" in t:
        return "cash"
    if "credit" in t:
        return "credit card"
    if "debit" in t or "card" in t:
        return "debit card"
    if re.search(r"net ?banking|bank|neft|imps|rtgs|transfer", t):
        return "net banking"
    if "wallet" in t:
        return "wallet"
    return t[:30]


def to_records(df: pd.DataFrame, m: dict) -> tuple[list[dict], list[str]]:
    """Return (records, warnings). Each record: kind, amount, date, category, payment_method, description."""
    errors: list[str] = []
    dates = to_dates(df[m["date"]]) if m.get("date") else pd.Series([pd.NaT] * len(df))
    if m.get("debit") and m.get("credit"):
        debit, credit = to_number(df[m["debit"]]).fillna(0).abs(), to_number(df[m["credit"]]).fillna(0).abs()
        amount = debit.where(debit > 0, credit)
        kinds = pd.Series(["expense" if d > 0 else "income" for d in debit], index=df.index)
    elif m.get("amount"):
        raw = to_number(df[m["amount"]])
        if m.get("kind"):
            kv = df[m["kind"]].astype(str).str.lower()
            kinds = kv.map(lambda x: "income" if re.search(r"income|credit|^cr|deposit|salary|received", x) else "expense")
        elif (raw < 0).mean() >= 0.2 and (raw > 0).mean() >= 0.05:
            kinds = raw.map(lambda x: "expense" if x < 0 else "income")
        else:
            kinds = pd.Series(["expense"] * len(df), index=df.index)
        amount = raw.abs()
    else:
        raise ImportError_("No amount column selected")

    cat = df[m["category"]] if m.get("category") else pd.Series([None] * len(df))
    pay = df[m["payment_method"]] if m.get("payment_method") else pd.Series([None] * len(df))
    desc = df[m["description"]] if m.get("description") else pd.Series([None] * len(df))
    recs = []
    for i in range(len(df)):
        d, a = dates.iloc[i], amount.iloc[i]
        if pd.isna(d):
            errors.append(f"row {i + 2}: unreadable date")
            continue
        if pd.isna(a) or a <= 0 or a > 100_000_000:
            errors.append(f"row {i + 2}: invalid amount")
            continue
        c = cat.iloc[i]
        ds = desc.iloc[i]
        recs.append({
            "kind": kinds.iloc[i], "amount": round(float(a), 2), "date": d.date() if hasattr(d, "date") else d,
            "category": None if pd.isna(c) or not str(c).strip() else str(c),
            "payment_method": canonical_payment(pay.iloc[i]),
            "description": None if pd.isna(ds) or not str(ds).strip() else str(ds).strip()[:200],
        })
    return recs, errors


def to_budget_rows(df: pd.DataFrame, m: dict) -> tuple[dict[str, float], list[str]]:
    if not (m.get("category") and m.get("amount")):
        raise ImportError_("Budget import needs a category column and an amount column")
    amounts = to_number(df[m["amount"]])
    out: dict[str, float] = {}
    errors = []
    for i, (c, a) in enumerate(zip(df[m["category"]], amounts)):
        if pd.isna(c) or not str(c).strip() or pd.isna(a) or a < 0:
            errors.append(f"row {i + 2}: skipped")
            continue
        out[str(c).strip()] = out.get(str(c).strip(), 0) + float(a)
    return out, errors
