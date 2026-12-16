"""FM-46 (accepted limit): a Chunk's text is not an exact passage of the Document.

Docling rewrites the Markdown of each Chunk: it joins the lines of a paragraph, drops blank
lines and block quote markers, normalizes emphasis and list markers, puts inline formatting on
lines of its own, turns inline code into a code block and adds a slash to bare domains in link
targets. Only the letters and digits a reader sees are kept in order, so the document view finds
the cited passage by them and highlights it.
"""

from base_langchain_rag.ingestion.splitter import MarkdownSplitter
from base_langchain_rag.library.passages import locate_passage

CONTENT = (
    "# Notes\n\n"
    "   First paragraph,  \nwith a hard line break and __bold__ text.\n\n\n"
    "> A quote with a [link](http://example.com).\n\n"
    "* An item\n"
)


def test_the_chunk_text_differs_from_the_document_text() -> None:
    (chunk,) = MarkdownSplitter().split(CONTENT)

    assert chunk.page_content == (
        "First paragraph,  \nwith a hard line break and \n**bold**\n text.\n"
        "A quote with a \n[link](http://example.com/)\n.\n"
        "- An item"
    )
    assert chunk.page_content not in CONTENT


def test_the_passage_is_still_found_in_the_document_text() -> None:
    (chunk,) = MarkdownSplitter().split(CONTENT)

    span = locate_passage(CONTENT, chunk.page_content)

    assert span is not None
    assert CONTENT[span.start : span.end].startswith("First paragraph,  \nwith")
    assert CONTENT[span.start : span.end].endswith("* An item")
