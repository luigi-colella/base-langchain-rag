# Quality gate

* **pre-commit**, on every commit: ruff (lint and format), file checks, gitleaks on the staged changes.
* **pre-push**, the blocking gate: the full deterministic suite — both linters and type checkers, both test suites with coverage, the screenshot tests and the UI catalogue check, the API client check, gitleaks over the whole history. Run it with `uv run pre-commit run --all-files --hook-stage pre-push` before every push and fix everything it reports. Hooks are never skipped (`--no-verify` is never used).
* **CI** (`.github/workflows/ci.yml`) runs the same checks in a clean environment, plus the image builds and the end-to-end tests, on every pull request to `main` and every push to `main`. Its job names are the required status checks of the ruleset on `main`: a change that renames, adds or removes a job says so in its pull request, so the maintainer updates the ruleset when merging it; a required check that no job reports leaves every pull request blocked.
* GitHub secret scanning push protection is the server-side gate for secrets ([Public repository](git-workflow.md#public-repository)).
* Answer quality is not part of the gate ([Evaluations](../non-functional/observability.md#evaluations)).

Why: a push leaves the machine only when everything that can be checked deterministically is green, and CI repeats the checks where nothing local can hide a failure.
