"""Splitting a Document into Chunks that are exact passages of its text.

See docs/architecture.md#supported-markdown.

The text is parsed as CommonMark with markdown-it-py, which gives the source lines of every
top-level block. Each ATX heading opens a section and is recorded in the heading path, as the
text a reader sees (without inline Markdown or a closing `#` sequence). The blocks of a section
are grouped, in order, into Chunks of at most `chunk_size` characters, and each Chunk's text is
the slice of the Document's text from its first block to its last one, so it is an exact passage.
A block longer than a Chunk is cut by LangChain's `RecursiveCharacterTextSplitter`, whose pieces
are slices of the block.

Text with Markdown that the splitter does not handle yet is refused before splitting
(`markdown_support`). After splitting, the Chunks must hold every character of the text that is
not whitespace and not part of a heading, in order: a split that would lose, add or move text
(a case no rule foresaw) is refused too, naming the line where the text first differs.
"""

from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from itertools import zip_longest
from typing import Any

from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter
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

HEADING_PATH_SEPARATOR = " › "  # noqa: RUF001 - the separator of the glossary
"""Joins the headings above a Chunk, outermost first."""


@dataclass(frozen=True)
class Block:
    """A top-level block that is not a heading: its span in the text, headings above it."""

    start: int
    end: int
    heading_path: str


def visible_text(children: Sequence[Token]) -> str:
    """Return the text a reader sees in a heading's inline tokens: no Markdown, no raw HTML."""
    parts: list[str] = []
    for child in children:
        if child.type in {"text", "code_inline"}:
            parts.append(child.content)
        elif child.type == "image":
            parts.append(visible_text(child.children or []))
    return "".join(parts)


def blocks(text: str) -> Iterator[Block]:
    """Yield the top-level blocks of `text` that are not headings, trimmed of whitespace."""
    starts = [0, *(index + 1 for index, character in enumerate(text) if character == "\n")]
    starts.append(len(text))
    tokens = parse(text)[0]
    headings: list[tuple[int, str]] = []
    for index, token in enumerate(tokens):
        if token.level != 0 or token.map is None:
            continue
        if token.type == "heading_open":
            level = int(token.tag[1])
            headings = [heading for heading in headings if heading[0] < level]
            headings.append((level, visible_text(tokens[index + 1].children or [])))
            continue
        first, last = token.map
        start, end = starts[first], starts[last]
        start += len(text[start:end]) - len(text[start:end].lstrip())
        end = start + len(text[start:end].rstrip())
        yield Block(start, end, HEADING_PATH_SEPARATOR.join(name for _level, name in headings))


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
        self._chunk_size = chunk_size
        self._long_blocks = RecursiveCharacterTextSplitter(chunk_size=chunk_size, chunk_overlap=0)

    def _flush(self, text: str, group: Sequence[Block]) -> Iterator[tuple[str, str]]:
        """Yield the Chunks of a group of blocks: one, or the pieces of a block too long."""
        start, end, path = group[0].start, group[-1].end, group[0].heading_path
        if end - start <= self._chunk_size:
            yield text[start:end], path
        else:
            yield from ((piece, path) for piece in self._long_blocks.split_text(text[start:end]))

    def chunks(self, text: str) -> Iterator[tuple[str, str]]:
        """Yield each Chunk's text and heading path, in the order of the text."""
        group: list[Block] = []
        for block in blocks(text):
            if group and (
                block.heading_path != group[0].heading_path
                or block.end - group[0].start > self._chunk_size
            ):
                yield from self._flush(text, group)
                group = []
            group.append(block)
        if group:
            yield from self._flush(text, group)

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
