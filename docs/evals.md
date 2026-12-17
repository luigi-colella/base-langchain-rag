# Evaluating with LangSmith

Unit and end-to-end tests prove that the code behaves as specified, with fake models. How good the real models' Answers and the retrieval are depends on the documents and questions of a deployment, so it is measured there, in [LangSmith](https://docs.langchain.com/langsmith), on the app's traced runs ([Evaluations](architecture.md#evaluations)). The repository holds no evaluation corpus, dataset or runner.

## Turning tracing on

Set in `.env`, then restart the app:

| Variable | Value |
|---|---|
| `LANGSMITH_TRACING` | `true` |
| `LANGSMITH_API_KEY` | a LangSmith API key |
| `LANGSMITH_ENDPOINT` | the region, `https://eu.api.smith.langchain.com` by default |
| `LANGSMITH_PROJECT` | the tracing project; use one project per configuration you want to compare |

Traces contain document text and Questions and leave the deployment ([Observability](architecture.md#observability)).

## What a trace contains

Each Question is one trace named `two-step-rag`, with one run per step of the graph ([Question flow](architecture.md#question-flow)). The trace's input is the `question` and the `history` (earlier turns); each step's input is the graph state so far, and its output what it adds:

| Run | Output |
|---|---|
| `rewrite` (follow-ups only) | `query`, the standalone Question the next steps use |
| `retrieve` | `chunks`: every Chunk that passed the retrieval cutoff ([Retrieval](architecture.md#retrieval)) |
| `generate` | `answer`: its text, Answer Status, Citations with the cited Chunks, model name |
| `abstain` (no Chunk passed the cutoff) | the "Not found" `answer` |

The model answers `query` when there is one (a follow-up), `question` otherwise.

Every run of a trace carries three metadata keys: `thread_id` (the Conversation's id), `question_id` and `answer_id` (the stored messages' ids). LangSmith groups the traces of a Conversation into a thread by `thread_id`.

## Evaluating

* **Online evaluators.** On the tracing project, add an LLM-as-judge evaluator on runs named `generate`: its input holds the Question and the retrieved Chunks, its output the Answer, which is what groundedness and relevance judges need. Set a sampling rate: each judged run is one more model call.
* **Human review.** Send traces or whole threads to an annotation queue, by hand or with an automation rule (for example, every Answer whose status is "Unsupported").
* **Datasets.** Add reviewed traces to a dataset, by hand or with an automation rule, to keep a set of real Questions with the Answers judged correct.
* **Comparing configurations.** A change of `CHAT_MODEL`, `RETRIEVAL_MIN_SIMILARITY` or `RETRIEVAL_TOP_K` is compared by asking the same Questions with each configuration, each traced to its own `LANGSMITH_PROJECT`, and comparing the evaluators' scores. The similarity cutoff in particular depends on the documents: check it with Questions the documents answer and Questions they do not.

LangSmith guides: [threads](https://docs.langchain.com/langsmith/threads), [online evaluators](https://docs.langchain.com/langsmith/online-evaluations), [automation rules](https://docs.langchain.com/langsmith/rules), [annotation queues](https://docs.langchain.com/langsmith/annotation-queues), [datasets from traces](https://docs.langchain.com/langsmith/manage-datasets-in-application).
