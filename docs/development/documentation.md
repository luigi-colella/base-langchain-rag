# Documentation of decisions

The rules in force live in the documents under `docs/`, next to what they govern: functional requirements in `docs/functional/`, non-functional requirements in `docs/non-functional/` and development guidelines in `docs/development/`. [AGENTS.md](../../AGENTS.md) is the index of these documents; [Two-Step RAG Reference App](../../README.md) introduces the project.

* Before planning or changing an area, read its sections in these documents first.
* These documents describe the current state only. A change that alters a rule, or makes a choice that is hard to reverse, would surprise a reader or came from a real trade-off, updates or adds its section in the same pull request, with its **Why**; nothing describes a rule that is no longer in force. There are no ADRs.
* Each rule says why it holds, with general drivers: portability, maturity, licensing, operability, testability, security. The alternatives weighed for a change, and why they lost, go in its pull request description, not in the documentation.
* A rule is written once; the only facts repeated on purpose are the README's ([README](#readme)). Other documents and code comments refer to its section by path and anchor, for example `docs/non-functional/api.md#streaming`, instead of restating it. A test (`apps/frontend/tests/unit/docLinks.test.ts`) fails when a reference names a document or a heading that does not exist, so renaming a heading means updating its references in the same change.
* Environment variables are described in the module of each service that reads them, not in these documents ([Configuration](configuration.md)).
* A Markdown link to a document uses the document's title as its text, and a link to a section uses the section's heading, never a path: titles are easier to read than paths for human reviewers and coding agents.
* When a needed rule is missing or a documented rule seems wrong, stop and ask the maintainer. The same holds for an Issue's open decisions: the implementer asks the maintainer instead of answering them.
* History is in Git: `git log -p -- docs/` shows how a rule changed, and the subject of each squash commit on `main` ends with the number of its pull request, whose description holds the alternatives weighed. Decisions taken before these documents became the record were written as Architecture Decision Records; they are in the history under `docs/adr/` (for example `git show ad02287:docs/adr/README.md`).

Why: superseded records and decisions restated by their successors made the rules in force slow to find for reviewers and costly in context for coding agents. One current description, updated with the code, is shorter to read and simpler to change.

## README

The README ([Two-Step RAG Reference App](../../README.md)) is for visitors, not for agents, and repeats a few facts whose rule is written elsewhere. A change that touches one of them updates the README in the same pull request:

| README | Update it when a change touches |
|---|---|
| Introduction, "two-step" | what the app does for its users, or the steps of the [Question flow](../non-functional/rag-pipeline.md#question-flow) |
| Preview GIF | the look or the wording of a screen it shows: the Documents page, a Conversation, the document view. An agent that cannot record a new one says so in the pull request |
| Scope | [Focus](../functional/scope.md#focus) or [Out of scope](../functional/scope.md#out-of-scope), such as adding a feature listed as left out, or [Tracing with LangSmith](../non-functional/observability.md#tracing-with-langsmith) |
| Architecture diagram | the diagram in [Services](../non-functional/services.md#services): the two are identical, so change both |
| Upload and Question | the [Upload flow](../non-functional/rag-pipeline.md#upload-flow), the [Question flow](../non-functional/rag-pipeline.md#question-flow) or [Streaming](../non-functional/api.md#streaming) |
| Documentation | a document added, removed or renamed |

The pull request states the outcome on its "README" line, also when nothing had to change. The README's wording is the maintainer's: an agent corrects what has become untrue and does not rewrite the rest.

Why: the README is the first, and often the only, page a visitor reads, and it is the one place where facts are repeated on purpose, so nothing else would reveal that it has fallen behind. A stated outcome lets the reviewer check the judgement instead of having to remember it.
