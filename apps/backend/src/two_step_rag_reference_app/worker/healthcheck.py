"""Docker healthcheck of the worker: `python -m two_step_rag_reference_app.worker.healthcheck`."""

import sys

from two_step_rag_reference_app.heartbeat import healthcheck
from two_step_rag_reference_app.worker.settings import HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS

if __name__ == "__main__":
    sys.exit(healthcheck(HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_SECONDS))
