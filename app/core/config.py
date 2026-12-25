from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Both are required for the app to work. They default to empty so that a
    # deployment with a missing variable still starts, and /health can say
    # which one is missing instead of every request returning a bare 500.
    # Vercel puts a prefix on a connected database's variables when one is set
    # there; the second name is the one this project's Neon database has.
    DATABASE_URL: str = Field(
        "", validation_alias=AliasChoices("DATABASE_URL", "DOCUQUERY_DB_DATABASE_URL")
    )
    GROQ_API_KEY: str = ""

    GROQ_MODEL: str = "openai/gpt-oss-20b"
    APP_ENV: str = "development"

    # Optional. When set, uploads are queued for worker.py. When empty (as on
    # Vercel, which has no long-running processes), the upload request
    # processes the document itself.
    REDIS_URL: str = ""

    class Config:
        env_file = ".env"
        extra = "ignore"

    @property
    def missing(self) -> list[str]:
        return [name for name in ("DATABASE_URL", "GROQ_API_KEY") if not getattr(self, name)]


settings = Settings()
