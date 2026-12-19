"""Health endpoints: `/healthz` (the process is alive) and `/readyz` (dependencies usable).

Both are served at the root of the api, outside the `/api` prefix that Caddy proxies, so they
are reachable from Docker and operators but not from browsers (docs/architecture.md#observability).
"""

import asyncio
import logging
from collections.abc import Mapping
from datetime import datetime, timedelta
from enum import StrEnum
from http import HTTPStatus

from django.http import HttpRequest, JsonResponse
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine

from base_langchain_rag.api.services import ReadinessCheck, services_of
from base_langchain_rag.clock import Clock
from base_langchain_rag.db.models import JobRun
from base_langchain_rag.messaging.queues import Queue

logger = logging.getLogger(__name__)


class CheckResult(StrEnum):
    """Outcome of one readiness check."""

    OK = "ok"
    UNAVAILABLE = "unavailable"


def database_check(engine: AsyncEngine) -> ReadinessCheck:
    """Readiness check that runs `SELECT 1` on the database."""

    async def check() -> None:
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))

    return check


class LateJobError(Exception):
    """A scheduled Job has not run for more than two intervals."""


def scheduled_jobs_check(
    engine: AsyncEngine, intervals: Mapping[Queue, timedelta], clock: Clock, started_at: datetime
) -> ReadinessCheck:
    """Readiness check that every scheduled Job ran in the last two intervals.

    See docs/architecture.md#maintenance.

    The time of the last run comes from `job_runs`. Until two intervals after the api started,
    a Job that has not run since is not late yet: after a deployment the scheduler and the
    worker have that long to run it.
    """

    async def check() -> None:
        async with engine.connect() as connection:
            rows = await connection.execute(
                select(JobRun.queue, func.max(JobRun.completed_at)).group_by(JobRun.queue)
            )
            last_runs = dict(rows.all())
        now = clock()
        late = [
            queue.value
            for queue, interval in intervals.items()
            if now - max(last_runs.get(queue.value, started_at), started_at) > 2 * interval
        ]
        if late:
            message = f"not run for more than two intervals: {', '.join(late)}"
            raise LateJobError(message)

    return check


async def _run(name: str, check: ReadinessCheck, timeout_seconds: float) -> CheckResult:
    try:
        async with asyncio.timeout(timeout_seconds):
            await check()
    except Exception:  # any failure, including a timeout, means the dependency is unusable
        logger.warning("readiness check %r failed", name, exc_info=True)
        return CheckResult.UNAVAILABLE
    return CheckResult.OK


async def healthz(_request: HttpRequest) -> JsonResponse:
    """Report the process alive: `{"status": "ok"}`."""
    return JsonResponse({"status": "ok"})


async def readyz(request: HttpRequest) -> JsonResponse:
    """Report whether every dependency is usable (`ready`, else 503 `degraded`) and each check.

    Each check has `READINESS_TIMEOUT_SECONDS` to complete.
    """
    services = services_of(request)
    names = list(services.checks)
    results = await asyncio.gather(
        *(_run(name, services.checks[name], services.readiness_timeout_seconds) for name in names)
    )
    ready = all(result is CheckResult.OK for result in results)
    return JsonResponse(
        {
            "status": "ready" if ready else "degraded",
            "checks": dict(zip(names, results, strict=True)),
        },
        status=HTTPStatus.OK if ready else HTTPStatus.SERVICE_UNAVAILABLE,
    )
