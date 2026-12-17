# Base LangChain RAG

Ask questions in natural language about your Markdown documents. Upload files, chat with them, and get answers that always cite their sources and state whether they are supported by your documents.

> [!IMPORTANT]
> **Not intended for production environments.** This project is a reference implementation of a RAG pipeline, provided as is, without support, SLAs or security guarantees.
>
> If you want to use it commercially, or you need capabilities it does not offer, contact the [repository owner](https://github.com/luigi-colella).

## Current scope

- Markdown files only (`.md`, `.markdown`, UTF-8, up to 5 MB), English content and questions. Plain-text Markdown for now: files with code blocks, tables, HTML or other unsupported elements are rejected at upload ([FM-36 to FM-50](docs/failure-modes.md)).
- One shared document library; a single user; **no authentication** — restrict network access when deploying. Caddy, in the stack, serves HTTPS once `SITE_ADDRESS` names a domain.
- Every answer carries an Answer Status: **Supported**, **Unsupported** or **Not found**.

Planned for later versions: authentication and workspaces, more input formats.

## Architecture

```mermaid
flowchart LR
  user([Browser]) --> app[app<br/>NestJS + LangGraph.js]
  app --> pg[(postgres<br/>pgvector)]
  app --> redis[(redis<br/>ingest queue, Pending Uploads)]
  app --> gemini[[Gemini API]]
  app -.-> langsmith[[LangSmith]]
```

Details: [`docs/architecture.md`](docs/architecture.md).

| Area | Technology |
|---|---|
| Server | Node.js 22, NestJS, TypeORM, BullMQ, LangChain.js, LangGraph.js |
| Retrieval | PostgreSQL 17 + pgvector, hybrid search (vector + full-text) |
| Models | Gemini via `@langchain/google-genai` |
| Client | React, TypeScript, Vite, Cloudscape |
| Observability | LangSmith (optional), JSON logs, health endpoints |

## Repository layout

| Path | Kind | Content |
|---|---|---|
| [`apps/app/`](apps/app/) | Source code | The NestJS server, the React client, their unit, integration, screenshot and end-to-end tests |
| [`docs/`](docs/) | Documentation | See [Documentation](#documentation) |
| Root | Configuration | Compose files, `.env.example`, repository tooling (pre-commit), CI (`.github/`) |

## Quick start

Requirements: Docker Engine 25 or later with the Compose plugin, and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
cp .env.example .env              # set POSTGRES_PASSWORD and GOOGLE_API_KEY
docker compose up -d --wait       # build, start, and wait until every service is healthy
docker compose logs -f app
docker compose down               # stop and remove the containers; data volumes are kept
docker compose down --volumes     # also delete the database and Redis data
```

Caddy serves the app on http://localhost. `compose.override.yaml` is read automatically and publishes, on `127.0.0.1` only, the app on port 8000 without Caddy (API docs at `/api/docs`), Postgres on 5432 and Redis on 6379. On a server, leave it out with `docker compose -f compose.yaml up -d --wait`.

### Using the app

1. **Documents** (`/documents`): upload Markdown files. Each one is indexed in the background and moves from *Pending* through *Processing* to *Indexed* (or *Failed*, with the reason and a Retry action). A file with `<script>` elements asks before removing them; a file with the same content as a Document is refused, one with the same name can replace it or be kept beside it.
2. **Chat** (`/chat`): ask a Question. The Answer streams in, cites its sources with numbered markers whose popovers show the cited passage and open it in its Document, and states its Answer Status. Follow-up Questions use the earlier turns of the Conversation.
3. Deleting a Document removes it from later Answers; earlier Answers that cite it say so and can be asked again.
4. **Delete** on a Conversation removes its Questions and Answers for good, stopping an Answer still being written; old links to it say it was deleted.

Each page has a help panel, in the drawer on the right, that explains its statuses and actions.

### Configuration

Every setting is an environment variable read from `.env`; [`.env.example`](.env.example) lists them with their defaults. Required: `POSTGRES_PASSWORD`, `GOOGLE_API_KEY` (not needed with `FAKE_AI_MODELS=true`, which end-to-end tests use). Deploying, every variable, TLS, data use, backups, upgrades and security: [`docs/deployment.md`](docs/deployment.md).

## Development

Requirements: Node.js 22.18 or later with npm, [uv](https://docs.astral.sh/uv/) (for the pre-commit hooks), git, and Docker (integration tests with [testcontainers](https://node.testcontainers.org), screenshot tests in the Playwright image, the compose stack).

```bash
uv sync && uv run pre-commit install   # repository tooling and the pre-commit and pre-push hooks
npm --prefix apps/app ci               # dependencies
```

With Postgres and Redis running (`docker compose up -d postgres redis`, published by the override) and the variables of `.env` exported (`set -a; . ./.env; set +a`; the app reads only its environment):

```bash
npm --prefix apps/app run dev:server         # the server with hot reload, on port 8000
npm --prefix apps/app run dev:client         # the client's development server; proxies /api to port 8000
```

| Command (`npm --prefix apps/app run …`) | Does |
|---|---|
| `test` | Server and client unit and failure-mode tests, 100% coverage required |
| `test:integration` | Integration tests against PostgreSQL and Redis in testcontainers |
| `lint`, `typecheck` | ESLint, TypeScript (strict) |
| `build` | Production build of the server and the client |
| `generate:api` | Regenerate the OpenAPI document and the client's types after changing routes or DTOs |
| `visual`, `visual:update` | Screenshot tests in the Playwright image; accept new screenshots (review every changed image) |
| `e2e` | End-to-end tests against the compose stack |

Screenshot tests compare every state and flow listed in [`docs/ui-states.md`](docs/ui-states.md) with the baselines in `apps/app/visual/__screenshots__/` ([Screenshot tests](docs/development.md#screenshot-tests)); a failed comparison leaves the expected, actual and diff images in `apps/app/test-results/`.

End-to-end tests drive Chromium against the compose stack on http://localhost (set `E2E_BASE_URL` for another address). They upload and delete Documents whose names start with `e2e-`, and need the stack started with deterministic fake models ([Fake models](docs/architecture.md#fake-models)), as CI does:

```bash
npm --prefix apps/app exec playwright install chromium   # once
FAKE_AI_MODELS=true docker compose up -d --build --wait
npm --prefix apps/app run e2e
```

Answer quality is evaluated in LangSmith on the app's traced Questions, with the deployment's own documents ([`docs/evals.md`](docs/evals.md)).

### Quality gate

```bash
uv run pre-commit run --all-files --hook-stage pre-push
```

It runs everything deterministic and blocks the push when anything fails ([Quality gate](docs/development.md#quality-gate)); CI runs the same checks, plus the image, the compose stack and the end-to-end tests, on every pull request to `main` and every push to `main`.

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
