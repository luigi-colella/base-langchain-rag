"""Per-IP rate limits: Ninja's throttling, counted in the api process's memory.

See docs/architecture.md#rate-limits.

The client address is the peer of the connection, or the address that Caddy puts in
`X-Forwarded-For` when uvicorn trusts the peer (`FORWARDED_ALLOW_IPS`).
"""

from django.http import HttpRequest
from ninja.throttling import BaseThrottle, SimpleRateThrottle

from base_langchain_rag.api.services import services_of


class ClientRateThrottle(SimpleRateThrottle):
    """Count the requests of each client address in one scope, against its application's limit.

    Ninja's sliding window over the timestamps of the requests: a request is refused when the
    scope's limit of requests were counted in the last period. The limit and the counters belong
    to the application serving the request (`Services`). Ninja checks throttles without
    awaiting, so setting them on this shared instance for each request is safe.
    """

    def __init__(self, scope: str) -> None:  # pyright: ignore[reportMissingSuperCall] - the rate is read per request
        """Count requests in `scope`, such as `api` or `uploads`."""
        self.scope = self.limit_scope = scope

    def allow_request(self, request: HttpRequest) -> bool:
        """Count the request, unless the limit is reached."""
        services = services_of(request)
        self.num_requests, self.duration = self.parse_rate(services.rate_limits[self.limit_scope])
        self.cache = services.throttle_cache
        return super().allow_request(request)

    def get_cache_key(self, request: HttpRequest) -> str:
        """Key the counter by scope and client address (`NINJA_NUM_PROXIES = 0`)."""
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


API_LIMIT = ClientRateThrottle("api")
"""Every `/api` route counts against it (`RATE_LIMIT_API`)."""

UPLOAD_LIMIT: list[BaseThrottle] = [API_LIMIT, ClientRateThrottle("uploads")]
"""Routes that upload, confirm, replace or retry Documents count against both limits
(`RATE_LIMIT_UPLOADS`)."""
