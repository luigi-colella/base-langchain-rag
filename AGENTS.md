# AGENTS.md

base-langchain-rag: a web app to ask questions about uploaded Markdown documents, answered by a two-step RAG pipeline (LangChain/LangGraph) with validated citations. Python backend (`apps/backend/`), React + Cloudscape frontend (`apps/frontend/`), docker compose stack.

## Where to look

- **Starting or resuming work** → the repository's open GitHub Issues: planned work, known limits and technical debt.
- **Changing code an ADR covers** → read the accepted ADRs in [`docs/adr/`](docs/adr/README.md) first. They record what was decided, why, and which alternatives were already rejected.
- **Naming anything** (code, UI text, docs) → [`docs/glossary.md`](docs/glossary.md).
- **Adding behaviour that can fail** → [`docs/failure-modes.md`](docs/failure-modes.md).
- **Changing the UI** → [`docs/ui-states.md`](docs/ui-states.md): add or update the state or flow and its screenshot test, run `npm --prefix apps/frontend run visual:update`, and look at every changed image before committing it.

## Decisions

- Accepted ADRs are immutable. To change a decision, write a new ADR that supersedes it and set the old one's `status` to `superseded by ADR-NNNN`.
- Write a new ADR (MADR 4.0, next number) for any choice that is hard to reverse, would surprise a reader, or came from a real trade-off.
- When a needed decision is missing or an ADR seems wrong, stop and ask the maintainer.

## Before every push

Run the full deterministic gate and fix everything it reports:

```
uv run pre-commit run --all-files --hook-stage pre-push
```

Hooks always run; `--no-verify` is never used.

## Code rules

- Coverage stays at 100% lines and branches, backend and frontend. Every failure mode in `docs/failure-modes.md` has a test; a new failure mode gets a row and a test in the same change.
- Tests are deterministic: fake models (`GenericFakeChatModel`, `DeterministicFakeEmbedding`) and in-memory fakes in unit tests, testcontainers in integration tests, no real LLM calls.
- UI is built from Cloudscape components, layout components and design tokens only.
- Every committed file is in English.

## Public repository hygiene

The repository is public. Commit only project content: secrets stay in `.env` (ignored) and GitHub secrets, and committed files contain no personal or environment-specific details about the people working on it. Justify choices with general drivers (portability, maturity, licensing, operability, testability, security).

## Git workflow

Every change reaches `main` through a pull request that the maintainer reviews and squash-merges ([ADR-0039](docs/adr/0039-pull-requests-with-strict-checks-and-manual-squash-merge.md)). Several sessions may work at the same time, each on its own branch.

1. Work on a short-lived branch from `origin/main`, named `<author>/<slug>` (for example `claude/delete-conversations`). If the session was given a branch name, use it.
2. Before every push, rebase on `origin/main` and run the gate above. Push only your own branch; never push to `main`.
3. Open a pull request to `main`. Its title is a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) subject (it becomes the commit on `main`); its description fills every section of [`.github/pull_request_template.md`](.github/pull_request_template.md) including `Closes #N` in its Summary for the Issue it resolves.
4. Check the CI run on the pull request and fix a red run on the branch. When the pull request falls behind `main`, rebase and force-push the branch (`--force-with-lease`); force-push only your own branch.
5. Stop when CI is green: the maintainer reviews and merges. Do not merge your own pull request, and do not enable auto-merge.

The job names in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) are the required status checks of the ruleset on `main`. A change that renames, adds or removes a CI job must say so in its pull request description, so the maintainer updates the ruleset when merging it: a required check that no job reports leaves every pull request blocked.

History on `main` stays linear, and `main` is never force-pushed or deleted. Creating or configuring the GitHub repository, its secrets or rulesets, merging pull requests, and publishing anything outside the repository require the maintainer's explicit confirmation.
