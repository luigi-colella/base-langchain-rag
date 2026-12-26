"""FM-74: a required variable is missing or a value is not valid: the service exits at start.

One message on stderr names every offending variable and never shows a secret.
"""

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from itertools import repeat

SECRET = "hunter2-hunter2"


def _start(module: str, environment: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(  # noqa: S603 - the test's own interpreter and modules
        [sys.executable, "-m", module],
        env={"PATH": os.environ["PATH"], **environment},
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def test_every_service_exits_naming_each_variable_and_no_secret() -> None:
    environment = {
        "RABBITMQ_PASSWORD": SECRET,
        "GOOGLE_API_KEY": SECRET,
        "RABBITMQ_PORT": "0",
        "POSTGRES_PORT": SECRET,  # a secret pasted in the wrong place
    }
    broker, database = "RABBITMQ_PORT", ["POSTGRES_PORT", "POSTGRES_PASSWORD"]
    named = {
        "two_step_rag_reference_app.api": [*database, broker],
        "two_step_rag_reference_app.worker": [*database, broker],
        "two_step_rag_reference_app.scheduler": [broker],
        "two_step_rag_reference_app.db.migrate": database,
    }

    with ThreadPoolExecutor() as pool:
        results = list(pool.map(_start, named, repeat(environment)))

    for result, variables in zip(results, named.values(), strict=True):
        assert result.returncode == 1
        lines = result.stderr.splitlines()
        assert lines[0].startswith("The configuration is not valid")
        assert sorted(line[2:].partition(":")[0] for line in lines[1:]) == sorted(variables)
        assert SECRET not in result.stderr + result.stdout
