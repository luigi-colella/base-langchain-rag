# Scope

A personal project: a series of experiments in agentic development, on a full-stack RAG app built entirely by coding agents. The app also serves as a reference baseline for the maintainer's future projects. It is not a product, is not intended for production environments, comes without support and is published without a license.

## Focus

* **Developed and maintained by coding agents.** No code is written by hand. An agent works in a loop: it reads the rules in `docs/`, makes the change, and corrects it until the checks and tests pass ([Quality gate](../development/quality-gate.md#quality-gate)). The maintainer sets the direction through Issues and verifies the result by reviewing every pull request, whose template asks the agent to declare its decisions, its assumptions, any change to safeguards and what it did not verify ([Git workflow](../development/git-workflow.md#git-workflow)).
* **Backend and frontend alike.** The user interface and experience get the same care as the pipeline: one design system ([Design system](../non-functional/frontend.md#design-system)), a designed and tested screen for every state ([UI catalogue](ui-states.md)), and messages that tell users what happened and what they can do.
* **A baseline to adapt.** Defaults and trade-offs are documented with their reasons, so a new project can keep or change them knowingly.

**Why:** how to work with coding agents is still changing quickly, and trying a process on a complete app shows what makes its result trustworthy; a RAG app is a demanding test case because it involves a backend, a frontend, background jobs, streaming and LLM calls. The time a new project spends on foundations (ingestion, streaming, citations, error handling, tests, deployment) is largely the same each time, and a working baseline saves it. Explicit rules and automated checks catch what a machine can check, so human review concentrates on direction, design and trade-offs. Users judge a RAG app by its interface as much as by its answers.

## Out of scope

* **RAG techniques:** agentic or multi-step retrieval, reranking, GraphRAG, multimodal input.
* **Product capabilities:** authentication, multi-tenancy, input formats other than Markdown, scaling beyond one host.
* **Answer quality scores:** the repository holds no evaluation suite; quality is measured on a deployment's own documents ([Evaluations](../non-functional/observability.md#evaluations)).

**Why:** these features vary widely with the type of RAG and the business requirements: which ones pay off, and in what form, depends on a project's documents, users and budget. The baseline keeps only solid defaults, such as a simple pipeline with predictable cost and latency ([Question flow](../non-functional/rag-pipeline.md#question-flow)); a project adds a feature when its own requirements call for it. Being missing here says nothing about a feature's value. Answer quality depends just as much on the corpus and on what the business needs, a simple pipeline for some and an advanced one for others, so a score measured here on a sample corpus would not carry over to a real project.

## Input and users

* **Markdown only.** Users upload Markdown files (`.md`, `.markdown`); the uploaded file is the Document itself, with no conversion step ([Uploads](documents.md#uploads)).
* **English.** Documents and Questions are expected in English; prompts are written for English. Documents or Questions in other languages may retrieve poorly, and this is not tested.
* **One library, one user, no authentication.** All Documents form one shared Library; access is restricted at the network level ([Security](../non-functional/security.md)).

**Why:** one input format keeps ingestion small and fully testable, and what users see in the document view is exactly what is indexed and cited. One language lets prompts and evaluations be tuned for it and gives the widest choice of models and evaluators.
