# API

## Documents api

Routes under `/api`, described in the OpenAPI document at `/api/openapi.json`. Refusals answer a JSON body with a `code` and a `message` written for the user.

| Route | Purpose |
|---|---|
| `GET /documents` | Every Document with its status, newest first; `retryable` marks failed and stuck ones. |
| `POST /documents` | Upload a file: 201 with the Document, or 202 with a Pending Upload when it has `<script>` elements. A file with Markdown that is not supported yet is refused (`unsupported_markdown`, 422). A file named like an existing Document is refused (`name_conflict`) unless `keep_both` is set. |
| `GET /documents/{id}` | A Document with its text, front matter and the number of Answers citing it. |
| `DELETE /documents/{id}` | Delete the Document ([Document lifecycle](../functional/documents.md#document-lifecycle)). |
| `POST /documents/{id}/replace` | Replace the Document with a file ([Document lifecycle](../functional/documents.md#document-lifecycle)). |
| `POST /documents/{id}/retry`, `POST /documents/retry-failed` | Queue failed (or stuck) Documents again. |
| `POST /pending-uploads/{id}/confirm`, `DELETE /pending-uploads/{id}` | Store the Pending Upload without its scripts, or discard it. |
| `GET /documents/{id}/passages/{chunk_id}` | Where a Chunk (a cited passage) lies in the Document's text: `start` and `end` in code points, and its heading path. The Chunk is found by its characters that are not whitespace (FM-46); `passage_not_found` (404) when it is not the Document's or its text is not there (FM-58). |
| `GET /conversations` | The 50 most recently active Conversations that have a stored message, with their titles. |
| `GET /conversations/{id}` | A Conversation's title and dates; `conversation_not_found` (404) before its first Question, `conversation_deleted` (404) once deleted. |
| `DELETE /conversations/{id}` | Delete a Conversation ([Conversation deletion](../functional/conversations.md#conversation-deletion), FM-62). |

Every request counts against per-IP [rate limits](#rate-limits). Each response carries an `X-Request-ID` header, also written in the api's JSON logs.

### Rate limits

* The api counts requests per client address with the `limits` library's moving-window strategy and in-memory asynchronous storage, through a FastAPI dependency of our own: the counters live in the api process and reset when it restarts.
* Two scopes ([api settings](../../apps/backend/src/two_step_rag_reference_app/api/settings.py)), in the `limits` notation (`30/minute`): `RATE_LIMIT_API` for every route under `/api`; `RATE_LIMIT_UPLOADS` for the routes that create or reset Documents and so lead to embedding calls (upload, replace, confirm a Pending Upload, retry, retry all failed), which also count against the first scope.
* `/healthz`, `/readyz` and the OpenAPI document are not limited.
* A refused request gets HTTP 429 with a `Retry-After` header and a message telling the user how long to wait (FM-31).
* The client's address comes from `X-Forwarded-For`, set by Caddy ([TLS](deployment.md#tls) for a proxy in front of it). In the compose stack only Caddy, the worker and the scheduler reach the api, so uvicorn trusts the header from any peer (`FORWARDED_ALLOW_IPS=*`). Never publish the api's port beyond `127.0.0.1` with that setting, or clients can choose the address they are counted under ([Security](security.md)).

**Why:** without authentication, one client must not exhaust the paid, rate-limited model quota or the api for everyone else. A small, MIT-licensed, maintained library in the api process needs no extra service for a single-instance stack, and its dependency is a typed callable tested without a server. Several api replicas would multiply the limit (shared storage would then be a configuration change plus a service), and clients behind one NAT share a limit.

## Streaming

Answers stream to the browser over the subset of the Agent Protocol that LangChain's `HttpAgentServerAdapter` uses; the code is in `two_step_rag_reference_app.streaming`. A thread is a Conversation with the same id, chosen by the client ([Conversations](../functional/conversations.md#conversations)).

| Route (under `/api`) | Purpose |
|---|---|
| `POST /threads/{id}/commands` | `run.start` with a human message in `input.messages` asks a Question and answers `{"type": "success", "result": {"run_id": ...}}`. Refusals are protocol errors with a message for the user: `invalid_argument` (empty, too long or no human message, FM-53; a deleted Conversation, FM-63), `not_supported` (another Question of the Conversation is being answered, FM-55), `unknown_command` (any other command). |
| `POST /threads/{id}/stream/events` | Server-sent events (`event: message`, `id:` the event id) of the thread after `since`, then live ones; filtered by `channels`, `namespaces` and `depth`; Caddy flushes `/api` responses at once. A keep-alive comment is sent every 15 seconds of silence. The stream ends only when the Conversation is deleted ([Conversation deletion](../functional/conversations.md#conversation-deletion), FM-64). A thread that does not exist yet streams the events of its first run: the client subscribes to a new Conversation before asking (LangChain's adapter reads a missing thread's state as empty, not as missing: `HttpAgentServerAdapter.getState` returns `null` on a 404, so the SDK's own deferral for missing threads never starts). |
| `GET /threads/{id}/state`, `POST /threads/{id}/history` | The thread state: `values.messages` (LangChain message dictionaries, with the stored ids), `values.answers` (status, model name and Citations of each Answer, by message id) and `next`, which is non-empty while a Question is being answered. History holds only the current state. |

A **run** answers one Question:

1. `run.start` stores the run (`stream_runs`) and its first events in one transaction, then answers in a task of the api process.
2. The graph runs with `astream_events(version="v3")`. Only the Answer's tokens leave the server, as `messages` events whose message id is the id the Answer will be stored with; the graph's state (retrieved Chunks, history) does not. An Abstention that no model wrote is streamed as a whole message.
3. The graph's final event goes out on the custom channel `answer` (`custom:answer`): status, model name and every Citation (marker, Chunk and Document ids, title, heading path, excerpt), with the message id.
4. The Question and Answer are stored; a `values` event carries the stored thread (a Citation of a Document deleted meanwhile has no Document fields), then `lifecycle` `completed`.

Any failure ends the run with `lifecycle` `failed` and an `error` for the user, and stores no message: quota exhausted (FM-32), no answer after 180 seconds (FM-54), the api stopping (FM-56), or any other error ("The question could not be answered. Please try again.").

Every event is stored in `stream_events` before subscriptions are woken, and a subscription reads the stored events after its cursor, so a client that reconnects with the last sequence number it saw misses nothing and gets nothing twice (FM-33). Sequence numbers grow across the runs of a Conversation; only the latest run and its events are kept. Event ids are `<run id>:<seq>`, and `synth:<run id>:<seq>` for the `lifecycle` events the server writes. The thread state's `created_at` is when its values were taken: the client skips replayed events older than that.

Runs live in the api process, which therefore runs as a single process, one container with uvicorn without workers (like the [rate limits](#rate-limits)). At shutdown the running answers fail with "The service restarted before the answer was complete. Please ask again." and event streams are closed after 5 seconds; at start, the runs a crash left running fail the same way. A run that is marked running but no longer exists in the process never blocks its Conversation. Deleting a Conversation locks it and ends its subscriptions ([Conversation deletion](../functional/conversations.md#conversation-deletion)).

The streaming code is isolated in `two_step_rag_reference_app.streaming`, and the LangChain package versions are pinned: event streaming v3 is still marked experimental. LangChain's `streaming-cookbook` example `python/react-custom-backend` is the implementation guide; it keeps threads in memory, which PostgreSQL replaces here.

**Why:** LangChain recommends event streaming for frontends and documents `HttpAgentServerAdapter` as the transport for a custom HTTP backend, so the frontend uses the official `useStream` hook instead of a hand-written parser, on the project's own FastAPI service without a hosted or licensed LangGraph server. Storing runs and events lets Conversations survive restarts and clients rejoin a running answer. There is no official Python package for the protocol, so the server side is a small implementation of our own.
