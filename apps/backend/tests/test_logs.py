"""Services log JSON to stdout, with the id of the request being served.

See docs/architecture.md#observability.
"""

import json
import logging
import sys
from collections.abc import AsyncIterator, Iterator

import pytest
from django.http import HttpRequest, HttpResponse, StreamingHttpResponse
from django.http.response import HttpResponseBase
from django.test import AsyncRequestFactory

from base_langchain_rag.logs import (
    JsonFormatter,
    configure_logging,
    current_request_id,
    logging_config,
    request_id_middleware,
)


def _record(message: str, *args: object, **extra: object) -> logging.LogRecord:
    record = logging.LogRecord(
        "base_langchain_rag.test", logging.INFO, __file__, 1, message, args, None
    )
    record.__dict__.update(extra)
    return record


def test_a_record_is_one_json_object_with_its_extra_fields() -> None:
    entry = json.loads(JsonFormatter().format(_record("hello %s", "world", document_id="d1")))

    assert entry["level"] == "INFO"
    assert entry["logger"] == "base_langchain_rag.test"
    assert entry["message"] == "hello world"
    assert entry["document_id"] == "d1"
    assert entry["time"].endswith("+00:00")
    assert "request_id" not in entry
    assert "args" not in entry


def test_the_current_request_id_and_exceptions_are_included() -> None:
    token = current_request_id.set("req-1")
    try:
        error = ValueError("boom")
        record = _record("failed")
        record.exc_info = (ValueError, error, None)
        entry = json.loads(JsonFormatter().format(record))
    finally:
        current_request_id.reset(token)

    assert entry["request_id"] == "req-1"
    assert entry["exception"].endswith("ValueError: boom")


def test_values_that_are_not_json_are_written_as_text() -> None:
    entry = json.loads(JsonFormatter().format(_record("x", path=sys)))

    assert entry["path"].startswith("<module 'sys'")


@pytest.fixture
def restore_root_logger() -> Iterator[None]:
    root = logging.getLogger()
    handlers, level = list(root.handlers), root.level
    yield
    root.handlers[:] = handlers
    root.setLevel(level)


@pytest.mark.usefixtures("restore_root_logger")
def test_configure_logging_writes_json_to_stdout(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging()
    logging.getLogger("uvicorn.error").info("started")

    entry = json.loads(capsys.readouterr().out)
    assert (entry["logger"], entry["message"]) == ("uvicorn.error", "started")


def test_the_configuration_routes_uvicorn_loggers_to_the_root_handler() -> None:
    config = logging_config("DEBUG")

    assert config["root"] == {"handlers": ["stdout"], "level": "DEBUG"}
    assert config["loggers"]["uvicorn.access"] == {"handlers": [], "propagate": True}


async def _reporting_the_request_id(_request: HttpRequest) -> HttpResponseBase:
    return HttpResponse(current_request_id.get())


@pytest.mark.parametrize(
    ("sent", "kept"),
    [("abc.DEF_1-2", True), ("", False), ("bad id", False), ("x" * 65, False)],
)
async def test_a_valid_incoming_request_id_is_kept_otherwise_one_is_generated(
    sent: str, *, kept: bool
) -> None:
    middleware = request_id_middleware(_reporting_the_request_id)

    response = await middleware(AsyncRequestFactory().get("/id", headers={"X-Request-ID": sent}))

    request_id = response["X-Request-ID"]
    assert isinstance(response, HttpResponse)
    assert response.content.decode() == request_id
    assert (request_id == sent) is kept
    assert current_request_id.get() is None


async def _streamed_ids() -> AsyncIterator[bytes]:
    yield f"{current_request_id.get()}".encode()


async def _streaming(_request: HttpRequest) -> HttpResponseBase:
    return StreamingHttpResponse(_streamed_ids())


async def test_a_streamed_response_is_sent_with_the_request_id_set() -> None:
    middleware = request_id_middleware(_streaming)

    response = await middleware(AsyncRequestFactory().get("/", headers={"X-Request-ID": "req-2"}))

    assert isinstance(response, StreamingHttpResponse)
    assert current_request_id.get() is None
    assert [chunk async for chunk in response] == [b"req-2"]
    assert current_request_id.get() is None
