"""Run the worker: `python -m base_langchain_rag.worker`."""

import asyncio

from base_langchain_rag.logs import configure_logging
from base_langchain_rag.settings import WorkerSettings
from base_langchain_rag.worker.service import run_worker


def main() -> None:
    """Run the workflows and activities of the task queue until SIGTERM."""
    configure_logging()
    asyncio.run(run_worker(WorkerSettings.from_env()))


if __name__ == "__main__":
    main()
