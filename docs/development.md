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
* A rule is written once. Other documents and code comments refer to its section by path and anchor, for example `docs/architecture.md#streaming`, instead of restating it. Where a framework module does the job, the rule names the module instead of describing its mechanism ([Framework modules](architecture.md#framework-modules)). A test (`apps/app/test/docLinks.test.ts`) fails when a reference names a document or a heading that does not exist, so renaming a heading means updating its references in the same change.
* History is in Git: `git log -p -- docs/` shows how a rule changed, and the subject of each squash commit on `main` ends with the number of its pull request, whose description holds the alternatives weighed. Decisions taken before these documents became the record were written as Architecture Decision Records; they are in the history under `docs/adr/` (for example `git show ad02287:docs/adr/README.md`).

**Why:** superseded records and decisions restated by their successors made the rules in force slow to find for reviewers and costly in context for coding agents. One current description, updated with the code, is shorter to read and simpler to change.

## Language

Every committed file is in English: code, UI text, documentation, `AGENTS.md`, commit messages and pull requests.

**Why:** the repository is public and read by an international audience and by coding agents; one language keeps identifiers, UI labels and the [glossary](glossary.md) consistent.

## Repository layout and tools

```
apps/app/
  src/server/   NestJS modules: config, documents, ingestion, rag, conversations, chat, health
  src/client/   React + Cloudscape SPA; api/ holds the generated OpenAPI document and types
  test/         Vitest: server/, client/, failure_modes/, integration/ (testcontainers)
  visual/ e2e/  Playwright: screenshot tests, end-to-end tests
infra/caddy/    Caddyfile of the caddy service
docs/           Documentation
```

The root holds only repository-wide configuration: the compose files, `.env.example`, the repository tooling (`pyproject.toml` and `uv.lock` for pre-commit, `.pre-commit-config.yaml`), `.claude/settings.json` ([NestJS agent skills](#nestjs-agent-skills)) and `.github/`.

* One Node.js project (Node 22, npm, one lockfile) for server and client: NestJS with TypeScript in strict mode, ESM; Vite for the client; ESLint; LangChain.js and LangGraph for the RAG.
* The client's API types are generated from the server's OpenAPI document and never edited by hand ([API client](architecture.md#api-client)).

**Why:** one pull request changes a route and its client together, with one toolchain, one dependency tree and one test runner, so they cannot drift apart unnoticed.

## NestJS agent skills

`.claude/settings.json` enables the official NestJS agent skills, the `nestjs` plugin from the [`nestjs/agent-skills`](https://github.com/nestjs/agent-skills) marketplace (MIT): Claude Code offers to install it when the folder is trusted, or `claude plugin install nestjs@nestjs`. Other agents install them with `npx @nestjs/skills add`. The rules in these documents win where the skills differ; their NestJS Observe advice does not apply ([Observability](architecture.md#observability)).

**Why:** the skills are maintained by the NestJS team for the current major version, so agents use current APIs instead of what their training data remembers; referenced rather than copied, they stay current with no vendored files to review.

## Tests

* **Coverage.** 100% of lines, branches, functions and statements, server and client, with Vitest's v8 provider (`apps/app/vitest.config.ts`). Only bootstrap glue (`main.ts`, the OpenAPI script, the client's `main.tsx`) and generated types are excluded.
* **Failure modes.** [`failure-modes.md`](failure-modes.md) lists every failure mode with the test that covers it, under `apps/app/test/failure_modes/` (client equivalents under `apps/app/test/client/failure_modes/`). A new failure mode gets a row and a test in the same change.
* **Unit tests** are deterministic: LangChain's fake models (`FakeListChatModel`, `SyntheticEmbeddings`), scripted chat models and in-memory fakes of the database and the RAG graph on the server; in the client, in-memory fakes of the API (`FakeApi`, `FakeChat`) at the `fetch` and `EventSource` boundary, so the whole application code runs. No test calls a real model.
* **Integration tests** (`npm run test:integration`) run the SQL, the Library and the ingestion against PostgreSQL with pgvector and Redis in testcontainers, or against running ones named by `TEST_POSTGRES_*` and `TEST_REDIS_*` (`apps/app/test/integration/services.ts`).
* **End-to-end tests** run Playwright in Chromium against the docker compose stack built from the release image, with [fake models](architecture.md#fake-models), locally and in CI.

**Why:** "fully tested" must be checkable, not a matter of judgement, and a test that depends on a model, a network or a clock fails for reasons that are not in the change.

### Screenshot tests

* Playwright projects for a desktop and a mobile viewport take a full-page screenshot of every state of the UI and every step of every flow, and compare it with a baseline committed in `apps/app/visual/__screenshots__/`.
* Each test starts a small server (`apps/app/visual/server.ts`) that serves the client's production build and answers the API, streams included, with the unit tests' fakes; a request nobody answers fails the test. The clock, time zone and locale are fixed and animations are off.
* They always run in the official Playwright image pinned to the version of `@playwright/test` (`npm --prefix apps/app run visual`), so fonts and rendering are the same on every machine.
* Baselines change only through `npm --prefix apps/app run visual:update`, and every changed image is looked at before it is committed.
* [`ui-states.md`](ui-states.md) lists every UI state (`UI-NN`) and flow (`UT-NN`); each ID names the screenshot test that covers it, and a test fails when an ID has no screenshot test or a screenshot test has no ID.

**Why:** unit tests render in jsdom, which has no layout, and assert only what they name; pixels catch any visible change, including ones no assertion names. The fakes make the screenshots deterministic and the pinned image makes them identical everywhere, without a hosted service.

### Browser error guard

A Vitest test fails when it logs a console error or warning; a Playwright test fails on a console error or warning, an uncaught exception or a request without a response (`apps/app/test/client/consoleGuard.ts`, `apps/app/playwright/guard.ts`). A test that provokes one on purpose declares it. HTTP error statuses are not errors of the UI: the app shows them, and tests assert what it shows.

**Why:** an error the browser logs while the UI still works is a regression nobody sees.

## Quality gate

* **pre-commit**, on every commit: file checks, ESLint, gitleaks on the staged changes.
* **pre-push**, the blocking gate: the full deterministic suite — ESLint, the type checks, Vitest with coverage (failure-mode tests and the documentation and UI catalogue checks included), the integration tests, the screenshot tests, the API client check, gitleaks over the whole history. Run it with `uv run pre-commit run --all-files --hook-stage pre-push`. Hooks are never skipped (`--no-verify` is never used).
* **CI** (`.github/workflows/ci.yml`) runs the same checks in a clean environment, plus the production build, the image and compose stack and the end-to-end tests, on every pull request to `main` and every push to `main`. Its jobs are the required status checks of the ruleset on `main`: a change that renames, adds or removes a job says so in its pull request, so the ruleset is updated when it is merged.
* GitHub secret scanning push protection is the server-side gate for secrets. `.env` files are ignored; `.env.example` documents every variable without values.
* Answer quality is not part of the gate: it is evaluated in LangSmith ([Evaluations](architecture.md#evaluations)).

**Why:** a push leaves the machine only when everything that can be checked deterministically is green, and CI repeats the checks where nothing local can hide a failure. pre-commit is language-independent and runs gitleaks, so it stays the framework, run through uv.

## Git workflow

* Every change reaches `main` through a pull request. It is made on a short-lived branch from `origin/main` named `<author>/<slug>`, where the author is the person or tool that makes it (for example `claude/delete-conversations` or `renovate/...`); a session given a branch name uses it.
* Before every push the branch is rebased on `origin/main` and passes the pre-push gate. Only a pull request's own branch is ever force-pushed (`--force-with-lease`), to bring it up to date with `main`.
* An Issue follows `.github/ISSUE_TEMPLATE/task.md`, so that it carries what the implementer needs without asking: the rules in force, the decisions taken and how each criterion is proven.
* The pull request title is a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) subject; the description follows `.github/pull_request_template.md` and links its Issue with `Closes #N`.
* The ruleset on `main` requires a pull request, the CI jobs as status checks in strict mode (they pass on a branch up to date with `main`) and linear history, and blocks force pushes and deletion.
* The maintainer reviews every pull request and merges it with squash, so each change is one commit on `main` whose subject is the pull request title. Merge commits, rebase merges and auto-merge are disabled; merged branches are deleted.

**Why:** several sessions, human and coding agents, work at the same time; each pushes only its own branch, every change is tested on top of the latest `main` before it lands, and the maintainer sees every change. The server, not discipline alone, keeps `main` linear and protected.

## Public repository

The repository is public.

* Only project content is committed: secrets stay in `.env` (ignored) and in GitHub Actions secrets, and committed files hold no personal or environment-specific details about the people working on it.
* Workflows triggered from forks do not receive secrets, and `pull_request_target` is not used.
* Creating or configuring the GitHub repository, its secrets or rulesets, merging pull requests, and publishing anything outside the repository need the maintainer's explicit confirmation.

**Why:** anything committed is published for good, history included.
