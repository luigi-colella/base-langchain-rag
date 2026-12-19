"""The services that the routes of one api application use.

Each application built by `create_app` has its own, handed to every request in its ASGI scope,
so tests can run several applications with different settings in one process.
"""

import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, cast

from django.core.cache.backends.locmem import LocMemCache
from django.http import HttpRequest

from base_langchain_rag.library.service import Library
from base_langchain_rag.rag.conversations import Conversations
from base_langchain_rag.streaming.threads import Threads

if TYPE_CHECKING:
    from django.core.handlers.asgi import ASGIRequest

type ReadinessCheck = Callable[[], Awaitable[None]]
"""Completes when its dependency is usable; raises otherwise."""

SCOPE_KEY = "base_langchain_rag.services"
"""Key of the services in the ASGI scope of every request."""


@dataclass(frozen=True)
class Services:
    """What the routes of one application call, and its limits."""

    library: Library
    conversations: Conversations
    threads: Threads
    checks: Mapping[str, ReadinessCheck]
    """The readiness checks of `/readyz`, by name."""
    readiness_timeout_seconds: float
    rate_limits: Mapping[str, str]
    """The rate limit of each scope (docs/architecture.md#rate-limits)."""
    closers: list[Callable[[], Awaitable[None]]]
    """Release the application's connections at shutdown, in order."""
    throttle_cache: LocMemCache = field(init=False)
    """The request counts of the rate limits, kept in this process."""

    def __post_init__(self) -> None:
        """Give the application counters of its own."""
        object.__setattr__(self, "throttle_cache", LocMemCache(f"throttle-{uuid.uuid4()}", {}))

    async def start(self) -> None:
        """Take over the runs that a previous api process left unfinished."""
        await self.threads.recover()

    async def stop(self) -> None:
        """Stop the running Answers, then close the connections."""
        await self.threads.close()
        for close in self.closers:
            await close()


def services_of(request: HttpRequest) -> Services:
    """Return the services of the application serving `request`."""
    return cast("Services", cast("ASGIRequest", request).scope[SCOPE_KEY])
