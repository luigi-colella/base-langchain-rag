# Repository

## Language

Every committed file is in English: code, UI text, documentation, `AGENTS.md`, commit messages and pull requests.

Why: the repository is public and read by an international audience and by coding agents; one language keeps identifiers, UI labels and the [Glossary](../functional/glossary.md) consistent.

## Repository layout and tools

One monorepo:

```
apps/
  backend/    Python package base_langchain_rag (api, worker, scheduler, rag, ingestion, messaging, streaming, db) and its tests
  frontend/   React + TypeScript SPA and its unit, screenshot and end-to-end tests
infra/        Caddy and RabbitMQ configuration mounted by the compose stack
docs/         Documentation
```

The root holds only repository-wide configuration: the compose files, the repository tooling (`pyproject.toml`, `.pre-commit-config.yaml`) and `.github/`.

* Backend: Python 3.13 with uv (dependencies and environments), ruff (lint and format), pyright in strict mode.
* Frontend: Vite, React and TypeScript in strict mode.
* The frontend's API types are generated from the api's OpenAPI document and never edited by hand ([API client](../non-functional/frontend.md#api-client)).

Why: one pull request can change the api and its client together, so they cannot drift apart unnoticed. The applications sit under `apps/`, so the folder names tell source code from infrastructure and documentation, and each application keeps its own toolchain, lockfile and Docker build context.

## Configuration

* **Each service owns its variables.** It declares every global variable it uses in one module of its own, with type, default, limits and purpose, and checks it there; the infrastructure (compose, CI) only passes values. The modules: [api](../../apps/backend/src/base_langchain_rag/api/settings.py), [worker](../../apps/backend/src/base_langchain_rag/worker/settings.py), [scheduler](../../apps/backend/src/base_langchain_rag/scheduler/settings.py), [migrate](../../apps/backend/src/base_langchain_rag/db/settings.py); Caddy's are in `infra/caddy/`, the broker's in `infra/rabbitmq/entrypoint.sh`. The frontend reads none at run time.
* **A shared variable is declared by each service that reads it.** `apps/backend/tests/test_compose.py` fails when two declarations differ. What the modules share, `base_langchain_rag.configuration`, holds how variables are read and declares none.
* **Variables are described there only.** The documentation names a variable where a rule needs it and links to the module for the rest. No example `.env` is committed.
* **Not every value is an operator's choice.** A value is a constant of the service's module, which the environment cannot change, unless deployments need to differ. Variables that only `compose.yaml` sets, such as host names, are marked by a comment. A secret is always an operator's variable, required where it is used and never written in a module.
* **Defaults stay out of compose**, except for what only compose reads (published ports, image tag) and for third-party images whose defaults differ from the backend's. The two passwords are also checked by compose, so that it stops before starting any container.
* **Environment type.** `APP_ENV` is `development` or `production`, and `production` when unset. `compose.yaml` alone is the development configuration; `compose.production.yaml` makes it production.
* **A service refuses to start** on a missing or invalid value or a broken rule between variables, with a message that names the variables concerned and never a secret. The rules are checked once every value is valid by itself, so they may show up only after the first corrections. A new rule goes in the validator of the service that reads its variables; a limit on one variable is preferred where it is enough. Both come with a row in the [Failure-mode catalogue](../functional/failure-modes.md).
* The same test file fails when a service's `environment` in `compose.yaml` is not exactly what its settings class reads, or when a default repeated in compose or in the broker's entrypoint differs from it.

Why: a service's module answers alone what it needs and what it may be given, so a service can be read, changed or moved without the others. The price is that shared variables are declared more than once, and the test keeps those copies equal. Checks at start mean that a wrong value stops a service at once instead of surfacing later as a failure that names no variable. An unset `APP_ENV` gets the strict rules, so forgetting it is safe. Compose without options is what a developer runs many times a day, while a server is configured once, in `.env`.
