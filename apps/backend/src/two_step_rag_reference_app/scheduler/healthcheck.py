"""Docker healthcheck, scheduler: `python -m two_step_rag_reference_app.scheduler.healthcheck`."""

import sys

from two_step_rag_reference_app.heartbeat import healthcheck
from two_step_rag_reference_app.scheduler.settings import HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS

if __name__ == "__main__":
    sys.exit(healthcheck(HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS))
