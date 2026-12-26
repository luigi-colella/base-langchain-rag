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

**Left out on purpose:** agentic retrieval, reranking, GraphRAG, multimodal input, formats other than Markdown, authentication and multi-tenancy. A project that needs one of them adds it to this baseline. The full picture: [Scope](docs/functional/scope.md).

## Documentation

- Quick start: [Running the stack](docs/development/setup.md#running-the-stack); on a server: [Deployment](docs/non-functional/deployment.md).
- Every document, and how to contribute: [AGENTS.md](AGENTS.md).
