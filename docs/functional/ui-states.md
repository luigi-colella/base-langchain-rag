# UI catalogue

Every state of the UI and every flow through it, with the screenshot test that covers it ([Screenshot tests](../development/testing.md#screenshot-tests)).

* A **state** (`UI-NN`) is a screen in one condition: empty, loading, failed, with a dialog open. Its test takes one screenshot.
* A **flow** (`UT-NN`) is a sequence of user actions that changes the UI several times. Its test takes a screenshot after every step, so that each intermediate state is checked, not only the last one.

Each test title starts with its ID, and `apps/frontend/tests/unit/uiStates.test.ts` fails when an ID below has no test, or a test has an ID that is not below. A change to the UI adds or updates its rows and tests in the same commit.

## States

| ID | Screen | State | Test |
|---|---|---|---|
| UI-01 | Any | A page that does not exist | `apps/frontend/tests/visual/shell.visual.ts` |
| UI-02 | Navigation | Conversations listed under the links, the current page highlighted | `apps/frontend/tests/visual/shell.visual.ts` |
| UI-03 | Navigation | Opened from the menu button on a mobile viewport | `apps/frontend/tests/visual/shell.visual.ts` |
| UI-10 | Documents | The Library is empty | `apps/frontend/tests/visual/documents.visual.ts` |
| UI-11 | Documents | A Document in every status: indexed with a title, pending, processing, failed with its reason, stuck | `apps/frontend/tests/visual/documents.visual.ts` |
| UI-12 | Documents | The list is loading | `apps/frontend/tests/visual/documents.visual.ts` |
| UI-13 | Documents | The list could not be loaded | `apps/frontend/tests/visual/documents.visual.ts` |
| UI-14 | Documents | The help panel is open | `apps/frontend/tests/visual/documents.visual.ts` |
| UI-15 | Documents | The actions of a row are open, Retry disabled with its reason | `apps/frontend/tests/visual/documents.visual.ts` |
| UI-20 | Documents | An upload with `<script>` elements, waiting for the user to confirm their removal | `apps/frontend/tests/visual/dialogs.visual.ts` |
| UI-21 | Documents | An upload with the name of a Document: Replace, Keep both or Cancel | `apps/frontend/tests/visual/dialogs.visual.ts` |
| UI-22 | Documents | An upload with the content of a Document, rejected as a Duplicate | `apps/frontend/tests/visual/dialogs.visual.ts` |
| UI-23 | Documents | Replace on a row, its consequences explained and a new file chosen | `apps/frontend/tests/visual/dialogs.visual.ts` |
| UI-24 | Documents | Delete on a row, stating how many Answers cite the Document | `apps/frontend/tests/visual/dialogs.visual.ts` |
| UI-25 | Documents | Delete on a row, when the citing Answers cannot be counted | `apps/frontend/tests/visual/dialogs.visual.ts` |
| UI-26 | Documents | An upload refused (Unsupported Markdown), its reason in a notification | `apps/frontend/tests/visual/dialogs.visual.ts` |
| UI-30 | Document | Details, front matter and the text formatted (the default view), raw HTML as text | `apps/frontend/tests/visual/document.visual.ts` |
| UI-31 | Document | The cited passage highlighted, under its headings, in the text formatted | `apps/frontend/tests/visual/document.visual.ts` |
| UI-32 | Document | The cited passage cannot be found: the text without highlight | `apps/frontend/tests/visual/document.visual.ts` |
| UI-33 | Document | The Document could not be loaded | `apps/frontend/tests/visual/document.visual.ts` |
| UI-34 | Document | The Document is loading | `apps/frontend/tests/visual/document.visual.ts` |
| UI-35 | Document | The text as written, chosen with Raw, the cited passage highlighted | `apps/frontend/tests/visual/document.visual.ts` |
| UI-36 | Document | Every supported Markdown element formatted | `apps/frontend/tests/visual/document.visual.ts` |
| UI-40 | Chat | A new Conversation, before its first Question | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-41 | Chat | A Question asked, its Answer being generated | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-42 | Chat | An Answer streamed, before its status and citations arrive | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-43 | Chat | A Supported Answer with paragraphs and citations, the Conversation listed | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-44 | Chat | An Unsupported Answer, a Not found Answer and an Answer without status | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-45 | Chat | The popover of a citation: Document, headings, excerpt and link | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-46 | Chat | An Answer citing a deleted Document: its alert and its citation | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-47 | Chat | A Question that was not answered, with the reason | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-48 | Chat | A Question too long to be sent | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-49 | Chat | Delete on a Conversation, waiting for confirmation | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-50 | Chat | A link to a Conversation deleted since | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-51 | Chat | The help panel is open | `apps/frontend/tests/visual/chat.visual.ts` |
| UI-52 | Chat | A stored Conversation loading | `apps/frontend/tests/visual/chat.visual.ts` |

## Flows

| ID | Screen | Flow (one screenshot per step) | Test |
|---|---|---|---|
| UT-01 | Documents | Upload a file → listed as Pending, with a notification → Indexed when the list is read again | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-02 | Documents | Upload a file with scripts → asked to remove them → Continue → uploaded | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-03 | Documents | Upload a file with scripts → asked to remove them → Escape → nothing stored | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-04 | Documents | Upload a file with the name of a Document → conflict → Replace → the Document replaced | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-05 | Documents | Upload a file with the name of a Document → conflict → Keep both → two Documents | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-06 | Documents | Replace on a row → Replace disabled until a file is chosen → file chosen → Replace → replaced | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-07 | Documents | Delete on a row → confirmation → Delete → the Library is empty, with a notification | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-08 | Documents | Delete on a row → confirmation → Cancel → the Document stays | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-09 | Documents | Retry on a failed row → queued → Retry all failed → queued, the button disabled | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-10 | Documents | Info → help panel open → Close → help panel closed | `apps/frontend/tests/visual/documents-flows.visual.ts` |
| UT-11 | Chat | Ask → generating, a second Question cannot be sent → answered, the Conversation titled and listed | `apps/frontend/tests/visual/chat-flows.visual.ts` |
| UT-12 | Chat | Open a citation → Open the passage → the Document with the passage highlighted → Back → the Answer | `apps/frontend/tests/visual/chat-flows.visual.ts` |
| UT-13 | Chat | An Answer citing a deleted Document → Ask again with current documents → a new Answer | `apps/frontend/tests/visual/chat-flows.visual.ts` |
| UT-14 | Chat | Delete → confirmation → Delete → a new Conversation, the old one gone from the navigation → its old link says it was deleted | `apps/frontend/tests/visual/chat-flows.visual.ts` |
| UT-15 | Chat | Ask → answered → reload → the same Conversation | `apps/frontend/tests/visual/chat-flows.visual.ts` |
| UT-16 | Navigation | On a mobile viewport: open the navigation → follow Documents → the navigation closes | `apps/frontend/tests/visual/chat-flows.visual.ts` |
