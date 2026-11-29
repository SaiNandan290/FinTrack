import base64
import hashlib
import logging
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from sqlalchemy.types import String, TypeDecorator

from .config import DEFAULT_DEV_SECRET, get_settings

log = logging.getLogger("fintrack.crypto")


def _derived(secret: str) -> bytes:
    return base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest())


@lru_cache
def _fernet() -> MultiFernet:
    """First key encrypts; every key can decrypt.

    Older versions derived the key from SECRET_KEY (or from the dev default / an empty value). Those keys stay
    in the list *for reading only*, so existing notes remain readable after FIELD_ENCRYPTION_KEY is introduced or
    the dev secret changes. New writes always use the primary key. FIELD_ENCRYPTION_KEY may hold several
    comma-separated keys for rotation (new key first).
    """
    s = get_settings()
    keys: list[bytes] = [k.strip().encode() for k in s.field_encryption_key.split(",") if k.strip()]
    if not keys:  # dev only (prod refuses to start without FIELD_ENCRYPTION_KEY)
        keys.append(_derived(s.secret_key))
    for legacy in (s.secret_key, s._configured_secret, DEFAULT_DEV_SECRET, ""):
        k = _derived(legacy)
        if k not in keys:
            keys.append(k)
    return MultiFernet([Fernet(k) for k in keys])


class EncryptedStr(TypeDecorator):
    """Transparent at-rest encryption for free-text fields."""

    impl = String
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        return _fernet().encrypt(value.encode()).decode()

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        try:
            return _fernet().decrypt(value.encode()).decode()
        except InvalidToken:
            # Loud in the logs (wrong/rotated FIELD_ENCRYPTION_KEY), but one bad row must not break the whole page.
            log.error("could not decrypt a stored field - is FIELD_ENCRYPTION_KEY the key the data was written with?")
            return ""
