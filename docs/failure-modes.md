# Failure-mode catalogue

Every failure mode the system handles, with the test that proves it ([Tests](development.md#tests)). A new failure mode gets a row and a test in the same commit. "Test" is filled in when the test lands; `TBD` means the mode is not covered yet.

Numbers are never reused. FM-59 and FM-60 belonged to a removed evaluation suite ([Evaluations](architecture.md#evaluations)); FM-18, FM-21 to FM-23, FM-34, FM-51 and FM-52 belonged to the message broker, the scheduler and the reconciliation that the ingest queue replaced ([Ingestion](architecture.md#ingestion)).

FM-36 to FM-50 are limits of the Markdown split ([Supported Markdown](architecture.md#supported-markdown)), recorded so that a later phase can lift them. A rejection names each kind of element with its lines in the uploaded file, as in: "This file contains Markdown that is not supported yet: fenced code block (line 5), table (lines 12, 30). Remove or rewrite these parts and upload the file again." Below it is written "Rejected (unsupported Markdown)".

| ID | Failure mode | Expected behaviour | Test |
|---|---|---|---|
| FM-01 | File extension is not `.md`/`.markdown` | Rejected: "Not a Markdown file" | TBD |
| FM-02 | File larger than 5 MB | Rejected: "File exceeds 5 MB" | TBD |
| FM-03 | Empty file (or only BOM/whitespace) | Rejected: "File is empty" | TBD |
| FM-04 | File contains NUL bytes | Rejected: "File contains binary data" | TBD |
| FM-05 | File is not valid UTF-8 | Rejected: "File is not UTF-8 encoded" | TBD |
| FM-06 | Same content as an existing Document (incl. CRLF, BOM, trailing-space, NFC variants) | Rejected: "Same content as X" | TBD |
| FM-07 | Two identical uploads at the same time | Exactly one accepted | TBD |
| FM-08 | `<script>` in raw HTML | Pending Upload; removed after confirmation | TBD |
| FM-09 | `<script>` inside inline code | Left untouched, no confirmation (inside a code block: rejected, FM-36) | TBD |
| FM-10 | Unclosed `<script>` | Confirmation states the number of lines removed | TBD |
| FM-11 | Confirmation after the Pending Upload expired | The Pending Upload is gone from the Redis cache; rejected: "Upload expired, please upload again" | TBD |
| FM-12 | Invalid YAML front matter | Treated as text; upload proceeds if that text is supported Markdown (a closing `---` right under a line makes a setext heading, FM-39) | TBD |
| FM-13 | Gemini returns 429 or times out during ingestion | Retried with backoff; `failed` after max attempts | TBD |
| FM-14 | Gemini rejects content permanently | `failed` with reason, no retry | TBD |
| FM-15 | Database unavailable during ingestion | BullMQ retries with backoff; `failed` after the last attempt | TBD |
| FM-16 | Redis unavailable when enqueuing an ingest job | The Document, already committed, becomes `failed` and retryable; the user sees an error | TBD |
| FM-17 | Enqueuing fails after the Document was committed | As FM-16: the Document is `failed` and retryable, never left `pending` without a job | TBD |
| FM-19 | The app stops or crashes during ingestion | The job, kept in Redis, is taken again as stalled after the restart; re-indexing is idempotent | TBD |
| FM-20 | A job fails on every attempt (poison message) | BullMQ retries with backoff, then the job fails and its Document becomes `failed` with the reason | TBD |
| FM-24 | Redis unreachable when the app checks its readiness | `/readyz` (Terminus) answers 503 naming `redis`; `/healthz` stays 200 | `apps/app/test/server/health/health.test.ts` |
| FM-25 | No chunk passes the retrieval cutoff ([Retrieval](architecture.md#retrieval)) | Answer Status "Not found", without calling the chat model | `apps/app/test/failure_modes/fm25-nothing-passes-the-retrieval-cutoff.test.ts` |
| FM-26 | Answer without citations, or citing a chunk not retrieved | Answer Status "Unsupported" with warning | `apps/app/test/failure_modes/fm26-answer-without-valid-citations.test.ts` |
| FM-27 | Prompt injection inside a Document | Treated as data: the instructions never change and the Document's text stays inside its escaped source element; an Answer that follows it without citing is "Unsupported". Whether a model resists is checked with LangSmith evaluations ([`evals.md`](evals.md)) | `apps/app/test/failure_modes/fm27-prompt-injection-in-a-document.test.ts` |
| FM-28 | Document deleted while an answer citing it is streaming | Answer completes; its Citation is stored without the Document (the `stored` event has no Document fields for it) and shown as "Deleted document" | `apps/app/test/failure_modes/fm28-document-deleted-while-streaming.test.ts` |
| FM-29 | Conversation cites a deleted Document | The Citation's popover is headed "Deleted document" and gives the deletion date; the Answer shows the alert "This answer cites a deleted document" with **Ask again with current documents**, which asks its Question again in the Conversation | `apps/app/test/failure_modes/fm29-conversation-cites-a-deleted-document.test.ts`, `apps/app/test/client/failure_modes/fm29-answer-cites-deleted-document.test.tsx` |
| FM-30 | A step of Document deletion fails | Whole deletion rolled back | TBD |
| FM-31 | Per-IP rate limit exceeded | HTTP 429 with a clear message | `apps/app/test/failure_modes/fm31-rate-limit-exceeded.test.ts` |
| FM-32 | Gemini quota exhausted during a Question (chat model or query embedding) | Clear message: "The AI service quota is exhausted, try again later" (the run's `error` event, `ai_quota_exhausted`); nothing stored | `apps/app/test/failure_modes/fm32-ai-quota-exhausted-during-a-question.test.ts` |
| FM-33 | Streaming client disconnects and reconnects | Within the same process, the stream resumes after the `Last-Event-ID` the client saw: nothing missed, nothing twice | `apps/app/test/failure_modes/fm33-stream-client-reconnects.test.ts`, `apps/app/test/client/failure_modes/fm33-stream-reconnects.test.tsx` |
| FM-35 | Database unreachable when the app checks its readiness | `/readyz` (Terminus) answers 503 naming `database`; `/healthz` stays 200 | `apps/app/test/server/health/health.test.ts` |
| FM-36 | Fenced or indented code block | Rejected (unsupported Markdown): `#` lines inside it would read as headings | TBD |
| FM-37 | Table | Rejected (unsupported Markdown): a table cut between rows loses its header | TBD |
| FM-38 | HTML block or HTML comment (a block made only of a `<script>` goes through FM-08) | Rejected (unsupported Markdown) | TBD |
| FM-39 | Setext heading (underlined with `===` or `---`) | Rejected (unsupported Markdown) | TBD |
| FM-40 | Heading inside a block quote or a list | Rejected (unsupported Markdown) | TBD |
| FM-41 | Nested list, or list item with more than one block | Rejected (unsupported Markdown) | TBD |
| FM-42 | Link reference definition (`[id]: url`) | Rejected (unsupported Markdown): the definition would end up in a Chunk apart from the link | TBD |
| FM-43 | Character that is not printable: tab, no-break or ideographic space, zero-width joiner or non-joiner, control character | Rejected (unsupported Markdown), naming the character | TBD |
| FM-44 | Syntax outside CommonMark (footnotes, math, admonitions) | Read as plain text and indexed as written | TBD |
| FM-45 | Split that would lose, add or move text (a case no rule above foresees) | At upload: rejected (unsupported Markdown), naming the line where the text first differs. At ingestion: Document `failed` with the same explanation, no retry, nothing embedded | TBD |
| FM-46 | A Chunk's text is not an exact passage of the Document | Accepted limit: only whitespace changes; the document view finds the cited passage by its other characters and highlights it | TBD |
| FM-47 | Heading with inline Markdown or a closing `#` sequence | Accepted limit: the heading path holds the heading as written (``Using `frob` ##``) | TBD |
| FM-48 | Headings above a Chunk | Accepted limit: they are in the heading path, not in the text that is embedded | TBD |
| FM-49 | Paragraph longer than a Chunk, written on one line | Accepted limit: cut between words, possibly in the middle of a sentence | TBD |
| FM-50 | File rejected for unsupported Markdown | Accepted limit: nothing is kept (a Replace keeps the old Document); once that Markdown is supported, the user uploads the file again | TBD |
| FM-53 | Question empty or longer than 2,000 characters | Refused with a message (`invalid_argument`); nothing started or stored. The page does not send it | `apps/app/test/failure_modes/fm53-invalid-question.test.ts`, `apps/app/test/client/chat/ConversationPage.test.tsx` |
| FM-54 | Answer takes longer than 180 seconds | Run fails: "The answer took too long. Please ask again."; nothing stored; the Conversation accepts the next Question | `apps/app/test/failure_modes/fm54-answer-takes-too-long.test.ts` |
| FM-55 | Question asked while another of the same Conversation is being answered | Refused: "A question is already being answered in this conversation. Wait for its answer, then ask again." (`answer_in_progress`); the first Answer completes | `apps/app/test/failure_modes/fm55-question-while-another-is-answered.test.ts`, `apps/app/test/client/chat/ConversationPage.test.tsx` |
| FM-56 | The app stops (or crashes) while answering | At shutdown the run fails with "The service restarted before the answer was complete. Please ask again."; nothing is stored. A restart forgets the run, so reconnecting works within the same process only: a page whose event stream is refused meanwhile shows the FM-57 message. The Conversation accepts Questions in the new process | `apps/app/test/failure_modes/fm56-api-restarts-while-answering.test.ts` |
| FM-57 | The browser cannot reach the app, or gets an answer that is not one of its refusals (a proxy error page, a body too large for a reverse proxy) | The page states it: "The service could not be reached. Check your connection and try again." (also when the event stream of an answer is refused), "File exceeds 5 MB" for a body a proxy refused, otherwise "The request failed (HTTP n). Please try again."; nothing is shown as done | `apps/app/test/client/failure_modes/fm57-service-unreachable-or-unexpected-response.test.tsx` |
| FM-58 | The cited passage cannot be found in its Document (the Chunk is not the Document's, or its text is no longer in the Document) | The document view still shows the Document, with the warning "The cited passage cannot be highlighted" (`passage_not_found`, 404) | TBD (server), `apps/app/test/client/documents/DocumentPage.test.tsx` |
| FM-61 | Conversation deleted while one of its Questions is being answered ([Conversation deletion](architecture.md#conversation-deletion)) | The answer is stopped (its model call cancelled) and its run fails with "This conversation was deleted."; nothing is stored; the deletion completes and the Conversation's event stream ends | `apps/app/test/failure_modes/fm61-conversation-deleted-while-answering.test.ts`, `apps/app/test/client/failure_modes/fm61-conversation-deleted-while-answering.test.tsx` |
| FM-62 | Conversation deleted again, already deleted (for example from another tab) | Refused with 404 `conversation_deleted`, nothing changes; the page says "This conversation was already deleted" and opens a new Conversation | `apps/app/test/failure_modes/fm62-conversation-already-deleted.test.ts`, `apps/app/test/client/failure_modes/fm62-conversation-already-deleted.test.tsx` |
| FM-63 | Question asked in a deleted Conversation (a stale tab, an old link) | Refused: "This conversation was deleted." (`invalid_argument`); the Conversation is not created again; its messages, events and summary are 404 `conversation_deleted`, and the page shows "Conversation deleted" | `apps/app/test/failure_modes/fm63-question-in-a-deleted-conversation.test.ts`, `apps/app/test/client/failure_modes/fm63-question-in-deleted-conversation.test.tsx` |
| FM-64 | A client follows a Conversation's event stream when it is deleted | The server ends the stream; the client's reconnection gets 404 `conversation_deleted` and stops; a tab shown again reads the Conversation again and shows "Conversation deleted" | `apps/app/test/failure_modes/fm64-stream-of-a-deleted-conversation.test.ts`, `apps/app/test/client/failure_modes/fm64-stream-of-deleted-conversation.test.tsx` |
| FM-65 | `GOOGLE_API_KEY` not set | With the real models the app refuses to start, naming `GOOGLE_API_KEY`; with `FAKE_AI_MODELS=true` ([Fake models](architecture.md#fake-models)) it starts without it | `apps/app/test/server/config/environment.test.ts` |
