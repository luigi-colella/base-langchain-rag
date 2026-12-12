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
