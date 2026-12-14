---
status: accepted
date: 2026-12-14
decision-makers: project maintainer
---

# Monorepo layout with the applications under apps/

## Context and Problem Statement

[ADR-0022](0022-tooling-and-monorepo.md) puts `backend/`, `frontend/`, `infra/` and `docs/` side by side at the repository root, next to about ten configuration files. A developer who opens the repository sees four folders on the same level and cannot tell at a glance which hold source code and which hold documentation. Its layout also lists an `evals/` folder that no longer exists: evaluations moved to LangSmith ([ADR-0035](0035-evaluations-in-langsmith-on-traced-runs.md)). How is the repository laid out so that source code and documentation are told apart from the structure itself?

## Decision Drivers

* A newcomer tells source code from documentation by the folder structure, without reading a guide first.
* No nested `src/` inside another `src/`: the backend package already lives in `src/`.
* Each application keeps its own toolchain, lockfile and Docker build context.
* Low migration cost: paths change, the tools and the CI jobs do not.

## Considered Options

* Applications under `apps/`, `infra/` and `docs/` at the root
* Everything that is not documentation under one `src/` folder (`src/backend/`, `src/frontend/`, `src/infra/`)
* Keep the layout of ADR-0022 and explain it in the README and in a README per folder

## Decision Outcome

Chosen option: "Applications under `apps/`, `infra/` and `docs/` at the root", because it groups the two applications under one name that says what they are, keeps the infrastructure configuration apart from them, and avoids a `src/` inside a `src/`.

Layout:

```
apps/
  backend/    Python package base_langchain_rag (api, worker, scheduler, rag, ingestion, messaging, streaming, db) and its tests
  frontend/   React + TypeScript SPA and its tests
infra/        Caddy and RabbitMQ configuration
docs/         ADRs, glossary, architecture, failure modes, UI states, deployment, evaluations
```

The root holds only repository-wide configuration: the compose files, `.env.example`, the repository tooling (`pyproject.toml`, `.pre-commit-config.yaml`) and `.github/`. The README has a table of this layout.

Earlier ADRs are not edited ([ADR-0001](0001-record-decisions-with-madr.md)), so they keep the paths of ADR-0022: in any of them, read `backend/` as `apps/backend/` and `frontend/` as `apps/frontend/` (for example `npm --prefix frontend` as `npm --prefix apps/frontend`). Paths under `infra/` and `docs/` are unchanged.

Unchanged from ADR-0022:

* One monorepo, so that a single pull request can change the API and its client together.
* Python 3.13 with uv (dependencies and environments), ruff (lint and format), pyright in strict mode.
* Vite + React + TypeScript in strict mode.
* The TypeScript API client is generated from FastAPI's OpenAPI schema; the generated code is not edited by hand.

### Consequences

* Good, because the root shows three folders whose names say what they hold: applications, infrastructure, documentation.
* Good, because the two applications sit side by side, so relative paths between them (`../backend` from the frontend) stay as they were.
* Bad, because every path to the applications gets one more level: commands become `uv run --directory apps/backend` and `npm --prefix apps/frontend`, and links in the documentation are longer.
* Bad, because `infra/` is still at the root next to `apps/`, so the split between source code and documentation is less sharp than with a single `src/` folder.
* Neutral, because `git log --follow` is needed to see the history of a moved file from before the move.

### Confirmation

The repository root has no `backend/` or `frontend/` folder. The pre-push gate and every CI job run the tools from `apps/backend/` and `apps/frontend/`, and the compose file builds its images from there.

## Pros and Cons of the Options

### Applications under `apps/`, `infra/` and `docs/` at the root

* Good, because no `src/` is nested inside another.
* Good, because the infrastructure configuration is not mixed with the applications.
* Bad, because three folders remain at the root instead of two.

### Everything that is not documentation under one `src/` folder

* Good, because the root shows only `src/` and `docs/`: the sharpest split.
* Bad, because the backend package becomes `src/backend/src/base_langchain_rag/`, two `src/` folders with different meanings.
* Bad, because configuration files that are not code (Caddyfile, RabbitMQ definitions) are filed under `src/`.

### Keep the layout of ADR-0022 and explain it

* Good, because no path changes.
* Bad, because the distinction depends on reading a guide, not on the structure.
