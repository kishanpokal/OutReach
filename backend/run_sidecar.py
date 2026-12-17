import multiprocessing
import os
import sys

# PyInstaller console=False on Windows sets stdout/stderr to None, which crashes uvicorn's formatter
if sys.stdout is None:
    sys.stdout = open(os.devnull, "w", encoding="utf-8")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w", encoding="utf-8")

import uvicorn

from app.config import HOST, PORT
from app.main import app


if __name__ == "__main__":
    multiprocessing.freeze_support()
    uvicorn.run(app, host=HOST, port=PORT, log_level="info", log_config=None)
