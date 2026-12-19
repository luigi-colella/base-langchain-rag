"""The api's routes: health checks at the root, everything else under `/api` (Caddy's prefix)."""

from django.urls import path

from base_langchain_rag.api.health import healthz, readyz
from base_langchain_rag.api.routes import api

urlpatterns = [
    path("healthz", healthz),
    path("readyz", readyz),
    path("api/", api.urls),
]
