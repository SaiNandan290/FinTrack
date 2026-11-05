from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=Path(__file__).resolve().parent.parent / ".env", extra="ignore")

    env: str = "dev"  # dev | prod
    database_url: str = "sqlite:///./fintrack.db"
    secret_key: str = "dev-only-change-me-dev-only-change-me"
    field_encryption_key: str = ""  # urlsafe base64 Fernet key; derived from secret_key if empty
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

    # Optional trained transaction categorizer (see /ml)
    categorizer_model_path: str = "../../ml/artifacts/categorizer.joblib"

    # Automation
    scheduler_enabled: bool = True
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = "FinTrack <noreply@fintrack.local>"

    rate_limit_auth_per_min: int = 10

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_prod(self) -> bool:
        return self.env == "prod"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.is_prod and s.secret_key.startswith("dev-only"):
        raise RuntimeError("SECRET_KEY must be set in production")
    return s
