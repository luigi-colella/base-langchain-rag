# Scope

* **Markdown only.** Users upload Markdown files (`.md`, `.markdown`); the uploaded file is the Document itself, with no conversion step ([Uploads](documents.md#uploads)).
* **English.** Documents and Questions are expected in English; prompts are written for English. Documents or Questions in other languages may retrieve poorly, and this is not tested.
* **One library, one user, no authentication.** All Documents form one shared Library; access is restricted at the network level ([Security](../non-functional/security.md)).

**Why:** one input format keeps ingestion small and fully testable, and what users see in the document view is exactly what is indexed and cited. One language lets prompts and evaluations be tuned for it and gives the widest choice of models and evaluators.
