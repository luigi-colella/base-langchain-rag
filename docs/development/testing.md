# Tests

* **Coverage.** 100% of lines and branches, backend and frontend: pytest with `--cov-branch --cov-fail-under=100`; Vitest with 100% thresholds for lines, branches, functions and statements.
* **Failure modes.** [Failure-mode catalogue](../functional/failure-modes.md) lists every failure mode with the test that covers it, under `failure_modes/` in `apps/backend/tests/unit/` or `apps/backend/tests/integration/` (frontend equivalents under `apps/frontend/tests/unit/`). A new failure mode gets a row and a test in the same change.
* **Unit tests** are deterministic: `GenericFakeChatModel`, `DeterministicFakeEmbedding` and an in-memory message publisher in the backend; in the frontend, in-memory fakes of the api's routes (`FakeApi` in `apps/frontend/tests/support/fakeApi.ts`, and `FakeThreads` in `apps/frontend/tests/support/fakeThreads.ts` for the thread routes) at the `fetch` boundary, so the whole application code runs. No test calls a real model.
* **Integration tests** use testcontainers (PostgreSQL with pgvector, RabbitMQ).
* **End-to-end tests** run Playwright in Chromium against the docker compose stack built from the release images, with [fake models](../non-functional/rag-pipeline.md#fake-models), locally and in CI. They target http://localhost (set `E2E_BASE_URL` for another address), and upload, replace and delete Documents whose names start with `e2e-`, deleting them afterwards.

Why: "fully tested" must be checkable, not a matter of judgement, and a test that depends on a model, a network or a clock fails for reasons that are not in the change.

## Test layout

A test of one application lives in that application, in the folder of its type; a test of two or more applications together lives in `test-e2e/tests/`.

| Folder | Tests | Needs |
|---|---|---|
| `apps/backend/tests/unit/` | pytest | Nothing else |
| `apps/backend/tests/integration/` | pytest, with a real PostgreSQL or RabbitMQ | Docker |
| `apps/frontend/tests/unit/` | Vitest in jsdom | Nothing else |
| `apps/frontend/tests/visual/` | [Screenshot tests](#screenshot-tests) | Docker |
| `test-e2e/tests/` | Playwright | The compose stack, already running |

* An application is a folder of `apps/`. PostgreSQL and RabbitMQ are dependencies of the backend, not applications, so the tests that use them are the backend's integration tests.
* A backend test file goes in `integration/` as soon as one of its tests needs a container; it is not split.
* Code shared by the folders of one application sits beside them: the modules of `apps/backend/tests/` and `apps/frontend/tests/support/`. The end-to-end tests' own is in `test-e2e/support/`.
* Coverage is measured on the backend's unit and integration tests together.
* `test-e2e/` has its own `package.json`, lockfile, lint and type check, and imports nothing from the applications: it uses them only through the running stack.

Why: the folder of a test says what it takes to run it, and the backend's unit tests run without Docker. The end-to-end tests belong to no single application, and exercise the images that are released, not their source code.

## Screenshot tests

* Playwright projects for a desktop and a mobile viewport take a full-page screenshot of every state of the UI and every step of every flow, and compare it with a baseline committed in `apps/frontend/tests/visual/__screenshots__/`. A failed comparison leaves the expected, actual and diff images in `apps/frontend/test-results/`.
* They load the production build served by `vite preview`. Every api request is answered by the unit tests' fakes through request routing, and a request nobody answers fails the test. The clock, time zone and locale are fixed and animations are off.
* They always run in the official Playwright image pinned to the version of `@playwright/test`, so fonts and rendering are the same on every machine.
* Baselines change only through `npm --prefix apps/frontend run visual:update`, and every changed image is looked at before it is committed.
* [UI catalogue](../functional/ui-states.md) lists every UI state (`UI-NN`) and flow (`UT-NN`) with the screenshot test that covers it.

Why: unit tests render in jsdom, which has no layout, and assert only what they name; pixels catch any visible change, including ones no assertion names. The fakes make the screenshots deterministic and the pinned image makes them identical everywhere, without a hosted service.

## Browser error guard

A Vitest test fails when it logs a console error or warning; a Playwright test fails on a console error or warning, an uncaught exception or a request without a response (`apps/frontend/tests/unit/consoleGuard.ts`, `apps/frontend/tests/visual/guard.ts`, `test-e2e/support/guard.ts`). The two Playwright copies are identical, and a test keeps them so: Playwright cannot be loaded from two npm packages in one run. A test that provokes one on purpose declares it. HTTP error statuses are not errors of the UI: the app shows them, and tests assert what it shows.

Why: an error the browser logs while the UI still works is a regression nobody sees.
