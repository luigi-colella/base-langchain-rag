<!--
For the agent opening this PR:
- Title and description: docs/development/git-workflow.md#git-workflow.
- If you made a decision docs/development/documentation.md#documentation-of-decisions says to ask about, stop and ask instead of opening the PR.
-->

## Summary

<!-- 2–3 sentences: what changes and why. -->

Closes #

## Preview of UI changes

<!--
Only for changes to the app's UI: what the user sees or how it responds. Otherwise write "None":
no diagrams, terminal output or images of anything else.
- At most 3 previews, the main change first. Cover what matters, not every screenshot baseline.
  List every UI change they leave out under "Not shown".
- Static change: one before/after screenshot. Interaction or dynamic element: one GIF, under 15 seconds.
- When the change is part of a larger screen, outline it and fade the rest.
- Made-up data only: attachments of a public repository are public.
- Attach the files to the PR (`gh pr create --attach`, or drag and drop); do not commit them.
  If you cannot attach them, say so here and give the files to the maintainer.
- After a later push, regenerate only the previews that no longer match the UI: those showing a screen,
  viewport or interaction that the push changed. Examples: a fix visible only on desktop regenerates
  only the previews that showed the bug; a refactor or code style change regenerates none.
- One collapsed block per preview, as below. Its title says what changed.
-->

<details>
<summary><b>1. What changed</b></summary>

<!-- the image or GIF, with an alt text that says what it shows -->

**Check:** <!-- what the reviewer should verify here -->

</details>

- **Not shown:** <!-- UI changes that no preview covers: screen or state, viewport, what changed; or None -->

## Scope

- **In scope:** <!-- what the Issue asked for -->
- **Changes outside the Issue:** <!-- refactors, renames, formatting, unrelated fixes. Expected: None. -->

## Decisions and assumptions

- **Documented rules followed:** <!-- sections, e.g. docs/non-functional/api.md#streaming -->
- **Documentation updated:** <!-- sections added or changed, or None -->
- **README:** <!-- updated: which part; or not affected: why (docs/development/documentation.md#readme) -->
- **Alternatives weighed:** <!-- for a changed or new rule: the options and why they lost, or None -->
- **Assumptions made without asking:** <!-- anything inferred rather than stated in the Issue or docs -->

## Changes to safeguards

<!-- Each line: None, or file:line and why it is justified. -->

- **Tests deleted, skipped or with weakened assertions:**
- **Coverage exclusions** (`pragma: no cover`, `istanbul ignore`, coverage config):
- **Lint/type suppressions** (`noqa`, `type: ignore`, `eslint-disable`, `@ts-expect-error`):
- **Quality gate or CI config** (`.pre-commit-config.yaml`, `.github/workflows/`, tool configs):
- **CI jobs renamed, added or removed** (docs/development/quality-gate.md#quality-gate):
- **Screenshot baselines updated:** <!-- list images; say what visibly changed -->
- **Dependencies added or upgraded:** <!-- name, version, why, license -->

## Verification

- **Failure modes:** <!-- rows added or changed in docs/functional/failure-modes.md, and their tests -->
- **Not verified:** <!-- what CI cannot show (e.g. behaviour with real models) and was not checked otherwise -->

## Review guide

- **Start reading at:** <!-- file or function -->
- **Riskiest part:** <!-- where a bug would most likely hide -->
- **Uncertain about:** <!-- open questions for the reviewer -->
