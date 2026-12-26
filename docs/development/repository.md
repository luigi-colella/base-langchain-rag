# Repository

## Language

Every committed file is in English: code, UI text, documentation, `AGENTS.md`, commit messages and pull requests.

Why: the repository is public and read by an international audience and by coding agents; one language keeps identifiers, UI labels and the [Glossary](../functional/glossary.md) consistent.

## Repository layout and tools

One monorepo:

```
apps/
  backend/    Python package base_langchain_rag (api, worker, scheduler, rag, ingestion, messaging, streaming, db) and its tests
  frontend/   React + TypeScript SPA and its unit and screenshot tests
infra/        Caddy and RabbitMQ configuration mounted by the compose stack
docs/         Documentation
test-e2e/     End-to-end tests of the whole stack, an npm package of its own
```

The project's name, in the UI, the api and the documentation, is RAG Reference App. Technical identifiers (the Python package `base_langchain_rag`, the npm packages, the compose project and its images) keep the earlier name `base-langchain-rag`.

Besides these folders, the root holds only repository-wide configuration: the compose files, the repository tooling (`pyproject.toml`, `.pre-commit-config.yaml`) and `.github/`.

* Backend: Python 3.13 with uv (dependencies and environments), ruff (lint and format), pyright in strict mode.
* Frontend: Vite, React and TypeScript in strict mode.
* The frontend's API types are generated from the api's OpenAPI document and never edited by hand ([API client](../non-functional/frontend.md#api-client)).

Why: one pull request can change the api and its client together, so they cannot drift apart unnoticed. The applications sit under `apps/`, so the folder names tell source code from infrastructure and documentation, and each application keeps its own toolchain, lockfile and Docker build context. Renaming the identifiers would touch most files for no visible gain, and a new compose project name would leave the data volumes of existing deployments behind.
