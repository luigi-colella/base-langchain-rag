"""Settings come from the environment and build connection URLs safely."""

from datetime import timedelta

import pytest
from pydantic import SecretStr, ValidationError

from base_langchain_rag.api.app import langsmith_client
from base_langchain_rag.messaging.queues import Queue
from base_langchain_rag.settings import (
    ApiSettings,
    AppEnv,
    BrokerSettings,
    ConfigurationError,
    DatabaseSettings,
    HeartbeatSettings,
    QuestionSettings,
    SchedulerSettings,
    ScheduleSettings,
    StuckDocumentSettings,
    WorkerSettings,
)


def test_database_url_uses_asyncpg_and_escapes_credentials() -> None:
    settings = DatabaseSettings(
        postgres_host="db.internal",
        postgres_port=6543,
        postgres_db="library",
        postgres_user="app",
        postgres_password=SecretStr("p@ss:/word"),
    )

    url = settings.database_url

    assert url.drivername == "postgresql+asyncpg"
    assert url.password == "p@ss:/word"
    assert url.render_as_string(hide_password=False) == (
        "postgresql+asyncpg://app:p%40ss%3A%2Fword@db.internal:6543/library"
    )


def test_rabbitmq_url_percent_encodes_every_component() -> None:
    settings = BrokerSettings(
        rabbitmq_host="broker",
        rabbitmq_user="app user",
        rabbitmq_password=SecretStr("p@ss/word"),
    )

    assert settings.rabbitmq_url == "amqp://app%20user:p%40ss%2Fword@broker:5672/%2F"


def test_from_env_reads_upper_case_variables(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_HOST", "postgres")
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_HOST", "rabbitmq")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")
    monkeypatch.setenv("RABBITMQ_TIMEOUT_SECONDS", "0.5")

    settings = ApiSettings.from_env()

    assert settings.postgres_host == "postgres"
    assert settings.postgres_password.get_secret_value() == "db-secret"
    assert settings.rabbitmq_host == "rabbitmq"
    assert settings.rabbitmq_timeout_seconds == pytest.approx(0.5)


def test_from_env_rejects_a_missing_password() -> None:
    with pytest.raises(ConfigurationError, match="POSTGRES_PASSWORD: required"):
        DatabaseSettings.from_env()


def test_secrets_are_hidden_in_representations() -> None:
    settings = DatabaseSettings(postgres_password=SecretStr("db-secret"))

    assert "db-secret" not in repr(settings)
    assert "db-secret" not in str(settings.database_url)


def test_each_service_requires_only_its_own_credentials() -> None:
    assert "postgres_password" not in SchedulerSettings.model_fields
    assert {"postgres_password", "rabbitmq_password"} <= set(WorkerSettings.model_fields)
    assert {"postgres_password", "rabbitmq_password"} <= set(ApiSettings.model_fields)


def test_the_worker_needs_the_gemini_key_and_bounds_its_ingestion(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    with pytest.raises(ConfigurationError, match="GOOGLE_API_KEY"):
        WorkerSettings.from_env()

    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")
    settings = WorkerSettings.from_env()

    assert settings.gemini_api_key.get_secret_value() == "gemini-secret"
    assert (settings.ingest_concurrency, settings.ingest_max_attempts) == (1, 5)
    assert settings.ingest_timeout_seconds == 300
    assert settings.rabbitmq_timeout_seconds == 10
    assert "google_api_key" not in SchedulerSettings.model_fields


def test_heartbeat_defaults_to_a_file_in_the_temporary_directory() -> None:
    settings = HeartbeatSettings()

    assert settings.heartbeat_file.name == "base-langchain-rag.heartbeat"
    assert settings.heartbeat_max_age_seconds > settings.heartbeat_interval_seconds


def test_the_environment_cannot_change_a_fixed_value(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HEARTBEAT_FILE", "/elsewhere")
    monkeypatch.setenv("HEARTBEAT_MAX_AGE_SECONDS", "1")

    assert HeartbeatSettings.from_env() == HeartbeatSettings()


def test_a_heartbeat_must_outlive_the_interval_between_two() -> None:
    with pytest.raises(ValidationError, match="HEARTBEAT_MAX_AGE_SECONDS: must be greater"):
        HeartbeatSettings(heartbeat_interval_seconds=60)


def test_empty_variables_fall_back_to_the_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_DB", "")
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")

    assert DatabaseSettings.from_env().postgres_db == "base_langchain_rag"


def test_scheduled_jobs_run_every_15_minutes_by_default() -> None:
    settings = ScheduleSettings()

    assert settings.intervals == {
        Queue.DOCUMENTS_RECONCILE: timedelta(minutes=15),
        Queue.UPLOADS_PURGE_EXPIRED: timedelta(minutes=15),
    }


def test_each_scheduled_job_has_its_own_interval(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RECONCILE_INTERVAL_SECONDS", "60")
    monkeypatch.setenv("PURGE_EXPIRED_INTERVAL_SECONDS", "120")

    settings = ScheduleSettings.from_env()

    assert settings.interval(Queue.DOCUMENTS_RECONCILE) == timedelta(seconds=60)
    assert settings.interval(Queue.UPLOADS_PURGE_EXPIRED) == timedelta(seconds=120)


def test_only_scheduler_queues_have_an_interval() -> None:
    with pytest.raises(ValueError, match=r"api\.documents\.ingest is not a scheduler queue"):
        ScheduleSettings().interval(Queue.DOCUMENTS_INGEST)


def test_every_service_shares_the_schedule_and_api_and_worker_the_stuck_threshold() -> None:
    for service in (ApiSettings, WorkerSettings, SchedulerSettings):
        assert issubclass(service, ScheduleSettings)
    assert issubclass(ApiSettings, StuckDocumentSettings)
    assert issubclass(WorkerSettings, StuckDocumentSettings)
    assert StuckDocumentSettings().documents_stuck_after == timedelta(minutes=15)


def test_the_api_needs_the_gemini_key_and_answers_with_a_light_gemini_model_by_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    with pytest.raises(ConfigurationError, match="GOOGLE_API_KEY"):
        ApiSettings.from_env()

    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")
    settings = ApiSettings.from_env()

    assert settings.chat_model == "google_genai:gemini-3.5-flash-lite"
    assert settings.retrieval_min_similarity == pytest.approx(0.6)
    assert settings.retrieval_top_k == 6
    assert settings.langsmith_tracing is False


def test_the_chat_model_the_cutoff_and_tracing_can_be_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CHAT_MODEL", "anthropic:claude-model")
    monkeypatch.setenv("RETRIEVAL_MIN_SIMILARITY", "0.7")
    monkeypatch.setenv("RETRIEVAL_TOP_K", "4")
    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    monkeypatch.setenv("LANGSMITH_API_KEY", "langsmith-secret")
    monkeypatch.setenv("LANGSMITH_PROJECT", "quokkas")

    settings = QuestionSettings.from_env()

    assert settings.chat_model == "anthropic:claude-model"
    assert settings.retrieval_min_similarity == pytest.approx(0.7)
    assert settings.retrieval_top_k == 4
    assert settings.langsmith_tracing is True
    assert settings.langsmith_project == "quokkas"
    assert settings.langsmith_endpoint == "https://eu.api.smith.langchain.com"


@pytest.mark.parametrize(
    ("variable", "value"),
    [
        ("RETRIEVAL_MIN_SIMILARITY", "1.1"),
        ("RETRIEVAL_MIN_SIMILARITY", "-0.1"),
        ("RETRIEVAL_TOP_K", "0"),
        ("RETRIEVAL_TOP_K", "21"),
    ],
)
def test_the_retrieval_settings_are_bounded(
    monkeypatch: pytest.MonkeyPatch, variable: str, value: str
) -> None:
    monkeypatch.setenv(variable, value)

    with pytest.raises(ConfigurationError, match=variable):
        QuestionSettings.from_env()


@pytest.mark.parametrize("service", [ApiSettings, WorkerSettings])
@pytest.mark.parametrize("app_env", [None, "production", "development"])
@pytest.mark.parametrize("key", [None, "gemini-secret"])
@pytest.mark.parametrize("fakes", [None, "true"])
def test_the_ai_models_of_each_environment(
    monkeypatch: pytest.MonkeyPatch,
    service: type[ApiSettings | WorkerSettings],
    app_env: str | None,
    key: str | None,
    fakes: str | None,
) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    given = {"APP_ENV": app_env, "GOOGLE_API_KEY": key, "FAKE_AI_MODELS": fakes}
    for name, value in given.items():
        monkeypatch.setenv(name, value or "")

    if app_env == "development":
        settings = service.from_env()
        assert settings.app_env is AppEnv.DEVELOPMENT
        assert settings.uses_fake_models is (key is None or fakes is not None)
    elif key is not None and fakes is None:
        settings = service.from_env()
        assert settings.app_env is AppEnv.PRODUCTION
        assert settings.uses_fake_models is False
    else:
        with pytest.raises(ConfigurationError) as refused:
            service.from_env()
        assert ("GOOGLE_API_KEY: required" in str(refused.value)) is (key is None)
        assert ("FAKE_AI_MODELS: must not" in str(refused.value)) is (fakes is not None)


def test_the_fake_models_still_take_a_gemini_key_when_one_is_set(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("FAKE_AI_MODELS", "true")

    settings = WorkerSettings.from_env()

    assert settings.gemini_api_key.get_secret_value() == "gemini-secret"


def test_traces_go_to_langsmith_with_the_configured_region_and_key() -> None:
    secret = SecretStr("langsmith-secret")
    off = ApiSettings(
        postgres_password=secret,
        rabbitmq_password=secret,
        google_api_key=secret,
        langsmith_api_key=secret,
    )
    on = off.model_copy(update={"langsmith_tracing": True})

    assert langsmith_client(off) is None
    client = langsmith_client(on)
    assert client is not None
    assert client.api_url == "https://eu.api.smith.langchain.com"
    assert client.api_key == "langsmith-secret"
