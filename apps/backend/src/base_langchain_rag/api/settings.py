"""Django settings of the api: only what it uses (docs/architecture.md#web-framework).

The api's own configuration comes from the environment through `ApiSettings`; these settings are
the same in every environment. No Django application is installed: no database access through
Django, no authentication, sessions, admin or CSRF tokens (docs/architecture.md#scope).
"""

import secrets

SECRET_KEY = secrets.token_urlsafe(50)
"""Django refuses to start without one; nothing the api serves is signed with it."""

DEBUG = False

ALLOWED_HOSTS = ["*"]
"""Caddy is the only way in from outside; Docker's health checks call the api as `localhost`."""

ROOT_URLCONF = "base_langchain_rag.api.urls"

INSTALLED_APPS: list[str] = []

MIDDLEWARE = ["base_langchain_rag.logs.request_id_middleware"]

DATABASES: dict[str, dict[str, str]] = {}
"""The api reaches PostgreSQL through SQLAlchemy (docs/architecture.md#services)."""

TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates"}]
"""Renders Ninja's Swagger UI page, which loads its assets from a CDN."""

LOGGING_CONFIG = None
"""`logs.configure_logging` sets up logging; Django's own handlers would print plain text."""

USE_TZ = True

NINJA_NUM_PROXIES = 0
"""Rate limits count the address that uvicorn resolved from `X-Forwarded-For`
(`FORWARDED_ALLOW_IPS`), never the header itself, which a client can forge."""
