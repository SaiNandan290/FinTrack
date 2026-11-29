import logging
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import PrivateAttr
from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parent.parent
DEV_SECRET_FILE = API_DIR / ".dev-secret"  # git-ignored; created on first dev start
DEFAULT_DEV_SECRET = "dev-only-change-me-dev-only-change-me"  # old default, kept only to read legacy data
log = logging.getLogger("fintrack.config")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=API_DIR / ".env", extra="ignore")

    env: str = "dev"  # dev | prod
    database_url: str = "sqlite:///./fintrack.db"
    secret_key: str = ""  # JWT signing key. Blank in dev -> a random key is generated and kept in apps/api/.dev-secret
    field_encryption_key: str = ""  # urlsafe base64 Fernet key. REQUIRED in prod; dev falls back to one derived from secret_key
    access_token_minutes: int = 30
    refresh_token_days: int = 30
    cors_origins: str = "http://localhost:5173,http://localhost,https://localhost,capacitor://localhost"

    # LLM (free tiers change - verify current models/quotas in provider consoles)
    llm_provider: str = "auto"  # auto | gemini | groq | none
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"
    llm_timeout_s: float = 30.0
    # Spend protection: the whole server stops calling the AI provider after this many calls per day (UTC);
    # answers then come from the offline assistant. Per-user limits are below.
    llm_daily_cap: int = 1500
    chat_per_min: int = 10
    chat_per_day: int = 150
    ai_extras_per_day: int = 40  # optimiser explanations + AI column mapping, per user
    eval_per_day: int = 5  # quality-check runs (each asks ~8 questions), per user

    # Optional trained transaction categorizer (see /ml). joblib uses pickle: keep this file read-only.
    categorizer_model_path: str = "../../ml/artifacts/categorizer.joblib"

    # Automation
    scheduler_enabled: bool = True
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = "FinTrack <noreply@fintrack.local>"
    app_log_retention_days: int = 30

    # Admin bootstrap: while NO admin exists, a signed-in user who knows this value can make their own account admin
    # (Settings -> "I'm the administrator"). Use a long random value (24+ chars), then REMOVE it once you are admin.
    # Alternative with shell access: python -m app.scripts.make_admin --email you@example.com
    admin_bootstrap_token: str = ""

    # Abuse protection
    rate_limit_auth_per_min: int = 10
    # Number of reverse proxies in front of the API that append to X-Forwarded-For (Render/Railway/Fly: 1).
    # 0 = use the TCP peer address. Never set it higher than the real number of proxies, or clients can spoof their IP.
    trusted_proxy_hops: int = 0
    max_body_mb: float = 6.0

    _configured_secret: str = PrivateAttr("")

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_prod(self) -> bool:
        return self.env == "prod"


def _dev_secret() -> str:
    try:
        if DEV_SECRET_FILE.exists():
            v = DEV_SECRET_FILE.read_text().strip()
            if len(v) >= 32:
                return v
        v = secrets.token_urlsafe(48)
        DEV_SECRET_FILE.write_text(v + "\n")
        try:
            DEV_SECRET_FILE.chmod(0o600)
        except OSError:
            pass
        log.warning("SECRET_KEY not set: generated a random development key in %s", DEV_SECRET_FILE)
        return v
    except OSError:
        log.warning("SECRET_KEY not set and %s is not writable: using a random key for this run only", DEV_SECRET_FILE)
        return secrets.token_urlsafe(48)


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s._configured_secret = s.secret_key  # what the operator actually set (used to read data encrypted by older versions)
    weak = not s.secret_key or s.secret_key == DEFAULT_DEV_SECRET or s.secret_key.startswith("dev-only") or len(s.secret_key) < 32
    if s.is_prod:
        if weak:
            raise RuntimeError("SECRET_KEY must be set to a random value of at least 32 characters in production")
        if not s.field_encryption_key:
            raise RuntimeError("FIELD_ENCRYPTION_KEY must be set in production (see apps/api/.env.example)")
    elif weak:
        s.secret_key = _dev_secret()
    return s
