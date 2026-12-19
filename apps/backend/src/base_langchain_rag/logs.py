"""JSON logs on stdout, with the id of the request being served.

See docs/architecture.md#observability.
"""

import json
import logging
import logging.config
import re
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

from django.http import HttpRequest
from django.http.response import HttpResponseBase, StreamingHttpResponse
from django.utils.decorators import async_only_middleware

REQUEST_ID_HEADER = "X-Request-ID"

_VALID_REQUEST_ID = re.compile(r"[A-Za-z0-9._-]{1,64}")

current_request_id: ContextVar[str | None] = ContextVar("current_request_id", default=None)

_STANDARD_ATTRIBUTES = frozenset(vars(logging.LogRecord("", 0, "", 0, "", None, None))) | {
    "message",
    "asctime",
    "color_message",  # uvicorn's coloured copy of the message
    "taskName",
}


class JsonFormatter(logging.Formatter):
    """One JSON object per record: time, level, logger, message, request id and extras."""

    def format(self, record: logging.LogRecord) -> str:
        """Render the record, its `extra` fields and its exception as JSON."""
        entry: dict[str, Any] = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        request_id = current_request_id.get()
        if request_id is not None:
            entry["request_id"] = request_id
        entry.update(
            (key, value) for key, value in vars(record).items() if key not in _STANDARD_ATTRIBUTES
        )
        if record.exc_info:
            entry["exception"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


def logging_config(level: str = "INFO") -> dict[str, Any]:
    """Return a `logging.config.dictConfig` configuration, also usable as uvicorn's."""
    return {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": {"json": {"()": JsonFormatter}},
        "handlers": {
            "stdout": {
                "class": "logging.StreamHandler",
                "formatter": "json",
                "stream": "ext://sys.stdout",
            }
        },
        "root": {"handlers": ["stdout"], "level": level},
        "loggers": {
            name: {"handlers": [], "propagate": True}
            for name in ("uvicorn", "uvicorn.error", "uvicorn.access")
        },
    }


def configure_logging() -> None:
    """Send every log record to stdout as JSON."""
    logging.config.dictConfig(logging_config())


type GetResponse = Callable[[HttpRequest], Awaitable[HttpResponseBase]]


async def _streamed_with_id(content: AsyncIterator[bytes], request_id: str) -> AsyncIterator[bytes]:
    token = current_request_id.set(request_id)
    try:
        async for chunk in content:
            yield chunk
    finally:
        current_request_id.reset(token)


@async_only_middleware
def request_id_middleware(
    get_response: GetResponse,
) -> Callable[[HttpRequest], Awaitable[HttpResponseBase]]:
    """Give each HTTP request an id, kept from a valid `X-Request-ID` header or generated.

    The id is set for the logs written while the request is served, also while a streamed
    response is sent, and returned in the response's `X-Request-ID` header.
    """

    async def middleware(request: HttpRequest) -> HttpResponseBase:
        request_id = request.headers.get(REQUEST_ID_HEADER, "")
        if not _VALID_REQUEST_ID.fullmatch(request_id):
            request_id = uuid.uuid4().hex
        token = current_request_id.set(request_id)
        try:
            response = await get_response(request)
        finally:
            current_request_id.reset(token)
        if isinstance(response, StreamingHttpResponse) and isinstance(
            content := response.streaming_content, AsyncIterator
        ):
            response.streaming_content = _streamed_with_id(content, request_id)  # pyright: ignore[reportArgumentType, reportAttributeAccessIssue] - Django's setter takes any iterable
        response[REQUEST_ID_HEADER] = request_id
        return response

    return middleware
