<!--
For the agent opening this PR:
- Title: a Conventional Commits subject; it becomes the commit on main.
- Fill every section. Write "None" where nothing applies; never delete a section.
- If you made a decision AGENTS.md says to ask about, stop and ask instead of opening the PR.
-->

## Summary

<!-- 2–3 sentences: what changes and why. -->

Closes #

## Scope

- **In scope:** <!-- what the Issue asked for -->
- **Changes outside the Issue:** <!-- refactors, renames, formatting, unrelated fixes. Expected: None. -->

## Decisions and assumptions

- **Documented rules followed:** <!-- sections, e.g. docs/architecture.md#streaming -->
- **Documentation updated:** <!-- sections added or changed, or None -->
- **Alternatives weighed:** <!-- for a changed or new rule: the options and why they lost, or None -->
- **Assumptions made without asking:** <!-- anything inferred rather than stated in the Issue or docs -->

## Changes to safeguards

<!-- Each line: None, or file:line and why it is justified. -->

- **Tests deleted, skipped or with weakened assertions:**
- **Coverage exclusions** (`pragma: no cover`, `istanbul ignore`, coverage config):
- **Lint/type suppressions** (`noqa`, `type: ignore`, `eslint-disable`, `@ts-expect-error`):
- **Quality gate or CI config** (`.pre-commit-config.yaml`, `.github/workflows/`, tool configs):
- **CI jobs renamed, added or removed** (they are the ruleset's required checks):
- **Screenshot baselines updated:** <!-- list images; say what visibly changed -->
- **Dependencies added or upgraded:** <!-- name, version, why, license -->

## Verification

- **Failure modes:** <!-- rows added or changed in docs/failure-modes.md, and their tests -->
- **Not verified:** <!-- what CI cannot show (e.g. behaviour with real models) and was not checked otherwise -->

## Review guide

- **Start reading at:** <!-- file or function -->
- **Riskiest part:** <!-- where a bug would most likely hide -->
- **Uncertain about:** <!-- open questions for the reviewer -->
