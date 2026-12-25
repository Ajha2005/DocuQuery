from sqlalchemy import text

from app.db.base import Base
from app.db.session import engine


def init_db() -> None:
    # Enable pgvector extension (must exist before creating vector columns)
    with engine.connect() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        conn.commit()

    # Create all tables defined in models
    Base.metadata.create_all(bind=engine)


_ready = False


def ensure_db() -> None:
    """
    Creates the tables once per process, on the first request that needs them.

    Why not only at startup: a serverless instance can start while the database
    is still waking up. Failing there would take the whole app down, including
    the page itself; failing here fails one request, and the next one retries.
    """
    global _ready
    if not _ready:
        init_db()
        _ready = True
