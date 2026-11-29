"""Tiny additive migrations for existing databases (create_all never adds columns to existing tables)."""
import logging
import secrets
import uuid

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

log = logging.getLogger("fintrack.migrate")

# table -> [(column, DDL type, default SQL or None)]
ADD_COLUMNS = {
    "users": [("token_key", "VARCHAR(32)", None), ("account_id", "VARCHAR(36)", None), ("ai_enabled", "BOOLEAN", "FALSE"),
              ("learn_categories", "BOOLEAN", "TRUE"), ("is_admin", "BOOLEAN", "FALSE")],
    "transactions": [("review_reason", "VARCHAR(30)", None), ("category_source", "VARCHAR(10)", None)],
}

# One-time fill when a column is first added. Spends typed in by hand and imported files carry the user's own
# categories; captured UPI payments were categorised automatically (their earlier edits can't be told apart).
BACKFILL = {
    ("transactions", "category_source"): [
        "UPDATE transactions SET category_source = 'user' WHERE source = 'manual'",
        "UPDATE transactions SET category_source = 'import' WHERE source = 'import'",
        "UPDATE transactions SET category_source = 'auto' WHERE source = 'upi'",
    ],
}


def run(engine: Engine) -> None:
    insp = inspect(engine)
    tables = set(insp.get_table_names())
    with engine.begin() as conn:
        for table, cols in ADD_COLUMNS.items():
            if table not in tables:
                continue
            have = {c["name"] for c in insp.get_columns(table)}
            for name, ddl, default in cols:
                if name not in have:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}" + (f" DEFAULT {default}" if default else "")))
                    for stmt in BACKFILL.get((table, name), []):
                        conn.execute(text(stmt))
                    log.info("migration: added %s.%s", table, name)
        if "users" in tables:
            # every existing user gets their own random token key + account id (old tokens stop working -> log in again)
            for (uid,) in conn.execute(text("SELECT id FROM users WHERE token_key IS NULL OR account_id IS NULL")).all():
                conn.execute(text("UPDATE users SET token_key = COALESCE(token_key, :k), account_id = COALESCE(account_id, :a) WHERE id = :i"),
                             {"k": secrets.token_hex(16), "a": str(uuid.uuid4()), "i": uid})
