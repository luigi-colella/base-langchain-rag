# UI catalogue

Every state of the UI and every flow through it, with the screenshot test that covers it ([ADR-0037](adr/0037-quality-gates-with-screenshot-tests-of-the-ui.md)). A screenshot test compares the whole page, on a desktop and on a mobile viewport, with a baseline committed in `frontend/visual/__screenshots__/`.

* A **state** (`UI-NN`) is a screen in one condition: empty, loading, failed, with a dialog open. Its test takes one screenshot.
* A **flow** (`UT-NN`) is a sequence of user actions that changes the UI several times. Its test takes a screenshot after every step, so that each intermediate state is checked, not only the last one.

Each test title starts with its ID, and `frontend/tests/uiStates.test.ts` fails when an ID below has no test, or a test has an ID that is not below. A change to the UI adds or updates its rows and tests in the same commit. Run the tests with `npm --prefix frontend run visual`; accept intended changes with `npm --prefix frontend run visual:update` and review the new images before committing them.

The api is answered by the unit tests' fakes (`frontend/tests/fakeApi.ts`, `frontend/tests/fakeThreads.ts`): the data is the same on every run.

## States

| ID | Screen | State | Test |
|---|---|---|---|
| UI-01 | Any | A page that does not exist | `frontend/visual/shell.visual.ts` |
| UI-02 | Navigation | Conversations listed under the links, the current page highlighted | `frontend/visual/shell.visual.ts` |
| UI-03 | Navigation | Opened from the menu button on a mobile viewport | `frontend/visual/shell.visual.ts` |
| UI-10 | Documents | The Library is empty | `frontend/visual/documents.visual.ts` |
| UI-11 | Documents | A Document in every status: indexed with a title, pending, processing, failed with its reason, stuck | `frontend/visual/documents.visual.ts` |
| UI-12 | Documents | The list is loading | `frontend/visual/documents.visual.ts` |
| UI-13 | Documents | The list could not be loaded | `frontend/visual/documents.visual.ts` |
| UI-14 | Documents | The help panel is open | `frontend/visual/documents.visual.ts` |
| UI-15 | Documents | The actions of a row are open, Retry disabled with its reason | `frontend/visual/documents.visual.ts` |
| UI-20 | Documents | An upload with `<script>` elements, waiting for the user to confirm their removal | `frontend/visual/dialogs.visual.ts` |
| UI-21 | Documents | An upload with the name of a Document: Replace, Keep both or Cancel | `frontend/visual/dialogs.visual.ts` |
| UI-22 | Documents | An upload with the content of a Document, rejected as a Duplicate | `frontend/visual/dialogs.visual.ts` |
| UI-23 | Documents | Replace on a row, its consequences explained and a new file chosen | `frontend/visual/dialogs.visual.ts` |
| UI-24 | Documents | Delete on a row, stating how many Answers cite the Document | `frontend/visual/dialogs.visual.ts` |
| UI-25 | Documents | Delete on a row, when the citing Answers cannot be counted | `frontend/visual/dialogs.visual.ts` |
| UI-26 | Documents | An upload refused (Unsupported Markdown), its reason in a notification | `frontend/visual/dialogs.visual.ts` |
| UI-30 | Document | Details, front matter and the text as written | `frontend/visual/document.visual.ts` |
| UI-31 | Document | The cited passage highlighted, under its headings | `frontend/visual/document.visual.ts` |
| UI-32 | Document | The cited passage cannot be found: the text without highlight | `frontend/visual/document.visual.ts` |
| UI-33 | Document | The Document could not be loaded | `frontend/visual/document.visual.ts` |
| UI-34 | Document | The Document is loading | `frontend/visual/document.visual.ts` |
| UI-40 | Chat | A new Conversation, before its first Question | `frontend/visual/chat.visual.ts` |
| UI-41 | Chat | A Question asked, its Answer being generated | `frontend/visual/chat.visual.ts` |
| UI-42 | Chat | An Answer streamed, before its status and citations arrive | `frontend/visual/chat.visual.ts` |
| UI-43 | Chat | A Supported Answer with paragraphs and citations, the Conversation listed | `frontend/visual/chat.visual.ts` |
| UI-44 | Chat | An Unsupported Answer, a Not found Answer and an Answer without status | `frontend/visual/chat.visual.ts` |
| UI-45 | Chat | The popover of a citation: Document, headings, excerpt and link | `frontend/visual/chat.visual.ts` |
| UI-46 | Chat | An Answer citing a deleted Document: its alert and its citation | `frontend/visual/chat.visual.ts` |
| UI-47 | Chat | A Question that was not answered, with the reason | `frontend/visual/chat.visual.ts` |
| UI-48 | Chat | A Question too long to be sent | `frontend/visual/chat.visual.ts` |
| UI-49 | Chat | Delete on a Conversation, waiting for confirmation | `frontend/visual/chat.visual.ts` |
| UI-50 | Chat | A link to a Conversation deleted since | `frontend/visual/chat.visual.ts` |
| UI-51 | Chat | The help panel is open | `frontend/visual/chat.visual.ts` |
| UI-52 | Chat | A stored Conversation loading | `frontend/visual/chat.visual.ts` |
