"""Run the api: `python -m two_step_rag_reference_app.api`."""

import uvicorn

from two_step_rag_reference_app.api.app import create_app
from two_step_rag_reference_app.api.settings import API_HOST, API_PORT, ApiSettings
from two_step_rag_reference_app.logs import configure_logging, logging_config

SHUTDOWN_GRACE_SECONDS = 5
"""Time open requests get to finish at shutdown; event streams never finish by themselves."""


def main() -> None:
    """Serve the api with uvicorn until SIGTERM, logging JSON."""
    configure_logging()
    settings = ApiSettings.from_env()
    uvicorn.run(
        create_app(settings),
        host=API_HOST,
        port=API_PORT,
        log_config=logging_config(),
        forwarded_allow_ips=settings.forwarded_allow_ips,
        timeout_graceful_shutdown=SHUTDOWN_GRACE_SECONDS,
    )


if __name__ == "__main__":
    main()
