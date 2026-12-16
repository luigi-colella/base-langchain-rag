"""The letters and digits a reader sees in Markdown, to compare a Document with its Chunks.

See docs/architecture.md#supported-markdown.

Docling rewrites the Markdown of a Chunk: it normalizes emphasis and list markers, drops block
quote markers, decodes entities, turns autolinks into links and adds a slash to bare domains in
URLs. What it must keep is the text a reader sees, so the text is compared on the letters and
digits of its rendering: link targets, raw HTML, Markdown markers and punctuation are left out.
"""

from collections.abc import Iterator

from markdown_it.token import Token

from base_langchain_rag.ingestion.markdown_support import parse

_LINE_BREAKS = frozenset({"softbreak", "hardbreak"})
_TEXT = frozenset({"text", "code_inline"})
_CODE_BLOCKS = frozenset({"fence", "code_block"})


def _inline(children: list[Token], line: int) -> Iterator[tuple[str, int]]:
    for child in children:
        if child.type in _LINE_BREAKS:
            line += 1
        elif child.type in _TEXT:
            yield from ((character, line) for character in child.content)
        elif child.type == "image":
            yield from _inline(child.children or [], line)


def characters(markdown: str, *, headings: bool = True) -> list[tuple[str, int]]:
    """Return the letters and digits a reader sees in `markdown`, each with its line from 1.

    With `headings=False` the text of headings is left out.
    """
    found: list[tuple[str, int]] = []
    in_heading = False
    for token in parse(markdown)[0]:
        start = token.map[0] + 1 if token.map else 0
        if token.type == "heading_open":
            in_heading = True
        elif token.type == "heading_close":
            in_heading = False
        elif token.type == "inline" and (headings or not in_heading):
            found.extend(_inline(token.children or [], start))
        elif token.type in _CODE_BLOCKS:
            found.extend(
                (character, start + 1 + offset)
                for offset, line in enumerate(token.content.split("\n"))
                for character in line
            )
    return [(character, line) for character, line in found if character.isalnum()]


def letters(markdown: str) -> str:
    """Return the letters and digits a reader sees in `markdown`, headings included."""
    return "".join(character for character, _line in characters(markdown))
