# Glossary

The domain language of base-langchain-rag. Code identifiers, UI labels and documentation use these terms.

**Library**
The single collection of all Documents. Every Question searches the whole Library.

**Document**
A Markdown file accepted into the Library, stored as sanitized text. Identified by its id; shown by its display title (front matter `title`, else the file name).
_Avoid_: file (after acceptance), source

**Document Status**
Where a Document is in its life: `pending` (waiting for ingestion), `processing`, `indexed` (searchable), `failed` (with a reason the user can read).

**Pending Upload**
An uploaded file that contains `<script>` elements and waits, in the Redis cache, for the user to confirm their removal. Expires after one hour. Not a Document yet.

**Unsupported Markdown**
Markdown that the splitter cannot process correctly yet, such as code blocks and tables ([Supported Markdown](architecture.md#supported-markdown)). An upload that contains any is rejected, naming each element and its lines.

**Fingerprint**
The SHA-256 of a Document's normalized text. Two Documents with the same Fingerprint are Duplicates.

**Duplicate**
An upload whose Fingerprint matches an existing Document. Rejected.

**Chunk**
A passage of a Document produced by heading-aware splitting, carrying its heading path. The unit of retrieval and citation.
_Avoid_: segment, node, split

**Conversation**
A sequence of Questions and Answers. Follow-up Questions are interpreted in its context. Deleting it removes its Questions, Answers and Citations; only its id stays, marked as deleted, so that old links say "Conversation deleted" ([Conversation deletion](architecture.md#conversation-deletion)).
_Avoid_: thread (LangSmith's term for a Conversation's traces), chat session

**Question**
A natural-language request from the user within a Conversation.
_Avoid_: query (reserved for the rewritten search text)

**Answer**
The generated reply to a Question, with Citations and an Answer Status.

**Citation**
A `[n]` marker in an Answer pointing to a Chunk retrieved for that Question. A Citation whose Document was deleted is shown as a "Deleted document".

**Answer Status**
The reliability signal of an Answer: **Supported** (every Citation valid, at least one), **Unsupported** (no valid Citation), **Not found** (Abstention).

**Retrieval Cutoff**
The test a retrieved Chunk must pass to reach the model: cosine similarity to the query at or above `RETRIEVAL_MIN_SIMILARITY`, or a full-text match of every word of the query ([Retrieval](architecture.md#retrieval)).

**Abstention**
The system declining to answer because no retrieved Chunk passes the retrieval cutoff, or the documents do not contain the answer. Shown as "Not found in your documents".

**Ingest job**
A unit of background work on the `ingest` queue: indexing one Document. Its id is the Document's id ([Ingestion](architecture.md#ingestion)).

**Run**
The answering of one Question, from its acceptance to its stored Answer or its error, streamed as the Conversation's events ([Streaming](architecture.md#streaming)).
