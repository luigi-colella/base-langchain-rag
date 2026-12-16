"""Where a Chunk's text lies in its Document's text, to highlight a cited passage.

A Chunk's text is not an exact passage of its Document (FM-46): Docling rewrites its Markdown.
It keeps every letter and digit a reader sees, in order (docs/architecture.md#supported-markdown),
while the Document holds more of them where it has Markdown that is not shown: link targets,
entity names, raw HTML. So a Chunk is found as the shortest run of the Document's letters and
digits that holds the Chunk's ones in order.
"""

from dataclasses import dataclass

from base_langchain_rag.ingestion.plain_text import letters

PREFIX_LENGTHS = (32, 16, 8, 1)
"""Lengths of the passage's opening tried, longest first, to find where it may start."""

MAX_STARTS = 50
"""Starts tried for a passage, so that a common opening cannot make the search slow."""


@dataclass(frozen=True)
class PassageSpan:
    """A passage of a text: from `start` (included) to `end` (excluded), in code points."""

    start: int
    end: int


def _end_of_match(squeezed: str, start: int, needle: str) -> int | None:
    """Return the index after the last letter of `needle` found in order from `start`."""
    index = start
    for character in needle:
        index = squeezed.find(character, index)
        if index < 0:
            return None
        index += 1
    return index


def _starts(squeezed: str, needle: str) -> list[int]:
    """Return where `needle` may start: occurrences of its longest prefix found in `squeezed`."""
    for length in PREFIX_LENGTHS:
        prefix = needle[:length]
        starts: list[int] = []
        index = squeezed.find(prefix)
        while index >= 0 and len(starts) < MAX_STARTS:
            starts.append(index)
            index = squeezed.find(prefix, index + 1)
        if starts:
            return starts
    return []


def locate_passage(content: str, passage: str) -> PassageSpan | None:
    """Return the shortest early span of `content` holding the letters and digits of `passage`.

    The span starts at the passage's first letter or digit and ends after its last one, widened
    over the punctuation the passage has around them where the Document has it too. `None` when
    `passage` has no letter or digit or they are not in `content` in order.
    """
    positions = [index for index, character in enumerate(content) if character.isalnum()]
    squeezed = "".join(content[index] for index in positions)
    needle = letters(passage)
    if not needle:
        return None
    spans = [
        (end - start, start, end)
        for start in _starts(squeezed, needle)
        if (end := _end_of_match(squeezed, start, needle)) is not None
    ]
    if not spans:
        return None
    _length, start, end = min(spans)
    return _with_edges(content, passage, positions[start], positions[end - 1] + 1)


def _edges(passage: str) -> tuple[str, str]:
    """Return the passage's characters before its first and after its last letter or digit."""
    visible = "".join(character for character in passage if not character.isspace())
    letters_at = [index for index, character in enumerate(visible) if character.isalnum()]
    return visible[: letters_at[0]], visible[letters_at[-1] + 1 :]


def _widen(content: str, edge: int, characters: str, step: int) -> int:
    """Move `edge` by `step` over `characters`, whitespace aside; keep it if they are not there."""
    moved = edge if step > 0 else edge - 1
    for character in characters if step > 0 else reversed(characters):
        while 0 <= moved < len(content) and content[moved].isspace():
            moved += step
        if not 0 <= moved < len(content) or content[moved] != character:
            return edge
        moved += step
    return moved if step > 0 else moved + 1


def _with_edges(content: str, passage: str, start: int, end: int) -> PassageSpan:
    """Widen the span over the passage's punctuation around it, where the Document has it."""
    before, after = _edges(passage)
    return PassageSpan(start=_widen(content, start, before, -1), end=_widen(content, end, after, 1))
