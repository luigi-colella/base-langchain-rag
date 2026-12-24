"""Splitting a Document into Chunks that are exact passages of its text.

See docs/architecture.md#supported-markdown.

The text is parsed as CommonMark with markdown-it-py. Each ATX heading opens a section and is
recorded in the heading path, as the text a reader sees (without inline Markdown or a closing `#`
sequence). The text of each section is cut by LangChain's `RecursiveCharacterTextSplitter` with
its Markdown separators, and each Chunk's text is the slice of the Document's text at the
piece's `start_index`, so it is an exact passage.

Text with Markdown that the splitter does not handle yet is refused before splitting
(`markdown_support`). After splitting, the Chunks must hold every character of the text that is
not whitespace and not part of a heading, in order: a split that would lose, add or move text
(a case no rule foresaw) is refused too, naming the line where the text first differs.
"""

from collections.abc import Iterator, Mapping, Sequence
from itertools import zip_longest
from typing import Any

from langchain_core.documents import Document
from langchain_text_splitters import Language, RecursiveCharacterTextSplitter
from markdown_it.token import Token

from base_langchain_rag.ingestion.markdown_support import (
    UNREADABLE_TEXT,
    UnsupportedElement,
    UnsupportedMarkdownError,
    find_unsupported,
    heading_lines,
    parse,
)

CHUNK_SIZE = 1500
"""Characters a Chunk may hold."""

SPLITTER_VERSION = 2
"""Version of the splitting rules below; stored with every indexed Document.

Version 1 was LangChain's `MarkdownHeaderTextSplitter`, whose Chunks were not exact passages.
"""

HEADING_PATH_SEPARATOR = " › "  # noqa: RUF001 - the separator of the glossary
"""Joins the headings above a Chunk, outermost first."""


def visible_text(children: Sequence[Token]) -> str:
    """Return the text a reader sees in a heading's inline tokens: no Markdown, no raw HTML."""
    parts: list[str] = []
    for child in children:
        if child.type in {"text", "code_inline"}:
            parts.append(child.content)
        elif child.type == "image":
            parts.append(visible_text(child.children or []))
    return "".join(parts)


def sections(text: str) -> Iterator[tuple[int, int, str]]:
    """Yield the span of each section's text under its headings, and its heading path."""
    starts = [0, *(index + 1 for index, character in enumerate(text) if character == "\n")]
    starts.append(len(text))
    tokens = parse(text)[0]
    headings: list[tuple[int, str]] = []
    start, path = 0, ""
    for index, token in enumerate(tokens):
        if token.type == "heading_open" and token.level == 0 and token.map is not None:
            yield start, starts[token.map[0]], path
            level = int(token.tag[1])
            headings = [heading for heading in headings if heading[0] < level]
            headings.append((level, visible_text(tokens[index + 1].children or [])))
            start, path = starts[token.map[1]], HEADING_PATH_SEPARATOR.join(n for _, n in headings)
    yield start, len(text), path


def first_changed_line(text: str, chunks: Sequence[str]) -> int | None:
    """Return the line (from 1) where the Chunks first differ from the text, else `None`.

    Only characters that are not whitespace count, and heading lines are left out of the text.
    """
    lines = text.split("\n")
    headings = heading_lines(parse(text)[0])
    expected = [
        (character, index + 1)
        for index, line in enumerate(lines)
        if index not in headings
        for character in line
        if not character.isspace()
    ]
    actual = [character for chunk in chunks for character in chunk if not character.isspace()]
    for wanted, found in zip_longest(expected, actual):
        if wanted is None:  # the Chunks hold more text: from which line cannot be told
            return max(index + 1 for index, line in enumerate(lines) if line.strip())
        if wanted[0] != found:
            return wanted[1]
    return None


class MarkdownSplitter:
    """Splits supported Markdown into Chunks that carry their heading path."""

    def __init__(self, chunk_size: int = CHUNK_SIZE) -> None:
        """Make Chunks of at most `chunk_size` characters, without overlap."""
        self._splitter = RecursiveCharacterTextSplitter.from_language(
            Language.MARKDOWN, chunk_size=chunk_size, chunk_overlap=0, add_start_index=True
        )

    def chunks(self, text: str) -> Iterator[tuple[str, str]]:
        """Yield each Chunk's text and heading path, in the order of the text."""
        for start, end, heading_path in sections(text):
            for piece in self._splitter.create_documents([text[start:end]]):
                offset = start + piece.metadata["start_index"]
                yield text[offset : offset + len(piece.page_content)], heading_path

    def split(self, text: str, metadata: Mapping[str, Any] | None = None) -> list[Document]:
        """Split the text into Chunks with `metadata` and their `heading_path`.

        Raise `UnsupportedMarkdownError` if the text holds Markdown the splitter does not
        handle, or if the split would change the text.
        """
        unsupported = find_unsupported(text)
        if unsupported:
            raise UnsupportedMarkdownError(unsupported)
        chunks = list(self.chunks(text))
        changed = first_changed_line(text, [chunk_text for chunk_text, _path in chunks])
        if changed is not None:
            raise UnsupportedMarkdownError([UnsupportedElement(UNREADABLE_TEXT, changed)])
        return [
            Document(
                page_content=chunk_text,
                metadata={**(metadata or {}), "heading_path": heading_path},
            )
            for chunk_text, heading_path in chunks
        ]
