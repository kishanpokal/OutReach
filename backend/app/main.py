from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import HOST, PORT
from .db import init_db
from .routers import auth, jobs, leads, outreach, settings, templates
from .services.gmail_worker import gmail_worker


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    init_db()
    gmail_worker.start()
    try:
        yield
    finally:
        await gmail_worker.stop()


app = FastAPI(
    title="OutreachForge Sidecar API",
    version="1.0.0",
    lifespan=lifespan,
)

# Restrict CORS strictly to local Electron/Vite renderer origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:4173",
        "http://localhost:4173",
        "app://.",
        "file://",
    ],
    allow_origin_regex=r"^(null|file://.*)$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "outreachforge-sidecar", "version": "1.0.0"}


app.include_router(jobs.router)
app.include_router(leads.router)
app.include_router(templates.router)
app.include_router(outreach.router)
app.include_router(auth.router)
app.include_router(settings.router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
