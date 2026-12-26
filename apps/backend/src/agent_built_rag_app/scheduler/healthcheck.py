"""Docker healthcheck, scheduler: `python -m agent_built_rag_app.scheduler.healthcheck`."""

import sys

from agent_built_rag_app.heartbeat import healthcheck
from agent_built_rag_app.scheduler.settings import HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS

if __name__ == "__main__":
    sys.exit(healthcheck(HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS))
