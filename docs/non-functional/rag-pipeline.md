# RAG pipeline

## Models

* **Chat model.** `CHAT_MODEL` ([api settings](../../apps/backend/src/two_step_rag_reference_app/api/settings.py)) rewrites follow-up Questions and writes the Answers. It is built with LangChain's `init_chat_model` when the api starts, so an unknown provider or a missing integration package stops the api at once. Another provider needs only its LangChain integration package in the backend image and its own credentials in the api's environment. The default is a light Gemini model, chosen for latency, cost and request quotas; a larger model (for example `google_genai:gemini-3.8-flash`) may cite and abstain more reliably, which evaluations show ([Evaluating with LangSmith](observability.md#evaluating-with-langsmith)).
* **Embeddings.** `GoogleGenerativeAIEmbeddings` with `gemini-embedding-001` and `output_dimensionality=768`, for Chunks and Questions alike. The embedding model is not configurable: vectors of different models or sizes cannot be compared, and changing it means re-indexing every Document.
* Data sent to Google: [Gemini API key and data use](security.md#gemini-api-key-and-data-use).

**Why:** `langchain-google-genai` is an official, MIT-licensed LangChain integration for both chat and embeddings, and a managed API needs no GPU to operate; `init_chat_model` keeps the chat provider a configuration choice. 768 dimensions fit pgvector's HNSW index limit (2,000 for `vector`) and halve storage compared with 1,536, and `gemini-embedding-001` is trained to be truncated (Matryoshka representation), so they keep most of the quality.

### Fake models

In development, the api and the worker use deterministic fake models when `FAKE_AI_MODELS` is `true`, as in the end-to-end tests ([Tests](../development/testing.md#tests)), or when `GOOGLE_API_KEY` is not set. Production refuses both (FM-65, FM-70):

* Both embed with LangChain's `DeterministicFakeEmbedding` (768 dimensions, vectors seeded by the text); the api answers with `FakeChatModel` (`two_step_rag_reference_app.fake_models`): the rewrite step gets the last Question back, the answer step a fixed Answer citing `[1]`, streamed word by word. Answers show the model name `fake-chat-model`.
* Fake vectors of different texts are nearly orthogonal, so a Chunk passes the retrieval cutoff ([Retrieval](#retrieval)) only by full-text match: a Question whose words are all in a Chunk gets a Supported Answer, any other is Not found. Tests choose their Questions accordingly.
* Everything else is real: the RAG graph, citation validation, storage, streaming, ingestion.
* Each service logs a warning at start. Documents indexed with fake vectors stay so when a key is added later: they must be uploaded again to be found with Gemini.

**Why:** every chat scenario runs end to end on every push, with the real services and no AI credential or quota in CI, and a developer can run the whole app before having a key. Answers of a deployment are never fake, because production does not start with the fakes; in development the warning and the visible model name tell.

## Upload flow

```mermaid
sequenceDiagram
  participant U as User
  participant A as api
  participant DB as postgres
  participant Q as rabbitmq
  participant W as worker
  U->>A: upload file.md
  A->>A: validate, parse, find and remove script elements
  A->>A: split the sanitized text, fingerprint it
  alt unsupported Markdown
    A-->>U: rejected, naming elements and lines
  end
  A->>DB: BEGIN, look up the Fingerprint and the file name
  alt Duplicate or same name
    A-->>U: refused
  end
  alt scripts found
    A->>DB: store Pending Upload (expires in 1h), COMMIT
    A-->>U: confirm removal?
    U->>A: continue
    A->>DB: BEGIN, delete Pending Upload
  end
  A->>DB: insert Document (pending)
  A->>Q: publish api.documents.ingest (confirm)
  A->>DB: COMMIT
  A-->>U: Document pending
  Q->>W: ingest job
  W->>DB: split, embed, index, status indexed
  W->>Q: ack
```

The refusal order is under [Uploads](../functional/documents.md#uploads). The insert is `INSERT … ON CONFLICT (fingerprint) DO NOTHING`: a concurrent identical upload waits on the unique index, inserts nothing and is refused as a Duplicate (FM-07).

## Ingestion

The worker (`two_step_rag_reference_app.worker`) handles an ingest job in three steps:

1. **Start.** One transaction moves the Document from `pending` (or `processing`, after a crash) to `processing` and counts the attempt in `ingest_attempts`. A Document that is `indexed` or `failed` is skipped; a Document that does not exist yet is looked for again after 2, 4 and 8 seconds, then the job is discarded.
2. **Index.** The text is split into Chunks by LangChain's `MarkdownHeaderTextSplitter` and `RecursiveCharacterTextSplitter` (1,500 characters, no overlap; [Supported Markdown](../functional/documents.md#supported-markdown)), embedded ([Models](#models)) and written to `chunks` by `PGVectorStore` (with `content_tsv` for full-text search) through LangChain's indexing API (`index(..., cleanup="incremental")`) and `SQLRecordManager`, on the same PostgreSQL. A Chunk's id is derived from the SHA-256 of its text and metadata, and the record manager's group is the Document id, so indexing again writes nothing new. Chunk metadata: `document_id` (a column) and `heading_path`. Text with Markdown the splitter does not handle, or whose split would lose or change text, is refused before anything is embedded (FM-45).
3. **Finish.** The Document becomes `indexed`, unless it was deleted or reset by Retry meanwhile.

Text that cannot be split or a rejection of the content by Gemini (an HTTP client error other than 408 or 429) fails the Document at once. Any other error is transient: the job is published again with the next attempt number after an exponential backoff with jitter (10 s base, 10 min cap), and the Document fails after `INGEST_MAX_ATTEMPTS` attempts.

The splitter writes a Chunk's heading path (`Installation › Requirements`) from the headings it records; the headings are in the heading path, not in the embedded text, and a long one-line paragraph is cut in the middle of a sentence.

**Why:** `PGVectorStore` keeps text, vectors and full-text search in the PostgreSQL that already holds the Documents, so there is one datastore to back up and migrate and deletions are transactional. LangChain's indexing API makes indexing again (a retry, a redelivery) idempotent and never leaves duplicate or orphan Chunks. `langchain-postgres` is still versioned 0.0.x, so its version is pinned and the integration is tested against a real PostgreSQL.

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

The graph (`two_step_rag_reference_app.rag`) is a LangGraph `StateGraph` with at most two LLM calls per Question:

1. **rewrite** runs only when the Conversation has earlier turns. It sends the last three turns and the Question to the chat model and gets back a standalone query. It is tagged `nostream`, so its tokens never reach the user.
2. **retrieve** runs hybrid search with the retrieval cutoff ([Retrieval](#retrieval)). If no Chunk is left, **abstain** answers "Not found in your documents." without calling the model.
3. **generate** sends the Chunks to the chat model as numbered, escaped `<source>` elements inside the user message; the system message declares them data, never instructions. The model cites them with `[n]` markers, or replies exactly "Not found in your documents." when they lack the answer.
4. The [Answer Status](../functional/conversations.md#answer-status) follows from the markers.

Both `generate` and `abstain` end with an `answer` event on LangGraph's custom stream channel ([Streaming](api.md#streaming)).

**Why:** a fixed path with at most two LLM calls gives predictable latency and cost, lets citations and the Answer Status be enforced deterministically, makes every Question testable with fake models, and traces each step separately; the rewrite step makes follow-up Questions work. LangChain describes this two-step pattern as the high-control option for documentation Q&A. The system cannot decide to search several times for a complex Question.

### Retrieval

Hybrid search with `PGVectorStore` and `HybridSearchConfig` (langchain-postgres): a vector search (HNSW index, cosine similarity) and a PostgreSQL full-text search (`content_tsv`, `plainto_tsquery`: a Chunk containing every word of the query), 20 candidates each. The fusion function, the configuration's extension point, applies the **retrieval cutoff** before fusing:

* A vector result passes if its cosine similarity is at least `RETRIEVAL_MIN_SIMILARITY` ([api settings](../../apps/backend/src/two_step_rag_reference_app/api/settings.py)); every full-text result passes.
* The library's `reciprocal_rank_fusion` orders the rest, and at most `RETRIEVAL_TOP_K` Chunks of `indexed` Documents are kept.
* Each search builds its own `HybridSearchConfig`: `PGVectorStore` writes the query into the configuration it receives, so a shared one would keep the first Question's full-text query (FM-25).
* A Question whose Chunks pass the cutoff but do not answer it is caught by the model's Abstention.

The default threshold was measured with `gemini-embedding-001` at 768 dimensions on sample passages: Questions the text answered scored 0.68 to 0.84, unrelated ones 0.42 to 0.55, Questions on the same topic that the text did not answer 0.70 to 0.73. It depends on the embedding model and the documents: check it on a deployment's own Questions, with Questions the documents answer and Questions they do not ([Evaluating with LangSmith](observability.md#evaluating-with-langsmith)). Raise it to answer "Not found" more often, lower it to let weaker matches reach the model.

**Why:** exact matches of names, codes and identifiers need keyword search next to semantic similarity. Reciprocal rank fusion scores only ranks, so the first Chunk of an unrelated Question scores like the first of a relevant one; filtering on similarity before the fusion ends unrelated Questions as Not found with one query embedding and no chat-model call, while keyword matches still pass. Long natural-language Questions rarely match on keywords alone, and a short Question of common words can; the Abstention and citation validation remain as safeguards.
