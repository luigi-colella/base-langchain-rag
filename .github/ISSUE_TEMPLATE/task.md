---
name: Task
about: A bug, feature, tech debt or docs change, written so that a coding agent can implement it and a person can review it.
---

<!--
For the author of this Issue (a person or a coding agent):
- Fill every section. Write "None" where nothing applies; never delete a section.
- Refer to a rule by its section (docs/architecture.md#streaming) instead of restating it.
- Settle every choice you can before the Issue is worked on: the implementer asks the
  maintainer about each open decision instead of answering it (AGENTS.md#decisions).
- Each acceptance criterion names what proves it: a test, a command, a screenshot.
-->

## Problem

<!-- What is wrong or missing, and for whom. Name the file, route, endpoint or UI state (docs/ui-states.md). -->

## Wanted behaviour

<!-- Numbered, observable behaviour once the Issue is done. -->

1.

## Out of scope

<!-- What the implementer must not change, even if related. -->

## Rules in force

<!-- Section links to the rules that constrain the change, e.g. docs/architecture.md#uploads. -->

## Decisions taken

<!-- Choices the maintainer has already made: libraries, defaults, UI labels, trade-offs. -->

## Open decisions

<!--
None, or the questions the implementer must ask the maintainer instead of answering them.
The implementer asks them before starting the work, where they can already be answered;
a question that only arises, or only makes sense, during the work is asked when it does.
-->

## Affected areas

- **Code:** <!-- files or modules expected to change -->
- **Documentation:** <!-- sections to update or add, with their **Why** if a rule changes -->
- **Failure modes:** <!-- rows of docs/failure-modes.md added or changed -->
- **UI states:** <!-- states or flows of docs/ui-states.md added or changed, with their screenshot tests -->
- **CI and dependencies:** <!-- jobs, gate hooks or dependencies touched -->

## Reproduction

<!-- Bugs: steps, how often they reproduce (e.g. 3 out of 3) and under which conditions. Otherwise None. -->

## Acceptance criteria

- [ ] <!-- criterion --> — proven by <!-- test, command or screenshot -->

## Not verifiable by CI

<!-- What a person must check by hand, e.g. behaviour with real models or on real devices. -->
