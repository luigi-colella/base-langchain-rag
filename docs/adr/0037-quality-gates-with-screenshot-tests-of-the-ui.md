---
status: accepted
date: 2026-12-12
decision-makers: project maintainer
---

# Quality gates with screenshot tests of the UI

## Context and Problem Statement

[ADR-0025](0025-quality-gates-with-pre-push-as-the-blocking-gate.md) makes "fully tested" checkable with coverage thresholds and the failure-mode catalogue. For the UI that is not enough. The unit tests render the app in jsdom, which has no layout, and assert only what each test names: a removed button, changed copy, a broken layout on a narrow screen or a shifted dialog passes them all. The end-to-end tests check the main flows, but only the elements they target, and only in CI. Errors that the browser logs while the UI still works (a React warning, an uncaught exception) fail nothing. [ADR-0018](0018-cloudscape-design-system.md) left a UI state catalogue and visual regression tests to be decided during implementation. How are unexpected changes to the UI, in its states and in flows of several steps, caught before a change leaves the machine?

## Decision Drivers

* A visible change to any state of the UI, or to any step of a flow, fails a test, whether or not a test names the changed element.
* Deterministic: the same commit gives the same result on every run and on every operating system.
* A light suite, proportionate to an internal tool with a limited number of users: each check must pay for its run time and upkeep.
* No external service and no cost.
* The gate stays where ADR-0025 put it: the pre-push hook blocks, CI reports.

## Considered Options

* Playwright screenshot tests of the production build, the api answered by the unit tests' fakes, in a pinned Playwright container
* Vitest DOM snapshots of the rendered app
* Screenshot tests against the compose stack
* A hosted visual review service (Chromatic, Percy, Argos)

## Decision Outcome

Chosen option: "Playwright screenshot tests in a pinned container", because pixels catch every visible change, the fakes make them deterministic, and the container gives the same pixels everywhere without a service.

Everything ADR-0025 decided stays in force; this ADR restates it with the additions.

**Tests**

* Backend: pytest + coverage with `--cov-branch --cov-fail-under=100`. Frontend: Vitest with 100% thresholds for lines, branches, functions and statements.
* [`docs/failure-modes.md`](../failure-modes.md) lists every failure mode with the test that covers it, under `backend/tests/failure_modes/` (frontend equivalents under `frontend/tests/`).
* Unit tests use `GenericFakeChatModel`, `DeterministicFakeEmbedding` and an in-memory message publisher.
* Integration tests use testcontainers (Postgres with pgvector, RabbitMQ).
* End-to-end tests run Playwright against the docker compose stack built from the release images.
* **Screenshot tests** (new): Playwright projects for a desktop and a mobile viewport take a full-page screenshot of every UI state and of every step of every flow, and compare it with a baseline committed in the repository. They load the production build served by `vite preview`; every api request is answered by the fakes of the unit tests (`FakeApi`, `FakeThreads`) through request routing, and a request nobody answers fails the test. The clock, time zone and locale are fixed and animations are off. They always run in the official Playwright image pinned to the version of `@playwright/test`, so that fonts and rendering are the same on every machine. Baselines change only through `npm run visual:update`, and the changed images are reviewed in the commit.
* **UI catalogue** (new): [`docs/ui-states.md`](../ui-states.md) lists every UI state (`UI-NN`) and every flow (`UT-NN`). Each ID names the screenshot test that covers it; a check fails when an ID has no test.
* **Browser error guard** (new): a Vitest test fails when it logs a console error or warning; a Playwright test fails on a console error or warning, an uncaught exception or a request without a response. A test that provokes one on purpose declares it. HTTP error statuses are not errors of the UI: the app shows them, and tests assert what it shows.
* Answer quality is measured separately ([ADR-0035](0035-evaluations-in-langsmith-on-traced-runs.md)).

**Gates**

* pre-commit hooks — on commit: ruff (lint + format), gitleaks; on push: the full deterministic suite (pyright strict, pytest with coverage, frontend lint, typecheck and tests, the screenshot tests and the UI catalogue check, gitleaks). The screenshot tests need Docker, which the backend's testcontainers already require.
* The pre-push hook is the blocking gate: a push leaves the machine only when the full suite is green. Hooks are never skipped.
* CI runs the same checks, plus the jobs that need a clean environment (image builds, end-to-end tests), on every push to `main`. CI reports; it does not block. A red run on `main` is fixed by the next push, before any other change ([ADR-0027](0027-direct-pushes-to-main-without-a-ruleset.md)).
* GitHub secret scanning push protection is enabled: it is the server-side gate for secrets.
* `.env` files are ignored; `.env.example` documents every variable without values.

### Consequences

* Good, because any visible change to a catalogued state or flow step fails a test, including the ones no assertion names, and its diff image shows what changed.
* Good, because errors the browser logs can no longer pass unnoticed.
* Good, because the screenshot tests reuse the unit tests' fakes: no second set of fakes, no backend.
* Bad, because every intended visual change, including a Cloudscape upgrade, means regenerating and reviewing baselines.
* Bad, because the repository grows with each set of baselines (PNG files), and the pre-push hook takes longer.
* Bad, because the screenshot tests do not cover the real api: the end-to-end tests still do that, without screenshots.
* Neutral: structural snapshots (ARIA snapshots), automated accessibility checks and mutation testing were weighed as further checks and left out for now, to keep the suite light for an internal tool; they can be added by a later ADR.

### Confirmation

`frontend/playwright.config.ts` (the screenshot projects), `.pre-commit-config.yaml` (the pre-push hooks), the CI workflow, `docs/ui-states.md` and its check, and the guards in `frontend/tests/consoleGuard.ts` and `frontend/playwright/guard.ts`.

## Pros and Cons of the Options

### Vitest DOM snapshots

* Good, because they are fast and need no browser.
* Bad, because jsdom has no layout: styling and responsive changes are invisible.
* Bad, because Cloudscape's generated class names change with every release, so snapshots churn without a real change.

### Screenshot tests against the compose stack

* Good, because the real api is exercised.
* Bad, because the data varies between runs (ids, dates, unique names), so screenshots need masking, and states such as errors or a streaming answer are hard to hold.
* Bad, because it needs the built stack, too slow for the pre-push hook.

### Hosted visual review service

* Good, because it offers a review interface and stable rendering.
* Bad, because it is an external dependency with usage limits and paid plans, and it needs a token in CI.

## More Information

* Supersedes [ADR-0025](0025-quality-gates-with-pre-push-as-the-blocking-gate.md).
* Playwright visual comparisons: https://playwright.dev/docs/test-snapshots
* Playwright Docker images: https://playwright.dev/docs/docker
