"""Run the scheduler: `python -m agent_built_rag_app.scheduler`."""

import asyncio

from agent_built_rag_app.logs import configure_logging
from agent_built_rag_app.scheduler.service import run_scheduler
from agent_built_rag_app.scheduler.settings import SchedulerSettings


def main() -> None:
    """Publish the maintenance Jobs until SIGTERM, keeping the heartbeat fresh."""
    configure_logging()
    asyncio.run(run_scheduler(SchedulerSettings.from_env()))


if __name__ == "__main__":
    main()
