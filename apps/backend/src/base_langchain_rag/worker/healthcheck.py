"""Docker healthcheck of the worker: `python -m base_langchain_rag.worker.healthcheck`."""

import sys

from base_langchain_rag.heartbeat import healthcheck
from base_langchain_rag.worker.settings import WorkerSettings

if __name__ == "__main__":
    settings = WorkerSettings.from_env()
    sys.exit(healthcheck(settings.heartbeat_file, settings.heartbeat_max_age_seconds))
