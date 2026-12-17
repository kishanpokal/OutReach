import os
from pathlib import Path


def get_data_dir() -> Path:
    custom = os.environ.get("OUTREACHFORGE_DATA_DIR")
    if custom:
        path = Path(custom)
    else:
        path = Path(__file__).resolve().parent.parent / "data"
    path.mkdir(parents=True, exist_ok=True)
    return path


DATA_DIR: Path = get_data_dir()
DB_PATH: Path = Path(os.environ.get("OUTREACHFORGE_DB_PATH", str(DATA_DIR / "outreachforge.db")))
HOST: str = "127.0.0.1"
PORT: int = int(os.environ.get("OUTREACHFORGE_PORT", "8765"))

# Per-session Bearer token injected by Electron Main process (or dev fallback)
SESSION_TOKEN: str = os.environ.get("OUTREACHFORGE_TOKEN", "outreachforge-dev-token")
REQUIRE_AUTH: bool = os.environ.get("OUTREACHFORGE_REQUIRE_AUTH", "1") == "1"
