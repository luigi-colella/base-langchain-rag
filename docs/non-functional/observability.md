# Observability

* **Tracing.** With LangSmith, off by default ([Tracing with LangSmith](#tracing-with-langsmith)).
* **Logs.** Every service logs JSON to standard output; api lines carry the request id.
* **Health.** [Health](services.md#health).

**Why:** LangSmith traces LangChain and LangGraph natively, showing each step with its inputs and outputs, with no service to operate; operators decide whether their data may leave the deployment. Self-hosting LangSmith needs an Enterprise plan.

## Tracing with LangSmith

Tracing is off by default, and the application works the same with it off. Turned on ([Turning tracing on](#turning-tracing-on)), LangSmith traces every graph run: it receives a trace of every Question (each graph step, its prompts, retrieved Chunks and outputs). Traces contain document text and Questions and leave the deployment; deleting a Conversation does not delete its traces, which LangSmith keeps until their retention ends. Online evaluations are off unless configured in LangSmith; evaluating answer quality on the traces: [Evaluating with LangSmith](#evaluating-with-langsmith).

### Turning tracing on

Set `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY` in `.env` ([api settings](../../apps/backend/src/two_step_rag_reference_app/api/settings.py)), then restart the api. The api refuses to start with tracing on and no key (FM-71). Traces go to the EU region unless `LANGSMITH_ENDPOINT` says otherwise. Use one `LANGSMITH_PROJECT` per configuration you want to compare.

### What a trace contains

Each Question is one trace named `two-step-rag`, with one run per step of the graph ([Question flow](rag-pipeline.md#question-flow)):

| Run | Input | Output |
|---|---|---|
| `two-step-rag` | `question`, `history` (earlier turns) | `answer`: its text, Answer Status, Citations with the cited Chunks, model name |
| `rewrite` (follow-ups only) | `question`, `history` | `query`, the standalone Question the next steps use |
| `retrieve` | `question`, `history`, `query` (follow-ups only) | `chunks`: every Chunk that passed the retrieval cutoff ([Retrieval](rag-pipeline.md#retrieval)) |
| `generate` | `question`, `history`, `query` (follow-ups only), `chunks` | `answer` |
| `abstain` (no Chunk passed the cutoff) | `question`, `history`, `query` (follow-ups only) | the "Not found" `answer` |

The model answers `query` when there is one (a follow-up), `question` otherwise.

Every run of a trace carries three metadata keys: `thread_id` (the Conversation's id), `question_id` and `answer_id` (the stored messages' ids). LangSmith groups the traces of a Conversation into a thread by `thread_id`.

### Retention

LangSmith keeps each trace for the period of its [retention tier](https://docs.langchain.com/langsmith/usage-and-billing), then deletes it: base (14 days) or extended (several months). A trace moves to extended retention when an online evaluator or an automation rule with retention extension matches it, or when feedback sent through the API asks for it; extension is on by default for new evaluators and rules. Keep it off on each evaluator and rule unless traces must be kept longer ([Observability](#observability)), or disable extended retention for the whole workspace. Traces added to a dataset become dataset examples, which are kept until they are deleted.

## Evaluations

Evaluations are not a service, and the repository holds no evaluation suite, corpus, dataset or runner. Unit and end-to-end tests prove that the code behaves as specified, with fake models. How good the real models' Answers and the retrieval are depends on the documents and questions of a deployment, so it is measured there, in [LangSmith](https://docs.langchain.com/langsmith), on the app's traced runs: [Evaluating with LangSmith](#evaluating-with-langsmith).

**Why:** answer quality and corpus-dependent settings such as the similarity cutoff are meaningful only on a deployment's own documents and Questions. A suite in the repository scored one public corpus, with too few Questions for its deltas to rise above a non-deterministic judge's noise, and publishing its reports needed a long-lived token. The repository therefore carries no regression signal or score history for answer quality.

## Evaluating with LangSmith

* **Online evaluators.** On the tracing project, add an LLM-as-judge evaluator on runs named `generate`: its input holds the Question and the retrieved Chunks, its output the Answer, which is what groundedness and relevance judges need. Set a sampling rate: each judged run is one more model call.
* **Human review.** Send traces or whole threads to an annotation queue, by hand or with an automation rule (for example, every Answer whose status is "Unsupported").
* **Datasets.** Add reviewed traces to a dataset, by hand or with an automation rule, to keep a set of real Questions with the Answers judged correct.
* **Comparing configurations.** A change of `CHAT_MODEL`, `RETRIEVAL_MIN_SIMILARITY` or `RETRIEVAL_TOP_K` is compared by asking the same Questions with each configuration, each traced to its own `LANGSMITH_PROJECT`, and comparing the evaluators' scores; for the similarity cutoff, see [Retrieval](rag-pipeline.md#retrieval).

LangSmith guides: [threads](https://docs.langchain.com/langsmith/threads), [online evaluators](https://docs.langchain.com/langsmith/online-evaluations), [automation rules](https://docs.langchain.com/langsmith/rules), [annotation queues](https://docs.langchain.com/langsmith/annotation-queues), [datasets from traces](https://docs.langchain.com/langsmith/manage-datasets-in-application).
