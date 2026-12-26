# Security

* **No authentication.** Anyone who reaches the application can read, upload and delete every Document and read and delete every Conversation. Restrict who reaches ports 80 and 443: a firewall that admits known addresses, a VPN, or an authenticating reverse proxy in front of Caddy.
* **Secrets.** `.env` holds the passwords and API keys; it is git-ignored and readable by its owner only (created with `umask 077` in [First start](deployment.md#first-start)). Postgres, RabbitMQ and the api are not published on a server (`compose.production.yaml` unpublishes them, [Configuration](deployment.md#configuration)); the RabbitMQ management UI is reachable only in development, from the host.
* **Containers.** The backend image runs as an unprivileged user. Caddy sets `X-Content-Type-Options` and `Referrer-Policy` and drops its `Server` header.
* **Content.** `<script>` elements are removed from uploads after the user confirms ([Scripts](../functional/documents.md#scripts)), and the document view never renders raw HTML nor a link to an unsafe URL such as `javascript:` ([Document view](frontend.md#document-view)). Instructions written inside a Document are passed to the model as data (FM-27).
* **Abuse.** Per-address rate limits protect the Gemini quota ([Rate limits](api.md#rate-limits)); request bodies are limited by Caddy ([Validation](../functional/documents.md#validation)).
* **Data leaving the host.** To Google ([Gemini API key and data use](#gemini-api-key-and-data-use)) and, with tracing on, to LangSmith ([Tracing with LangSmith](observability.md#tracing-with-langsmith)).

## Gemini API key and data use

The worker sends the text of every Document, and the api every Question, the retrieved Chunks and the conversation history, to Google's Gemini API ([Models](rag-pipeline.md#models)). Google's [Gemini API terms](https://ai.google.dev/gemini-api/terms) distinguish two cases:

* **Unpaid quota** (an API key of a Cloud project without an active billing account): Google uses prompts and responses to improve its products, and human reviewers may read them. Do not use it for confidential or personal data. Applications offered to users in the European Economic Area, Switzerland or the United Kingdom must use paid services.
* **Paid services** (an API key of a Cloud project with an active Cloud Billing account): Google does not use prompts and responses to improve its products; it logs them for a limited time to detect abuse.

Create a key for this deployment only and restrict it to the Gemini API. Quotas apply per Cloud project: when one is exhausted, ingestion retries with backoff and then fails the Document (FM-13), and a Question fails (FM-32, [Conversations](../functional/conversations.md#conversations)). Rotating the key means changing `GOOGLE_API_KEY` and running `docker compose up -d` again.
