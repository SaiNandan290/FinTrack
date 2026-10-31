import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.types import String, TypeDecorator

from .config import get_settings


def _fernet() -> Fernet:
    s = get_settings()
    key = s.field_encryption_key.encode() if s.field_encryption_key else base64.urlsafe_b64encode(
        hashlib.sha256(s.secret_key.encode()).digest()
    )
    return Fernet(key)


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
            return ""
