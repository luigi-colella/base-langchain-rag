"""The compose files and the images they start agree with the configuration module.

See docs/development.md#configuration.
"""

import re
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic_core import PydanticUndefined

from base_langchain_rag.settings import (
    FIXED,
    WIRING,
    ApiSettings,
    AppEnv,
    BrokerSettings,
    DatabaseSettings,
    SchedulerSettings,
    WorkerSettings,
)

ROOT = Path(__file__).parents[3]

SERVICES = {
    "api": ApiSettings,
    "worker": WorkerSettings,
    "scheduler": SchedulerSettings,
    "migrate": DatabaseSettings,
}


class ComposeLoader(yaml.SafeLoader):
    """Reads an attribute with compose's `!reset` tag, which removes it, as `None`."""


def _reset(_loader: ComposeLoader, _node: yaml.Node) -> None:
    return None


ComposeLoader.add_constructor("!reset", _reset)


def _services(name: str) -> dict[str, dict[str, Any]]:
    text = (ROOT / name).read_text(encoding="utf-8")
    return yaml.load(text, Loader=ComposeLoader)["services"]  # noqa: S506 - a SafeLoader


@pytest.mark.parametrize("service", SERVICES)
def test_each_service_gets_exactly_the_variables_it_reads(service: str) -> None:
    fields = SERVICES[service].model_fields

    environment = _services("compose.yaml")[service]["environment"]

    assert set(environment) == {
        name.upper() for name, field in fields.items() if FIXED not in field.metadata
    }


@pytest.mark.parametrize("service", SERVICES)
def test_compose_sets_the_wiring_and_no_default_of_an_operator_variable(service: str) -> None:
    environment = _services("compose.yaml")[service]["environment"]

    for name, field in SERVICES[service].model_fields.items():
        value = environment.get(name.upper())
        if FIXED in field.metadata:
            continue
        if WIRING in field.metadata:
            assert value is not None
        elif field.default is PydanticUndefined:
            assert value.startswith(f"${{{name.upper()}:?")
        else:
            assert value is None


def test_the_postgres_image_gets_the_defaults_of_the_module() -> None:
    environment = _services("compose.yaml")["postgres"]["environment"]
    fields = DatabaseSettings.model_fields

    for name in ("postgres_db", "postgres_user"):
        assert environment[name.upper()] == f"${{{name.upper()}:-{fields[name].default}}}"


def test_the_broker_creates_the_default_user_of_the_module() -> None:
    entrypoint = (ROOT / "infra/rabbitmq/entrypoint.sh").read_text(encoding="utf-8")

    found = re.search(r"\$\{RABBITMQ_USER:=(.*)\}", entrypoint)

    assert found is not None
    assert found[1] == BrokerSettings.model_fields["rabbitmq_user"].default


def test_development_is_the_default_and_production_undoes_it() -> None:
    development = _services("compose.yaml")
    production = _services("compose.production.yaml")

    for service in ("api", "worker"):
        assert development[service]["environment"]["APP_ENV"] == AppEnv.DEVELOPMENT
        assert production[service]["environment"] == {"APP_ENV": AppEnv.PRODUCTION}
    published = {name for name, service in development.items() if "ports" in service} - {"caddy"}
    assert published == {"api", "postgres", "rabbitmq"}
    for name in published:
        assert all(port.startswith("127.0.0.1:") for port in development[name]["ports"])
        assert production[name]["ports"] is None
