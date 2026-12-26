"""FM-42: a file with a link reference definition is rejected.

See docs/functional/documents.md#supported-markdown.
"""

from fakes import unsupported_markdown_message

from two_step_rag_reference_app.db.settings import DatabaseSettings


async def test_a_link_reference_definition_is_rejected(database: DatabaseSettings) -> None:
    content = "# Links\n\nSee [the docs][docs].\n\n# More\n\n[docs]: https://example.com\n"

    message = await unsupported_markdown_message(database, content)

    assert "link reference definition (line 7)" in message
