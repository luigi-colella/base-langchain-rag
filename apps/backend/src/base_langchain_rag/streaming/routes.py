"""Routes of the Agent Protocol subset that `HttpAgentServerAdapter` uses.

See docs/architecture.md#streaming.

* `POST /threads/{id}/commands`: `run.start` asks a Question; other commands are refused.
* `POST /threads/{id}/stream/events`: the thread's events as SSE, from `since` on.
* `GET /threads/{id}/state` and `POST /threads/{id}/history`: the thread state.

A thread is a Conversation with the same id; the first `run.start` creates it. Commands are
answered in the protocol's own terms (`success` or `error` bodies). The state of a thread that
does not exist is a 404; its event stream waits for the events of its first run, because the
client subscribes to a new Conversation before asking its first Question. A deleted thread
(docs/architecture.md#conversation-deletion) refuses `run.start`, and its state and event stream are
a 404 `conversation_deleted`; deleting a thread ends its open event streams.
"""

import asyncio
import json
import uuid
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import suppress
from typing import Any, Literal

from django.http import HttpRequest, StreamingHttpResponse
from ninja import Router
from pydantic import BaseModel, Field, JsonValue

from base_langchain_rag.api.errors import ErrorBody
from base_langchain_rag.api.services import services_of
from base_langchain_rag.rag.errors import (
    ConversationDeletedError,
    ConversationNotFoundError,
    InvalidQuestionError,
    QuestionInProgressError,
)
from base_langchain_rag.streaming.protocol import ProtocolEvent, Subscription
from base_langchain_rag.streaming.threads import Threads

RUN_START = "run.start"

KEEP_ALIVE_SECONDS = 15.0
"""An idle event stream sends a comment this often, so that proxies keep it open."""

KEEP_ALIVE = ": ping\n\n"


class ProtocolCommand(BaseModel):
    """A command sent to a thread."""

    id: int | None = None
    method: str
    params: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])


class CommandSuccess(BaseModel):
    """A command that was carried out."""

    type: Literal["success"] = "success"
    id: int | None
    result: dict[str, JsonValue]


class CommandError(BaseModel):
    """A command that was refused, with a message for the user."""

    type: Literal["error"] = "error"
    id: int | None
    error: Literal["invalid_argument", "unknown_command", "not_supported"]
    message: str


class EventStreamRequest(BaseModel):
    """Which events of the thread to stream: no channels means all of them."""

    channels: list[str] = Field(default_factory=list[str])
    namespaces: list[list[str]] | None = None
    depth: int | None = Field(default=None, ge=0)
    since: int | None = Field(default=None, ge=0)
    """Replay the events numbered after this one."""


class HistoryRequest(BaseModel):
    """A page of past thread states; only the latest state is kept."""

    limit: int = Field(default=10, ge=1)
    before: JsonValue = None


async def _run_command(
    threads: Threads, thread_id: uuid.UUID, command: ProtocolCommand
) -> CommandSuccess | CommandError:
    if command.method != RUN_START:
        return CommandError(
            id=command.id,
            error="unknown_command",
            message=f"Unsupported command: {command.method}. Only {RUN_START} is supported.",
        )
    try:
        run_id = await threads.start_run(thread_id, command.params.get("input"))
    except (InvalidQuestionError, ConversationDeletedError) as error:
        return CommandError(id=command.id, error="invalid_argument", message=error.message)
    except QuestionInProgressError as error:
        return CommandError(id=command.id, error="not_supported", message=error.message)
    return CommandSuccess(id=command.id, result={"run_id": str(run_id)})


def _subscription(request: EventStreamRequest) -> Subscription:
    return Subscription(
        channels=frozenset(request.channels),
        namespaces=tuple(tuple(namespace) for namespace in request.namespaces or ()),
        depth=request.depth,
    )


def _frame(event: ProtocolEvent) -> str:
    return f"event: message\nid: {event['event_id']}\ndata: {json.dumps(event)}\n\n"


async def server_sent_events(
    events: AsyncGenerator[ProtocolEvent], keep_alive_seconds: float
) -> AsyncIterator[str]:
    """Frame each event as SSE; while none comes for `keep_alive_seconds`, send a comment.

    The next event is awaited in a task of its own, so that a keep-alive does not interrupt it.
    When the client leaves, Django cancels the response, and `events` is closed.
    """
    next_event = asyncio.ensure_future(anext(events))
    try:
        while True:
            done, _pending = await asyncio.wait({next_event}, timeout=keep_alive_seconds)
            if not done:
                yield KEEP_ALIVE
                continue
            try:
                event = next_event.result()
            except StopAsyncIteration:
                return
            yield _frame(event)
            next_event = asyncio.ensure_future(anext(events))
    finally:
        next_event.cancel()
        with suppress(asyncio.CancelledError, StopAsyncIteration):
            await next_event
        await events.aclose()


_STREAM_RESPONSE = {
    "200": {
        "description": "The thread's events as server-sent events",
        "content": {"text/event-stream": {"schema": {"type": "string"}}},
    }
}

threads_router = Router(tags=["threads"])
"""Routes of threads."""


async def _current_state(threads: Threads, thread_id: uuid.UUID) -> dict[str, Any]:
    state = await threads.state(thread_id)
    if state is None:
        raise ConversationNotFoundError
    return state


@threads_router.post("/threads/{uuid:thread_id}/commands", response=CommandSuccess | CommandError)
async def run_command(
    request: HttpRequest, thread_id: uuid.UUID, command: ProtocolCommand
) -> CommandSuccess | CommandError:
    """Carry out a command: `run.start` with a human message asks a Question."""
    return await _run_command(services_of(request).threads, thread_id, command)


@threads_router.post(
    "/threads/{uuid:thread_id}/stream/events",
    response={404: ErrorBody, 429: ErrorBody},
    openapi_extra={"responses": _STREAM_RESPONSE},
)
async def stream_events(
    request: HttpRequest, thread_id: uuid.UUID, body: EventStreamRequest
) -> StreamingHttpResponse:
    """Stream the thread's events after `since`, then the new ones, until the client leaves.

    A thread that does not exist yet streams the events of its first run once it starts. The
    stream ends when the thread is deleted.
    """
    threads = services_of(request).threads
    if await threads.is_deleted(thread_id):
        raise ConversationDeletedError
    events = threads.subscribe(thread_id, _subscription(body), body.since)
    return StreamingHttpResponse(
        server_sent_events(events, KEEP_ALIVE_SECONDS),
        content_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@threads_router.get(
    "/threads/{uuid:thread_id}/state",
    response={200: dict[str, Any], 404: ErrorBody, 429: ErrorBody},
)
async def get_state(request: HttpRequest, thread_id: uuid.UUID) -> dict[str, Any]:
    """Return the thread's messages and Answers, and whether a Question is being answered."""
    return await _current_state(services_of(request).threads, thread_id)


@threads_router.post(
    "/threads/{uuid:thread_id}/history",
    response={200: list[dict[str, Any]], 404: ErrorBody, 429: ErrorBody},
)
async def get_history(
    request: HttpRequest, thread_id: uuid.UUID, body: HistoryRequest | None = None
) -> list[dict[str, Any]]:
    """Return past thread states: only the current one is kept."""
    state = await _current_state(services_of(request).threads, thread_id)
    return [state] if body is None or body.before is None else []
