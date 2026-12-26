# Frontend

A single-page React application (`apps/frontend/`) built from Cloudscape components ([Design system](#design-system)) and served by Caddy, which answers every path that is not a file with `index.html`.

| Path | Page |
|---|---|
| `/` | Redirects to `/chat`. |
| `/chat` | Starts a Conversation: redirects to `/chat/<new UUID>` ([Conversations](../functional/conversations.md#conversations)). |
| `/chat/:conversationId` | A Conversation: its Questions and Answers streamed with `useStream` and `HttpAgentServerAdapter` ([Streaming](api.md#streaming)), each Answer with its citation popovers (the cited passage, which they open in its Document), Answer Status, model name and, when it cites a deleted Document, the alert of the [Document lifecycle](../functional/documents.md#document-lifecycle) (FM-29); **Delete** ([Conversation deletion](../functional/conversations.md#conversation-deletion)). A deleted Conversation, opened from an old link or shown again in another tab, says "Conversation deleted" (FM-63, FM-64). |
| `/documents` | The Library: upload, statuses, Retry, Retry all failed, Replace and Delete ([Document lifecycle](../functional/documents.md#document-lifecycle)). Titles open the document view. |
| `/documents/:documentId` | A Document: details, front matter and its text, formatted or as written ([Document view](#document-view)); `?passage=<chunk id>` highlights a cited passage, formatted or as written, and scrolls to it. |

* **Name.** The navigation and the browser tab show the short name "Two-Step RAG App", which fits the navigation on one line; everywhere else the project is [Two-Step RAG Reference App](../../README.md).
* **Help.** Each page has a help panel, in the drawer on the right, that explains its statuses and actions.
* **Routing.** React Router; the side navigation follows links without reloading the page and lists the recent Conversations. The chat page, with LangChain's streaming client, is a separate bundle loaded when a Conversation opens.
* **Uploads.** A refused upload opens the dialog its `code` asks for: a Pending Upload (202) the scripts dialog, `name_conflict` the Replace / Keep both dialog, `duplicate` the duplicate dialog; any other refusal is a notification with the api's message.
* **Tests.** Vitest with Testing Library and Cloudscape's test utilities; the chat page runs LangChain's real `useStream` against the fake of the thread routes. Fakes, coverage, screenshot and end-to-end tests: [Tests](../development/testing.md#tests).
## Document view

The Text container of `/documents/:documentId` shows the Document's text in one of two views, chosen with a segmented control in its header:

* **Formatted**, the default, also for a cited passage: the Markdown is rendered. The text is parsed with `react-markdown` (remark and rehype, CommonMark only: no GFM plugin), and its syntax tree is mapped to React elements (`apps/frontend/src/documents/markdown.tsx`), never to an HTML string. Every element of [Supported Markdown](../functional/documents.md#supported-markdown) is rendered, and so are the other CommonMark elements that uploads refuse (code blocks as preformatted text, setext headings as headings), so that lifting a limit does not need a new renderer. A rehype plugin rewrites the tree before it is rendered: raw HTML becomes the text it is (an HTML block a paragraph of it), and a link or image to a `javascript:`, `vbscript:`, `file:` or non-image `data:` URL becomes the text it is written as, as markdown-it leaves it; any other link opens in a new tab, its address as written. An image is a link to it, labelled with its alternative text: the page loads nothing the Document points to.
* **Raw**: the text as written, Markdown and HTML shown as text.
* **Cited passage.** With `?passage=<chunk id>`, the passage is highlighted in both views, and the page scrolls to its first `<mark>` when the passage is shown; switching the view does not scroll, so the page keeps its position, which in the other view holds other text; the page looks for the first `<mark>` it holds, which is the passage's while it has no other (FM-68). The api counts the passage in code points; it is converted once to UTF-16 code units, the unit of the parser's source positions. In the Formatted view each text node of the tree is placed in the source through its position and the passage cut out of it. The parser drops characters of the source from some text (block quote markers, indentation, escape backslashes, character references), so the characters of a text node are looked up in order in its source: a character decoded from a reference that the source does not hold (`&lt;`, `&#65;`) cannot be placed, and its whole text node is highlighted if it overlaps the passage. Text the Formatted view does not show (heading markers, link addresses) is not highlighted there.
* The chosen view is not remembered: it starts again from the default for every Document and passage shown.

**Why:** long Documents are easier to read formatted, and a Citation is read in context, so the passage is highlighted in the view the reader is in; the Raw view, which is what is indexed and cited ([Input and users](../functional/scope.md#input-and-users)), stays one click away. `react-markdown` is MIT-licensed, part of the unified ecosystem, and renders a syntax tree with source positions without `dangerouslySetInnerHTML`, which is what lets the passage be highlighted in the formatted text; markdown-it's token stream has no character offsets inside a line. Its parser, micromark, and the api's markdown-it-py both follow the CommonMark specification, so they are expected to read a Document alike; the two are not compared by tests. A parser other than the api's is accepted: the frontend and the api are written in different languages and work as independent services, so they share no code in any case. Its dependency tree, about 75 small packages of the unified ecosystem against markdown-it's 7, is accepted for the project's current scope; it had no known vulnerability when chosen. Rendering a tree, not HTML, keeps the Formatted view free of markup the Document did not ask for, on top of the script removal at upload ([Scripts](../functional/documents.md#scripts)). Scrolling only when the passage is shown leaves the reader where they chose to be afterwards; keeping the same text in sight across a view switch would need to map the visible text from one view to the other, which is not done. Remembering the view across pages would need shared client state for little gain ([Client state](#client-state)).


## Design system

The UI is built from Cloudscape components, layout components (`SpaceBetween` and the like) and design tokens only; it is customised only through tokens. Rich text, as in the Formatted [Document view](#document-view), is native elements (headings, paragraphs, lists, emphasis, code) inside Cloudscape's `TextContent`, which styles them; `<mark>` for a highlighted passage and `<br>` for a hard line break are the only elements outside it, since Cloudscape has no component for either. Its generative-AI patterns (chat bubbles, prompt input, loading states, sources and inline citations) are used for the chat; the Answer Status is composed from popovers and status indicators, which Cloudscape has no dedicated component for.

**Why:** a mature, accessible, Apache-licensed React system with ready patterns for generative-AI chat, whose spacing and tokens leave little room for ad-hoc styling: the UI looks consistent and professional rather than generic. It looks like an AWS console product.

## API client

* `python -m two_step_rag_reference_app.api.openapi PATH` writes the api's OpenAPI document with placeholder settings and fake models, without any service, credential or network. Operation ids are the route functions' names (`list_documents`).
* `apps/frontend/openapi.json` (the document) and `apps/frontend/src/api/schema.ts` (types generated by `openapi-typescript`) are committed; `npm --prefix apps/frontend run generate:api` regenerates both, and `apps/frontend/scripts/generate-api-types.ts` maps `format: binary` to `Blob`, so uploads are typed as files.
* The pre-push hook `api-client` and a CI step regenerate both files and fail when they change.
* Requests go through `openapi-fetch`; any refusal becomes an `ApiError` carrying the api's `code` and user-facing `message` (FM-57 for answers that are not refusals). Request code is written by hand on top of the typed client.
* `openapi-typescript` 7 declares a peer dependency on TypeScript 5; an npm `overrides` entry lets it use the project's TypeScript 6, until it supports it officially.

**Why:** a changed route or schema that the frontend does not follow fails the type check. Only types are generated and the runtime is a small library, so no generated code escapes linting; when chosen, its dependency tree had no known vulnerability, while `@hey-api/openapi-ts` pulled in dependencies with critical advisories.

## Client state

Server state is held by TanStack Query (the Library, Documents, Passages, Conversations) and by `useStream` (Answers). TanStack Query caches the list of Documents and reads it again every 2 seconds while a Document is `pending` or `processing`, and after every change. Client state (an open dialog, a busy action, the help panel, the Question being typed, notifications) stays in components and contexts; there is no client state library. A test that must start from a given state seeds TanStack Query (`queryClient.setQueryData`).

**Why:** a store such as Redux would not remove the tests' fakes, since the data still comes from the api's requests, and it would add a second cache to keep consistent with the server. Client state that grows and is shared across pages would need a context, or this rule revisited.
