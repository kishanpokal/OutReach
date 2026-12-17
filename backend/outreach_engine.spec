# PyInstaller Spec for OutreachForge FastAPI Sidecar (TRD §5.2)
import os
import sys
from PyInstaller.utils.hooks import collect_submodules

block_cipher = None

# Include Anaconda / Windows base_prefix Library\bin DLLs (sqlite3, ffi, openssl, etc.)
extra_binaries = []
lib_bin = os.path.join(sys.base_prefix, "Library", "bin")
if os.path.isdir(lib_bin):
    for dll_name in (
        "sqlite3.dll",
        "ffi.dll",
        "ffi-7.dll",
        "ffi-8.dll",
        "libcrypto-3-x64.dll",
        "libssl-3-x64.dll",
        "libbz2.dll",
        "libexpat.dll",
        "liblzma.dll",
        "libmpdec-4.dll",
        "zlib.dll",
    ):
        full_dll = os.path.join(lib_bin, dll_name)
        if os.path.isfile(full_dll):
            extra_binaries.append((full_dll, "."))

hidden = (
    collect_submodules("app")
    + collect_submodules("uvicorn")
    + collect_submodules("websockets")
    + collect_submodules("cryptography")
    + [
        "email.message",
        "email.mime.text",
        "email.mime.multipart",
        "sqlite3",
        "bs4",
        "httpx",
        "anyio._backends._asyncio",
    ]
)

a = Analysis(
    ["run_sidecar.py"],
    pathex=["."],
    binaries=extra_binaries,
    datas=[],
    hiddenimports=hidden,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["pytest", "_pytest"],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)
exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name="outreach-engine",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
)
