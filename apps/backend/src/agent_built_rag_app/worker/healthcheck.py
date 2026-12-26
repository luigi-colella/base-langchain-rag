"""Docker healthcheck of the worker: `python -m agent_built_rag_app.worker.healthcheck`."""

import sys

from agent_built_rag_app.heartbeat import healthcheck
from agent_built_rag_app.worker.settings import HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS

if __name__ == "__main__":
    sys.exit(healthcheck(HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS))
