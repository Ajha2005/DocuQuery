class DocuQueryException(Exception):
    """Base exception for all custom app errors."""
    pass


class DocumentNotFound(DocuQueryException):
    def __init__(self, document_id: int):
        self.document_id = document_id
        super().__init__(f"Document with id {document_id} not found")


class UnsupportedFileType(DocuQueryException):
    def __init__(self, filename: str):
        self.filename = filename
        super().__init__(f"Unsupported file type: {filename}. Only PDF files are accepted.")


class NotConfigured(DocuQueryException):
    def __init__(self, missing: list[str]):
        super().__init__(f"The server is missing these settings: {', '.join(missing)}")


class AnswerServiceError(DocuQueryException):
    """The language model provider refused or failed the request."""
    def __init__(self, message: str, status_code: int = 502):
        self.status_code = status_code
        super().__init__(message)
