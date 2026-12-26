"""Run the worker: `python -m agent_built_rag_app.worker`."""

import asyncio

from agent_built_rag_app.logs import configure_logging
from agent_built_rag_app.worker.service import run_worker
from agent_built_rag_app.worker.settings import WorkerSettings


def main() -> None:
    """Consume jobs until SIGTERM, keeping the heartbeat fresh for the Docker healthcheck."""
    configure_logging()
    asyncio.run(run_worker(WorkerSettings.from_env()))


if __name__ == "__main__":
    main()
