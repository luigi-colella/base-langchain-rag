# Base LangChain RAG

Ask questions in natural language about your Markdown documents. Upload files, chat with them, and get answers that always cite their sources and state whether they are supported by your documents.

> [!IMPORTANT]
> **Not intended for production environments.** This project is a reference implementation of a RAG pipeline, provided as is, without support, SLAs or security guarantees.
>
> If you want to use it commercially, or you need capabilities it does not offer, contact the [repository owner](https://github.com/luigi-colella).

## Preview

![A question about a fictional company handbook is answered with numbered citations and the Supported status; a citation opens its passage, highlighted in the document; a question the documents do not answer gets Not found.](docs/assets/demo.gif)

## Current scope

- Markdown files only (`.md`, `.markdown`, UTF-8, up to 5 MB), English content and questions. Plain-text Markdown for now: files with code blocks, tables, HTML or other unsupported elements are rejected at upload ([FM-36 to FM-50](docs/failure-modes.md)).
- One shared document library; a single user; **no authentication** — restrict network access when deploying.
- Every answer carries an Answer Status: **Supported**, **Unsupported** or **Not found**.

Planned for later versions: authentication and workspaces, more input formats.

## Architecture

```mermaid
flowchart LR
  user([Browser]) -->|HTTPS| caddy[caddy]
  caddy -->|/api| api[api<br/>FastAPI + LangGraph]
  api --> pg[(postgres<br/>pgvector)]
  api -->|api.documents.ingest| mq{{rabbitmq}}
  scheduler[scheduler] -->|scheduler.*| mq
  mq --> worker[worker]
  worker --> pg
  api --> gemini[[Gemini API]]
  worker --> gemini
  api -.-> langsmith[[LangSmith]]
```

Details: [`docs/architecture.md`](docs/architecture.md).

| Area | Technology |
|---|---|
| Backend | Python 3.13, FastAPI, LangChain, LangGraph, SQLAlchemy, Alembic |
| Retrieval | PostgreSQL 17 + pgvector, hybrid search (vector + full-text) |
| Models | Gemini via `langchain-google-genai` |
| Messaging | RabbitMQ 4.4 (aio-pika), APScheduler |
| Frontend | React, TypeScript, Vite, Cloudscape |
| Observability | LangSmith (optional), JSON logs, health endpoints |

## Repository layout

Source code lives in `apps/` and `infra/`, documentation in `docs/` ([Repository layout and tools](docs/development.md#repository-layout-and-tools)).

| Path | Kind | Content |
|---|---|---|
| [`apps/backend/`](apps/backend/) | Source code | Python package `base_langchain_rag` (api, worker, scheduler, migrations) and its tests |
| [`apps/frontend/`](apps/frontend/) | Source code | React + TypeScript SPA, its unit, screenshot and end-to-end tests |
| [`infra/`](infra/) | Source code | Caddy and RabbitMQ configuration mounted by the compose stack |
| [`docs/`](docs/) | Documentation | Architecture, development, glossary, failure modes, UI states, deployment, evaluations (see [Documentation](#documentation)) |
| Root | Configuration | Compose files, `.env.example`, repository tooling (pre-commit), CI (`.github/`) |

## Quick start

Requirements: Docker Engine 25 or later with the Compose plugin, and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
cp .env.example .env              # set POSTGRES_PASSWORD, RABBITMQ_PASSWORD and GOOGLE_API_KEY
docker compose up -d --wait       # build, start, and wait until every service is healthy
docker compose ps --all           # every service healthy; migrate exited (0)
docker compose logs -f api worker scheduler
docker compose down               # stop and remove the containers; data volumes are kept
docker compose down --volumes     # also delete the database and broker data
```

The app is served on http://localhost (Caddy). `migrate` applies the database migrations and exits before the api and worker start.

`compose.override.yaml` is read automatically and adds development conveniences, all bound to `127.0.0.1`: the api on port 8000 (`/api/docs`), Postgres on 5432 and RabbitMQ on 5672 with its management UI on http://localhost:15672. On a server, leave it out with `docker compose -f compose.yaml up -d --wait`.

### Using the app

1. **Documents** (`/documents`): upload Markdown files. Each one is indexed in the background and moves from *Pending* through *Processing* to *Indexed* (or *Failed*, with the reason and a Retry action). A file with `<script>` elements asks before removing them; a file with the same content as a Document is refused, one with the same name can replace it or be kept beside it.
2. **Chat** (`/chat`): ask a Question. The Answer streams in, cites its sources with numbered markers whose popovers show the cited passage and open it in its Document, and states its Answer Status. Follow-up Questions use the earlier turns of the Conversation.
3. Deleting a Document removes it from later Answers; earlier Answers that cite it say so and can be asked again.
4. **Delete** on a Conversation removes its Questions and Answers for good, stopping an Answer still being written; old links to it say it was deleted.

Each page has a help panel, in the drawer on the right, that explains its statuses and actions.

### Configuration

Every setting is an environment variable read from `.env`; [`.env.example`](.env.example) lists them with their defaults. Required: `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD`, `GOOGLE_API_KEY` (not needed with `FAKE_AI_MODELS=true`, which end-to-end tests use). The most useful optional ones:

| Variable | Default | Purpose |
|---|---|---|
| `SITE_ADDRESS` | `:80` | A domain name makes Caddy serve HTTPS with an automatic certificate. |
| `CHAT_MODEL` | `google_genai:gemini-3.5-flash-lite` | The chat model, in LangChain's `<provider>:<model>` notation. |
| `RETRIEVAL_MIN_SIMILARITY`, `RETRIEVAL_TOP_K` | `0.6`, `6` | The retrieval cutoff and the most Chunks given to the model. |
| `RATE_LIMIT_API`, `RATE_LIMIT_UPLOADS` | `600/minute`, `30/minute` | Per-address rate limits. |
| `LANGSMITH_TRACING`, `LANGSMITH_API_KEY` | `false` | Tracing of every Question to LangSmith. |

Deploying, every variable, TLS, data use, backups, upgrades and security: [`docs/deployment.md`](docs/deployment.md).

## Development

Requirements: [uv](https://docs.astral.sh/uv/) (it installs Python 3.13), Node.js 24 or later with npm, git, and Docker (the backend tests start PostgreSQL and RabbitMQ with [testcontainers](https://testcontainers-python.readthedocs.io)).

### Setup

```bash
uv sync                          # repository tooling (pre-commit)
uv run pre-commit install        # install the pre-commit and pre-push hooks
uv sync --directory apps/backend # backend environment
npm --prefix apps/frontend ci    # frontend dependencies
```

### Backend

```bash
cd apps/backend
uv run pytest                          # tests, 100% line and branch coverage required
uv run ruff check                      # lint
uv run ruff format                     # format
uv run pyright                         # type check (strict)
```

Migrations live in `src/base_langchain_rag/db/migrations/`; the models in `src/base_langchain_rag/db/models.py` are their reference, and a test fails when the two differ. With the compose stack running (Postgres published on `localhost:5432` by the override):

```bash
uv run --env-file ../../.env alembic upgrade head                               # apply
uv run --env-file ../../.env alembic revision --autogenerate -m "add a table"   # create one, then review it
uv run --env-file ../../.env alembic check                                      # models and migrations agree
```

### Evaluations

Answer quality is evaluated in LangSmith on the app's traced Questions, with the deployment's own documents: turn tracing on with `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY`, then use online evaluators, annotation queues and datasets ([`docs/evals.md`](docs/evals.md)).

### Frontend

```bash
npm --prefix apps/frontend run dev           # development server; proxies /api to the api on port 8000
npm --prefix apps/frontend run test          # tests, 100% coverage required
npm --prefix apps/frontend run lint          # ESLint
npm --prefix apps/frontend run typecheck     # TypeScript (strict)
npm --prefix apps/frontend run build         # production build
npm --prefix apps/frontend run generate:api  # regenerate the API client's types after changing api routes
npm --prefix apps/frontend run visual        # screenshot tests, in the Playwright image (needs Docker)
npm --prefix apps/frontend run visual:update # accept new screenshots; review the changed images before committing
```

Screenshot tests compare every state and flow of the UI listed in [`docs/ui-states.md`](docs/ui-states.md) with the baselines in `apps/frontend/visual/__screenshots__/`, on a desktop and a mobile viewport ([Screenshot tests](docs/development.md#screenshot-tests)). They run the production build against the unit tests' fake api, always in the official Playwright image, so the screenshots are the same on every machine. A failed comparison leaves the expected, actual and diff images in `apps/frontend/test-results/`.

Unit, screenshot and end-to-end tests fail on any console error or warning, uncaught exception or request without a response that the test does not declare.

End-to-end tests drive Chromium against the compose stack on http://localhost (set `E2E_BASE_URL` for another address). They upload, replace and delete Documents whose names start with `e2e-`, and delete them afterwards. The chat tests need the stack started with deterministic fake models (`FAKE_AI_MODELS=true`, [Fake models](docs/architecture.md#fake-models)), as CI does:

```bash
npm --prefix apps/frontend exec playwright install chromium   # once
FAKE_AI_MODELS=true docker compose up -d --build --wait
npm --prefix apps/frontend run e2e
```

### Quality gate

```bash
uv run pre-commit run --all-files --hook-stage pre-push
```

The pre-commit hook runs ruff, file checks and gitleaks on staged changes. The pre-push hook runs the full deterministic suite — both linters and type checkers, both test suites with coverage, the screenshot tests, and gitleaks over the whole history — and blocks the push when anything fails. CI runs the same checks on every pull request to `main` and on every push to `main`.

The pre-push hook also regenerates the API client's types and fails when they change; commit the regenerated `apps/frontend/openapi.json` and `apps/frontend/src/api/schema.ts`. CI additionally runs the end-to-end tests on the compose stack. Answer quality is not part of the gate or CI: it is evaluated in LangSmith (see Evaluations above).

## Documentation

| Document | Content |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | What the system does and why: services, models, uploads, flows, UI structure |
| [`docs/development.md`](docs/development.md) | How it is developed and why: layout, tests, quality gate, Git workflow, how decisions are documented |
| [`docs/glossary.md`](docs/glossary.md) | Domain language |
| [`docs/failure-modes.md`](docs/failure-modes.md) | Failure-mode catalogue and tests |
| [`docs/ui-states.md`](docs/ui-states.md) | UI states and flows, and their screenshot tests |
| [`docs/deployment.md`](docs/deployment.md) | Deploying and operating the stack |
| [`docs/evals.md`](docs/evals.md) | Evaluating answer quality with LangSmith |
| [`AGENTS.md`](AGENTS.md) | Instructions for coding agents |

## Contributing

Every change goes through a pull request ([Git workflow](docs/development.md#git-workflow)): work on a short-lived branch named `<author>/<slug>`, rebase on `origin/main`, run the quality gate, push the branch and open a pull request with a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) title. CI must pass on a branch that is up to date with `main`; the maintainer reviews and squash-merges. Read the sections of `docs/architecture.md` and `docs/development.md` that cover an area before changing it.
