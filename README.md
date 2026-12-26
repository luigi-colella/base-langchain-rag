# Two-Step RAG Reference App

A full-stack RAG app, backend and frontend, that answers questions about your Markdown documents. Upload files, chat with them, and get answers that cite their sources and state whether they are supported by your documents.

"Two-step" is how it answers: it always searches the documents first, then writes the answer from what it found, instead of letting an agent decide when and how often to search ([Question flow](docs/non-functional/rag-pipeline.md#question-flow)).

## Preview

![A question about a fictional company handbook is answered with numbered citations and the Supported status; a citation opens its passage, highlighted in the document; a question the documents do not answer gets Not found.](docs/assets/demo.gif)

## Scope

This is a personal project: a series of experiments to learn and refine my approach to agentic development, on a full-stack app built entirely with AI coding agents. A RAG app is the test case because it touches everything: backend, frontend, background jobs, streaming and LLM calls. It is not meant for production use. It goes deep on three things rather than covering every RAG technique:

- **Built and maintained by AI coding agents.** No line of code is written by hand. The experiment is the process around the agents: written rules they read before each change, automated checks and tests their work must pass, and pull requests where they declare decisions, assumptions and what they did not verify. I set the direction through Issues and review every pull request before it is merged.
- **Full stack, with equal care for backend and frontend.** The user experience is designed as deliberately as the pipeline: a consistent design system instead of a generic AI-generated look, clear feedback when something is loading, empty or wrong, and citations that open the cited passage in its document.
- **A baseline for my future projects.** What comes out of the experiments can shorten the start of new work. Defaults and trade-offs are documented with their reasons, so they can be revisited for each project's requirements.

**Left out on purpose:** agentic retrieval, reranking, GraphRAG, multimodal input, formats other than Markdown, authentication, multi-tenancy and answer-quality scores. I have found that these vary widely with the type of RAG, the documents it has to process and the business requirements: a simple pipeline is enough for some projects, others need an advanced one. A reference app is the wrong place to settle them, so this one keeps only solid defaults, and each project adds what it needs. Quality, for example, is best measured on a project's own documents, and the app can trace every question to LangSmith for that ([Evaluations](docs/non-functional/observability.md#evaluations)).

The full picture: [Scope](docs/functional/scope.md).

## Architecture

```mermaid
flowchart LR
  user([Browser]) -->|HTTPS| caddy[caddy<br/>TLS + static SPA]
  caddy -->|/api| api[api<br/>FastAPI + LangGraph]
  api -->|SSE| caddy
  api --> pg[(postgres<br/>pgvector + full-text)]
  api -->|api.documents.ingest| mq{{rabbitmq}}
  scheduler[scheduler<br/>APScheduler] -->|scheduler.documents.reconcile<br/>scheduler.uploads.purge-expired| mq
  mq --> worker[worker<br/>ingestion + maintenance]
  worker --> pg
  worker -->|retry| mq
  api --> gemini[[Gemini API]]
  worker --> gemini
  api -.->|optional traces| langsmith[[LangSmith]]
  migrate[migrate<br/>Alembic, one-shot] --> pg
```

- **Upload.** The api validates the file, stores it and queues a job; the worker splits it, embeds it and indexes it in PostgreSQL, retrying transient failures.
- **Question.** The api runs a LangGraph graph: hybrid search, answer with numbered citations, citation check. The answer streams to the browser as it is written, and a client that reconnects misses nothing.

The architecture in detail, with the role and tech stack of every service, the queues and the health checks: [Services](docs/non-functional/services.md#services). The two flows step by step: [RAG pipeline](docs/non-functional/rag-pipeline.md).

## Documentation

The documentation is what the coding agents work from: every rule is written once, with the reason behind it. It is also the best way to see how the project was designed.

| Area | What it covers | Start with |
|---|---|---|
| **Functional** | What users can do and what they see | [Conversations](docs/functional/conversations.md), [Failure-mode catalogue](docs/functional/failure-modes.md), [UI catalogue](docs/functional/ui-states.md) |
| **Non-functional** | How the system is built and operated, and why | [RAG pipeline](docs/non-functional/rag-pipeline.md), [Frontend](docs/non-functional/frontend.md), [Security](docs/non-functional/security.md) |
| **Development** | How agents and the maintainer work together | [Git workflow](docs/development/git-workflow.md), [Tests](docs/development/testing.md), [Quality gate](docs/development/quality-gate.md) |

- **Run it:** [Running the stack](docs/development/setup.md#running-the-stack); on a server: [Deployment](docs/non-functional/deployment.md).
- **Full index, and the entry point for coding agents:** [AGENTS.md](AGENTS.md).
