# Local setup

Requirements: [uv](https://docs.astral.sh/uv/) (it installs Python 3.13), Node.js 24 or later with npm, git, Docker Engine 25 or later with the Compose plugin (the backend tests start PostgreSQL and RabbitMQ with [testcontainers](https://testcontainers-python.readthedocs.io)), and a [Gemini API key](https://aistudio.google.com/apikey) to run the stack with real models.

```bash
uv sync                          # repository tooling (pre-commit)
uv run pre-commit install        # install the pre-commit and pre-push hooks
uv sync --directory apps/backend # backend environment
npm --prefix apps/frontend ci    # frontend dependencies
npm --prefix test-e2e ci         # end-to-end test dependencies
```

## Running the stack

Create `.env`, which git ignores, with random passwords (an existing `.env` is left as it is):

```bash
[ -e .env ] || (umask 077 && cat > .env <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 32)
RABBITMQ_PASSWORD=$(openssl rand -hex 32)
GOOGLE_API_KEY=
EOF
)
```

Write the Gemini key after `GOOGLE_API_KEY=`. Without it the app runs with [fake models](../non-functional/rag-pipeline.md#fake-models), whose Answers are not real. Then start the stack:

```bash
docker compose up -d --wait       # build, start, and wait until every service is healthy
docker compose ps --all           # every service healthy; migrate exited (0)
docker compose logs -f api worker scheduler
docker compose down               # stop and remove the containers; data volumes are kept
docker compose down --volumes     # also delete the database and broker data
```

The app is served on http://localhost (Caddy). `compose.yaml` is the development configuration: it also publishes, on `127.0.0.1` only, the api on port 8000 (`/api/docs`), Postgres on 5432 and RabbitMQ on 5672 with its management UI on http://localhost:15672. A server adds `compose.production.yaml`: see [First start](../non-functional/deployment.md#first-start). Every setting: [Configuration](configuration.md).

## Backend

```bash
cd apps/backend
uv run pytest                          # tests and coverage
uv run pytest --no-cov tests/unit      # unit tests only, without Docker
uv run ruff check                      # lint
uv run ruff format                     # format
uv run pyright                         # type check (strict)
```

Migrations live in `src/two_step_rag_reference_app/db/migrations/`; the models in `src/two_step_rag_reference_app/db/models.py` are their reference, and a test fails when the two differ. With the compose stack running (it publishes Postgres on `localhost:5432`):

```bash
uv run --env-file ../../.env alembic upgrade head                               # apply
uv run --env-file ../../.env alembic revision --autogenerate -m "add a table"   # create one, then review it
uv run --env-file ../../.env alembic check                                      # models and migrations agree
```

## Frontend

```bash
npm --prefix apps/frontend run dev           # development server; proxies /api to the api on port 8000
npm --prefix apps/frontend run test          # tests and coverage
npm --prefix apps/frontend run lint          # ESLint
npm --prefix apps/frontend run typecheck     # TypeScript (strict)
npm --prefix apps/frontend run build         # production build
npm --prefix apps/frontend run generate:api  # regenerate the API client's types after changing api routes
npm --prefix apps/frontend run visual        # screenshot tests, in the Playwright image (needs Docker)
npm --prefix apps/frontend run visual:update # accept new screenshots
```

## End-to-end tests

End-to-end tests ([Tests](testing.md#tests)) need the stack started with fake models, as CI does:

```bash
npm --prefix test-e2e exec playwright install chromium   # once
FAKE_AI_MODELS=true docker compose up -d --build --wait
npm --prefix test-e2e run e2e
```

`npm --prefix test-e2e run lint` and `npm --prefix test-e2e run typecheck` check their code.
