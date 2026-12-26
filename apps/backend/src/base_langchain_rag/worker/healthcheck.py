"""Docker healthcheck of the worker: `python -m base_langchain_rag.worker.healthcheck`."""

import sys

from base_langchain_rag.heartbeat import healthcheck
from base_langchain_rag.worker.settings import HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS

if __name__ == "__main__":
    sys.exit(healthcheck(HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS))
