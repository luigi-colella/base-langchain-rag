"""FM-18: the ingestion starts before the api's transaction has committed.

The worker looks for the Document again after 2, 4 and 8 seconds, and indexes it once visible.
"""

import uuid
from datetime import timedelta

from fakes import (
    FakeIndexer,
    activities,
    activity_list,
    document_state,
    ingest_request,
    insert_document,
    run_ingestion,
    time_skipping_worker,
)
from temporalio import activity

from base_langchain_rag.jobs.workflows import LOOKUP_RETRY
from base_langchain_rag.settings import DatabaseSettings


def test_the_lookups_wait_2_4_and_8_seconds() -> None:
    assert LOOKUP_RETRY.initial_interval == timedelta(seconds=2)
    assert LOOKUP_RETRY.backoff_coefficient == 2
    assert LOOKUP_RETRY.maximum_attempts == 4  # the first look and three more


async def test_the_document_is_indexed_once_it_is_visible(database: DatabaseSettings) -> None:
    indexer = FakeIndexer()
    document_id = uuid.uuid4()

    async with activities(database, indexer) as work:

        @activity.defn(name="find_document")
        async def commit_after_the_first_look(looked_for: str) -> None:
            if activity.info().attempt == 2:
                await insert_document(database, document_id=document_id)
            await work.find_document(looked_for)

        registered = [commit_after_the_first_look, *activity_list(work)[1:]]
        async with time_skipping_worker(registered) as client:
            outcome = await run_ingestion(client, ingest_request(document_id))

    assert outcome == "indexed"
    assert [indexed for indexed, _content in indexer.indexed] == [document_id]
    assert await document_state(database, document_id) == ("indexed", None)
