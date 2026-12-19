"""The ASGI application that uvicorn serves: Django, with a lifespan.

Django ignores the ASGI lifespan protocol, so this wrapper runs the api's startup (taking over
unfinished runs) and shutdown (stopping Answers, closing connections), and hands the services to
every request (docs/architecture.md#web-framework).
"""

import logging
from collections.abc import AsyncGenerator, Awaitable, Callable, MutableMapping
from contextlib import asynccontextmanager
from typing import Any

from django.core.asgi import get_asgi_application

from base_langchain_rag.api.services import SCOPE_KEY, Services

logger = logging.getLogger(__name__)

_django = get_asgi_application()

type Message = MutableMapping[str, Any]
type Receive = Callable[[], Awaitable[Message]]
type Send = Callable[[Message], Awaitable[None]]


class ApiApplication:
    """Serve Django with `services`, started before the first request and stopped at the end."""

    def __init__(self, services: Services) -> None:
        """Wrap Django for these services."""
        self.services = services

    @asynccontextmanager
    async def lifespan(self) -> AsyncGenerator[None]:
        """Start the services, and stop them when the block ends."""
        await self.services.start()
        try:
            yield
        finally:
            await self.services.stop()

    async def __call__(
        self,
        scope: MutableMapping[str, Any],
        receive: Receive,
        send: Send,
    ) -> None:
        """Answer lifespan events; give HTTP requests to Django with the services."""
        if scope["type"] == "lifespan":
            await self._serve_lifespan(receive, send)
            return
        await _django({**scope, SCOPE_KEY: self.services}, receive, send)  # pyright: ignore[reportArgumentType] - Django's handler is untyped

    async def _serve_lifespan(self, receive: Receive, send: Send) -> None:
        await receive()  # lifespan.startup
        try:
            await self.services.start()
        except Exception as error:  # any failure stops the server before it takes a request
            logger.exception("the api could not start")
            await send({"type": "lifespan.startup.failed", "message": str(error)})
            return
        await send({"type": "lifespan.startup.complete"})
        await receive()  # lifespan.shutdown
        await self.services.stop()
        await send({"type": "lifespan.shutdown.complete"})
