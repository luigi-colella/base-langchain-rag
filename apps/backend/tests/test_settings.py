"""Settings come from the environment and build connection URLs safely."""

from datetime import timedelta

import pytest
from pydantic import SecretStr, ValidationError

from base_langchain_rag.settings import (
    ApiSettings,
    DatabaseSettings,
    FakeModelSettings,
    IngestSettings,
    MigrateSettings,
    QuestionSettings,
    ScheduleSettings,
    StuckDocumentSettings,
    TemporalSettings,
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


def test_temporal_defaults_to_a_local_server_and_the_project_namespace() -> None:
    settings = TemporalSettings()

    assert (settings.temporal_address, settings.temporal_namespace) == (
        "localhost:7233",
        "base-langchain-rag",
    )
    assert settings.temporal_timeout == timedelta(seconds=10)


def test_from_env_reads_upper_case_variables(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_HOST", "postgres")
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("TEMPORAL_ADDRESS", "temporal:7233")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")
    monkeypatch.setenv("READINESS_TIMEOUT_SECONDS", "0.5")

    settings = ApiSettings.from_env()

    assert settings.postgres_host == "postgres"
    assert settings.postgres_password.get_secret_value() == "db-secret"
    assert settings.temporal_address == "temporal:7233"
    assert settings.readiness_timeout_seconds == pytest.approx(0.5)


def test_from_env_rejects_a_missing_password() -> None:
    with pytest.raises(ValidationError, match="postgres_password"):
        DatabaseSettings.from_env()


def test_secrets_are_hidden_in_representations() -> None:
    settings = DatabaseSettings(postgres_password=SecretStr("db-secret"))

    assert "db-secret" not in repr(settings)
    assert "db-secret" not in str(settings.database_url)


def test_each_service_requires_only_its_own_credentials() -> None:
    assert "google_api_key" not in MigrateSettings.model_fields
    assert "rate_limit_api" not in WorkerSettings.model_fields
    for service in (ApiSettings, WorkerSettings, MigrateSettings):
        assert {"postgres_password", "temporal_address"} <= set(service.model_fields)


def test_the_worker_needs_the_gemini_key_and_bounds_its_ingestion(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    with pytest.raises(ValidationError, match="google_api_key"):
        WorkerSettings.from_env()

    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")
    settings = WorkerSettings.from_env()

    assert settings.gemini_api_key.get_secret_value() == "gemini-secret"
    assert settings.ingest_concurrency == 1
    ingest = IngestSettings()
    assert (ingest.ingest_max_attempts, ingest.ingest_timeout_seconds) == (5, 300)
    assert issubclass(ApiSettings, IngestSettings)


def test_empty_variables_fall_back_to_the_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_DB", "")
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")

    assert DatabaseSettings.from_env().postgres_db == "base_langchain_rag"


def test_the_purge_runs_every_15_minutes_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    assert ScheduleSettings().purge_expired_interval == timedelta(minutes=15)

    monkeypatch.setenv("PURGE_EXPIRED_INTERVAL_SECONDS", "120")

    assert ScheduleSettings.from_env().purge_expired_interval == timedelta(seconds=120)


def test_the_purge_interval_is_at_least_10_seconds() -> None:
    with pytest.raises(ValidationError, match="purge_expired_interval_seconds"):
        ScheduleSettings(purge_expired_interval_seconds=5)


def test_the_api_has_the_stuck_threshold() -> None:
    assert issubclass(ApiSettings, StuckDocumentSettings)
    assert StuckDocumentSettings().documents_stuck_after == timedelta(minutes=15)


def test_the_api_needs_the_gemini_key_and_answers_with_a_light_gemini_model_by_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    with pytest.raises(ValidationError, match="google_api_key"):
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

    settings = QuestionSettings.from_env()

    assert settings.chat_model == "anthropic:claude-model"
    assert settings.retrieval_min_similarity == pytest.approx(0.7)
    assert settings.retrieval_top_k == 4
    assert settings.langsmith_tracing is True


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

    with pytest.raises(ValidationError, match=variable.lower()):
        QuestionSettings.from_env()


def test_fake_models_are_off_unless_asked_for_and_shared_by_api_and_worker(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert FakeModelSettings().fake_ai_models is False
    assert issubclass(ApiSettings, FakeModelSettings)
    assert issubclass(WorkerSettings, FakeModelSettings)
    assert not issubclass(MigrateSettings, FakeModelSettings)

    monkeypatch.setenv("FAKE_AI_MODELS", "true")

    assert FakeModelSettings.from_env().fake_ai_models is True


def test_the_fake_models_still_take_a_gemini_key_when_one_is_set(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")
    monkeypatch.setenv("FAKE_AI_MODELS", "true")

    settings = WorkerSettings.from_env()

    assert settings.gemini_api_key.get_secret_value() == "gemini-secret"
