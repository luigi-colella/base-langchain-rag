# Development

How base-langchain-rag is built, tested and changed, and why. What the system does and why is in [`architecture.md`](architecture.md). Commands to set up and run everything are in the [README](../README.md#development).

## Documentation of decisions

The rules in force live in the documentation, next to what they govern, each with the reason for it:

| Document | Rules about |
|---|---|
| [`architecture.md`](architecture.md) | What the system does: services, data, flows, the UI's structure |
| `development.md` (this document) | How the project is developed: language, layout, tools, tests, quality gate, Git workflow |
| [`deployment.md`](deployment.md) | Running and operating the stack |
| [`evals.md`](evals.md) | Evaluating answer quality |
| [`glossary.md`](glossary.md) | Names in code, UI text and documentation |
| [`failure-modes.md`](failure-modes.md) | Every failure the system handles, and its test |
| [`ui-states.md`](ui-states.md) | Every state and flow of the UI, and its screenshot test |

* These documents describe the current state only. A change that alters a rule updates its section in the same pull request; nothing describes a rule that is no longer in force.
* Each rule says why it holds, with general drivers: portability, maturity, licensing, operability, testability, security. The alternatives weighed for a change, and why they lost, go in its pull request description, not in the documentation.
* A rule is written once. Other documents and code comments refer to its section by path and anchor, for example `docs/architecture.md#streaming`, instead of restating it. A test (`apps/frontend/tests/docLinks.test.ts`) fails when a reference names a document or a heading that does not exist, so renaming a heading means updating its references in the same change.
* History is in Git: `git log -p -- docs/` shows how a rule changed, and the subject of each squash commit on `main` ends with the number of its pull request, whose description holds the alternatives weighed. Decisions taken before these documents became the record were written as Architecture Decision Records; they are in the history under `docs/adr/` (for example `git show ad02287:docs/adr/README.md`).

Why: superseded records and decisions restated by their successors made the rules in force slow to find for reviewers and costly in context for coding agents. One current description, updated with the code, is shorter to read and simpler to change.

## Language

Every committed file is in English: code, UI text, documentation, `AGENTS.md`, commit messages and pull requests.

Why: the repository is public and read by an international audience and by coding agents; one language keeps identifiers, UI labels and the [glossary](glossary.md) consistent.

## Repository layout and tools

One monorepo:

```
apps/
  backend/    Python package base_langchain_rag (api, worker, scheduler, rag, ingestion, messaging, streaming, db) and its tests
  frontend/   React + TypeScript SPA and its tests
infra/        Caddy and RabbitMQ configuration
docs/         Documentation
```

The root holds only repository-wide configuration: the compose files, the repository tooling (`pyproject.toml`, `.pre-commit-config.yaml`) and `.github/`.

* Backend: Python 3.13 with uv (dependencies and environments), ruff (lint and format), pyright in strict mode.
* Frontend: Vite, React and TypeScript in strict mode.
* The frontend's API types are generated from the api's OpenAPI document and never edited by hand ([API client](architecture.md#api-client)).

Why: one pull request can change the api and its client together, so they cannot drift apart unnoticed. The applications sit under `apps/`, so the folder names tell source code from infrastructure and documentation, and each application keeps its own toolchain, lockfile and Docker build context.

## Configuration

* **Each service owns its variables.** It declares every global variable it uses in one module of its own, with type, default, limits and purpose, and checks it there; the infrastructure (compose, CI) only passes values. The modules: [api](../apps/backend/src/base_langchain_rag/api/settings.py), [worker](../apps/backend/src/base_langchain_rag/worker/settings.py), [scheduler](../apps/backend/src/base_langchain_rag/scheduler/settings.py), [migrate](../apps/backend/src/base_langchain_rag/db/settings.py); Caddy's are in `infra/caddy/`, the broker's in `infra/rabbitmq/entrypoint.sh`. The frontend reads none at run time.
* **A shared variable is declared by each service that reads it.** `apps/backend/tests/test_compose.py` fails when two declarations differ. What the modules share, `base_langchain_rag.configuration`, holds how variables are read and declares none.
* **Variables are described there only.** The documentation names a variable where a rule needs it and links to the module for the rest. No example `.env` is committed.
* **Not every value is an operator's choice.** A value is a constant of the service's module, which the environment cannot change, unless deployments need to differ. Variables that only `compose.yaml` sets, such as host names, are marked by a comment. A secret is always an operator's variable, required where it is used and never written in a module.
* **Defaults stay out of compose**, except for what only compose reads (published ports, image tag) and for third-party images whose defaults differ from the backend's. The two passwords are also checked by compose, so that it stops before starting any container.
* **Environment type.** `APP_ENV` is `development` or `production`, and `production` when unset. `compose.yaml` alone is the development configuration; `compose.production.yaml` makes it production.
* **A service refuses to start** on a missing or invalid value or a broken rule between variables, with a message that names the variables concerned and never a secret. The rules are checked once every value is valid by itself, so they may show up only after the first corrections. A new rule goes in the validator of the service that reads its variables; a limit on one variable is preferred where it is enough. Both come with a row in [`failure-modes.md`](failure-modes.md).
* The same test file fails when a service's `environment` in `compose.yaml` is not exactly what its settings class reads, or when a default repeated in compose or in the broker's entrypoint differs from it.

Why: a service's module answers alone what it needs and what it may be given, so a service can be read, changed or moved without the others. The price is that shared variables are declared more than once, and the test keeps those copies equal. Checks at start mean that a wrong value stops a service at once instead of surfacing later as a failure that names no variable. An unset `APP_ENV` gets the strict rules, so forgetting it is safe. Compose without options is what a developer runs many times a day, while a server is configured once, in `.env`.

## Tests

* **Coverage.** 100% of lines and branches, backend and frontend: pytest with `--cov-branch --cov-fail-under=100`; Vitest with 100% thresholds for lines, branches, functions and statements.
* **Failure modes.** [`failure-modes.md`](failure-modes.md) lists every failure mode with the test that covers it, under `apps/backend/tests/failure_modes/` (frontend equivalents under `apps/frontend/tests/`). A new failure mode gets a row and a test in the same change.
* **Unit tests** are deterministic: `GenericFakeChatModel`, `DeterministicFakeEmbedding` and an in-memory message publisher in the backend; in the frontend, in-memory fakes of the api's routes (`FakeApi`, `FakeThreads`) at the `fetch` boundary, so the whole application code runs. No test calls a real model.
* **Integration tests** use testcontainers (PostgreSQL with pgvector, RabbitMQ).
* **End-to-end tests** run Playwright in Chromium against the docker compose stack built from the release images, with [fake models](architecture.md#fake-models), locally and in CI.

Why: "fully tested" must be checkable, not a matter of judgement, and a test that depends on a model, a network or a clock fails for reasons that are not in the change.

### Screenshot tests

* Playwright projects for a desktop and a mobile viewport take a full-page screenshot of every state of the UI and every step of every flow, and compare it with a baseline committed in `apps/frontend/visual/__screenshots__/`.
* They load the production build served by `vite preview`. Every api request is answered by the unit tests' fakes through request routing, and a request nobody answers fails the test. The clock, time zone and locale are fixed and animations are off.
* They always run in the official Playwright image pinned to the version of `@playwright/test`, so fonts and rendering are the same on every machine.
* Baselines change only through `npm --prefix apps/frontend run visual:update`, and every changed image is looked at before it is committed.
* [`ui-states.md`](ui-states.md) lists every UI state (`UI-NN`) and flow (`UT-NN`); each ID names the screenshot test that covers it, and a test fails when an ID has no screenshot test or a screenshot test has no ID.

Why: unit tests render in jsdom, which has no layout, and assert only what they name; pixels catch any visible change, including ones no assertion names. The fakes make the screenshots deterministic and the pinned image makes them identical everywhere, without a hosted service.

### Browser error guard

A Vitest test fails when it logs a console error or warning; a Playwright test fails on a console error or warning, an uncaught exception or a request without a response (`apps/frontend/tests/consoleGuard.ts`, `apps/frontend/playwright/guard.ts`). A test that provokes one on purpose declares it. HTTP error statuses are not errors of the UI: the app shows them, and tests assert what it shows.

Why: an error the browser logs while the UI still works is a regression nobody sees.

## Quality gate

* **pre-commit**, on every commit: ruff (lint and format), file checks, gitleaks on the staged changes.
* **pre-push**, the blocking gate: the full deterministic suite — both linters and type checkers, both test suites with coverage, the screenshot tests and the UI catalogue check, the API client check, gitleaks over the whole history. Run it with `uv run pre-commit run --all-files --hook-stage pre-push`. Hooks are never skipped (`--no-verify` is never used).
* **CI** (`.github/workflows/ci.yml`) runs the same checks in a clean environment, plus the image builds and the end-to-end tests, on every pull request to `main` and every push to `main`. Its jobs are the required status checks of the ruleset on `main`: a change that renames, adds or removes a job says so in its pull request, so the ruleset is updated when it is merged.
* GitHub secret scanning push protection is the server-side gate for secrets. `.env` files are ignored and none is committed.
* Answer quality is not part of the gate: it is evaluated in LangSmith ([Evaluations](architecture.md#evaluations)).

Why: a push leaves the machine only when everything that can be checked deterministically is green, and CI repeats the checks where nothing local can hide a failure.

## Git workflow

* Every change reaches `main` through a pull request. It is made on a short-lived branch from `origin/main` named `<author>/<slug>`, where the author is the person or tool that makes it (for example `claude/delete-conversations` or `renovate/...`); a session given a branch name uses it.
* Before every push the branch is rebased on `origin/main` and passes the pre-push gate. Only a pull request's own branch is ever force-pushed (`--force-with-lease`), to bring it up to date with `main`.
* An Issue follows `.github/ISSUE_TEMPLATE/task.md`, so that it carries what the implementer needs without asking: the rules in force, the decisions taken and how each criterion is proven.
* The pull request title is a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) subject; the description follows `.github/pull_request_template.md` and links its Issue with `Closes #N`.
* The ruleset on `main` requires a pull request, the CI jobs as status checks in strict mode (they pass on a branch up to date with `main`) and linear history, and blocks force pushes and deletion.
* The maintainer reviews every pull request and merges it with squash, so each change is one commit on `main` whose subject is the pull request title. Merge commits, rebase merges and auto-merge are disabled; merged branches are deleted.

Why: several sessions, human and coding agents, work at the same time; each pushes only its own branch, every change is tested on top of the latest `main` before it lands, and the maintainer sees every change. The server, not discipline alone, keeps `main` linear and protected.

## Public repository

The repository is public.

* Only project content is committed: secrets stay in `.env` (ignored) and in GitHub Actions secrets, and committed files hold no personal or environment-specific details about the people working on it.
* Workflows triggered from forks do not receive secrets, and `pull_request_target` is not used.
* Creating or configuring the GitHub repository, its secrets or rulesets, merging pull requests, and publishing anything outside the repository need the maintainer's explicit confirmation.

Why: anything committed is published for good, history included.
