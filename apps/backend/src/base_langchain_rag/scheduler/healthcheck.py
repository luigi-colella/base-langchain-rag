"""Docker healthcheck of the scheduler: `python -m base_langchain_rag.scheduler.healthcheck`."""

import sys

from base_langchain_rag.heartbeat import healthcheck
from base_langchain_rag.scheduler.settings import SchedulerSettings

if __name__ == "__main__":
    settings = SchedulerSettings.from_env()
    sys.exit(healthcheck(settings.heartbeat_file, settings.heartbeat_max_age_seconds))
