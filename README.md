# Two-Step RAG Reference App

A full-stack RAG app, backend and frontend, that answers questions about your Markdown documents. Upload files, chat with them, and get answers that cite their sources and state whether they are supported by your documents.

"Two-step" is how it answers: it always searches the documents first, then writes the answer from what it found, instead of letting an agent decide when and how often to search ([Question flow](docs/non-functional/rag-pipeline.md#question-flow)).

This is a personal project. It serves as a reference to shorten the development of projects with similar requirements: a working example of a RAG pipeline with its API, UI, background processing, tests and deployment ([Scope](docs/functional/scope.md)).

> [!IMPORTANT]
> **Not a product, and not intended for production environments.** It is provided as is, without support, SLAs or security guarantees.
>
> **No license.** The project is for personal use, so it is published without a license: you can read the code, but reusing it needs the permission of the [repository owner](https://github.com/luigi-colella).

## Preview

![A question about a fictional company handbook is answered with numbered citations and the Supported status; a citation opens its passage, highlighted in the document; a question the documents do not answer gets Not found.](docs/assets/demo.gif)

## Documentation

- Quick start: [Running the stack](docs/development/setup.md#running-the-stack); on a server: [Deployment](docs/non-functional/deployment.md).
- Every document, and how to contribute: [AGENTS.md](AGENTS.md).
