"""Docker healthcheck of the scheduler: `python -m base_langchain_rag.scheduler.healthcheck`."""

import sys

from base_langchain_rag.heartbeat import healthcheck
from base_langchain_rag.scheduler.settings import HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS

if __name__ == "__main__":
    sys.exit(healthcheck(HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS))
