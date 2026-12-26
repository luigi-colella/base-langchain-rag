# Scope

* **Purpose.** A personal project: a full-stack RAG app that serves as a reference to shorten the development of projects with similar requirements. It is not a product, is not intended for production environments and comes without support. It is published without a license.
* **Markdown only.** Users upload Markdown files (`.md`, `.markdown`); the uploaded file is the Document itself, with no conversion step ([Uploads](documents.md#uploads)).
* **English.** Documents and Questions are expected in English; prompts are written for English. Documents or Questions in other languages may retrieve poorly, and this is not tested.
* **One library, one user, no authentication.** All Documents form one shared Library; access is restricted at the network level ([Security](../non-functional/security.md)).

**Why:** saying what the project is for keeps it from being taken for a finished product. It is for personal use, so no license grants others the right to reuse it. One input format keeps ingestion small and fully testable, and what users see in the document view is exactly what is indexed and cited. One language lets prompts and evaluations be tuned for it and gives the widest choice of models and evaluators.
