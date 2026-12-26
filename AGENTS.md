# AGENTS.md

Two-Step RAG Reference App: a personal project, a full-stack web app to ask questions about uploaded Markdown documents, answered by a two-step RAG pipeline (LangChain/LangGraph) with validated citations. Python backend (`apps/backend/`), React + Cloudscape frontend (`apps/frontend/`), docker compose stack, end-to-end tests (`test-e2e/`).

Every rule in force lives in `docs/`, once, with its reason. How to read, refer to and change these rules, and when to stop and ask the maintainer: [Documentation of decisions](docs/development/documentation.md#documentation-of-decisions).

The README ([Two-Step RAG Reference App](README.md)) repeats some facts of the code and the docs for visitors. Before opening a pull request, check whether the change makes any of them untrue: [README](docs/development/documentation.md#readme).

## Functional requirements: `docs/functional/`

What users can do and what they see. Read before changing any behaviour a user can notice.

- [Scope](docs/functional/scope.md): purpose, focus, what is left out on purpose, input format, language, the Library. Read before proposing a new capability.
- [Documents](docs/functional/documents.md): uploads (validation, scripts, supported Markdown, duplicates, front matter) and the document lifecycle.
- [Conversations](docs/functional/conversations.md): Conversations, Answer Status, Conversation deletion.
- [Glossary](docs/functional/glossary.md): the domain terms. Read before naming anything in code, UI text or docs.
- [Failure-mode catalogue](docs/functional/failure-modes.md): every handled failure and its test. Update it when adding or changing behaviour that can fail.
- [UI catalogue](docs/functional/ui-states.md): every UI state and flow and its screenshot test. Update it when changing the UI.

## Non-functional requirements: `docs/non-functional/`

- [Services](docs/non-functional/services.md): services, health, messaging and background work. Read before changing a service, a queue or a Job.
- [RAG pipeline](docs/non-functional/rag-pipeline.md): models, the upload and RAG steps, ingestion, retrieval. Read before changing the RAG graph, models, prompts or retrieval settings.
- [API](docs/non-functional/api.md): routes, rate limits, answer streaming. Read before changing an api route.
- [Frontend](docs/non-functional/frontend.md): pages, the document view, the design system, the generated API client, client state. Read before changing frontend code.
- [Deployment](docs/non-functional/deployment.md): configuration, operating, TLS, backups, upgrades. Read before changing configuration or compose files. Every environment variable is declared, defaulted and checked in the settings module of each service that reads it ([Configuration](docs/development/configuration.md)): update it when adding or changing one.
- [Security](docs/non-functional/security.md): security and data sent to Google. Read before changing anything that touches secrets or data leaving the host.
- [Observability](docs/non-functional/observability.md): logs, traces, evaluating answer quality in LangSmith. Read before changing logging or tracing, and before changing models, prompts or retrieval settings.

## Development guidelines: `docs/development/`

- [Documentation of decisions](docs/development/documentation.md): how rules are written, referred to and changed. Read before planning a change and before changing any document.
- [Repository](docs/development/repository.md): language, layout and tools. Read before adding files or tools.
- [Configuration](docs/development/configuration.md): how each service declares, defaults and checks its environment variables, the environment type, the compose tests. Read before adding or changing an environment variable or a compose service.
- [Local setup](docs/development/setup.md): requirements, running the stack, backend, migration and frontend commands. Read when setting up or running anything locally.
- [Tests](docs/development/testing.md): coverage, test kinds, where each test lives, screenshot baselines, the browser error guard. Read before writing or changing a test or any behaviour.
- [Quality gate](docs/development/quality-gate.md): the checks before a push and in CI. Follow it before every push; read it before changing hooks or CI jobs.
- [Git workflow](docs/development/git-workflow.md): Issues, branches, commits, pull requests, CI, the public repository. Read before starting work, before committing, and before opening an Issue or a pull request or acting on GitHub.
