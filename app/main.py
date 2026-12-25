import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.error_handlers import register_error_handlers
from app.api.routes import documents, query
from app.core.config import settings
from app.models import Document, Chunk  # noqa: F401

app = FastAPI(title="DocuQuery", version="0.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(documents.router)
app.include_router(query.router)
register_error_handlers(app)


@app.get("/health")
def health_check():
    missing = settings.missing
    return {"status": "not_configured" if missing else "ok", "missing": missing}


# The web app. On Vercel the CDN serves public/, so only mount it elsewhere.
if not os.getenv("VERCEL"):
    app.mount("/", StaticFiles(directory="public", html=True), name="public")
