"""FM-66: the api fails while starting; it stops before it takes a request."""

from typing import Any

import pytest
from fakes import services

from base_langchain_rag.api.asgi import ApiApplication


class _BrokenThreads:
    async def recover(self) -> None:
        message = "unexpected failure"
        raise RuntimeError(message)


async def _lifespan(app: ApiApplication) -> list[dict[str, Any]]:
    """Run the ASGI lifespan protocol as uvicorn does; return what the application sent."""
    incoming = [{"type": "lifespan.startup"}, {"type": "lifespan.shutdown"}]
    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return incoming.pop(0)

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    await app({"type": "lifespan"}, receive, send)  # pyright: ignore[reportArgumentType] - plain dicts
    return sent


async def test_a_failed_start_is_reported_to_the_server(caplog: pytest.LogCaptureFixture) -> None:
    broken: Any = _BrokenThreads()
    app = ApiApplication(services())
    object.__setattr__(app.services, "threads", broken)

    sent = await _lifespan(app)

    assert sent == [{"type": "lifespan.startup.failed", "message": "unexpected failure"}]
    assert "the api could not start" in caplog.text
