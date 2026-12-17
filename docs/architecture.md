# Architecture

What base-langchain-rag does, how, and why: each rule here is in force, and its reason follows it (**Why**). How the project is developed is in [`development.md`](development.md); how this documentation is kept is in [Documentation of decisions](development.md#documentation-of-decisions).

## Scope

* **Markdown only.** Users upload Markdown files (`.md`, `.markdown`); the uploaded file is the Document itself, with no conversion step ([Uploads](#uploads)).
* **English.** Documents and Questions are expected in English; prompts are written for English. Documents or Questions in other languages may retrieve poorly, and this is not tested.
* **One library, one user, no authentication.** All Documents form one shared Library; access is restricted at the network level ([`deployment.md`](deployment.md)).
* **Caddy in front.** The app serves plain HTTP on the stack's network; Caddy, in the stack, is the only entrypoint and terminates TLS ([TLS](deployment.md#tls)).

**Why:** one input format keeps ingestion small and fully testable, and what users see in the document view is exactly what is indexed and cited. One language lets prompts and evaluations be tuned for it and gives the widest choice of models and evaluators. A proxy in the stack makes development, CI and production run the same way, TLS included, without depending on what the host provides.

## Services

```mermaid
flowchart LR
  user([Browser]) -->|HTTP or HTTPS| caddy[caddy<br/>TLS, body limit]
  caddy --> app[app<br/>NestJS: API, SSE, client,<br/>ingestion, RAG graph]
  app --> pg[(postgres<br/>pgvector + full-text)]
  app -->|ingest queue, Pending Uploads| redis[(redis)]
  app --> gemini[[Gemini API]]
  app -.->|optional traces| langsmith[[LangSmith]]
```

| Service | Role |
|---|---|
| `caddy` | `caddy:2.11-alpine`, the only published service ([`infra/caddy/Caddyfile`](../infra/caddy/Caddyfile)): automatic TLS for `SITE_ADDRESS` (plain HTTP on `:80` by default), HTTP/2 and HTTP/3, compression, bodies over 6 MB refused, `X-Forwarded-For` and `X-Forwarded-Proto` set from the connection, Server-Sent Events streamed unbuffered. `/healthz` and `/readyz` stay internal. |
| `app` | One NestJS process (`apps/app/`): the API under `/api`, answers streamed as Server-Sent Events, the built client, the ingest queue's processor and the RAG graph. Migrations run when it starts. `/healthz` and `/readyz` are at the root. |
| `postgres` | `pgvector/pgvector:pg17`. Documents, Chunks with their vectors, Conversations with their messages and Citations. |
| `redis` | Redis 8 with append-only persistence and no eviction: the `ingest` queue and the Pending Uploads. |

The stack is portable containers orchestrated with docker compose, on any Linux host with Docker ([`deployment.md`](deployment.md)); application code has no binding to a cloud provider, and PostgreSQL can be replaced by a managed one through configuration. The app runs as a single process: rate limits and running answers live in its memory ([Rate limits](#rate-limits), [Streaming](#streaming)).

**Why:** the same images run on a developer machine, in CI and on any host, so the local environment equals production and integration tests run against what ships. One process with in-process background work needs no broker, worker, scheduler or migration service to operate. Scaling beyond one process would need shared rate-limit storage and a shared run registry. Caddy is the proxy because it obtains and renews certificates by itself, streams Server-Sent Events and ignores forged forwarding headers by default, and needs a configuration of a few lines (Apache-2.0, small image); Traefik needs a buffering middleware to limit bodies, and nginx a separate module for certificates. Backups and host security are the operator's.

### Framework modules

Everything that is not business logic is an official NestJS module, configured in `apps/app/src/server/app.module.ts` and `infrastructure.ts`; this documentation states the rule and names the module instead of describing its mechanism.

| Concern | Module |
|---|---|
| Configuration, validated at start | `@nestjs/config` with a `class-validator` schema (`config/environment.ts`, FM-65) |
| Request validation and error bodies | the global `ValidationPipe` with DTOs, and one exception filter answering `{code, message}` |
| Database and migrations | `@nestjs/typeorm`, migrations run at start (`migrationsRun`) |
| Background work | `@nestjs/bullmq` on Redis ([Ingestion](#ingestion)) |
| Pending Uploads | `@nestjs/cache-manager` with a Redis store and a TTL ([Scripts](#scripts)) |
| Rate limits | `@nestjs/throttler` ([Rate limits](#rate-limits)) |
| Health | `@nestjs/terminus` ([Health](#health)) |
| OpenAPI document | `@nestjs/swagger` with its CLI plugin ([API client](#api-client)) |
| Serving the client | `@nestjs/serve-static` |
| Notices between modules | `@nestjs/event-emitter` ([Conversation deletion](#conversation-deletion)) |
| Streaming and shutdown | Nest's `@Sse` and shutdown hooks ([Streaming](#streaming)) |
| Logs | Nest's `ConsoleLogger` in JSON |

**Why:** framework modules are maintained, documented and tested by others; hand-written infrastructure is code to review, test and document here. A concern no module covers is business logic and is ours.

### Health

`@nestjs/terminus` serves `/healthz` (the process answers; the compose healthcheck) and `/readyz`, which pings the database and Redis within `READINESS_TIMEOUT_SECONDS` and answers 503 naming the failed checks (FM-24, FM-35). Neither is rate-limited or listed in the OpenAPI document. `postgres` and `redis` have their own compose healthchecks (`pg_isready`, `redis-cli ping`).

## Models

* **Chat model.** `CHAT_MODEL` (default `google-genai:gemini-3.5-flash-lite`, in LangChain's `<provider>:<model>` notation) rewrites follow-up Questions and writes the Answers. It is built with LangChain's `initChatModel` when the app starts, so an unknown provider or a missing integration package stops the app at once. Another provider needs only its LangChain integration package and credentials.
* **Embeddings.** `GoogleGenerativeAIEmbeddings` with `gemini-embedding-001` and `outputDimensionality: 768`, for Chunks and Questions alike: one instance, provided by `ai/ai.module.ts` to the ingestion and the retrieval. A subclass makes a failed batch fail instead of returning empty vectors. The embedding model is not configurable: vectors of different models or sizes cannot be compared, and changing it means re-indexing every Document.
* Document text, Questions and retrieved Chunks are sent to Google ([`deployment.md`](deployment.md#gemini-api-key-and-data-use)).

**Why:** `@langchain/google-genai` is an official, MIT-licensed LangChain integration for both chat and embeddings, and a managed API needs no GPU to operate; `initChatModel` keeps the chat provider a configuration choice. 768 dimensions fit pgvector's HNSW index limit (2,000 for `vector`) and halve storage compared with 1,536, and `gemini-embedding-001` is trained to be truncated (Matryoshka representation), so they keep most of the quality.

### Fake models

`FAKE_AI_MODELS` (default `false`) makes the app use deterministic fake models, for the end-to-end tests ([`development.md`](development.md#tests)):

* Embeddings are LangChain's `SyntheticEmbeddings` (768 dimensions, derived from the letters of the text); the chat model is `FakeChatModel` (`apps/app/src/server/ai/chat-model.fake.ts`): the rewrite step gets the last Question back, the answer step a fixed Answer citing `[1]`, streamed word by word. Answers show the model name `fake-chat-model`.
* A short Question and a Chunk score far below the [retrieval cutoff](#retrieval), so a Chunk passes only by full-text match: a Question whose words are all in a Chunk gets a Supported Answer, any other is Not found. Tests choose their Questions accordingly.
* Everything else is real: the RAG graph, citation validation, storage, streaming, ingestion.
* The app logs a warning at start when the setting is on. Only the CI end-to-end job sets it; compose passes it through, empty by default, and `GOOGLE_API_KEY` is then not needed (FM-65).

**Why:** every chat scenario runs end to end on every push, with the real services and no AI credential or quota in CI. A deployment that sets the variable answers with fakes; the default, the warning and the visible model name guard against it.

## Uploads

The app checks an upload against the rules below, in the order given under [Upload flow](#upload-flow); the same-name check is part of the [Document lifecycle](#document-lifecycle).

### Validation

| Rule | Message |
|---|---|
| Extension is `.md` or `.markdown` (case-insensitive) | "Not a Markdown file" |
| Size ≤ 5 MB | "File exceeds 5 MB" |
| Not empty (after removing a BOM and whitespace) | "File is empty" |
| No NUL bytes | "File contains binary data" |
| Decodes as strict UTF-8 (a UTF-8 BOM is allowed) | "File is not UTF-8 encoded" |

Multer's `fileFilter` refuses a file that is not Markdown before reading it and stops reading beyond 5 MB, which `ParseFilePipe` refuses as too large (`documents/markdown-file.pipe.ts`); the others read the content.

**Why:** invalid input is refused with a message the user can act on, and each rule maps to one failure-mode test.

### Scripts

* The app parses the file with `markdown-it` (CommonMark) and finds `<script>` elements in raw HTML only, not in code blocks or inline code. Matching is case-insensitive and covers attributes and self-closing forms.
* A file with scripts becomes a **Pending Upload**, and nothing is indexed. The response asks: "This file contains N `<script>` elements (lines …). They will be removed before upload. Continue?". An unclosed `<script>` extends to the end of the file under CommonMark rules, so the dialog states how many lines will be removed.
* **Continue** stores only the sanitized text, on which the Fingerprint is computed. **Cancel** discards the Pending Upload. Pending Uploads live in the Redis cache with a one-hour TTL: an unanswered one disappears by itself, and confirming it afterwards is refused (FM-11). A confirmed or cancelled one leaves a tombstone until then, so a second answer is `pending_upload_not_found` (404).
* The document view shows raw HTML as text, never rendered, which also neutralises `onerror` attributes, `<iframe>` and `javascript:` links.

**Why:** executable content has no use in the product and never reaches storage, documentation examples in code stay untouched, and the user knows what is removed before it happens. The text-only viewer is defence in depth.

### Supported Markdown

The text without front matter is parsed with markdown-it (CommonMark, tables enabled) and split as at ingestion ([Ingestion](#ingestion)).

* **Supported:** paragraphs, ATX headings outside block quotes and lists, block quotes, lists whose items hold one block at most, thematic breaks, and any inline Markdown. Syntax outside CommonMark (footnotes, math, admonitions) is read as the paragraph text it is.
* **Unsupported**, everything else: code blocks, tables, HTML blocks and comments, setext headings, headings inside block quotes or lists, nested lists, list items with several blocks, link reference definitions, and any character that is not printable but the line break (named from a fixed table, any other as `control`). This is a list of what is allowed, so an element nobody thought of is refused too.
* **Check of the split.** The Chunks must hold, in order, every character of the text that is neither whitespace nor part of a heading line. A split that would lose, add or move text is refused, naming the line where the text first differs.
* Unsupported Markdown refuses the file with code `unsupported_markdown` and a message naming each kind of element with its lines, for example: "This file contains Markdown that is not supported yet: fenced code block (line 5), table (lines 12, 30). Remove or rewrite these parts and upload the file again." Nothing is kept: neither a Document nor a Pending Upload.

These limits are FM-36 to FM-50 in the [failure-mode catalogue](failure-modes.md), so that a later phase can lift them.

**Why:** LangChain.js has no Markdown header splitter, so the split is a line-by-line port of LangChain Python's `MarkdownHeaderTextSplitter`, which reads plain text with ATX headings correctly and little else; markdown-it is used only for the allow-list and the check of the split. Refusing what it does not handle keeps it small and turns silent damage (a false heading files every following Chunk under a wrong heading path) into a clear message. The cost: many technical documents are refused, a Chunk's text is not an exact passage of the Document, and a refused file must be uploaded again once its Markdown is supported.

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

* A valid YAML 1.1 block (`---` … `---`, read with the `yaml` library) at the very start of the file is parsed and stored apart from the indexed text.
* A string `title` in it is the Document's display title; otherwise the file name is.
* The document view shows the front matter.
* Invalid YAML is ordinary text: it stays in the indexed content and the upload proceeds.

**Why:** metadata keys and values rarely answer Questions but often match queries spuriously, while a title helps users recognise Documents. Questions about front-matter values (for example tags) cannot be answered.

## Upload flow

```mermaid
sequenceDiagram
  participant U as User
  participant A as app
  participant DB as postgres
  participant R as redis
  U->>A: upload file.md
  A->>A: validate, parse, find script elements, split
  alt unsupported Markdown
    A-->>U: rejected, naming elements and lines
  end
  alt scripts found
    A->>R: cache Pending Upload (TTL 1 h)
    A-->>U: confirm removal?
    U->>A: continue
  end
  A->>A: sanitize, fingerprint
  A->>DB: insert Document (pending), commit
  A->>R: enqueue ingest job (job id = Document id)
  A-->>U: Document pending
  R->>A: ingest processor: split, embed, index
  A->>DB: Chunks, status indexed
```

The app checks an upload in this order, so a file gets the first refusal that applies: validation, script detection and removal, supported Markdown, the Fingerprint of the sanitized text (front matter included), Duplicate (refused before asking about scripts), same-name conflict, then the Pending Upload or the insert. A concurrent identical upload waits on the unique Fingerprint index, fails once the first commits, and is refused as a Duplicate (FM-07).

**Commit, then enqueue.** The Document is committed first and its ingest job enqueued after, waiting at most 5 seconds. If Redis does not take the job, the Document becomes `failed` ("The document could not be queued for indexing. Use Retry to try again.") and the user gets `ingest_not_queued` (503) (FM-16, FM-17).

**Why:** publishing a Document spans two datastores; committing first means no job ever refers to a Document that does not exist, and a failed enqueue leaves a visible, retryable Document instead of a silent one.

## Document lifecycle

Upload, list, delete and a guided replace; Documents have no versions.

* **Upload** creates a Document `pending`; ingestion moves it to `processing`, then `indexed`, or `failed` with a reason ([Ingestion](#ingestion)).
* **List** shows every Document with its status and failure reason; failed Documents, and Documents in ingestion for longer than `DOCUMENTS_STUCK_AFTER_SECONDS`, offer **Retry**, and the list offers **Retry all failed**.
* **Same name.** Uploading a file named like a Document asks "A document named X already exists. Replace it?" with **Replace** and **Keep both**.
* **Replace** explains in a dialog that the current Document is deleted, the new file indexed, and past Answers will show it as deleted; then it deletes and uploads in one transaction.
* **Delete** asks for confirmation, stating how many Answers cite the Document, and removes in one transaction its text, Chunks and vectors and the excerpts stored with past Citations.
* Past Answers keep their text. A Citation of a deleted Document shows a "Deleted document" label whose popover gives the deletion date, and a Conversation that cites one shows an alert with **Ask again with current documents**.
* The Documents page has a help panel explaining that there are no versions and how to update a Document.

**Why:** a small, explainable set of operations covers updating a Document without version history; deleted content can no longer be retrieved or quoted from stored excerpts, while Conversations stay readable and the UI explains consequences before they happen. Past Answer text may still paraphrase deleted content; the label makes that visible.

## Ingestion

Ingest jobs go through the `ingest` queue of `@nestjs/bullmq`; its processor runs in the app process, `INGEST_CONCURRENCY` Documents at a time. A job's id is its Document's id, so a Document is queued at most once at a time.

1. **Start.** The Document moves from `pending` (or `processing`, after a crash) to `processing` and its attempt is counted. A Document that is `indexed`, `failed` or gone is skipped.
2. **Index.** The text is split at ATX headings (every line stripped, blocks joined with a hard line break), then by LangChain's `RecursiveCharacterTextSplitter` (1,500 UTF-16 code units, no overlap; [Supported Markdown](#supported-markdown)), embedded ([Models](#models)) and written to `chunks` (vector and `content_tsv`) in one transaction that first deletes the Document's Chunks. Chunk metadata: `document_id` and `heading_path` (`Installation › Requirements`); the headings are in the heading path, not in the embedded text.
3. **Finish.** The Document becomes `indexed`, unless it was deleted or reset by Retry meanwhile.

Text that cannot be split (FM-45) or a rejection of the content by Gemini (an HTTP client error other than 408 or 429) fails the Document at once. Any other error (no HTTP status, 408, 429, 5xx, a timeout) is retried by BullMQ with jittered exponential backoff (half to all of 10 s × 2^(attempt − 1), at most 10 minutes), up to `INGEST_MAX_ATTEMPTS` attempts of at most `INGEST_TIMEOUT_SECONDS` each; when they run out the Document becomes `failed` with the reason. Jobs are kept in Redis: a job running when the process stopped is taken again as stalled after a restart (FM-19). A Document that cannot be failed (the database is down, FM-15) or whose job BullMQ fails for stalling too often (FM-20) stays in ingestion and offers Retry once stuck.

**Why:** ingestion calls a rate-limited model API and must run outside the request, with delayed retries; BullMQ gives retries, backoff and persistence without a broker or a worker service. Replacing the Chunks in one transaction makes indexing again (a retry, a stalled job) idempotent without a record manager. A job lost after the commit is not republished automatically: its Document shows Retry once it is stuck.

## Documents api

Routes under `/api`, described in the OpenAPI document at `/api/openapi.json` (Swagger UI at `/api/docs`). Refusals answer a JSON body with a `code` and a `message` written for the user (`apps/app/src/server/common/api-error.ts`).

| Route | Purpose |
|---|---|
| `GET /documents` | Every Document with its status, newest first; `retryable` marks failed and stuck ones. |
| `POST /documents` | Upload a file: 201 with the Document, or 202 with a Pending Upload when it has `<script>` elements. Markdown that is not supported yet is refused (`unsupported_markdown`, 422); a file named like an existing Document is refused (`name_conflict`) unless `keep_both` is set. |
| `GET /documents/{document_id}` | A Document with its text, front matter and the number of Answers citing it. |
| `DELETE /documents/{document_id}` | Delete the Document and its Chunks, and clear the excerpts of the Citations to it, in one transaction. |
| `POST /documents/{document_id}/replace` | Delete the Document and upload a file in its place, in one transaction. |
| `POST /documents/{document_id}/retry`, `POST /documents/retry-failed` | Queue failed (or stuck) Documents again. |
| `POST /pending-uploads/{pending_upload_id}/confirm`, `DELETE /pending-uploads/{pending_upload_id}` | Store the Pending Upload without its scripts, or discard it; `pending_upload_expired` (410) to confirm an unknown or expired one, `pending_upload_not_found` (404) once answered or to discard an unknown one (FM-11). |
| `GET /documents/{document_id}/passages/{chunk_id}` | Where a Chunk (a cited passage) lies in the Document's text: `start` and `end` in code points, and its heading path. The Chunk is found by its characters that are not whitespace (FM-46); `passage_not_found` (404) when it is not the Document's or its text is not there (FM-58). |
| `GET /conversations` | The 50 most recently active Conversations that have a stored message. |
| `GET /conversations/{conversation_id}` | A Conversation's title and dates; `conversation_not_found` (404) before its first Question, `conversation_deleted` (404) once deleted. |
| `DELETE /conversations/{conversation_id}` | [Conversation deletion](#conversation-deletion). |
| `POST /conversations/{conversation_id}/questions`, `GET …/events`, `GET …/messages` | Asking and streaming: [Streaming](#streaming). |

Every request counts against per-IP [rate limits](#rate-limits). Each response carries an `X-Request-ID` header.

### Rate limits

* `@nestjs/throttler` with two named throttlers, in the notation `<requests>/<second|minute|hour|day>`: `RATE_LIMIT_API` (default `600/minute`) for every route under `/api`; `RATE_LIMIT_UPLOADS` (default `30/minute`) for the routes that lead to embedding calls (upload, replace, confirm a Pending Upload, retry, retry all failed), which also count against the first. Counters are per client address across routes, in the process's memory, and reset when it restarts.
* Health routes and the OpenAPI document are not limited.
* A refused request gets HTTP 429 `rate_limited` with a `Retry-After` header and a message telling the user how long to wait (FM-31).
* The client's address is Express's `req.ip`: `X-Forwarded-For` counts only from the peers in `TRUST_PROXY`: one hop in `compose.yaml`, Caddy, which sets it from the connection (`loopback` outside compose) ([Configuration](deployment.md#configuration)).

**Why:** without authentication, one client must not exhaust the paid, rate-limited model quota or the app for everyone else. The framework's throttler needs no extra code or service for a single process; several replicas would multiply the limit (Redis storage would then be a configuration change), and clients behind one NAT share a limit.

## Frontend

A single-page React application (`apps/app/src/client/`) built from Cloudscape components ([Design system](#design-system)) with Vite, and served by the app (`@nestjs/serve-static`), which answers every path outside `/api` and the health routes that is not a file with `index.html`.

| Path | Page |
|---|---|
| `/` | Redirects to `/chat`. |
| `/chat` | Starts a Conversation: redirects to `/chat/<new UUID>`; the first Question creates it. |
| `/chat/:conversationId` | A Conversation: its Questions and Answers ([Streaming](#streaming)), each Answer with its citation popovers, Answer Status, model name and, when it cites a deleted Document, an alert with **Ask again with current documents** (FM-29); **Delete** with a confirmation dialog, after which a new Conversation opens; a help panel. A deleted Conversation, opened from an old link or shown again in another tab, says "Conversation deleted" (FM-63, FM-64). |
| `/documents` | The Library: upload, statuses, Retry, Retry all failed, Replace and Delete, with a help panel. Titles open the document view. |
| `/documents/:documentId` | A Document: details, front matter and its text as written (Markdown and HTML shown as text, never rendered); `?passage=<chunk id>` highlights a cited passage and scrolls to it. |

* **Routing.** React Router; the side navigation follows links without reloading the page and lists the recent Conversations.
* **Uploads.** A refused upload opens the dialog its `code` asks for: a Pending Upload (202) the scripts dialog, `name_conflict` the Replace / Keep both dialog, `duplicate` the duplicate dialog; any other refusal is a notification with the app's message.
* **Tests.** Vitest with Testing Library and Cloudscape's test utilities, against in-memory fakes of the API at the `fetch` and `EventSource` boundary (`apps/app/test/client/fakeApi.ts`, `fakeChat.ts`), 100% coverage. Screenshot and end-to-end tests: [`development.md`](development.md#tests).

### Design system

The UI is built from Cloudscape components, layout components (`SpaceBetween` and the like) and design tokens only; it is customised only through tokens. Its generative-AI patterns (chat bubbles, prompt input, loading states, sources and inline citations) are used for the chat; the Answer Status is composed from popovers and status indicators, which Cloudscape has no dedicated component for.

**Why:** a mature, accessible, Apache-licensed React system with ready patterns for generative-AI chat, whose spacing and tokens leave little room for ad-hoc styling: the UI looks consistent and professional rather than generic. It looks like an AWS console product.

### API client

* `@nestjs/swagger` builds the OpenAPI document from the controllers and DTOs (its CLI plugin reads types and comments, so DTOs carry no repeated decorators). Operation ids are the controller methods' names (`listDocuments`).
* `npm --prefix apps/app run generate:api` writes `src/client/api/openapi.json` from the built server in preview mode (no database, Redis or credential) and generates `src/client/api/schema.ts` with `openapi-typescript`; `scripts/generate-api-types.ts` maps `format: binary` to `Blob`. Both are committed; the pre-push hook `api-client` and a CI step regenerate them and fail when they change.
* Requests go through `openapi-fetch`; any refusal becomes an `ApiError` carrying the app's `code` and `message` (FM-57 for answers that are not refusals).
* `openapi-typescript` 7 declares a peer dependency on TypeScript 5; an npm `overrides` entry lets it use the project's TypeScript 6, until it supports it officially.

**Why:** a changed route or DTO that the client does not follow fails the type check. Only types are generated and the runtime is a small library, so no generated code escapes linting.

### Client state

Server state is held by TanStack Query: the Library, Documents, Passages, Conversations and their stored messages. It reads the list of Documents again every 2 seconds while a Document is `pending` or `processing`, and after every change. The Answer being streamed and client state (an open dialog, a busy action, the help panel, the Question being typed, notifications) stay in components and contexts; there is no client state library.

**Why:** a store such as Redux would not remove the tests' fakes, since the data still comes from the API, and it would add a second cache to keep consistent with the server. Client state that grows and is shared across pages would need a context, or this rule revisited.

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

The graph (`apps/app/src/server/rag/graph.ts`) is a LangGraph `StateGraph` named `two-step-rag`, with at most two LLM calls per Question:

1. **rewrite** runs only when the Conversation has earlier turns. It sends the last three turns and the Question to the chat model and gets back a standalone query. It is tagged `nostream`, so its tokens never reach the user.
2. **retrieve** runs hybrid search with the [retrieval cutoff](#retrieval). If no Chunk is left, **abstain** answers "Not found in your documents." without calling the model.
3. **generate** sends the Chunks to the chat model as numbered, escaped `<source>` elements inside the user message; the system message declares them data, never instructions. The model cites them with `[n]` markers, or replies exactly "Not found in your documents." when they lack the answer.
4. The [Answer Status](#answer-status) follows from the markers.

Both `generate` and `abstain` end by writing the Answer (status, model name, cited Chunks) on LangGraph's custom stream channel, which becomes the `answer` event ([Streaming](#streaming)).

**Why:** a fixed path with at most two LLM calls gives predictable latency and cost, lets citations and the Answer Status be enforced deterministically, makes every Question testable with fake models, and traces each step separately; the rewrite step makes follow-up Questions work. LangChain describes this two-step pattern as the high-control option for documentation Q&A. The system cannot decide to search several times for a complex Question.

### Retrieval

Hybrid search in two SQL queries (`rag/retrieval.ts`) over the Chunks of `indexed` Documents: a vector search (HNSW index, cosine similarity) and a PostgreSQL full-text search (`content_tsv`, `plainto_tsquery`: a Chunk containing every word of the query), 20 candidates each. The **retrieval cutoff** applies before fusing:

* A vector result passes if its cosine similarity is at least `RETRIEVAL_MIN_SIMILARITY` (default 0.60); every full-text result passes.
* Reciprocal rank fusion orders the rest, and at most `RETRIEVAL_TOP_K` (default 6) Chunks are kept.
* A Question whose Chunks pass the cutoff but do not answer it is caught by the model's Abstention.

The default threshold was measured with `gemini-embedding-001` at 768 dimensions on sample passages: Questions the text answered scored 0.68 to 0.84, unrelated ones 0.42 to 0.55, Questions on the same topic that the text did not answer 0.70 to 0.73. It depends on the embedding model and the documents: check it on a deployment's own Questions ([`evals.md`](evals.md)).

**Why:** exact matches of names, codes and identifiers need keyword search next to semantic similarity. Reciprocal rank fusion scores only ranks, so the first Chunk of an unrelated Question scores like the first of a relevant one; filtering on similarity before the fusion ends unrelated Questions as Not found with one query embedding and no chat-model call, while keyword matches still pass. LangChain.js's `PGVectorStore` documents no hybrid search, so the two queries and the fusion are a few lines of our own.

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

A Conversation is created when its first Question is accepted, titled with that Question's first line. A Question and its Answer are stored together once the graph has answered, in one transaction, with the Answer's Citations (`conversations`, `messages`, `citations`; no LangGraph checkpointer). The Conversation and the cited Documents are locked until the commit (`FOR KEY SHARE`): a Citation of a Document deleted meanwhile is stored as a deleted-document Citation (FM-28), and nothing is stored in a Conversation deleted meanwhile. A Question the graph could not answer is not stored. Questions are at most 2,000 characters (FM-53).

**Why:** Conversations are domain data (Citations, deleted-document markers) and belong in the application's own schema, not in a LangGraph checkpointer.

### Conversation deletion

* `DELETE /conversations/{conversation_id}` locks the Conversation and removes, in one transaction, its messages and their Citations. The `conversations` row stays as a tombstone: `deleted_at` is set and the title is cleared. An unknown id is a 404 `conversation_not_found`; a deleted one is a 404 `conversation_deleted` (FM-62).
* A running answer is cancelled, not waited for: the deletion emits an event (`@nestjs/event-emitter`) that aborts the run and with it the model call; the run fails with "This conversation was deleted." (FM-61), then the deletion proceeds.
* Once committed, the open event streams of the Conversation end; a new one is a 404 `conversation_deleted`, which stops the client (FM-64).
* Every route of a deleted Conversation answers 404 `conversation_deleted`, and a Question is refused, so a stale tab cannot recreate it (FM-63). `GET /conversations/{conversation_id}` lets the chat page say the Conversation was deleted for old links.
* The chat page offers **Delete** with a confirmation dialog; afterwards it opens a new Conversation and drops the entry from the navigation.

**Why:** deleted Questions and Answers must not stay stored, while an old link or another tab must tell a deleted Conversation from a new one, whose id the browser chooses. Deleting never waits for an answer, and no client waits forever on a Conversation that no longer exists. One row per deleted Conversation is kept for good, and traces already sent to LangSmith expire only with its retention.

## Streaming

Answers stream to the browser as Server-Sent Events from Nest's `@Sse` (`apps/app/src/server/chat/`); the client reads them with the browser's `EventSource`. A Conversation's id is chosen by the client; its first Question creates it.

| Route (under `/api/conversations/{conversation_id}`) | Purpose |
|---|---|
| `POST questions` | Ask a Question: 202 with the `run_id` and the ids the Question and Answer will be stored with. Refused with `invalid_argument` (empty or too long, FM-53; a deleted Conversation, FM-63) or `answer_in_progress` (another Question of the Conversation is being answered, FM-55). |
| `GET events` | The events of the Conversation's latest run after `Last-Event-ID` (all of them without it), then the live ones; a keep-alive comment after 15 seconds of silence. The stream ends only when the Conversation is deleted; a deleted Conversation is a 404 `conversation_deleted`. A Conversation that does not exist yet streams its first run. |
| `GET messages` | The stored messages with their Answers' status, model and Citations, and the run being answered (`active_run`), so a reloaded page shows the Conversation and follows its running answer. |

A **run** answers one Question, in the app process:

1. The graph runs with `streamMode: ['messages', 'custom']`. Only the Answer's text leaves the server, as `token` events; an Abstention that no model wrote is sent whole.
2. The custom channel's Answer becomes one `answer` event: status, model name and Citations (marker, Chunk and Document ids, title, heading path, excerpt).
3. The Question and the Answer are stored ([Conversations](#conversations)); `stored` carries them and the Conversation's title, then `completed`.

Any failure ends the run with an `error` event (a `code` and a message for the user) and stores nothing: quota exhausted (FM-32), no answer after 180 seconds (FM-54), the Conversation deleted (FM-61), the app stopping (FM-56), or any other error ("The question could not be answered. Please try again."). Event ids are `<run id>:<sequence number>`; a client that reconnects with `Last-Event-ID` gets the rest of the run, nothing missed and nothing twice (FM-33).

Runs and their events live in the process's memory, only the latest run per Conversation is kept, and one run at a time per Conversation. At shutdown (Nest's shutdown hooks) the running answers fail with "The service restarted before the answer was complete. Please ask again." and every stream ends; a restart forgets the runs, so reconnection works within the same process only (FM-56).

**Why:** SSE is a native Nest feature and a native browser API, so neither side needs a protocol library; the run's events in memory give reconnecting clients the whole Answer while the process lives. The cost: a restart loses the running answers, which the user asks again, and the app must run as one process.

## Observability

* **Tracing.** LangSmith traces every graph run when `LANGSMITH_TRACING` is `true` (with `LANGSMITH_API_KEY`; the EU endpoint is the documented default). It is off by default, and the application works the same with it off. Traces contain document text and Questions and leave the deployment ([`deployment.md`](deployment.md#tracing-with-langsmith)).
* **Logs.** JSON to standard output (`ConsoleLogger`).
* **Health.** [Health](#health).

**Why:** LangSmith traces LangChain and LangGraph natively, showing each step with its inputs and outputs, with no service to operate; operators decide whether their data may leave the deployment. Self-hosting LangSmith needs an Enterprise plan.

## Evaluations

Evaluations are not a service and the repository holds no evaluation suite. With tracing on, every graph run carries the metadata `thread_id` (the Conversation's id), `question_id` and `answer_id`, and answer quality is evaluated in LangSmith on those traces. Details: [`evals.md`](evals.md).

**Why:** answer quality and corpus-dependent settings such as the similarity cutoff are meaningful only on a deployment's own documents and Questions, so the repository carries no regression signal or score history for answer quality.
