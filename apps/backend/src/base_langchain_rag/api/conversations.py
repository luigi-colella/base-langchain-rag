"""Routes of Conversations; their Questions are asked and answered through threads.

See docs/architecture.md#streaming.

A Conversation is deleted here (docs/architecture.md#conversation-deletion): its thread's running
run is stopped and its event streams end.
"""

import uuid
from datetime import datetime
from http import HTTPStatus

from django.http import HttpRequest
from ninja import Router, Status
from pydantic import BaseModel

from base_langchain_rag.api.errors import ErrorBody
from base_langchain_rag.api.services import services_of
from base_langchain_rag.rag.conversations import ConversationSummary as StoredSummary


class ConversationSummary(BaseModel):
    """A Conversation as the conversation list shows it."""

    id: uuid.UUID
    title: str
    created_at: datetime
    updated_at: datetime


def _summary(summary: StoredSummary) -> ConversationSummary:
    return ConversationSummary(
        id=summary.id,
        title=summary.title,
        created_at=summary.created_at,
        updated_at=summary.updated_at,
    )


_ERRORS = {HTTPStatus.NOT_FOUND: ErrorBody, HTTPStatus.TOO_MANY_REQUESTS: ErrorBody}
"""404 is `conversation_not_found`, or `conversation_deleted` once the Conversation is deleted."""

conversations_router = Router(tags=["conversations"])
"""Routes of Conversations."""


@conversations_router.get(
    "/conversations",
    response={HTTPStatus.OK: list[ConversationSummary], HTTPStatus.TOO_MANY_REQUESTS: ErrorBody},
)
async def list_conversations(request: HttpRequest) -> list[ConversationSummary]:
    """Return the most recently active Conversations with an answered Question."""
    return [_summary(summary) for summary in await services_of(request).conversations.recent()]


@conversations_router.get(
    "/conversations/{uuid:conversation_id}",
    response={HTTPStatus.OK: ConversationSummary, **_ERRORS},
)
async def get_conversation(request: HttpRequest, conversation_id: uuid.UUID) -> ConversationSummary:
    """Return a Conversation's title and dates; it exists once its first Question is asked."""
    return _summary(await services_of(request).conversations.summary(conversation_id))


@conversations_router.delete(
    "/conversations/{uuid:conversation_id}", response={HTTPStatus.NO_CONTENT: None, **_ERRORS}
)
async def delete_conversation(request: HttpRequest, conversation_id: uuid.UUID) -> Status[None]:
    """Delete a Conversation's Questions, Answers, Citations and runs, in one transaction.

    A Question being answered is stopped first. Only the id stays, marked as deleted.
    """
    await services_of(request).threads.delete(conversation_id)
    return Status(HTTPStatus.NO_CONTENT, None)
