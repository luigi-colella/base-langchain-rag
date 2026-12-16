"""Splitting a Document into Chunks with Docling.

See docs/architecture.md#supported-markdown.

Docling's Markdown backend parses the text into a `DoclingDocument`, and its `HybridChunker`
makes Chunks of whole blocks under the same headings, merging small neighbours and cutting
blocks longer than a Chunk at sentence ends where it can. Sizes are counted in characters. The
headings go to the Chunk's heading path, without their inline Markdown.

Text with Markdown that the splitter does not handle yet is refused before splitting
(`markdown_support`). Docling rewrites the Markdown of each Chunk, so after splitting the Chunks
must hold every letter and digit a reader sees in the text that is not a heading, in order
(`plain_text`): a split that would lose, add or move text is refused, naming the line where the
text first differs.
"""

from collections.abc import Mapping, Sequence
from io import BytesIO
from itertools import zip_longest
from typing import TYPE_CHECKING, Any, cast

from docling.datamodel.base_models import DocumentStream, InputFormat
from docling.document_converter import DocumentConverter
from docling_core.transforms.chunker.hybrid_chunker import HybridChunker
from docling_core.transforms.chunker.tokenizer.base import BaseTokenizer
from langchain_core.documents import Document

from base_langchain_rag.ingestion.markdown_support import (
    UNREADABLE_TEXT,
    UnsupportedElement,
    UnsupportedMarkdownError,
    find_unsupported,
)
from base_langchain_rag.ingestion.plain_text import characters, letters

if TYPE_CHECKING:
    from docling_core.transforms.chunker.doc_chunk import DocChunk

CHUNK_SIZE = 1500
"""Characters a Chunk may hold."""

HEADING_PATH_SEPARATOR = " › "  # noqa: RUF001 - the separator of the glossary
"""Joins the headings above a Chunk, outermost first."""


class CharacterTokenizer(BaseTokenizer):
    """Counts a Chunk's size in characters, as the rest of the system does."""

    max_tokens: int

    def count_tokens(self, text: str) -> int:
        """Return the characters of `text`."""
        return len(text)

    def get_max_tokens(self) -> int:
        """Return the characters a Chunk may hold."""
        return self.max_tokens

    def get_tokenizer(self) -> Any:  # noqa: ANN401 - semchunk takes any token counter
        """Return the token counter that `semchunk` calls."""
        return len


def heading_path(headings: Sequence[str] | None) -> str:
    """Join the headings above a Chunk, outermost first."""
    return HEADING_PATH_SEPARATOR.join(headings or [])


def first_changed_line(text: str, chunks: Sequence[str]) -> int | None:
    """Return the line (from 1) where the Chunks first differ from the text, else `None`.

    Only the letters and digits a reader sees count, and headings are left out of the text.
    """
    expected = characters(text, headings=False)
    actual = "".join(letters(chunk) for chunk in chunks)
    for wanted, found in zip_longest(expected, actual):
        if wanted is None:  # the Chunks hold more text: from which line cannot be told
            return len(text.rstrip("\n").split("\n"))
        if wanted[0] != found:
            return wanted[1]
    return None


class MarkdownSplitter:
    """Splits supported Markdown into Chunks that carry their heading path."""

    def __init__(self, chunk_size: int = CHUNK_SIZE) -> None:
        """Make Chunks of at most `chunk_size` characters, without overlap."""
        self._converter = DocumentConverter(allowed_formats=[InputFormat.MD])
        self._chunker = HybridChunker(
            tokenizer=CharacterTokenizer(max_tokens=chunk_size), merge_peers=True
        )

    def split(self, text: str, metadata: Mapping[str, Any] | None = None) -> list[Document]:
        """Split the text into Chunks with `metadata` and their `heading_path`.

        Raise `UnsupportedMarkdownError` if the text holds Markdown the splitter does not
        handle, or if the split would change the text.
        """
        unsupported = find_unsupported(text)
        if unsupported:
            raise UnsupportedMarkdownError(unsupported)
        if not text.strip():
            return []
        stream = DocumentStream(name="document.md", stream=BytesIO(text.encode()))
        document = self._converter.convert(stream).document
        chunks = [
            (chunk.text, cast("DocChunk", chunk).meta.headings)
            for chunk in self._chunker.chunk(document)
        ]
        changed = first_changed_line(text, [chunk_text for chunk_text, _headings in chunks])
        if changed is not None:
            raise UnsupportedMarkdownError([UnsupportedElement(UNREADABLE_TEXT, changed)])
        return [
            Document(
                page_content=chunk_text,
                metadata={**(metadata or {}), "heading_path": heading_path(headings)},
            )
            for chunk_text, headings in chunks
        ]
