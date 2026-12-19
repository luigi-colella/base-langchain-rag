"""Error responses: every refusal is a JSON body with a `code` and a message for the user."""

import logging
import math
import uuid
from collections.abc import Callable
from datetime import datetime
from http import HTTPStatus

from django.http import HttpRequest, HttpResponse
from ninja import NinjaAPI
from ninja.errors import Throttled
from pydantic import BaseModel
from sqlalchemy.exc import DBAPIError

from base_langchain_rag.library.errors import (
    DocumentNotFoundError,
    ExistingDocumentError,
    IngestNotQueuedError,
    LibraryError,
    PassageNotFoundError,
    PendingUploadExpiredError,
    PendingUploadNotFoundError,
)
from base_langchain_rag.library.validation import Rejection, UploadRejectedError
from base_langchain_rag.rag.errors import (
    AiQuotaExhaustedError,
    ConversationDeletedError,
    ConversationNotFoundError,
    InvalidQuestionError,
    QuestionError,
    QuestionInProgressError,
)

logger = logging.getLogger(__name__)


class ExistingDocument(BaseModel):
    """The Document that caused a refusal."""

    id: uuid.UUID
    title: str
    uploaded_at: datetime


class ErrorBody(BaseModel):
    """Why a request was refused."""

    code: str
    message: str
    document: ExistingDocument | None = None


_LIBRARY_STATUS: dict[type[LibraryError], int] = {
    DocumentNotFoundError: HTTPStatus.NOT_FOUND,
    PassageNotFoundError: HTTPStatus.NOT_FOUND,
    PendingUploadNotFoundError: HTTPStatus.NOT_FOUND,
    PendingUploadExpiredError: HTTPStatus.GONE,
    IngestNotQueuedError: HTTPStatus.SERVICE_UNAVAILABLE,
}
"""Status of each refusal; any other one is a conflict with the Library's state (409)."""


_QUESTION_STATUS: dict[type[QuestionError], int] = {
    ConversationNotFoundError: HTTPStatus.NOT_FOUND,
    ConversationDeletedError: HTTPStatus.NOT_FOUND,
    InvalidQuestionError: HTTPStatus.UNPROCESSABLE_CONTENT,
    QuestionInProgressError: HTTPStatus.CONFLICT,
    AiQuotaExhaustedError: HTTPStatus.SERVICE_UNAVAILABLE,
}
"""Status of each Question not answered; any other one is a server error (500)."""


def _handle[E: Exception](
    api: NinjaAPI, error: type[E], handler: Callable[[HttpRequest, E], HttpResponse]
) -> None:
    api.add_exception_handler(error, handler)  # pyright: ignore[reportArgumentType] - Ninja's type also admits the class as `exc`


def install_error_handlers(api: NinjaAPI) -> None:
    """Answer refusals, unanswered Questions, rate limits and database errors with a body."""

    def error(status: int, body: ErrorBody, request: HttpRequest) -> HttpResponse:
        return api.create_response(request, body.model_dump(), status=status)

    def library_error(request: HttpRequest, exc: LibraryError) -> HttpResponse:
        document = None
        if isinstance(exc, ExistingDocumentError):
            document = ExistingDocument(
                id=exc.document_id, title=exc.title, uploaded_at=exc.uploaded_at
            )
        status = _LIBRARY_STATUS.get(type(exc), HTTPStatus.CONFLICT)
        return error(
            status, ErrorBody(code=exc.code, message=exc.message, document=document), request
        )

    def question_error(request: HttpRequest, exc: QuestionError) -> HttpResponse:
        status = _QUESTION_STATUS.get(type(exc), HTTPStatus.INTERNAL_SERVER_ERROR)
        return error(status, ErrorBody(code=exc.code, message=exc.message), request)

    def upload_rejected(request: HttpRequest, exc: UploadRejectedError) -> HttpResponse:
        status = (
            HTTPStatus.CONTENT_TOO_LARGE
            if exc.rejection is Rejection.TOO_LARGE
            else HTTPStatus.UNPROCESSABLE_CONTENT
        )
        return error(status, ErrorBody(code=exc.code, message=exc.message), request)

    def rate_limited(request: HttpRequest, exc: Throttled) -> HttpResponse:
        # Ninja sets `Retry-After` to the same number of seconds.
        retry_after = max(1, math.ceil(exc.wait or 1))
        seconds = "1 second" if retry_after == 1 else f"{retry_after} seconds"
        body = ErrorBody(
            code="rate_limited",
            message=f"Too many requests. Please wait {seconds} and try again.",
        )
        return error(HTTPStatus.TOO_MANY_REQUESTS, body, request)

    def database_error(request: HttpRequest, exc: DBAPIError) -> HttpResponse:
        logger.error("database error", exc_info=exc)
        body = ErrorBody(
            code="database_error",
            message="The request could not be completed and nothing was changed. Please try again.",
        )
        return error(HTTPStatus.SERVICE_UNAVAILABLE, body, request)

    _handle(api, LibraryError, library_error)
    _handle(api, QuestionError, question_error)
    _handle(api, UploadRejectedError, upload_rejected)
    _handle(api, Throttled, rate_limited)
    _handle(api, DBAPIError, database_error)
