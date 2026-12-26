# Deployment

How to run base-langchain-rag on a server and keep it running. The services and their roles are described in [Services](services.md).

## Target

Any Linux host with Docker Engine 25 or later and the Compose plugin, 2.24 or later. The whole application is `compose.yaml`. It runs on one host; the api must stay a single container ([Streaming](api.md#streaming)).

## Prerequisites and sizing

* **Network.** Inbound: ports 80 and 443 (TCP, and UDP 443 for HTTP/3) when Caddy serves a public domain; only the port of `HTTP_PORT` otherwise. Outbound: HTTPS to the Gemini API (`generativelanguage.googleapis.com`), to LangSmith when tracing is on, and to Let's Encrypt when Caddy manages a certificate. Nothing else needs to be reachable ([Security](security.md)).
* **Memory and CPU.** Idle, the six long-running containers use about 600 MB together (RabbitMQ about 200 MB, api and worker about 130 MB each). Two vCPUs and 2 GB of memory are a comfortable minimum for a single team; the models run at Google, so the host does no inference.
* **Disk.** About 2 GB for the images. The database grows with the Documents: each Chunk (at most 1,500 characters) stores its text, a 768-dimension vector (3 KB) and index entries, roughly 10 KB in all, so 1 MB of Markdown takes in the order of 10 MB. Conversations add a few kilobytes per Answer.
* **Gemini.** A Gemini API key; see [Gemini API key and data use](security.md#gemini-api-key-and-data-use).

## Configuration

`docker compose` reads `.env` next to the compose files. Each backend service lists its variables, with their defaults, limits and requirements, in its own module ([Configuration](../development/repository.md#configuration)). A service whose configuration is not valid does not start, and its log names each variable to correct (FM-74).

A server reads two compose files: `compose.yaml`, which alone is the development configuration, and `compose.production.yaml`, which sets `APP_ENV=production` and publishes no port but Caddy's. `COMPOSE_FILE` in `.env` names them, so every plain `docker compose` command below uses both.

What to know beyond the description of each variable:

- `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD` and `GOOGLE_API_KEY` are required. Use long random passwords (for example `openssl rand -hex 32`).
- The api, the worker and the scheduler must agree on the intervals of the maintenance Jobs ([Maintenance](services.md#maintenance)), which `compose.yaml` ensures. The limits on the time of an ingest try are checked at start (FM-72, FM-73).
- Raise `INGEST_CONCURRENCY` only if the Gemini quota allows.
- `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD` take effect when the `postgres-data` volume is first created; changing them later requires changing the role in Postgres too.

The RabbitMQ user is written at every broker start. A node that imports definitions at boot creates no default user, and the committed `infra/rabbitmq/definitions.json` holds only the topology, never credentials; `infra/rabbitmq/entrypoint.sh` adds the user next to it.

### Managed PostgreSQL

`compose.yaml` points `POSTGRES_HOST` and `POSTGRES_PORT` at the bundled `postgres` service. A managed PostgreSQL 17 with the `vector` extension available can replace it with an extra compose file, for example `compose.managed-db.yaml`:

```yaml
x-managed-database: &managed-database
  POSTGRES_HOST: db.example.com
  POSTGRES_PORT: "5432"

services:
  api:
    environment: *managed-database
  worker:
    environment: *managed-database
  migrate:
    environment: *managed-database
    depends_on: !reset {}
  postgres:
    profiles: [bundled-database]   # never started
```

Start it with `COMPOSE_FILE=compose.yaml:compose.production.yaml:compose.managed-db.yaml` in `.env` (the `!reset` tag needs Docker Compose 2.24 or later). The database user needs the right to create tables and, on the first migration, the `vector` extension (or an administrator creates it first). `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD` in `.env` then name the managed database and its user.

## First start

```bash
[ -e .env ] || (umask 077 && cat > .env <<EOF
COMPOSE_FILE=compose.yaml:compose.production.yaml
POSTGRES_PASSWORD=$(openssl rand -hex 32)
RABBITMQ_PASSWORD=$(openssl rand -hex 32)
GOOGLE_API_KEY=
EOF
)
```

Write the Gemini key after `GOOGLE_API_KEY=`, then start the stack:

```bash
docker compose up -d --wait   # build, start, wait until every service is healthy
docker compose ps --all       # every service healthy; migrate exited (0)
```

`api` and `worker` start only after `migrate` succeeds ([Services](services.md#services)), so an upgrade runs its migrations before the new code.

## Operating

```bash
docker compose logs -f api worker scheduler   # JSON logs
docker compose exec api python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/readyz').read().decode())"
docker compose restart worker                 # one service
docker compose down                           # stop; the volumes and their data are kept
```

Health endpoints: [Health](services.md#health). Every long-running container restarts by itself unless it was stopped (`restart: unless-stopped`).

While the worker is down, uploads are accepted and wait as `pending`; the worker indexes them when it starts again. Stuck and failed Documents: [Document lifecycle](../functional/documents.md#document-lifecycle), [Maintenance](services.md#maintenance).

Conversations are kept until a user deletes one from the chat page ([Conversation deletion](../functional/conversations.md#conversation-deletion)). Nothing removes Conversations automatically.

## TLS

With `SITE_ADDRESS` empty, Caddy serves plain HTTP on every host name, which suits a host reached through a VPN or a TLS-terminating load balancer.

To serve a public domain over HTTPS, point the domain's DNS record at the host, set `SITE_ADDRESS` to the domain (for example `rag.example.com`) and restart Caddy. Caddy obtains a certificate from Let's Encrypt, renews it, and redirects HTTP to HTTPS; ports 80 and 443 must be reachable from the internet for the certificate challenge. Certificates are kept in the `caddy-data` volume: keep it across restarts, or every start asks the certificate authority again and may hit its rate limits.

Behind another reverse proxy or load balancer, Caddy sees that proxy's address as the client's, so every user shares one rate-limit counter. Caddy ignores an incoming `X-Forwarded-For` header unless the request comes from a trusted proxy: add the proxy's addresses as `trusted_proxies static <ranges>` in a `servers` block of the global options in `infra/caddy/Caddyfile`.

## Backups

All application data is in PostgreSQL ([Services](services.md#services)). Back it up with `pg_dump`:

```bash
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > backup.dump
```

Restore into a running stack with the application stopped, so that nothing writes meanwhile:

```bash
docker compose stop caddy api worker scheduler
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < backup.dump
docker compose up -d --wait
```

RabbitMQ needs no backup: its topology and user are written at every start ([Configuration](#configuration)). The messages it holds are recoverable: a lost ingest job leaves its Document `pending` or `processing`, and reconciliation queues it again once it is stuck (FM-21); scheduled Jobs are published again at the next slot. The `caddy-data` volume holds the TLS certificates, which Caddy obtains again if it is lost.

## Upgrades and rollbacks

```bash
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > before-upgrade.dump
git pull                                                   # or check out the release to run
docker compose up -d --build --wait
```

`up --build` rebuilds the images, runs `migrate` and restarts the services whose image or configuration changed. Questions being answered while the api restarts fail and are asked again by the user (FM-56); Documents in ingestion are redelivered to the new worker (FM-19). The changes of the services' `settings.py` ([Configuration](#configuration)) show new variables: they have defaults, but may deserve a value.

A `.env` written for a version without `compose.production.yaml` needs one change: `COMPOSE_FILE=compose.yaml:compose.production.yaml`, in place of `COMPOSE_FILE=compose.yaml` or of passing `-f compose.yaml`. `compose.yaml` alone now starts the development configuration. Its other lines keep working, empty ones included, unless they break one of the rules checked at start (FM-70 to FM-73).

Migrations only move the database forward. To roll back, check out the previous version, set `IMAGE_TAG` to the tag of its images if they were kept (or let `--build` build them again), restore the dump taken before the upgrade as shown in [Backups](#backups), and start the stack. Data written after the upgrade is lost.
