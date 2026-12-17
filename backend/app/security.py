import base64
import hashlib
import hmac
import json
from pathlib import Path
from typing import Any, Dict, Optional

from cryptography.fernet import Fernet
from fastapi import Header, HTTPException, Query, status

from .config import DATA_DIR, REQUIRE_AUTH, SESSION_TOKEN


def _get_or_create_local_fernet() -> Fernet:
    """Fallback encryption key for standalone sidecar runs outside Electron safeStorage."""
    key_file = Path(DATA_DIR) / ".vault.key"
    if key_file.exists():
        raw = key_file.read_bytes().strip()
    else:
        raw = Fernet.generate_key()
        key_file.write_bytes(raw)
    return Fernet(raw)


_fernet = _get_or_create_local_fernet()

# In-memory secret cache populated either by Electron safeStorage IPC sync
# or decrypted from the local encrypted vault.
_runtime_secrets: Dict[str, str] = {}


def encrypt_value(plaintext: str) -> str:
    return _fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_value(ciphertext: str) -> str:
    return _fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")


def set_runtime_secret(key: str, value: Optional[str]) -> None:
    if value is None or value == "":
        _runtime_secrets.pop(key, None)
    else:
        _runtime_secrets[key] = value


def get_runtime_secret(key: str) -> Optional[str]:
    return _runtime_secrets.get(key)


def get_runtime_json_secret(key: str) -> Optional[Dict[str, Any]]:
    raw = _runtime_secrets.get(key)
    if not raw:
        return None
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return None


def verify_bearer_token(authorization: Optional[str] = Header(default=None)) -> None:
    if not REQUIRE_AUTH:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Bearer token",
        )
    token = authorization.removeprefix("Bearer ").strip()
    if not hmac.compare_digest(token, SESSION_TOKEN):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid session token",
        )


def verify_ws_token(token: Optional[str] = Query(default=None)) -> bool:
    if not REQUIRE_AUTH:
        return True
    if not token:
        return False
    return hmac.compare_digest(token, SESSION_TOKEN)


def mask_secret(value: Optional[str]) -> str:
    if not value:
        return ""
    if len(value) <= 8:
        return "••••••••"
    return f"{value[:4]}••••{value[-4:]}"


def deterministic_hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]
