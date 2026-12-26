"""The services agree on the variables they share, and the compose files with the services.

See docs/development/configuration.md#configuration.
"""

import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest
import yaml
from pydantic_core import PydanticUndefined

from two_step_rag_reference_app.api.settings import ApiSettings
from two_step_rag_reference_app.configuration import AppEnv
from two_step_rag_reference_app.db.settings import DatabaseSettings
from two_step_rag_reference_app.scheduler.settings import SchedulerSettings
from two_step_rag_reference_app.worker.settings import WorkerSettings

if TYPE_CHECKING:
    from pydantic.fields import FieldInfo

ROOT = Path(__file__).parents[4]

SERVICES = {
    "api": ApiSettings,
    "worker": WorkerSettings,
    "scheduler": SchedulerSettings,
    "migrate": DatabaseSettings,
}

SET_BY_COMPOSE = {
    "APP_ENV",
    "FORWARDED_ALLOW_IPS",
    "POSTGRES_HOST",
    "POSTGRES_PORT",
    "RABBITMQ_HOST",
    "RABBITMQ_PORT",
    "RABBITMQ_VHOST",
}
"""The variables `compose.yaml` gives a value to; the others are the operator's."""


class ComposeLoader(yaml.SafeLoader):
    """Reads an attribute with compose's `!reset` tag, which removes it, as `None`."""


def _reset(_loader: ComposeLoader, _node: yaml.Node) -> None:
    return None


ComposeLoader.add_constructor("!reset", _reset)


def _services(name: str) -> dict[str, dict[str, Any]]:
    text = (ROOT / name).read_text(encoding="utf-8")
    return yaml.load(text, Loader=ComposeLoader)["services"]  # noqa: S506 - a SafeLoader


def test_services_that_share_a_variable_declare_it_alike() -> None:
    declared: dict[str, FieldInfo] = {}

    for settings in SERVICES.values():
        for name, field in settings.model_fields.items():
            first = declared.setdefault(name, field)
            assert (first.annotation, first.default, first.metadata) == (
                field.annotation,
                field.default,
                field.metadata,
            ), f"{name.upper()} of {settings.__name__}"


@pytest.mark.parametrize("service", SERVICES)
def test_each_service_gets_exactly_the_variables_it_reads(service: str) -> None:
    environment = _services("compose.yaml")[service]["environment"]

    assert set(environment) == {name.upper() for name in SERVICES[service].model_fields}


@pytest.mark.parametrize("service", SERVICES)
def test_compose_sets_only_its_own_variables_and_no_default(service: str) -> None:
    environment = _services("compose.yaml")[service]["environment"]

    for name, field in SERVICES[service].model_fields.items():
        value = environment[name.upper()]
        if name.upper() in SET_BY_COMPOSE:
            assert value is not None
        elif field.default is PydanticUndefined:
            assert value.startswith(f"${{{name.upper()}:?")
        else:
            assert value is None


def test_the_postgres_image_gets_the_defaults_of_the_services() -> None:
    environment = _services("compose.yaml")["postgres"]["environment"]
    fields = DatabaseSettings.model_fields

    for name in ("postgres_db", "postgres_user"):
        assert environment[name.upper()] == f"${{{name.upper()}:-{fields[name].default}}}"


def test_the_broker_creates_the_default_user_of_the_services() -> None:
    entrypoint = (ROOT / "infra/rabbitmq/entrypoint.sh").read_text(encoding="utf-8")

    found = re.search(r"\$\{RABBITMQ_USER:=(.*)\}", entrypoint)

    assert found is not None
    assert found[1] == SchedulerSettings.model_fields["rabbitmq_user"].default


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
