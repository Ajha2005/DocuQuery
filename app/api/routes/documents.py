import os
import shutil
import tempfile

from fastapi import APIRouter, Depends, UploadFile, File
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.core.config import settings
from app.core.exceptions import UnsupportedFileType, DocumentNotFound
from app.models.document import Document
from app.schemas.document import DocumentResponse, DocumentListResponse, DocumentTextRequest
from app.services.job_service import (
    process_document,
    process_document_file,
    process_document_pages,
)
from app.services.pdf_service import PDFExtractionError

router = APIRouter(prefix="/documents", tags=["documents"])

job_queue = None
if settings.REDIS_URL:
    # Imported only here: a deployment without a queue doesn't install these.
    from redis import Redis
    from rq import Queue

    job_queue = Queue("default", connection=Redis.from_url(settings.REDIS_URL))


def _create_document(db: Session, filename: str) -> Document:
    if not filename.lower().endswith(".pdf"):
        raise UnsupportedFileType(filename)
    document = Document(filename=filename, status="pending")
    db.add(document)
    db.commit()
    db.refresh(document)
    return document


@router.post("", response_model=DocumentResponse)
def upload_document(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """
    Uploads a PDF. With a queue it returns at once with status "pending";
    without one it returns when the document is "ready" or "failed".
    """
    document = _create_document(db, file.filename or "")

    # The system temp folder, because it is the only writable one on Vercel.
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as buffer:
        shutil.copyfileobj(file.file, buffer)

    if job_queue:
        job_queue.enqueue(process_document, document.id, buffer.name)
        return document

    try:
        process_document_file(db, document, buffer.name)
    except PDFExtractionError:
        pass  # not a server error: the document is returned as "failed"
    finally:
        os.remove(buffer.name)
    return document


@router.post("/text", response_model=DocumentResponse)
def add_document_text(request: DocumentTextRequest, db: Session = Depends(get_db)):
    """
    Adds a document from page text extracted by the client. Vercel rejects
    request bodies over 4.5 MB, so the web app uses this for larger PDFs.
    """
    document = _create_document(db, request.filename)
    pages = [{"page_number": i, "text": text} for i, text in enumerate(request.pages, start=1)]
    process_document_pages(db, document, pages)
    return document


@router.get("", response_model=DocumentListResponse)
def list_documents(db: Session = Depends(get_db)):
    documents = db.query(Document).order_by(Document.upload_time.desc()).all()
    return DocumentListResponse(documents=documents)


@router.get("/{document_id}", response_model=DocumentResponse)
def get_document(document_id: int, db: Session = Depends(get_db)):
    document = db.query(Document).filter(Document.id == document_id).first()
    if not document:
        raise DocumentNotFound(document_id)
    return document
