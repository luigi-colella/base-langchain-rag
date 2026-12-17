# Deployment

How to run base-langchain-rag on a server and keep it running. The services and their roles are described in [`architecture.md`](architecture.md).

## Target

Any Linux host with Docker Engine 25 or later and the Compose plugin ([Services](architecture.md#services)). The whole application is `compose.yaml`: Caddy, the app, PostgreSQL with pgvector and Redis. It runs on one host, and the app must stay a single container (see [Configuration](#configuration)).

## Prerequisites and sizing

* **Network.** Inbound: Caddy's `HTTP_PORT` (default 80) and, with TLS, `HTTPS_PORT` (default 443, TCP and UDP) ([TLS](#tls)). Outbound: HTTPS to the Gemini API (`generativelanguage.googleapis.com`), to LangSmith when tracing is on, and to Let's Encrypt or ZeroSSL for certificates. The app, Postgres and Redis are only on the stack's internal network.
* **Memory and CPU.** Two vCPUs and 2 GB of memory are a comfortable minimum for a single team; the models run at Google, so the host does no inference.
* **Disk.** About 1 GB for the images. The database grows with the Documents: each Chunk (at most 1,500 characters) stores its text, a 768-dimension vector (3 KB) and index entries, roughly 10 KB in all, so 1 MB of Markdown takes in the order of 10 MB. Conversations add a few kilobytes per Answer. Redis holds only queued jobs and Pending Uploads.
* **Gemini.** A Gemini API key; see [Gemini API key and data use](#gemini-api-key-and-data-use).

## Configuration

`docker compose` reads `.env` next to `compose.yaml`; `.env.example` lists every variable with its default, and the app validates them at start, naming every invalid one. Restrict the file to its owner (`chmod 600 .env`).

- `POSTGRES_PASSWORD` is required. Use a long random value (for example `openssl rand -hex 32`). `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD` take effect when the `postgres-data` volume is first created; changing them later requires changing the role in Postgres too.
- `GOOGLE_API_KEY` is required: the app embeds every Document and Question and runs the Gemini chat model through the Gemini API ([Models](architecture.md#models)).
- `CHAT_MODEL` (default `google-genai:gemini-3.5-flash-lite`) is the model that rewrites follow-up Questions and writes the Answers, in LangChain's `<provider>:<model>` notation. The default is a light model, chosen for latency, cost and request quotas; a larger one may cite and abstain more reliably, which LangSmith evaluations on the deployment's own Questions show ([`evals.md`](evals.md)). Another provider needs its LangChain integration package in the image and its own credentials in the app's environment; the app refuses to start with an unknown provider or a missing package. Each Answer records the model that wrote it.
- `RETRIEVAL_MIN_SIMILARITY` (default 0.60) and `RETRIEVAL_TOP_K` (default 6) set the retrieval cutoff ([Retrieval](architecture.md#retrieval)): raise the similarity to answer "Not found" more often, lower it to let weaker matches reach the model.
- `INGEST_CONCURRENCY` (default 1) is the number of Documents indexed at the same time; raise it only if the Gemini quota allows. `INGEST_MAX_ATTEMPTS` (default 5) bounds the tries after rate limits and timeouts, and `INGEST_TIMEOUT_SECONDS` (default 300) the time of one try. `DOCUMENTS_STUCK_AFTER_SECONDS` (default 900) is the time after which a Document still in ingestion can be retried by the user ([Ingestion](architecture.md#ingestion)).
- `RATE_LIMIT_API` and `RATE_LIMIT_UPLOADS` are the per-address rate limits, counted in the app's memory ([Rate limits](architecture.md#rate-limits)).
- `SITE_ADDRESS`, `HTTP_PORT` and `HTTPS_PORT` configure Caddy ([TLS](#tls)).
- `TRUST_PROXY` (default `1` in `compose.yaml`) names the peers whose `X-Forwarded-For` header gives the client's address, in Express's `trust proxy` notation: one hop, Caddy, which sets the header from the connection and ignores the one the client sent. Raise it only if another proxy that sets the header stands in front of Caddy, and list that proxy in Caddy's `trusted_proxies` too; never trust every peer, or clients choose the address they are counted under.
- `IMAGE_TAG` (default `local`) tags the image `docker compose` builds, so a previous build can be kept beside a new one; `READINESS_TIMEOUT_SECONDS` (default 2) bounds the checks of `/readyz`.
- A running answer lives in the app process ([Streaming](architecture.md#streaming)), so the app runs as one container. Stopping it fails the Questions being answered (users are asked to ask again).
- `FAKE_AI_MODELS` is for end-to-end tests only ([Fake models](architecture.md#fake-models)): leave it empty in a deployment, or every Answer is a fixed text.

`compose.override.yaml` is for development: it publishes the app (bypassing Caddy), Postgres and Redis on `127.0.0.1`. On a server, leave it out by passing `-f compose.yaml` to every command, or put `COMPOSE_FILE=compose.yaml` in `.env`.

### Managed PostgreSQL

The app reaches the database at `POSTGRES_HOST` and `POSTGRES_PORT`, which `compose.yaml` sets to the bundled `postgres` service. A managed PostgreSQL 17 with the `vector` extension available can replace it with an extra compose file, for example `compose.managed-db.yaml`:

```yaml
services:
  app:
    environment:
      POSTGRES_HOST: db.example.com
      POSTGRES_PORT: "5432"
    depends_on: !override
      redis:
        condition: service_healthy
  postgres:
    profiles: [bundled-database]   # never started
```

Start it with `COMPOSE_FILE=compose.yaml:compose.managed-db.yaml` in `.env` (the `!override` tag needs Docker Compose 2.24.4 or later). The database user needs the right to create tables and, on the first migration, the `vector` extension (or an administrator creates it first). `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD` in `.env` then name the managed database and its user.

## First start

```bash
cp .env.example .env && chmod 600 .env        # then set POSTGRES_PASSWORD and GOOGLE_API_KEY
docker compose -f compose.yaml up -d --wait   # build, start, wait until every service is healthy
docker compose -f compose.yaml ps             # app, postgres and redis healthy
```

The app applies pending database migrations when it starts, before it serves requests, so an upgrade runs its migrations before the new code.

## Operating

```bash
docker compose -f compose.yaml logs -f app      # JSON logs
docker compose -f compose.yaml exec app node -e "fetch('http://127.0.0.1:8000/readyz').then(async (r) => console.log(r.status, await r.text()))"
docker compose -f compose.yaml restart app
docker compose -f compose.yaml down             # stop; the volumes and their data are kept
```

`/healthz` answers while the app process runs; `/readyz` answers 503, naming the failed check, when PostgreSQL or Redis does not answer ([Health](architecture.md#health)). Every container restarts by itself unless it was stopped (`restart: unless-stopped`).

While Redis is down, uploads are refused with an error and their Documents fail, to be retried later; jobs waiting in Redis are processed when the app starts again. A Document stuck in ingestion for longer than `DOCUMENTS_STUCK_AFTER_SECONDS`, or whose ingestion failed, shows its reason and a Retry action.

Conversations are kept until a user deletes one from the chat page. Deleting removes its Questions, Answers and Citations in one transaction and keeps only a row with its id and dates, so that old links say it was deleted ([Conversation deletion](architecture.md#conversation-deletion)). Nothing removes Conversations automatically.

## TLS

The `caddy` service is the only published one and terminates TLS ([`infra/caddy/Caddyfile`](../infra/caddy/Caddyfile)). `SITE_ADDRESS` defaults to `:80`, plain HTTP on every host name, as in development and CI. Set it to the host's domain name (for example `rag.example.com`), point the name's DNS record at the host and open ports 80 and 443: Caddy obtains a certificate from Let's Encrypt (or ZeroSSL), renews it, redirects HTTP to HTTPS and serves HTTP/2 and HTTP/3. Certificates live in the `caddy-data` volume; keep it, or every restart asks for new certificates and can hit the issuers' rate limits. With TLS terminated elsewhere (a load balancer), leave `SITE_ADDRESS` at `:80` and add that balancer to Caddy's `trusted_proxies` and `TRUST_PROXY`.

Caddy refuses bodies over 6 MB (uploads are at most 5 MB) and keeps `/healthz` and `/readyz` internal (404). It streams `text/event-stream` responses without buffering.

## Gemini API key and data use

The app sends the text of every Document, every Question, the retrieved Chunks and the conversation history to Google's Gemini API ([Models](architecture.md#models)). Google's [Gemini API terms](https://ai.google.dev/gemini-api/terms) distinguish two cases:

* **Unpaid quota** (an API key of a Cloud project without an active billing account): Google uses prompts and responses to improve its products, and human reviewers may read them. Do not use it for confidential or personal data. Applications offered to users in the European Economic Area, Switzerland or the United Kingdom must use paid services.
* **Paid services** (an API key of a Cloud project with an active Cloud Billing account): Google does not use prompts and responses to improve its products; it logs them for a limited time to detect abuse.

Create a key for this deployment only and restrict it to the Gemini API. Quotas apply per Cloud project: when one is exhausted, ingestion retries with backoff and then fails the Document (FM-13), and a Question fails with "The AI service quota is exhausted, try again later" (FM-32). Rotating the key means changing `GOOGLE_API_KEY` and running `docker compose -f compose.yaml up -d` again.

## Tracing with LangSmith

Tracing is off by default. Set `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY` to send a trace of every Question (each graph step, its prompts, retrieved Chunks and outputs) to LangSmith ([Observability](architecture.md#observability)). `LANGSMITH_ENDPOINT` defaults to the EU region (`https://eu.api.smith.langchain.com`); `LANGSMITH_PROJECT` names the project the traces go to. Traces contain document text and Questions and leave the deployment; deleting a Conversation does not delete its traces, which LangSmith keeps until their retention ends. Evaluating answer quality on the traces: [`evals.md`](evals.md).

### Retention

LangSmith keeps each trace for the period of its [retention tier](https://docs.langchain.com/langsmith/usage-and-billing), then deletes it: base (14 days) or extended (several months). A trace moves to extended retention when an online evaluator or an automation rule with retention extension matches it, or when feedback sent through the API asks for it; extension is on by default for new evaluators and rules. Keep it off on each evaluator and rule unless traces must be kept longer, or disable extended retention for the whole workspace. Traces added to a dataset become dataset examples, which are kept until they are deleted.

## Backups

Documents, Chunks with their vectors, and Conversations with their Citations are in PostgreSQL. Back it up with `pg_dump`:

```bash
docker compose -f compose.yaml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > backup.dump
```

Redis holds the ingest queue and the Pending Uploads, in its append-only file in the `redis-data` volume. Back the volume up with the stack stopped:

```bash
docker compose -f compose.yaml stop app redis
docker run --rm -v base-langchain-rag_redis-data:/data -v "$PWD":/backup alpine tar czf /backup/redis-data.tgz -C /data .
```

Losing it loses only work in flight: Documents waiting for ingestion stay `pending` until they are stuck and the user retries them, and Pending Uploads must be uploaded again.

Restore PostgreSQL with the app stopped, so that nothing writes meanwhile:

```bash
docker compose -f compose.yaml stop app
docker compose -f compose.yaml exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < backup.dump
docker compose -f compose.yaml up -d --wait
```

## Upgrades and rollbacks

```bash
docker compose -f compose.yaml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > before-upgrade.dump
git pull                                                   # or check out the release to run
docker compose -f compose.yaml up -d --build --wait
```

`up --build` rebuilds the image and restarts the services whose image or configuration changed; the new app runs its migrations at start. Questions being answered while the app restarts fail and are asked again by the user (FM-56); Documents in ingestion are taken again from Redis (FM-19). Compare `.env.example` with `.env` after an upgrade: new variables have defaults, but may deserve a value.

Migrations only move the database forward. To roll back, check out the previous version, set `IMAGE_TAG` to the tag of its image if it was kept (or let `--build` build it again), restore the dump taken before the upgrade as shown in [Backups](#backups), and start the stack. Data written after the upgrade is lost.

## Security

* **No authentication.** Anyone who reaches the application can read, upload and delete every Document and read and delete every Conversation. Restrict who reaches it: a firewall that admits known addresses, a VPN, or an authenticating reverse proxy.
* **Secrets.** `.env` holds the passwords and API keys; it is git-ignored and readable by its owner only. Postgres and Redis are not published on a server (keep `compose.override.yaml` out).
* **Containers.** The app image runs as the unprivileged `node` user.
* **Content.** `<script>` elements are removed from uploads after the user confirms ([Scripts](architecture.md#scripts)), and the document view shows Markdown and HTML as text, never rendered. Instructions written inside a Document are passed to the model as data (FM-27); whether a model follows them anyway can be checked with LangSmith evaluations.
* **Abuse.** Per-address rate limits protect the Gemini quota ([Rate limits](architecture.md#rate-limits)); uploads over 5 MB are refused before they are read whole.
* **Data leaving the host.** Document text and Questions go to Google ([Gemini API key and data use](#gemini-api-key-and-data-use)) and, with tracing on, to LangSmith ([Tracing with LangSmith](#tracing-with-langsmith)).
