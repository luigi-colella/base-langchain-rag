# Documentation of decisions

The rules in force live in the documents under `docs/`, next to what they govern: functional requirements in `docs/functional/`, non-functional requirements in `docs/non-functional/` and development guidelines in `docs/development/`. [AGENTS.md](../../AGENTS.md) is the index of these documents; [Two-Step RAG Reference App](../../README.md) introduces the project.

* Before planning or changing an area, read its sections in these documents first.
* These documents describe the current state only. A change that alters a rule, or makes a choice that is hard to reverse, would surprise a reader or came from a real trade-off, updates or adds its section in the same pull request, with its **Why**; nothing describes a rule that is no longer in force. There are no ADRs.
* Each rule says why it holds, with general drivers: portability, maturity, licensing, operability, testability, security. The alternatives weighed for a change, and why they lost, go in its pull request description, not in the documentation.
* A rule is written once. Other documents and code comments refer to its section by path and anchor, for example `docs/non-functional/api.md#streaming`, instead of restating it. A test (`apps/frontend/tests/unit/docLinks.test.ts`) fails when a reference names a document or a heading that does not exist, so renaming a heading means updating its references in the same change.
* Environment variables are described in the module of each service that reads them, not in these documents ([Configuration](configuration.md)).
* A Markdown link to a document uses the document's title as its text, and a link to a section uses the section's heading, never a path: titles are easier to read than paths for human reviewers and coding agents.
* When a needed rule is missing or a documented rule seems wrong, stop and ask the maintainer. The same holds for an Issue's open decisions: the implementer asks the maintainer instead of answering them.
* History is in Git: `git log -p -- docs/` shows how a rule changed, and the subject of each squash commit on `main` ends with the number of its pull request, whose description holds the alternatives weighed. Decisions taken before these documents became the record were written as Architecture Decision Records; they are in the history under `docs/adr/` (for example `git show ad02287:docs/adr/README.md`).

Why: superseded records and decisions restated by their successors made the rules in force slow to find for reviewers and costly in context for coding agents. One current description, updated with the code, is shorter to read and simpler to change.
