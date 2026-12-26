"""The api's FastAPI application."""

import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.routing import APIRoute
from langchain.chat_models import init_chat_model
from langchain_core.embeddings import Embeddings
from langchain_core.language_models import BaseChatModel
from langsmith import Client
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from two_step_rag_reference_app.api.conversations import conversations_router
from two_step_rag_reference_app.api.documents import library_router, passages_router
from two_step_rag_reference_app.api.errors import install_error_handlers
from two_step_rag_reference_app.api.health import (
    ReadinessCheck,
    database_check,
    health_router,
    scheduled_jobs_check,
)
from two_step_rag_reference_app.api.rate_limit import RateLimit, rate_limiter
from two_step_rag_reference_app.api.settings import READINESS_TIMEOUT_SECONDS, ApiSettings
from two_step_rag_reference_app.clock import Clock, utc_now
from two_step_rag_reference_app.fake_models import (
    FAKE_CHAT_MODEL_NAME,
    FAKE_MODELS_WARNING,
    FakeChatModel,
    fake_embeddings,
)
from two_step_rag_reference_app.ingestion.embeddings import gemini_embeddings
from two_step_rag_reference_app.library.service import Library
from two_step_rag_reference_app.logs import RequestIdMiddleware
from two_step_rag_reference_app.messaging.publisher import IngestPublisher
from two_step_rag_reference_app.messaging.rabbitmq import RabbitIngestPublisher, RabbitMQ
from two_step_rag_reference_app.rag.conversations import Conversations
from two_step_rag_reference_app.rag.graph import build_rag_graph
from two_step_rag_reference_app.rag.retrieval import ChunkRetriever
from two_step_rag_reference_app.streaming.routes import threads_router
from two_step_rag_reference_app.streaming.store import RunStore
from two_step_rag_reference_app.streaming.threads import Threads

logger = logging.getLogger(__name__)

API_PREFIX = "/api"
"""Prefix of every route that Caddy proxies to the api."""


def operation_id(route: APIRoute) -> str:
    """Name each operation after its route function, which the generated client's functions use."""
    return route.name


def model_display_name(chat_model: str) -> str:
    """Return the model's name without its provider, as shown to the user."""
    _provider, separator, model = chat_model.partition(":")
    return model if separator else chat_model


GEMINI_PROVIDER = "google_genai"


def chat_model_from(chat_model: str, google_api_key: SecretStr) -> BaseChatModel:
    """Build `chat_model` (`<provider>:<model>`); raise if the provider or its package is unknown.

    A Gemini model gets `google_api_key`; other providers read their own credentials from the
    environment.
    """
    provider, _separator, _model = chat_model.partition(":")
    if provider == GEMINI_PROVIDER:
        return init_chat_model(chat_model, api_key=google_api_key)
    return init_chat_model(chat_model)


def langsmith_client(settings: ApiSettings) -> Client | None:
    """Return the client that sends traces, `None` when tracing is off."""
    if not settings.langsmith_tracing or settings.langsmith_api_key is None:
        return None
    return Client(
        api_url=settings.langsmith_endpoint,
        api_key=settings.langsmith_api_key.get_secret_value(),
    )


def create_app(
    settings: ApiSettings,
    *,
    publisher: IngestPublisher | None = None,
    clock: Clock = utc_now,
    chat_model: BaseChatModel | None = None,
    embeddings: Embeddings | None = None,
) -> FastAPI:
    """Build the application; its connections are closed at shutdown.

    `/readyz` checks the database and that the scheduled Jobs run. Ingest jobs go to RabbitMQ,
    and `/readyz` then also checks the broker and that the worker consumes every queue, unless
    `publisher` replaces it (tests). Questions are answered by `settings.chat_model`, built
    here so that a wrong model setting stops the api at start, unless `chat_model` replaces it;
    `embeddings` replaces the Gemini embeddings. Without Gemini both are deterministic
    fakes, whatever is passed (docs/non-functional/rag-pipeline.md#fake-models). The `Conversations`
    service is
    `app.state.conversations`, and the `Threads` service, which streams Answers
    (docs/non-functional/api.md#streaming), `app.state.threads`.
    """
    engine = create_async_engine(settings.database_url, pool_pre_ping=True)
    model_name = model_display_name(settings.chat_model)
    if settings.uses_fake_models:
        logger.warning(FAKE_MODELS_WARNING)
        chat_model, embeddings = FakeChatModel(), fake_embeddings()
        model_name = FAKE_CHAT_MODEL_NAME
    if chat_model is None:
        chat_model = chat_model_from(settings.chat_model, settings.gemini_api_key)
    if embeddings is None:
        embeddings = gemini_embeddings(settings.gemini_api_key)
    checks: dict[str, ReadinessCheck] = {"database": database_check(engine)}
    broker: RabbitMQ | None = None
    if publisher is None:
        broker = RabbitMQ(settings.rabbitmq_url, timeout_seconds=settings.rabbitmq_timeout_seconds)
        publisher = RabbitIngestPublisher(broker)
        checks["broker"] = broker.check
        checks["consumers"] = broker.check_consumers
    checks["scheduled_jobs"] = scheduled_jobs_check(engine, settings.intervals, clock, clock())
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    library = Library(
        sessions,
        publisher,
        stuck_after=settings.documents_stuck_after,
        clock=clock,
    )
    retriever = ChunkRetriever(
        engine,
        embeddings,
        min_similarity=settings.retrieval_min_similarity,
        top_k=settings.retrieval_top_k,
    )
    conversations = Conversations(
        sessions,
        build_rag_graph(chat_model, retriever.retrieve, model_name=model_name),
        tracing=settings.langsmith_tracing,
        tracing_client=langsmith_client(settings),
        tracing_project=settings.langsmith_project,
    )
    threads = Threads(conversations, RunStore(sessions), clock=clock)
    limiter = rate_limiter()
    api_limit = RateLimit("api", settings.rate_limit_api, limiter)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None]:
        await threads.recover()
        yield
        await threads.close()
        if broker is not None:
            await broker.close()
        await engine.dispose()

    app = FastAPI(
        title="Two-Step RAG Reference App",
        lifespan=lifespan,
        openapi_url=f"{API_PREFIX}/openapi.json",
        docs_url=f"{API_PREFIX}/docs",
        redoc_url=None,
        generate_unique_id_function=operation_id,
    )
    app.state.conversations = conversations
    app.state.threads = threads
    app.add_middleware(RequestIdMiddleware)
    install_error_handlers(app)
    app.include_router(
        health_router(
            checks,
            timeout_seconds=READINESS_TIMEOUT_SECONDS,
        )
    )
    app.include_router(
        library_router(
            library,
            api_limit=api_limit,
            upload_limit=RateLimit("uploads", settings.rate_limit_uploads, limiter),
        ),
        prefix=API_PREFIX,
    )
    app.include_router(passages_router(library, api_limit=api_limit), prefix=API_PREFIX)
    app.include_router(
        conversations_router(conversations, threads, api_limit=api_limit), prefix=API_PREFIX
    )
    app.include_router(threads_router(threads, api_limit=api_limit), prefix=API_PREFIX)
    return app
