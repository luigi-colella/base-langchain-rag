"""FM-17: the api's commit failed after it started the ingestion.

The worker never finds the Document: after the lookups of FM-18 the ingestion is discarded.
"""

import uuid

from fakes import (
    FakeIndexer,
    activities,
    activity_list,
    ingest_request,
    run_ingestion,
    time_skipping_worker,
)

from base_langchain_rag.settings import DatabaseSettings


async def test_the_ingestion_is_discarded_after_the_last_lookup(
    database: DatabaseSettings,
) -> None:
    indexer = FakeIndexer()

    async with (
        activities(database, indexer) as work,
        time_skipping_worker(activity_list(work)) as client,
    ):
        outcome = await run_ingestion(client, ingest_request(uuid.uuid4()))

    assert outcome == "discarded"
    assert indexer.calls == 0
