# Two-Step RAG Reference App

A full-stack RAG app, backend and frontend, that answers questions about your Markdown documents. Upload files, chat with them, and get answers that cite their sources and state whether they are supported by your documents.

"Two-step" is how it answers: it always searches the documents first, then writes the answer from what it found, instead of letting an agent decide when and how often to search ([Question flow](docs/non-functional/rag-pipeline.md#question-flow)).

> [!IMPORTANT]
> **Not a product, and not intended for production environments.** It is provided as is, without support, SLAs or security guarantees.
>
> **No license.** The project is for personal use, so it is published without a license: you can read the code, but reusing it needs the permission of the [repository owner](https://github.com/luigi-colella).

## Preview

![A question about a fictional company handbook is answered with numbered citations and the Supported status; a citation opens its passage, highlighted in the document; a question the documents do not answer gets Not found.](docs/assets/demo.gif)

## Scope

This is a personal reference project. It goes deep on three things rather than covering every RAG technique:

- **Built and maintained by AI coding agents.** No line of code is written by hand. Agents work in a loop of written rules, automated checks and tests; I set the direction through Issues and review every pull request before it is merged.
- **Full stack, with equal care for backend and frontend.** The user experience is designed as deliberately as the pipeline: a consistent design system instead of a generic AI-generated look, clear feedback when something is loading, empty or wrong, and citations that open the cited passage in its document.
- **A baseline for my future projects.** It exists to shorten the start of new work. Defaults and trade-offs are documented with their reasons, so they can be revisited for each project's requirements.

**Left out on purpose:** agentic retrieval, reranking, GraphRAG, multimodal input, formats other than Markdown, authentication and multi-tenancy. I have found that features like these vary widely with the type of RAG and the business requirements, so a reference app is the wrong place to settle them: this one keeps only solid defaults, and each project adds what it needs.

**No answer-quality scores, for the same reason.** Quality depends on the documents a RAG app has to process and on what the business needs from it: a simple pipeline is enough for some, others need an advanced one. A score measured here on a sample corpus would not carry over to a real project. The app can instead trace every question to LangSmith, so that quality is measured on a project's own documents ([Evaluations](docs/non-functional/observability.md#evaluations)).

The full picture: [Scope](docs/functional/scope.md).

## Architecture

```mermaid
flowchart TB
  browser([Browser])
  subgraph stack[Docker Compose stack]
    caddy[<b>Caddy</b><br/>TLS + React UI]
    api[<b>api</b><br/>FastAPI + LangGraph]
    scheduler[<b>scheduler</b><br/>APScheduler]
    mq{{<b>RabbitMQ</b><br/>job queues}}
    worker[<b>worker</b><br/>ingestion + maintenance]
    pg[(<b>PostgreSQL</b><br/>pgvector + full-text)]
  end
  gemini[[<b>Gemini API</b><br/>chat + embeddings]]

  browser <-->|HTTPS, streamed answers| caddy
  caddy <--> api
  api -->|ingestion jobs| mq
  scheduler -->|scheduled jobs| mq
  mq --> worker
  api <-->|hybrid search,<br/>conversations| pg
  worker -->|chunks + vectors| pg
  api <--> gemini
  worker <--> gemini
```

- **Upload.** The api validates the file, stores it and queues a job; the worker splits it, embeds it and indexes it in PostgreSQL, retrying transient failures.
- **Question.** The api runs a LangGraph graph: hybrid search, answer with numbered citations, citation check. The answer streams to the browser as it is written, and a client that reconnects misses nothing.

Every service, queue and health check: [Services](docs/non-functional/services.md). The two flows step by step: [RAG pipeline](docs/non-functional/rag-pipeline.md).

## Documentation

The documentation is what the coding agents work from: every rule is written once, with the reason behind it. It is also the best way to see how the project was designed.

| Area | What it covers | Start with |
|---|---|---|
| **Functional** | What users can do and what they see | [Conversations](docs/functional/conversations.md), [Failure-mode catalogue](docs/functional/failure-modes.md), [UI catalogue](docs/functional/ui-states.md) |
| **Non-functional** | How the system is built and operated, and why | [RAG pipeline](docs/non-functional/rag-pipeline.md), [Frontend](docs/non-functional/frontend.md), [Security](docs/non-functional/security.md) |
| **Development** | How agents and the maintainer work together | [Git workflow](docs/development/git-workflow.md), [Tests](docs/development/testing.md), [Quality gate](docs/development/quality-gate.md) |

- **Run it:** [Running the stack](docs/development/setup.md#running-the-stack); on a server: [Deployment](docs/non-functional/deployment.md).
- **Full index, and the entry point for coding agents:** [AGENTS.md](AGENTS.md).
