from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.core.exceptions import NotConfigured


def _normalize_db_url(url: str) -> str:
    """
    Some providers (e.g. Railway) hand out connection strings starting
    with 'postgres://', which SQLAlchemy 2.x no longer recognizes as
    a dialect. SQLAlchemy requires the explicit 'postgresql://' scheme.
    This normalizes either form to what SQLAlchemy expects.
    """
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql://", 1)
    return url


# pool_pre_ping: serverless Postgres (e.g. Neon) drops idle connections when it
# scales to zero, so check a pooled connection is alive before using it.
# The placeholder never connects: get_db refuses first when the URL is missing.
engine = create_engine(
    _normalize_db_url(settings.DATABASE_URL) or "postgresql://not-configured",
    pool_pre_ping=True,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    # Imported here because init_db imports this module's engine.
    from app.db.init_db import ensure_db

    if not settings.DATABASE_URL:
        raise NotConfigured(["DATABASE_URL"])
    ensure_db()

    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
