# AGENTS.md

base-langchain-rag: a web app to ask questions about uploaded Markdown documents, answered by a two-step RAG pipeline (LangChain.js/LangGraph.js) with validated citations. One NestJS monolith with a React + Cloudscape client (`apps/app/`), docker compose stack of caddy, app, postgres and redis.

## Where to look

- **Starting or resuming work** → the repository's open GitHub Issues: planned work, known limits and technical debt.
- **Writing an Issue** → [`.github/ISSUE_TEMPLATE/task.md`](.github/ISSUE_TEMPLATE/task.md): fill every section, also when creating the Issue through the API.
- **Planning or changing any area** → read its sections in [`docs/architecture.md`](docs/architecture.md) (what the system does and why) and [`docs/development.md`](docs/development.md) (how it is developed and why) first. They hold the rules in force, each with its reason.
- **Naming anything** (code, UI text, docs) → [`docs/glossary.md`](docs/glossary.md).
- **Using a NestJS API** → the official NestJS agent skills and [docs.nestjs.com/llms.txt](https://docs.nestjs.com/llms.txt) ([NestJS agent skills](docs/development.md#nestjs-agent-skills)); the rules in `docs/` win where they differ.
- **Adding behaviour that can fail** → [`docs/failure-modes.md`](docs/failure-modes.md).
- **Changing the UI** → [`docs/ui-states.md`](docs/ui-states.md): add or update the state or flow and its screenshot test, run `npm --prefix apps/app run visual:update`, and look at every changed image before committing it.

## Decisions

- The rules in force live in `docs/architecture.md` and `docs/development.md`, which describe the current state only. There are no ADRs ([Documentation of decisions](docs/development.md#documentation-of-decisions)).
- A change that alters a rule, or makes a choice that is hard to reverse, would surprise a reader or came from a real trade-off, updates or adds its section in the same pull request, with its **Why**. The alternatives weighed go in the pull request description.
- Refer to a rule by its section (`docs/architecture.md#streaming`) instead of restating it. Renaming a heading means updating its references; a test fails on a reference to a missing heading.
- When a needed rule is missing or a documented rule seems wrong, stop and ask the maintainer.

## Before every push

Run the full deterministic gate and fix everything it reports:

```
uv run pre-commit run --all-files --hook-stage pre-push
```

Hooks always run; `--no-verify` is never used.

## Code rules

- Coverage stays at 100% lines and branches, server and client. Every failure mode in `docs/failure-modes.md` has a test; a new failure mode gets a row and a test in the same change.
- Tests are deterministic: fake models (`FakeListChatModel`, `SyntheticEmbeddings`, scripted chat models) and in-memory fakes in unit tests, testcontainers in integration tests, no real LLM calls.
- Infrastructure that an official NestJS module provides is that module, not our code ([Framework modules](docs/architecture.md#framework-modules)).
- UI is built from Cloudscape components, layout components and design tokens only.
- Every committed file is in English.

## Public repository hygiene

The repository is public. Commit only project content: secrets stay in `.env` (ignored) and GitHub secrets, and committed files contain no personal or environment-specific details about the people working on it. Justify choices with general drivers (portability, maturity, licensing, operability, testability, security).

## Git workflow

Every change reaches `main` through a pull request that the maintainer reviews and squash-merges ([Git workflow](docs/development.md#git-workflow)). Several sessions may work at the same time, each on its own branch.

1. Work on a short-lived branch from `origin/main`, named `<author>/<slug>` (for example `claude/delete-conversations`). If the session was given a branch name, use it.
2. Before every push, rebase on `origin/main` and run the gate above. Push only your own branch; never push to `main`.
3. Open a pull request to `main`. Its title is a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) subject (it becomes the commit on `main`); its description fills every section of [`.github/pull_request_template.md`](.github/pull_request_template.md) including `Closes #N` in its Summary for the Issue it resolves.
4. Check the CI run on the pull request and fix a red run on the branch. When the pull request falls behind `main`, rebase and force-push the branch (`--force-with-lease`); force-push only your own branch.
5. Stop when CI is green: the maintainer reviews and merges. Do not merge your own pull request, and do not enable auto-merge.

The job names in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) are the required status checks of the ruleset on `main`. A change that renames, adds or removes a CI job must say so in its pull request description, so the maintainer updates the ruleset when merging it: a required check that no job reports leaves every pull request blocked.

History on `main` stays linear, and `main` is never force-pushed or deleted. Creating or configuring the GitHub repository, its secrets or rulesets, merging pull requests, and publishing anything outside the repository require the maintainer's explicit confirmation.
