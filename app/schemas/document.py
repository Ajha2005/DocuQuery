from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class DocumentTextRequest(BaseModel):
    """A document whose text was already extracted, one string per page."""
    filename: str = Field(min_length=1, max_length=255)
    pages: list[str] = Field(min_length=1)


class DocumentResponse(BaseModel):
    """What we send back to the client after upload or when listing documents."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    filename: str
    upload_time: datetime
    page_count: int | None
    status: str


class DocumentListResponse(BaseModel):
    documents: list[DocumentResponse]
