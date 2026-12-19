"""Rate limits count requests per client address and scope (docs/architecture.md#rate-limits)."""

import pytest
from fakes import asgi_request, services
from pydantic import SecretStr, ValidationError

from base_langchain_rag.api.rate_limit import ClientRateThrottle
from base_langchain_rag.api.services import Services
from base_langchain_rag.settings import ApiSettings


def _allowed(throttle: ClientRateThrottle, served_by: Services, address: str | None) -> bool:
    request = asgi_request(served_by)
    if address is None:
        del request.META["REMOTE_ADDR"]
    else:
        request.META["REMOTE_ADDR"] = address
    return throttle.allow_request(request)


def test_each_client_address_has_its_own_window() -> None:
    served_by = services(rate_limits={"api": "1/min"})
    limit = ClientRateThrottle("api")

    assert _allowed(limit, served_by, "10.0.0.1")
    assert _allowed(limit, served_by, "10.0.0.2")
    assert not _allowed(limit, served_by, "10.0.0.1")
    assert 1 <= (limit.wait() or 0) <= 60


def test_scopes_and_applications_count_separately() -> None:
    served_by = services(rate_limits={"api": "1/min", "uploads": "1/min"})
    api, uploads = ClientRateThrottle("api"), ClientRateThrottle("uploads")

    assert _allowed(api, served_by, "10.0.0.1")
    assert _allowed(uploads, served_by, "10.0.0.1")
    assert _allowed(api, services(rate_limits={"api": "1/min"}), "10.0.0.1")


def test_requests_without_a_client_address_share_one_window() -> None:
    served_by = services(rate_limits={"api": "1/min"})
    limit = ClientRateThrottle("api")

    assert _allowed(limit, served_by, None)
    assert not _allowed(limit, served_by, None)


def test_a_forwarded_address_is_not_trusted_by_the_limit() -> None:
    served_by = services(rate_limits={"api": "1/min"})
    limit = ClientRateThrottle("api")

    first = asgi_request(served_by, REMOTE_ADDR="10.0.0.1", HTTP_X_FORWARDED_FOR="1.1.1.1")
    forged = asgi_request(served_by, REMOTE_ADDR="10.0.0.1", HTTP_X_FORWARDED_FOR="2.2.2.2")

    assert limit.allow_request(first)
    assert not limit.allow_request(forged)


@pytest.mark.parametrize("limit", ["10/s", "30/min", "5/10m", "100/hour", "1000/day"])
def test_the_settings_accept_ninja_rate_notation(limit: str) -> None:
    secret = SecretStr("x")

    settings = ApiSettings(
        postgres_password=secret,
        rabbitmq_password=secret,
        google_api_key=secret,
        rate_limit_api=limit,
    )

    assert (settings.rate_limit_api, settings.rate_limit_uploads) == (limit, "30/min")
    assert ClientRateThrottle("api").parse_rate(limit)[0] == int(limit.split("/", maxsplit=1)[0])


@pytest.mark.parametrize("limit", ["often", "30/minute", "0/min", "10 per second"])
def test_the_settings_refuse_other_notations(limit: str) -> None:
    secret = SecretStr("x")

    with pytest.raises(ValidationError, match="not a rate limit such as '30/min'"):
        ApiSettings(
            postgres_password=secret,
            rabbitmq_password=secret,
            google_api_key=secret,
            rate_limit_uploads=limit,
        )
