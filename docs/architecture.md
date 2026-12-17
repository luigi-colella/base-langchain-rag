# Architecture

What base-langchain-rag does, how, and why: each rule here is in force, and its reason follows it (**Why**). How the project is developed is in [`development.md`](development.md); how this documentation is kept is in [Documentation of decisions](development.md#documentation-of-decisions).

## Scope

* **Markdown only.** Users upload Markdown files (`.md`, `.markdown`); the uploaded file is the Document itself, with no conversion step ([Uploads](#uploads)).
* **English.** Documents and Questions are expected in English; prompts are written for English. Documents or Questions in other languages may retrieve poorly, and this is not tested.
* **One library, one user, no authentication.** All Documents form one shared Library; access is restricted at the network level ([`deployment.md`](deployment.md)).

**Why:** one input format keeps ingestion small and fully testable, and what users see in the document view is exactly what is indexed and cited. One language lets prompts and evaluations be tuned for it and gives the widest choice of models and evaluators.

## Services

```mermaid
flowchart LR
  user([Browser]) -->|HTTPS| caddy[caddy<br/>TLS + static SPA]
  caddy -->|/api| api[api<br/>FastAPI + LangGraph]
  api -->|SSE| caddy
  api --> pg[(postgres<br/>pgvector + full-text<br/>+ Temporal's databases)]
  api -->|start IngestDocument| temporal{{temporal<br/>Temporal Server}}
  temporal -->|tasks, schedule| worker[worker<br/>workflows + activities]
  temporal --> pg
  worker --> pg
  api --> gemini[[Gemini API]]
  worker --> gemini
  api -.->|optional traces| langsmith[[LangSmith]]
  migrate[migrate<br/>Alembic + Temporal set-up, one-shot] --> pg
  migrate --> temporal
  schema[temporal-schema<br/>one-shot] --> pg
```

| Service | Role |
|---|---|
| `caddy` | Single entrypoint: TLS, serves the built SPA, proxies `/api/*` to the api. Image built from `apps/frontend/Dockerfile`; configuration in `infra/caddy/Caddyfile`. |
| `api` | FastAPI: uploads and validation, documents, conversations, the RAG graph, streaming (Agent Protocol subset), rate limits. Application routes live under `/api`; `/healthz` and `/readyz` are at the root and are not proxied by Caddy. |
| `worker` | No HTTP server. A Temporal worker: runs the workflows and activities of the `base-langchain-rag` task queue ([Jobs](#jobs)). |
| `temporal` | Temporal Server 1.32 (`temporalio/server`), every Temporal service in one process. Keeps its state in the `temporal` and `temporal_visibility` databases of `postgres`; configuration in `infra/temporal/`. |
| `temporal-schema` | One-shot `temporalio/admin-tools`: creates or upgrades Temporal's databases (`infra/temporal/setup-schema.sh`), then exits. `temporal` starts after it succeeds. |
| `postgres` | `pgvector/pgvector:pg17`. Documents, chunks and vectors, record manager, pending uploads, conversations, streamed answer runs and their replay buffers; Temporal's two databases. |
| `migrate` | Runs Alembic migrations, registers the Temporal namespace and writes its schedule (`python -m base_langchain_rag.db.migrate`), then exits. `api` and `worker` start after it succeeds. |

`api`, `worker` and `migrate` run one image built from `apps/backend/Dockerfile`, with different commands. Each reads only the settings it needs (`base_langchain_rag.settings`).

The stack is portable containers orchestrated with docker compose, on any Linux host with Docker ([`deployment.md`](deployment.md)); application code has no binding to a cloud provider, and PostgreSQL (the application's and Temporal's) can be replaced by a managed one through configuration. The api runs as a single process: rate limits and running answers live in its memory ([Rate limits](#rate-limits), [Streaming](#streaming)).

**Why:** the same images run on a developer machine, in CI and on any host, so the local environment equals production and integration tests run against what ships. Scaling beyond one host would need another orchestrator, with the same images. Backups, TLS and host security are the operator's.

### Health

| Service | Docker healthcheck |
|---|---|
| `caddy` | `GET :2020/healthz`, an internal listener |
| `api` | `GET /healthz`: the process answers. `/readyz` checks the database, Temporal's health check (`temporal`) and that a worker polls the task queue for workflows and for activities (`worker`), and answers 503 `degraded` naming the failed checks. |
| `worker` | None. A worker that cannot poll shows in the api's `/readyz`; a fatal worker error (such as a missing namespace) ends the process, and Docker restarts it. |
| `temporal` | `nc -z localhost 7233`: the frontend port accepts connections |
| `postgres` | `pg_isready` |

## Models

* **Chat model.** `CHAT_MODEL` (default `google_genai:gemini-3.5-flash-lite`, in LangChain's `<provider>:<model>` notation) rewrites follow-up Questions and writes the Answers. It is built with LangChain's `init_chat_model` when the api starts, so an unknown provider or a missing integration package stops the api at once. Another provider needs only its LangChain integration package and credentials.
* **Embeddings.** `GoogleGenerativeAIEmbeddings` with `gemini-embedding-001` and `output_dimensionality=768`, for Chunks and Questions alike. The embedding model is not configurable: vectors of different models or sizes cannot be compared, and changing it means re-indexing every Document.
* Document text, Questions and retrieved Chunks are sent to Google ([`deployment.md`](deployment.md#gemini-api-key-and-data-use)).

**Why:** `langchain-google-genai` is an official, MIT-licensed LangChain integration for both chat and embeddings, and a managed API needs no GPU to operate; `init_chat_model` keeps the chat provider a configuration choice. 768 dimensions fit pgvector's HNSW index limit (2,000 for `vector`) and halve storage compared with 1,536, and `gemini-embedding-001` is trained to be truncated (Matryoshka representation), so they keep most of the quality.

### Fake models

`FAKE_AI_MODELS` (default `false`) makes the api and the worker use deterministic fake models, for the end-to-end tests ([`development.md`](development.md#tests)):

* Both embed with LangChain's `DeterministicFakeEmbedding` (768 dimensions, vectors seeded by the text); the api answers with `FakeChatModel` (`base_langchain_rag.fake_models`): the rewrite step gets the last Question back, the answer step a fixed Answer citing `[1]`, streamed word by word. Answers show the model name `fake-chat-model`.
* Fake vectors of different texts are nearly orthogonal, so a Chunk passes the [retrieval cutoff](#retrieval) only by full-text match: a Question whose words are all in a Chunk gets a Supported Answer, any other is Not found. Tests choose their Questions accordingly.
* Everything else is real: the RAG graph, citation validation, storage, streaming, ingestion.
* Each service logs a warning at start when the setting is on. Only the CI end-to-end job sets it; compose passes it through, empty by default, and `GOOGLE_API_KEY` is then not needed (FM-65).

**Why:** every chat scenario runs end to end on every push, with the real services and no AI credential or quota in CI. A deployment that sets the variable answers with fakes; the default, the warning and the visible model name guard against it.

## Jobs

Work that runs outside a request is a Temporal workflow ([durable execution](https://docs.temporal.io/workflows)): its code only orders steps, and every effect is an activity that Temporal retries with the workflow's retry policy. Workflows and activities are in `base_langchain_rag.jobs`; the worker runs them all from one task queue, `base-langchain-rag`, in the namespace `TEMPORAL_NAMESPACE`.

| Workflow | Started by | Steps |
|---|---|---|
| `IngestDocument` (id `ingest-<document id>`) | api: upload confirmed, Retry, Retry all failed, Replace | `find_document` until the Document is visible, then `ingest_document` ([Ingestion](#ingestion)); after the last try, `fail_document` with the reason. |
| `PurgeExpiredUploads` | the `purge-expired-uploads` schedule, every `PURGE_EXPIRED_INTERVAL_SECONDS` | `purge_expired_uploads`: delete expired Pending Uploads. |

* **Retries.** `find_document` is tried after 2, 4 and 8 seconds (FM-18), then the ingestion is discarded (FM-17). `ingest_document` is tried at most `INGEST_MAX_ATTEMPTS` times, each for `INGEST_TIMEOUT_SECONDS`, with exponential backoff from 10 seconds to at most 10 minutes (FM-13); a permanent failure is not retried (FM-14). `fail_document` is retried until the database answers (FM-15). A try whose worker died is given to the next worker when its timeout passes (FM-19).
* **Starting an ingestion.** The api inserts or resets a Document in an open transaction, starts its `IngestDocument`, waits for Temporal to record it, then commits. If starting fails, the transaction rolls back and the user gets an error (FM-16). If the commit fails after starting, `find_document` never finds the Document and the workflow is discarded (FM-17). Starting replaces a running ingestion of the same Document (`TERMINATE_EXISTING`): Retry of a stuck Document never runs two at once.
* **Schedule.** `migrate` writes the schedule at every start (created, or updated to the configured interval). Its overlap policy skips a run while the previous one runs, and its catch-up window is one interval, so runs never pile up while the worker is down.
* **Recovery.** Temporal keeps every started workflow in PostgreSQL until it ends, so no ingestion is lost while the worker or the server restarts. If Temporal's databases are lost, Documents left `pending` or `processing` become retryable by the user after `DOCUMENTS_STUCK_AFTER_SECONDS` ([Document lifecycle](#document-lifecycle)); nothing repairs them on its own.
* **Bookkeeping.** Temporal records each try and each scheduled run, and keeps closed workflows for 7 days (the namespace's retention). The Temporal UI (development override, `http://localhost:8080`) shows them.

**Why:** ingestion calls a rate-limited model API and must run outside the request, with delayed retries; maintenance must run on a timetable without piling up. Temporal provides retries with backoff, timeouts, idempotent starts by workflow id, durable timers and schedules, which the project would otherwise build and test itself on a message broker (publisher confirms, dead-lettering, reconciliation of lost messages, idempotency keys of scheduled Jobs). The price is one more stateful service to operate and upgrade: a self-hosted Temporal Server with its own databases and schema tool. It runs in one process on the same PostgreSQL, so there is still one datastore to back up. The Python SDK is MIT-licensed and typed, and its time-skipping test server runs minutes of retries in a second.

## Uploads

The api checks an upload against the rules below, in the order given under [Upload flow](#upload-flow); the same-name check is part of the [Document lifecycle](#document-lifecycle).

### Validation

| Rule | Message |
|---|---|
| Extension is `.md` or `.markdown` (case-insensitive) | "Not a Markdown file" |
| Size ≤ 5 MB | "File exceeds 5 MB" |
| Not empty (after removing a BOM and whitespace) | "File is empty" |
| No NUL bytes | "File contains binary data" |
| Decodes as strict UTF-8 (a UTF-8 BOM is allowed) | "File is not UTF-8 encoded" |

Caddy refuses bodies over 6 MB before they reach the api.

**Why:** invalid input is refused with a message the user can act on, and each rule maps to one failure-mode test.

### Scripts

* The api parses the file with `markdown-it-py` (CommonMark) and finds `<script>` elements in raw HTML only, not in code blocks or inline code. Matching is case-insensitive and covers attributes and self-closing forms.
* A file with scripts becomes a **Pending Upload**, and nothing is indexed. The response asks: "This file contains N `<script>` elements (lines …). They will be removed before upload. Continue?". An unclosed `<script>` extends to the end of the file under CommonMark rules, so the dialog states how many lines will be removed.
* **Continue** stores only the sanitized text, on which the Fingerprint is computed. **Cancel**, or no answer within one hour, discards the Pending Upload; confirming an expired one is refused, and a scheduled workflow purges them ([Jobs](#jobs)).
* The document view shows raw HTML as text, never rendered, which also neutralises `onerror` attributes, `<iframe>` and `javascript:` links.

**Why:** executable content has no use in the product and never reaches storage, documentation examples in code stay untouched, and the user knows what is removed before it happens. The text-only viewer is defence in depth.

### Supported Markdown

The text without front matter is parsed with markdown-it-py (CommonMark, tables enabled) and split as at ingestion ([Ingestion](#ingestion)).

* **Supported:** paragraphs, ATX headings outside block quotes and lists, block quotes, lists whose items hold one block at most, thematic breaks, and any inline Markdown. Syntax outside CommonMark (footnotes, math, admonitions) is read as the paragraph text it is.
* **Unsupported**, everything else: code blocks, tables, HTML blocks and comments, setext headings, headings inside block quotes or lists, nested lists, list items with several blocks, link reference definitions, and any character that is not printable but the line break. This is a list of what is allowed, so an element nobody thought of is refused too.
* **Check of the split.** The Chunks must hold, in order, every character of the text that is neither whitespace nor part of a heading line. A split that would lose, add or move text is refused, naming the line where the text first differs.
* Unsupported Markdown refuses the file with code `unsupported_markdown` and a message naming each kind of element with its lines, for example: "This file contains Markdown that is not supported yet: fenced code block (line 5), table (lines 12, 30). Remove or rewrite these parts and upload the file again." Nothing is kept: neither a Document nor a Pending Upload.

These limits are FM-36 to FM-50 in the [failure-mode catalogue](failure-modes.md), so that a later phase can lift them.

**Why:** LangChain's `MarkdownHeaderTextSplitter` reads the text line by line without parsing Markdown: it strips every line, also inside code blocks, takes any line starting with `#` and a space for a heading, also inside a code block or comment, and misses setext headings and headings inside block quotes or lists. A false heading files every following Chunk under a wrong heading path. Refusing what it cannot handle keeps the splitting to library code and turns silent damage into a clear message. The cost: many technical documents are refused, a Chunk's text is not an exact passage of the Document, and a refused file must be uploaded again once its Markdown is supported.

### Duplicates

The Fingerprint is computed on the sanitized text, front matter included:

1. Decode as strict UTF-8.
2. Remove a leading BOM.
3. Replace `\r\n` with `\n`.
4. Strip spaces and tabs at the end of every line.
5. Apply Unicode NFC normalization.
6. SHA-256 of the UTF-8 bytes.

It is stored in a `UNIQUE` column with a `fingerprint_version`. A unique-constraint violation means Duplicate, refused with "Same content as *X*, uploaded on *date*". Deleting a Document frees its Fingerprint. Near-duplicates (a small edit) are not detected.

**Why:** the same content saved by different editors differs only in BOM, line endings, trailing whitespace or Unicode form; an exact hash of the normalized text is deterministic and explainable, the database constraint settles concurrent identical uploads (FM-07), and `fingerprint_version` allows changing the rules and recomputing. No library does this normalization and hashing in one step, so it is the standard library plus a few lines.

### Front matter

* A valid YAML block (`---` … `---`) at the very start of the file is parsed and stored apart from the indexed text.
* A string `title` in it is the Document's display title; otherwise the file name is.
* The document view shows the front matter.
* Invalid YAML is ordinary text: it stays in the indexed content and the upload proceeds.

**Why:** metadata keys and values rarely answer Questions but often match queries spuriously, while a title helps users recognise Documents. Questions about front-matter values (for example tags) cannot be answered.

## Upload flow

```mermaid
sequenceDiagram
  participant U as User
  participant A as api
  participant DB as postgres
  participant T as temporal
  participant W as worker
  U->>A: upload file.md
  A->>A: validate, parse, find script elements
  A->>A: split the text without scripts
  alt unsupported Markdown
    A-->>U: rejected, naming elements and lines
  end
  alt scripts found
    A->>DB: store Pending Upload (expires in 1h)
    A-->>U: confirm removal?
    U->>A: continue
  end
  A->>A: sanitize, fingerprint
  A->>DB: BEGIN, insert Document (pending)
  A->>T: start IngestDocument (recorded)
  A->>DB: COMMIT
  A-->>U: Document pending
  T->>W: activity tasks
  W->>DB: split, embed, index, status indexed
  W->>T: activity completed
```

The api checks an upload in this order, so a file gets the first refusal that applies: validation, script detection and removal, supported Markdown, the Fingerprint of the sanitized text (front matter included), Duplicate (refused before asking about scripts), same-name conflict, then the Pending Upload or the insert. The insert is `INSERT … ON CONFLICT (fingerprint) DO NOTHING`: a concurrent identical upload waits on the unique index, inserts nothing and is refused as a Duplicate (FM-07).

## Document lifecycle

Upload, list, delete and a guided replace; Documents have no versions.

* **Upload** creates a Document `pending`; the worker moves it to `processing`, then `indexed`, or `failed` with a reason ([Ingestion](#ingestion)).
* **List** shows every Document with its status and failure reason; failed or stuck Documents offer **Retry**, and the list offers **Retry all failed**.
* **Same name.** Uploading a file named like a Document asks "A document named X already exists. Replace it?" with **Replace** and **Keep both**.
* **Replace** explains in a dialog that the current Document is deleted, the new file indexed, and past Answers will show it as deleted; then it deletes and uploads in one transaction.
* **Delete** asks for confirmation, stating how many Answers cite the Document, and removes in one transaction its text, Chunks and vectors, record-manager entries and the excerpts stored with past Citations.
* Past Answers keep their text. A Citation of a deleted Document shows a "Deleted document" label whose popover gives the deletion date, and a Conversation that cites one shows an alert with **Ask again with current documents**.
* The Documents page has a help panel explaining that there are no versions and how to update a Document.

**Why:** a small, explainable set of operations covers updating a Document without version history; deleted content can no longer be retrieved or quoted from stored excerpts, while Conversations stay readable and the UI explains consequences before they happen. Past Answer text may still paraphrase deleted content; the label makes that visible.

## Ingestion

Each try of the `ingest_document` activity ([Jobs](#jobs)) has three steps:

1. **Start.** One transaction moves the Document from `pending` (or `processing`, after a crash) to `processing`. A Document that is `indexed` or `failed`, or was deleted, is skipped.
2. **Index.** The text is split into Chunks by LangChain's `MarkdownHeaderTextSplitter` and `RecursiveCharacterTextSplitter` (1,500 characters, no overlap; [Supported Markdown](#supported-markdown)), embedded with `gemini-embedding-001` in 768 dimensions ([Models](#models)) and written to `chunks` by `PGVectorStore` (with `content_tsv` for full-text search) through LangChain's indexing API (`index(..., cleanup="incremental")`) and `SQLRecordManager`, on the same PostgreSQL. A Chunk's id is derived from the SHA-256 of its text and metadata, and the record manager's group is the Document id, so indexing again writes nothing new. Chunk metadata: `document_id` (a column) and `heading_path`. Text with Markdown the splitter does not handle, or whose split would lose or change text, is refused before anything is embedded (FM-45).
3. **Finish.** The Document becomes `indexed`, unless it was deleted or reset by Retry meanwhile.

Text that cannot be split or a rejection of the content by Gemini (an HTTP client error other than 408 or 429) fails the Document at once: the activity raises a non-retryable error whose message is the failure reason. Any other error is transient, and Temporal tries again as [Jobs](#jobs) describes.

The splitter writes a Chunk's heading path (`Installation › Requirements`) from the headings it records; the headings are in the heading path, not in the embedded text, and a long one-line paragraph is cut in the middle of a sentence.

**Why:** `PGVectorStore` keeps text, vectors and full-text search in the PostgreSQL that already holds the Documents, so there is one datastore to back up and migrate and deletions are transactional. LangChain's indexing API makes indexing again (a retry, a try repeated after a crash) idempotent and never leaves duplicate or orphan Chunks. `langchain-postgres` is still versioned 0.0.x, so its version is pinned and the integration is tested against a real PostgreSQL.

## Documents api

Routes under `/api`, described in the OpenAPI document at `/api/openapi.json`. Refusals answer a JSON body with a `code` and a `message` written for the user.

| Route | Purpose |
|---|---|
| `GET /documents` | Every Document with its status, newest first; `retryable` marks failed and stuck ones. |
| `POST /documents` | Upload a file: 201 with the Document, or 202 with a Pending Upload when it has `<script>` elements. A file with Markdown that is not supported yet is refused (`unsupported_markdown`, 422). A file named like an existing Document is refused (`name_conflict`) unless `keep_both` is set. |
| `GET /documents/{id}` | A Document with its text, front matter and the number of Answers citing it. |
| `DELETE /documents/{id}` | Delete the Document, its Chunks and record-manager entries, and clear the excerpts of the Citations to it, in one transaction. |
| `POST /documents/{id}/replace` | Delete the Document and upload a file in its place, in one transaction. |
| `POST /documents/{id}/retry`, `POST /documents/retry-failed` | Start the ingestion of failed (or stuck) Documents again. |
| `POST /pending-uploads/{id}/confirm`, `DELETE /pending-uploads/{id}` | Store the Pending Upload without its scripts, or discard it. |
| `GET /documents/{id}/passages/{chunk_id}` | Where a Chunk (a cited passage) lies in the Document's text: `start` and `end` in code points, and its heading path. The Chunk is found by its characters that are not whitespace (FM-46); `passage_not_found` (404) when it is not the Document's or its text is not there (FM-58). |
| `GET /conversations` | The 50 most recently active Conversations that have a stored message, with their titles. |
| `GET /conversations/{id}` | A Conversation's title and dates; `conversation_not_found` (404) before its first Question, `conversation_deleted` (404) once deleted. |
| `DELETE /conversations/{id}` | Delete a Conversation ([Conversation deletion](#conversation-deletion)): stop its running answer, then remove its messages, Citations, runs and stored events in one transaction, keeping only its id as a tombstone. 404 `conversation_not_found` or `conversation_deleted` (FM-62). |

Every request counts against per-IP [rate limits](#rate-limits). Each response carries an `X-Request-ID` header, also written in the api's JSON logs.

### Rate limits

* The api counts requests per client address with the `limits` library's moving-window strategy and in-memory asynchronous storage, through a FastAPI dependency of our own: the counters live in the api process and reset when it restarts.
* Two scopes, in the `limits` notation (`30/minute`): `RATE_LIMIT_API` (default `600/minute`) for every route under `/api`; `RATE_LIMIT_UPLOADS` (default `30/minute`) for the routes that create or reset Documents and so lead to embedding calls (upload, replace, confirm a Pending Upload, retry, retry all failed), which also count against the first scope.
* `/healthz`, `/readyz` and the OpenAPI document are not limited.
* A refused request gets HTTP 429 with a `Retry-After` header and a message telling the user how long to wait (FM-31).
* The client's address comes from `X-Forwarded-For`, set by Caddy, which ignores the incoming header by default. In the compose stack only Caddy and the other services reach the api, so uvicorn trusts the header from any peer (`FORWARDED_ALLOW_IPS=*`); the application default stays `127.0.0.1`. The api's port is never published beyond `127.0.0.1` ([`deployment.md`](deployment.md#configuration)).

**Why:** without authentication, one client must not exhaust the paid, rate-limited model quota or the api for everyone else. A small, MIT-licensed, maintained library in the api process needs no extra service for a single-instance stack, and its dependency is a typed callable tested without a server. Several api replicas would multiply the limit (shared storage would then be a configuration change plus a service), and clients behind one NAT share a limit.

## Frontend

A single-page React application (`apps/frontend/`) built from Cloudscape components ([Design system](#design-system)) and served by Caddy, which answers every path that is not a file with `index.html`.

| Path | Page |
|---|---|
| `/` | Redirects to `/chat`. |
| `/chat` | Starts a Conversation: redirects to `/chat/<new UUID>`; the first Question creates it. |
| `/chat/:conversationId` | A Conversation: its Questions and Answers streamed with `useStream` and `HttpAgentServerAdapter` ([Streaming](#streaming)), each Answer with its citation popovers, Answer Status, model name and, when it cites a deleted Document, an alert with **Ask again with current documents** (FM-29); **Delete** with a confirmation dialog, after which a new Conversation opens; a help panel. A deleted Conversation, opened from an old link or shown again in another tab, says "Conversation deleted" (FM-63, FM-64). |
| `/documents` | The Library: upload, statuses, Retry, Retry all failed, Replace and Delete, with a help panel. Titles open the document view. |
| `/documents/:documentId` | A Document: details, front matter and its text as written (Markdown and HTML shown as text, never rendered); `?passage=<chunk id>` highlights a cited passage and scrolls to it. |

* **Routing.** React Router; the side navigation follows links without reloading the page and lists the recent Conversations. The chat page, with LangChain's streaming client, is a separate bundle loaded when a Conversation opens.
* **Uploads.** A refused upload opens the dialog its `code` asks for: a Pending Upload (202) the scripts dialog, `name_conflict` the Replace / Keep both dialog, `duplicate` the duplicate dialog; any other refusal is a notification with the api's message.
* **Tests.** Vitest with Testing Library and Cloudscape's test utilities, against an in-memory fake of the api's routes (`tests/fakeApi.ts`), 100% coverage. The chat page runs LangChain's real `useStream` against an in-memory fake of the thread routes (`tests/fakeThreads.ts`). Screenshot and end-to-end tests: [`development.md`](development.md#tests).

### Design system

The UI is built from Cloudscape components, layout components (`SpaceBetween` and the like) and design tokens only; it is customised only through tokens. Its generative-AI patterns (chat bubbles, prompt input, loading states, sources and inline citations) are used for the chat; the Answer Status is composed from popovers and status indicators, which Cloudscape has no dedicated component for.

**Why:** a mature, accessible, Apache-licensed React system with ready patterns for generative-AI chat, whose spacing and tokens leave little room for ad-hoc styling: the UI looks consistent and professional rather than generic. It looks like an AWS console product.

### API client

* `python -m base_langchain_rag.api.openapi PATH` writes the api's OpenAPI document with placeholder settings and fake models, without any service, credential or network. Operation ids are the route functions' names (`list_documents`).
* `apps/frontend/openapi.json` (the document) and `apps/frontend/src/api/schema.ts` (types generated by `openapi-typescript`) are committed; `npm --prefix apps/frontend run generate:api` regenerates both, and `apps/frontend/scripts/generate-api-types.ts` maps `format: binary` to `Blob`, so uploads are typed as files.
* The pre-push hook `api-client` and a CI step regenerate both files and fail when they change.
* Requests go through `openapi-fetch`; any refusal becomes an `ApiError` carrying the api's `code` and user-facing `message` (FM-57 for answers that are not refusals). Request code is written by hand on top of the typed client.
* `openapi-typescript` 7 declares a peer dependency on TypeScript 5; an npm `overrides` entry lets it use the project's TypeScript 6, until it supports it officially.

**Why:** a changed route or schema that the frontend does not follow fails the type check. Only types are generated and the runtime is a small library, so no generated code escapes linting; when chosen, its dependency tree had no known vulnerability, while `@hey-api/openapi-ts` pulled in dependencies with critical advisories.

### Client state

Server state is held by TanStack Query (the Library, Documents, Passages, Conversations) and by `useStream` (Answers). TanStack Query caches the list of Documents and reads it again every 2 seconds while a Document is `pending` or `processing`, and after every change. Client state (an open dialog, a busy action, the help panel, the Question being typed, notifications) stays in components and contexts; there is no client state library. A test that must start from a given state seeds TanStack Query (`queryClient.setQueryData`).

**Why:** a store such as Redux would not remove the tests' fakes, since the data still comes from the api's requests, and it would add a second cache to keep consistent with the server. Client state that grows and is shared across pages would need a context, or this rule revisited.

## Question flow

```mermaid
flowchart LR
  q[Question] --> rewrite{follow-up?}
  rewrite -->|yes| rw[rewrite<br/>standalone query]
  rewrite -->|no| ret
  rw --> ret[retrieve<br/>hybrid search + cutoff]
  ret -->|nothing above cutoff| nf[Not found]
  ret --> gen[generate<br/>answer with n citations]
  gen --> val[validate citations]
  val --> st[Supported / Unsupported / Not found]
```

The graph (`base_langchain_rag.rag`) is a LangGraph `StateGraph` with at most two LLM calls per Question:

1. **rewrite** runs only when the Conversation has earlier turns. It sends the last three turns and the Question to the chat model and gets back a standalone query. It is tagged `nostream`, so its tokens never reach the user.
2. **retrieve** runs hybrid search with the [retrieval cutoff](#retrieval). If no Chunk is left, **abstain** answers "Not found in your documents." without calling the model.
3. **generate** sends the Chunks to the chat model as numbered, escaped `<source>` elements inside the user message; the system message declares them data, never instructions. The model cites them with `[n]` markers, or replies exactly "Not found in your documents." when they lack the answer.
4. The [Answer Status](#answer-status) follows from the markers.

Both `generate` and `abstain` end with an `answer` event on LangGraph's custom stream channel: the status, the model name and every Citation (marker, Chunk and Document ids, title, heading path, excerpt), streamed as described under [Streaming](#streaming). The [models](#models) are the chat model and the embeddings of the Chunks.

**Why:** a fixed path with at most two LLM calls gives predictable latency and cost, lets citations and the Answer Status be enforced deterministically, makes every Question testable with fake models, and traces each step separately; the rewrite step makes follow-up Questions work. LangChain describes this two-step pattern as the high-control option for documentation Q&A. The system cannot decide to search several times for a complex Question.

### Retrieval

Hybrid search with `PGVectorStore` and `HybridSearchConfig` (langchain-postgres): a vector search (HNSW index, cosine similarity) and a PostgreSQL full-text search (`content_tsv`, `plainto_tsquery`: a Chunk containing every word of the query), 20 candidates each. The fusion function, the configuration's extension point, applies the **retrieval cutoff** before fusing:

* A vector result passes if its cosine similarity is at least `RETRIEVAL_MIN_SIMILARITY` (default 0.60); every full-text result passes.
* The library's `reciprocal_rank_fusion` orders the rest, and at most `RETRIEVAL_TOP_K` (default 6) Chunks of `indexed` Documents are kept.
* Each search builds its own `HybridSearchConfig`: `PGVectorStore` writes the query into the configuration it receives, so a shared one would keep the first Question's full-text query (FM-25).
* A Question whose Chunks pass the cutoff but do not answer it is caught by the model's Abstention.

The default threshold was measured with `gemini-embedding-001` at 768 dimensions on sample passages: Questions the text answered scored 0.68 to 0.84, unrelated ones 0.42 to 0.55, Questions on the same topic that the text did not answer 0.70 to 0.73. It depends on the embedding model and the documents: check it on a deployment's own Questions ([`evals.md`](evals.md)).

**Why:** exact matches of names, codes and identifiers need keyword search next to semantic similarity. Reciprocal rank fusion scores only ranks, so the first Chunk of an unrelated Question scores like the first of a relevant one; filtering on similarity before the fusion ends unrelated Questions as Not found with one query embedding and no chat-model call, while keyword matches still pass. Long natural-language Questions rarely match on keywords alone, and a short Question of common words can; the Abstention and citation validation remain as safeguards.

### Answer Status

Every Answer gets an Answer Status, computed from its `[n]` markers, which may be single (`[1]`), adjacent (`[1][3]`) or grouped (`[1, 3]`):

| Status | Condition |
|---|---|
| **Not found** | No Chunk passes the retrieval cutoff, or the model replies "Not found in your documents." (an Abstention). |
| **Supported** | At least one marker, and every marker numbers a Chunk retrieved for this Question. |
| **Unsupported** | Anything else: no marker, or a marker that numbers no retrieved Chunk. The Answer is shown with a warning. |

The UI also shows the model that wrote the Answer and invites the user to check the cited sources.

**Why:** the status describes this Answer, is deterministic and is tested exactly, and never presents an unsupported Answer as reliable; no recognised standard defines a numeric reliability threshold to calibrate against. Citations prove provenance, not entailment: a cited Chunk may still not support the sentence that cites it.

### Conversations

 A Question and its Answer are stored together once the graph has answered, in one transaction, with the Answer's Citations (`conversations`, `messages`, `citations`; no LangGraph checkpointer). A Conversation is created when its first Question starts, titled with that Question's first line. The cited Documents are locked against deletion until the commit (`FOR KEY SHARE`); a Citation of a Document deleted meanwhile is stored as a deleted-document Citation (FM-28). A Question the graph could not answer is not stored: an exhausted AI quota is reported as "The AI service quota is exhausted, try again later" (FM-32). Questions are at most 2,000 characters (FM-53). Storing an Answer locks the Conversation (`FOR KEY SHARE`), so none is stored in a Conversation deleted meanwhile. Runs are traced to LangSmith only when `LANGSMITH_TRACING` is `true` ([Observability](#observability)).

**Why:** Conversations are domain data (Citations, deleted-document markers) and belong in the application's own schema, not in a LangGraph checkpointer.

### Conversation deletion

* `DELETE /conversations/{id}` removes, in one transaction, the Conversation's messages, their Citations, its runs and their stored events. The `conversations` row stays as a tombstone: `deleted_at` is set and the title is cleared. An unknown id is a 404 `conversation_not_found`; a deleted one is a 404 `conversation_deleted`.
* A running answer is cancelled, not waited for: its task in the api process stops, and with it the model call; the run fails with "This conversation was deleted." (FM-61), then the deletion proceeds.
* Open event streams of the thread are closed by the server; the client's reconnection gets a 404 `conversation_deleted` and stops retrying (FM-64).
* Every route of a deleted thread answers 404 `conversation_deleted` and `run.start` is refused, so a stale tab cannot recreate it (FM-63). `GET /conversations/{id}` lets the chat page say the Conversation was deleted for old links.
* The chat page offers **Delete** with a confirmation dialog; afterwards it opens a new Conversation and drops the entry from the navigation.

**Why:** deleted Questions and Answers must not stay stored, while an old link or another tab must tell a deleted Conversation from a new one, whose id the browser chooses. Deleting never waits for an answer, and no client waits forever on a thread that no longer exists. One row per deleted Conversation is kept for good, and traces already sent to LangSmith expire only with its retention.

## Streaming

Answers stream to the browser over the subset of the Agent Protocol that LangChain's `HttpAgentServerAdapter` uses; the code is in `base_langchain_rag.streaming`. A thread is a Conversation with the same id, chosen by the client; the first Question creates it.

| Route (under `/api`) | Purpose |
|---|---|
| `POST /threads/{id}/commands` | `run.start` with a human message in `input.messages` asks a Question and answers `{"type": "success", "result": {"run_id": ...}}`. Refusals are protocol errors with a message for the user: `invalid_argument` (empty, too long or no human message, FM-53; a deleted Conversation, FM-63), `not_supported` (another Question of the Conversation is being answered, FM-55), `unknown_command` (any other command). |
| `POST /threads/{id}/stream/events` | Server-sent events (`event: message`, `id:` the event id) of the thread after `since`, then live ones; filtered by `channels`, `namespaces` and `depth`. A keep-alive comment is sent every 15 seconds of silence. The stream ends only when the Conversation is deleted (FM-64); a deleted thread's stream is a 404 `conversation_deleted`, which ends the client's reconnections. A thread that does not exist yet streams the events of its first run: the client subscribes to a new Conversation before asking (LangChain's adapter reads a missing thread's state as empty, not as missing: `HttpAgentServerAdapter.getState` returns `null` on a 404, so the SDK's own deferral for missing threads never starts). |
| `GET /threads/{id}/state`, `POST /threads/{id}/history` | The thread state: `values.messages` (LangChain message dictionaries, with the stored ids), `values.answers` (status, model name and Citations of each Answer, by message id) and `next`, which is non-empty while a Question is being answered. History holds only the current state. 404 `conversation_deleted` for a deleted Conversation. |

A **run** answers one Question:

1. `run.start` stores the run (`stream_runs`) and its first events in one transaction, then answers in a task of the api process.
2. The graph runs with `astream_events(version="v3")`. Only the Answer's tokens leave the server, as `messages` events whose message id is the id the Answer will be stored with; the graph's state (retrieved Chunks, history) does not. An Abstention that no model wrote is streamed as a whole message.
3. The graph's final event goes out on the custom channel `answer` (`custom:answer`): status, model name and Citations, with the message id.
4. The Question and Answer are stored; a `values` event carries the stored thread (a Citation of a Document deleted meanwhile has no Document fields), then `lifecycle` `completed`.

Any failure ends the run with `lifecycle` `failed` and an `error` for the user, and stores no message: quota exhausted (FM-32), no answer after 180 seconds (FM-54), the api stopping (FM-56), or any other error ("The question could not be answered. Please try again.").

Every event is stored in `stream_events` before subscriptions are woken, and a subscription reads the stored events after its cursor, so a client that reconnects with the last sequence number it saw misses nothing and gets nothing twice (FM-33). Sequence numbers grow across the runs of a Conversation; only the latest run and its events are kept. Event ids are `<run id>:<seq>`, and `synth:<run id>:<seq>` for the `lifecycle` events the server writes. The thread state's `created_at` is when its values were taken: the client skips replayed events older than that.

Runs live in the api process, which therefore runs as a single process (like the [rate limits](#rate-limits)). At shutdown the running answers fail with "The service restarted before the answer was complete. Please ask again." and event streams are closed after 5 seconds; at start, the runs a crash left running fail the same way. A run that is marked running but no longer exists in the process never blocks its Conversation. Deleting a Conversation locks it, cancels its running answer, which fails with "This conversation was deleted." (FM-61), deletes it and ends its subscriptions.

The streaming code is isolated in `base_langchain_rag.streaming`, and the LangChain package versions are pinned: event streaming v3 is still marked experimental. LangChain's `streaming-cookbook` example `python/react-custom-backend` is the implementation guide; it keeps threads in memory, which PostgreSQL replaces here.

**Why:** LangChain recommends event streaming for frontends and documents `HttpAgentServerAdapter` as the transport for a custom HTTP backend, so the frontend uses the official `useStream` hook instead of a hand-written parser, on the project's own FastAPI service without a hosted or licensed LangGraph server. Storing runs and events lets Conversations survive restarts and clients rejoin a running answer. There is no official Python package for the protocol, so the server side is a small implementation of our own.

## Observability

* **Tracing.** LangSmith traces every graph run when `LANGSMITH_TRACING` is `true` (with `LANGSMITH_API_KEY`; the EU endpoint is the documented default). It is off by default, and the application works the same with it off. Traces contain document text and Questions and leave the deployment ([`deployment.md`](deployment.md#tracing-with-langsmith)).
* **Logs.** Every service logs JSON to standard output; api lines carry the request id.
* **Health.** Docker healthchecks and the api's `/healthz` and `/readyz` ([Health](#health)).

**Why:** LangSmith traces LangChain and LangGraph natively, showing each step with its inputs and outputs, with no service to operate; operators decide whether their data may leave the deployment. Self-hosting LangSmith needs an Enterprise plan.

## Evaluations

Evaluations are not a service and the repository holds no evaluation suite. With tracing on, every graph run carries the metadata `thread_id` (the Conversation's id), `question_id` and `answer_id`, and answer quality is evaluated in LangSmith on those traces. Details: [`evals.md`](evals.md).

**Why:** answer quality and corpus-dependent settings such as the similarity cutoff are meaningful only on a deployment's own documents and Questions. A suite in the repository scored one public corpus, with too few Questions for its deltas to rise above a non-deterministic judge's noise, and publishing its reports needed a long-lived token. The repository therefore carries no regression signal or score history for answer quality.
