"""
The document processing pipeline: pages -> chunks -> embeddings -> rows.

There are two ways in:
  - process_document_file / process_document_pages run it inside the request
    (Vercel, or any setup without Redis).
  - process_document is the RQ job, run by worker.py when REDIS_URL is set.
"""

import logging
import os

from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.chunk import Chunk
from app.models.document import Document
from app.services.chunking_service import chunk_text
from app.services.embedding_service import embed_texts
from app.services.pdf_service import extract_text_by_page

logger = logging.getLogger(__name__)


def process_document_pages(db: Session, document: Document, pages: list[dict]) -> None:
    """Chunks, embeds and stores pages, leaving the document ready or failed."""
    try:
        # Postgres text columns cannot hold NUL, which some PDFs contain.
        pages = [{**page, "text": page["text"].replace("\x00", "")} for page in pages]
        raw_chunks = chunk_text(pages)
        vectors = embed_texts([c["content"] for c in raw_chunks])

        db.add_all(
            Chunk(
                document_id=document.id,
                content=raw_chunk["content"],
                page_number=raw_chunk["page_number"],
                chunk_index=raw_chunk["chunk_index"],
                token_count=len(raw_chunk["content"].split()),
                embedding=vector,
            )
            for raw_chunk, vector in zip(raw_chunks, vectors)
        )
        document.page_count = len(pages)
        document.status = "ready"
        db.commit()
    except Exception:
        _mark_failed(db, document)
        raise


def process_document_file(db: Session, document: Document, file_path: str) -> None:
    """Extracts a PDF's text, then runs the rest of the pipeline."""
    try:
        document.status = "processing"
        db.commit()
        pages = extract_text_by_page(file_path)
    except Exception:
        _mark_failed(db, document)
        raise
    process_document_pages(db, document, pages)


def process_document(document_id: int, file_path: str) -> None:
    """
    RQ job. Opens its own DB session, because Depends(get_db) only exists
    within a FastAPI request. Errors propagate so RQ records the traceback.
    """
    db = SessionLocal()
    try:
        document = db.query(Document).filter(Document.id == document_id).first()
        if document:  # otherwise the job is orphaned, nothing to update
            process_document_file(db, document, file_path)
    finally:
        db.close()
        if os.path.exists(file_path):
            os.remove(file_path)


def _mark_failed(db: Session, document: Document) -> None:
    logger.exception("Processing document %s failed", document.id)
    db.rollback()
    document.status = "failed"
    db.commit()
