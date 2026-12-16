"""FM-47 (accepted limit): the heading path keeps a heading's inline Markdown.

Docling drops a closing `#` sequence but writes the heading's inline Markdown as it rewrites it,
with a slash added to bare domains in link targets.
"""

from base_langchain_rag.ingestion.splitter import MarkdownSplitter


def test_the_heading_path_holds_the_heading_with_its_inline_markdown() -> None:
    content = "# Using `frob` with **care** ##\n\nText.\n\n## See [the docs](https://example.com)\n\nMore.\n"

    chunks = MarkdownSplitter().split(content)

    assert [chunk.metadata["heading_path"] for chunk in chunks] == [
        "Using `frob` with **care**",
        "Using `frob` with **care** › See [the docs](https://example.com/)",  # noqa: RUF001
    ]
