# Services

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

| Service | Role |
|---|---|
| `caddy` | Single entrypoint: TLS, serves the built SPA, proxies `/api/*` to the api. Image built from `apps/frontend/Dockerfile`; configuration in `infra/caddy/Caddyfile`. |
| `api` | FastAPI, with LangChain, LangGraph and SQLAlchemy: uploads and validation, documents, conversations, the RAG graph, streaming (Agent Protocol subset), rate limits. Application routes live under `/api`; `/healthz` and `/readyz` are at the root and are not proxied by Caddy. |
| `worker` | No HTTP server. Consumes the job queues: ingestion and the scheduled maintenance Jobs. |
| `scheduler` | Publishes the maintenance Jobs on a timetable (APScheduler). No database access. |
| `postgres` | `pgvector/pgvector:pg17` (PostgreSQL 17 with pgvector, full-text search). All application data: Documents, chunks and vectors, record manager, pending uploads, conversations with their Citations, streamed answer runs and their replay buffers, `job_runs`. |
| `rabbitmq` | RabbitMQ 4.4 with management UI, used through aio-pika; topology declared in `infra/rabbitmq/definitions.json` and imported at boot. |
| `migrate` | Runs Alembic migrations (`python -m two_step_rag_reference_app.db.migrate`), then exits. `api` and `worker` start after it succeeds. |

`api`, `worker`, `scheduler` and `migrate` run one image built from `apps/backend/Dockerfile`, with different commands. Each declares the settings it needs in its own module ([Configuration](../development/configuration.md)).

The stack is portable containers orchestrated with docker compose, on any Linux host with Docker ([Deployment](deployment.md)); application code has no binding to a cloud provider, and PostgreSQL can be replaced by a managed one through configuration ([Managed PostgreSQL](deployment.md#managed-postgresql)). The api runs as a single process ([Rate limits](api.md#rate-limits), [Streaming](api.md#streaming)).

**Why:** the same images run on a developer machine, in CI and on any host, so the local environment equals production and integration tests run against what ships. Scaling beyond one host would need another orchestrator, with the same images. Backups, TLS and host security are the operator's.

## Health

| Service | Docker healthcheck |
|---|---|
| `caddy` | `GET :2020/healthz`, an internal listener |
| `api` | `GET /healthz`: the process answers. `/readyz` checks the database, the broker, that every queue has a consumer (`consumers`: the worker is up) and that every scheduled Job ran in the last two intervals (`scheduled_jobs`: the scheduler is up), and answers 503 `degraded` naming the failed checks. |
| `worker`, `scheduler` | `python -m two_step_rag_reference_app.<service>.healthcheck`: the heartbeat file is at most 60 s old (both beat only while connected to the broker) |
| `postgres` | `pg_isready` |
| `rabbitmq` | `rabbitmq-diagnostics check_running` and `check_port_connectivity` |

## Queues

All queues are quorum queues with a delivery limit and a dead-letter queue `<queue>.dlq`. Names state the origin of the job, and queue names come from one Python enum, so a typo is a type error. Jobs are published to the default exchange with the queue name as routing key; the `job-queues` policy dead-letters (at least once, delivery limit 5) to the `dead-letter` exchange, which routes each message to the DLQ of its queue. The scheduler queues have a single active consumer. The `scheduler-dead-letter-queues` policy expires dead letters of the scheduler queues after 7 days: a scheduled Job that expires unread is dead-lettered too, and nothing reads those queues.

| Queue | Published by | Worker behaviour |
|---|---|---|
| `api.documents.ingest` | api (upload confirmed, Retry, Retry all failed, Replace); worker retries and reconciliation also republish here | Split, embed, index ([Ingestion](rag-pipeline.md#ingestion)). Poison message: dead-lettered. |
| `scheduler.documents.reconcile` | scheduler | Reconciliation ([Maintenance](#maintenance)). |
| `scheduler.uploads.purge-expired` | scheduler | Delete expired Pending Uploads. |

Queues, dead-letter queues and policies are declared in `infra/rabbitmq/definitions.json`, imported at broker start. Idempotency, liveness and job freshness: [Maintenance](#maintenance).

### Messages

Publishers use publisher confirms and `mandatory=True`: a message that the broker refuses or cannot route raises an error instead of being lost. An `api.documents.ingest` body is JSON: `{"document_id": "<uuid>", "attempt": 1, "lookups": 0}`. `attempt` counts tries after transient failures and `lookups` counts searches for a Document that was not visible yet; both start at the values shown. A delayed job carries the header `x-opt-delivery-time` (epoch milliseconds, a 64-bit integer), which RabbitMQ 4.4 quorum queues honour natively. A scheduled Job's body is JSON: `{"idempotency_key": "<queue>:<slot start, ISO 8601>", "scheduled_at": "<slot start>"}`, and its message expires (`expiration`) after one interval. Consumers declare their queue passively, so a missing queue stops the service at start; a message is acked only after its handler's database work has committed. Each service holds one reconnecting connection (aio-pika's `RobustConnection`).

**Publish before commit.** The api inserts a Document in an open transaction, publishes its ingest job, waits for the broker's confirm, then commits. If publishing fails, the transaction rolls back and the user gets an error. If the commit fails after publishing, the worker does not find the Document and discards the job after its lookups; if the job arrives before the commit is visible, those lookups find it.

**Why:** ingestion calls a rate-limited model API and must run outside the request, with delayed retries and dead-lettering of poison messages; RabbitMQ 4.4 delays messages natively on quorum queues, and aio-pika keeps the services asyncio end to end. Confirms, `mandatory` and passive declarations make a lost or misrouted message an error, and publishing before the commit means no Document is left without a job and no job refers to a Document that was never committed. Delivery is at least once, so every consumer is idempotent.

## Maintenance

The scheduler (`two_step_rag_reference_app.scheduler`) runs one APScheduler timetable per scheduler queue, every `RECONCILE_INTERVAL_SECONDS` and `PURGE_EXPIRED_INTERVAL_SECONDS` ([scheduler settings](../../apps/backend/src/two_step_rag_reference_app/scheduler/settings.py)). Slots are aligned on whole multiples of the interval since the Unix epoch, so any scheduler instance gives a slot the same idempotency key; each Job is also published at start for the current slot. A Job the broker does not confirm is logged and published again at the next slot (FM-51).

The worker consumes the scheduler queues with prefetch 1 and handles a Job in one transaction:

1. **Stale check.** A Job whose `scheduled_at` is more than one interval old is skipped (FM-23).
2. **Claim.** The idempotency key is inserted into `job_runs`; if it is already there the Job has run and is skipped (FM-22).
3. **Work.**
   - *Reconcile.* Up to 100 dead letters of `api.documents.ingest` are taken from its DLQ: each one fails its Document if the Document is still `pending` or `processing` and has not changed status since the job died (RabbitMQ records the time in the `x-death` header, to the second). Then the Documents stuck in `pending` or `processing` for longer than `DOCUMENTS_STUCK_AFTER_SECONDS` fail if they used `INGEST_MAX_ATTEMPTS` attempts, and are otherwise republished to `api.documents.ingest` with their next attempt number and their stuck timer restarted (FM-21).
   - *Purge expired.* Pending Uploads whose `expires_at` has passed are deleted.
4. **Commit, then settle.** The dead letters are acked after the commit and the message after that. Any failure rolls the whole Job back, puts the dead letters back in the DLQ and requeues the message (FM-52).

The scheduler only publishes. Its timetables use `coalesce=True` and a `misfire_grace_time` of one interval, and each message expires after one interval ([Messages](#messages)), so Jobs never pile up while the worker is down. Liveness: [Health](#health). A new periodic need (data retention, re-indexing, a sync) becomes a new scheduler queue and worker handler.

**Why:** some failures send no event (a lost ingest message, a failure the worker could not record, broker state lost in maintenance, Pending Uploads never confirmed), so something must compare expected and actual state on a schedule and repair it without a person. Deciding *when* is kept apart from doing the work, and every Job is safe under duplicates, concurrent workers, crashes and long outages.
