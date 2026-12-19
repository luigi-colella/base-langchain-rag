"""Routes of the Library: Documents, their passages and Pending Uploads.

See docs/architecture.md#validation, docs/architecture.md#document-lifecycle and
docs/architecture.md#scripts.
"""

import uuid
from datetime import datetime
from http import HTTPStatus
from typing import Annotated

from django.http import HttpRequest
from ninja import Router, Status, UploadedFile
from ninja.params.functions import File, Form
from pydantic import BaseModel, JsonValue

from base_langchain_rag.api.errors import ErrorBody
from base_langchain_rag.api.rate_limit import UPLOAD_LIMIT
from base_langchain_rag.api.services import services_of
from base_langchain_rag.db.models import Document, DocumentStatus
from base_langchain_rag.library.service import ConfirmationRequired, Library
from base_langchain_rag.library.validation import MAX_FILE_BYTES, file_name_of


class DocumentSummary(BaseModel):
    """A Document as the Documents page lists it."""

    id: uuid.UUID
    file_name: str
    title: str
    status: DocumentStatus
    failure_reason: str | None
    size_bytes: int
    created_at: datetime
    status_changed_at: datetime
    retryable: bool


class DocumentDetails(DocumentSummary):
    """A Document with its text, its front matter and the number of Answers citing it."""

    content: str
    front_matter: dict[str, JsonValue] | None
    citing_answers: int


class Passage(BaseModel):
    """Where a cited Chunk lies in its Document's text, to highlight it.

    `start` and `end` count Unicode code points of `content`: the passage is `content[start:end]`.
    """

    chunk_id: uuid.UUID
    heading_path: str
    start: int
    end: int


class ScriptElementOut(BaseModel):
    """A `<script>` element that confirming removes."""

    start_line: int
    end_line: int
    closed: bool


class PendingUploadOut(BaseModel):
    """An upload waiting for the user to confirm the removal of its `<script>` elements."""

    id: uuid.UUID
    file_name: str
    expires_at: datetime
    replaces_document_id: uuid.UUID | None
    scripts: list[ScriptElementOut]
    message: str


class RetriedDocuments(BaseModel):
    """The Documents queued again by Retry all failed."""

    document_ids: list[uuid.UUID]


def _errors(*codes: int) -> dict[int, type[ErrorBody]]:
    return dict.fromkeys((*codes, HTTPStatus.TOO_MANY_REQUESTS), ErrorBody)


_UPLOAD_RESPONSES = {
    HTTPStatus.CREATED: DocumentSummary,
    HTTPStatus.ACCEPTED: PendingUploadOut,
    **_errors(
        HTTPStatus.CONFLICT,
        HTTPStatus.CONTENT_TOO_LARGE,
        HTTPStatus.UNPROCESSABLE_CONTENT,
        HTTPStatus.SERVICE_UNAVAILABLE,
    ),
}
"""201 with the new Document, or 202 with the Pending Upload when the file has `<script>`
elements: confirm or cancel it."""

UploadedMarkdown = Annotated[UploadedFile, File(description="A Markdown file of at most 5 MB")]


def _summary(library: Library, document: Document) -> DocumentSummary:
    return DocumentSummary(
        id=document.id,
        file_name=document.file_name,
        title=document.title,
        status=document.status,
        failure_reason=document.failure_reason,
        size_bytes=document.size_bytes,
        created_at=document.created_at,
        status_changed_at=document.status_changed_at,
        retryable=library.is_retryable(document),
    )


def _created_or_held(
    library: Library, outcome: Document | ConfirmationRequired
) -> Status[DocumentSummary | PendingUploadOut]:
    """Answer 201 with the new Document, or 202 with the Pending Upload to confirm."""
    if isinstance(outcome, Document):
        return Status(HTTPStatus.CREATED, _summary(library, outcome))
    pending = outcome.pending_upload
    held = PendingUploadOut(
        id=pending.id,
        file_name=pending.file_name,
        expires_at=pending.expires_at,
        replaces_document_id=pending.replaces_document_id,
        scripts=[
            ScriptElementOut(
                start_line=element.start_line, end_line=element.end_line, closed=element.closed
            )
            for element in outcome.scripts
        ],
        message=outcome.message,
    )
    return Status(HTTPStatus.ACCEPTED, held)


documents_router = Router()
"""Routes for Documents, their passages and Pending Uploads."""


@documents_router.get(
    "/documents", tags=["documents"], response={HTTPStatus.OK: list[DocumentSummary], **_errors()}
)
async def list_documents(request: HttpRequest) -> list[DocumentSummary]:
    """Every Document with its status, newest first."""
    library = services_of(request).library
    return [_summary(library, document) for document in await library.list_documents()]


@documents_router.post(
    "/documents", tags=["documents"], response=_UPLOAD_RESPONSES, throttle=UPLOAD_LIMIT
)
async def upload_document(
    request: HttpRequest, file: UploadedMarkdown, *, keep_both: Annotated[bool, Form()] = False
) -> Status[DocumentSummary | PendingUploadOut]:
    """Upload a Markdown file.

    A file with the name of an existing Document is refused with `name_conflict`, unless
    `keep_both` is set; to replace that Document, use its replace route instead.
    """
    library = services_of(request).library
    data = file.read(MAX_FILE_BYTES + 1)
    return _created_or_held(
        library, await library.upload(file_name_of(file.name), data, keep_both=keep_both)
    )


@documents_router.get(
    "/documents/{uuid:document_id}",
    tags=["documents"],
    response={HTTPStatus.OK: DocumentDetails, **_errors(HTTPStatus.NOT_FOUND)},
)
async def get_document(request: HttpRequest, document_id: uuid.UUID) -> DocumentDetails:
    """Return a Document with its text and the number of Answers that cite it."""
    library = services_of(request).library
    details = await library.get_document(document_id)
    document = details.document
    return DocumentDetails(
        **_summary(library, document).model_dump(),
        content=document.content,
        front_matter=document.front_matter,
        citing_answers=details.citing_answers,
    )


@documents_router.delete(
    "/documents/{uuid:document_id}",
    tags=["documents"],
    response={
        HTTPStatus.NO_CONTENT: None,
        **_errors(HTTPStatus.NOT_FOUND, HTTPStatus.SERVICE_UNAVAILABLE),
    },
)
async def delete_document(request: HttpRequest, document_id: uuid.UUID) -> Status[None]:
    """Delete a Document, its Chunks and the excerpts cited by past Answers."""
    await services_of(request).library.delete(document_id)
    return Status(HTTPStatus.NO_CONTENT, None)


@documents_router.post(
    "/documents/{uuid:document_id}/replace",
    tags=["documents"],
    response={**_UPLOAD_RESPONSES, **_errors(HTTPStatus.NOT_FOUND)},
    throttle=UPLOAD_LIMIT,
)
async def replace_document(
    request: HttpRequest, document_id: uuid.UUID, file: UploadedMarkdown
) -> Status[DocumentSummary | PendingUploadOut]:
    """Delete the Document and upload the file in its place, in one transaction."""
    library = services_of(request).library
    data = file.read(MAX_FILE_BYTES + 1)
    return _created_or_held(
        library, await library.replace(document_id, file_name_of(file.name), data)
    )


@documents_router.post(
    "/documents/{uuid:document_id}/retry",
    tags=["documents"],
    response={
        HTTPStatus.OK: DocumentSummary,
        **_errors(HTTPStatus.NOT_FOUND, HTTPStatus.CONFLICT, HTTPStatus.SERVICE_UNAVAILABLE),
    },
    throttle=UPLOAD_LIMIT,
)
async def retry_document(request: HttpRequest, document_id: uuid.UUID) -> DocumentSummary:
    """Queue a failed or stuck Document for ingestion again."""
    library = services_of(request).library
    return _summary(library, await library.retry(document_id))


@documents_router.post(
    "/documents/retry-failed",
    tags=["documents"],
    response={HTTPStatus.OK: RetriedDocuments, **_errors(HTTPStatus.SERVICE_UNAVAILABLE)},
    throttle=UPLOAD_LIMIT,
)
async def retry_failed_documents(request: HttpRequest) -> RetriedDocuments:
    """Queue every failed Document for ingestion again."""
    return RetriedDocuments(document_ids=await services_of(request).library.retry_all_failed())


@documents_router.post(
    "/pending-uploads/{uuid:pending_upload_id}/confirm",
    tags=["pending uploads"],
    response={
        HTTPStatus.CREATED: DocumentSummary,
        **_errors(
            HTTPStatus.NOT_FOUND,
            HTTPStatus.CONFLICT,
            HTTPStatus.GONE,
            HTTPStatus.SERVICE_UNAVAILABLE,
        ),
    },
    throttle=UPLOAD_LIMIT,
)
async def confirm_pending_upload(
    request: HttpRequest, pending_upload_id: uuid.UUID
) -> Status[DocumentSummary]:
    """Remove the `<script>` elements and add the file to the Library."""
    library = services_of(request).library
    return Status(HTTPStatus.CREATED, _summary(library, await library.confirm(pending_upload_id)))


@documents_router.delete(
    "/pending-uploads/{uuid:pending_upload_id}",
    tags=["pending uploads"],
    response={HTTPStatus.NO_CONTENT: None, **_errors(HTTPStatus.NOT_FOUND)},
)
async def cancel_pending_upload(request: HttpRequest, pending_upload_id: uuid.UUID) -> Status[None]:
    """Discard the upload."""
    await services_of(request).library.cancel(pending_upload_id)
    return Status(HTTPStatus.NO_CONTENT, None)


@documents_router.get(
    "/documents/{uuid:document_id}/passages/{uuid:chunk_id}",
    tags=["documents"],
    response={HTTPStatus.OK: Passage, **_errors(HTTPStatus.NOT_FOUND)},
)
async def get_passage(request: HttpRequest, document_id: uuid.UUID, chunk_id: uuid.UUID) -> Passage:
    """Return where a Chunk of the Document lies in its text, such as a cited passage."""
    passage = await services_of(request).library.passage(document_id, chunk_id)
    return Passage(
        chunk_id=passage.chunk_id,
        heading_path=passage.heading_path,
        start=passage.span.start,
        end=passage.span.end,
    )
