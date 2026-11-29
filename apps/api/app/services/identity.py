"""Server identity, so the phone app can tell *its own* FinTrack server from any other device on the Wi-Fi.

The server has an ECDSA P-256 key pair derived from SECRET_KEY (stable across restarts, never sent anywhere).
After a successful login the app pins the public key. Before it switches to a new address (the PC's IP changed,
"Find my PC", a remembered address), it sends a random challenge to /health/identity and only switches if the
answer is signed by the pinned key. Copying the public key or the /health response does not help an impostor:
it cannot sign a fresh challenge without the private key.
"""
import base64
import hashlib
import re
from functools import lru_cache

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from ..config import get_settings

NONCE_RE = re.compile(r"^[0-9a-f]{32,128}$")
_P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551


@lru_cache
def _key() -> ec.EllipticCurvePrivateKey:
    seed = hashlib.sha512(b"fintrack-server-identity|" + get_settings().secret_key.encode()).digest()
    scalar = int.from_bytes(seed, "big") % (_P256_ORDER - 1) + 1
    return ec.derive_private_key(scalar, ec.SECP256R1())


@lru_cache
def public_key_b64() -> str:
    der = _key().public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    return base64.b64encode(der).decode()


def message(nonce: str) -> bytes:
    return f"fintrack-identity:{nonce}".encode()


def sign(nonce: str) -> str:
    """Signature in the raw r||s (IEEE P1363) form that the browser's WebCrypto verify() expects."""
    r, s = decode_dss_signature(_key().sign(message(nonce), ec.ECDSA(hashes.SHA256())))
    return base64.b64encode(r.to_bytes(32, "big") + s.to_bytes(32, "big")).decode()
