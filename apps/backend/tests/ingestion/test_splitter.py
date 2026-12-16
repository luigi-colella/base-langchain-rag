"""Docling makes the Chunks; a split that would change the text is refused."""

from textwrap import dedent

import pytest
from langchain_core.documents import Document

from base_langchain_rag.ingestion.markdown_support import (
    FENCED_CODE_BLOCK,
    UNREADABLE_TEXT,
    UnsupportedElement,
    UnsupportedMarkdownError,
)
from base_langchain_rag.ingestion.splitter import (
    CHUNK_SIZE,
    CharacterTokenizer,
    MarkdownSplitter,
    first_changed_line,
)


def _split(text: str, chunk_size: int = 1500) -> list[Document]:
    return MarkdownSplitter(chunk_size=chunk_size).split(dedent(text).lstrip("\n"))


def _refusal(text: str) -> tuple[UnsupportedElement, ...]:
    with pytest.raises(UnsupportedMarkdownError) as refused:
        _split(text)
    return refused.value.elements


def test_each_section_is_a_chunk_with_its_heading_path() -> None:
    chunks = _split(
        """
        Before any heading.

        # Guide

        Intro.

        ## Install

        Run the installer.

        ### Linux

        Use the package.

        ## Use

        Start it.
        """
    )

    assert [(chunk.metadata["heading_path"], chunk.page_content) for chunk in chunks] == [
        ("", "Before any heading."),
        ("Guide", "Intro."),
        ("Guide › Install", "Run the installer."),  # noqa: RUF001
        ("Guide › Install › Linux", "Use the package."),  # noqa: RUF001
        ("Guide › Use", "Start it."),  # noqa: RUF001
    ]


def test_a_heading_without_text_of_its_own_makes_no_chunk() -> None:
    chunks = _split("# Guide\n\n## Install\n\nRun it.\n")

    assert [(chunk.metadata["heading_path"], chunk.page_content) for chunk in chunks] == [
        ("Guide › Install", "Run it.")  # noqa: RUF001
    ]


def test_a_long_section_is_cut_into_chunks_of_the_size_limit() -> None:
    chunks = _split("# Notes\n\n" + "word " * 50 + "\n", chunk_size=60)

    assert all(len(chunk.page_content) <= 60 for chunk in chunks)
    assert " ".join(chunk.page_content for chunk in chunks) == ("word " * 50).strip()
    assert {chunk.metadata["heading_path"] for chunk in chunks} == {"Notes"}


def test_the_given_metadata_is_kept_on_every_chunk() -> None:
    chunks = MarkdownSplitter().split("# A\n\nOne.\n\n# B\n\nTwo.\n", {"document_id": "abc"})

    assert [chunk.metadata for chunk in chunks] == [
        {"document_id": "abc", "heading_path": "A"},
        {"document_id": "abc", "heading_path": "B"},
    ]


def test_an_empty_text_makes_no_chunk() -> None:
    assert MarkdownSplitter().split("") == []


def test_unsupported_markdown_is_refused_before_splitting() -> None:
    assert _refusal("# Code\n\n```python\nx = 1\n```\n") == (
        UnsupportedElement(FENCED_CODE_BLOCK, 3),
    )


def test_a_paragraph_going_on_on_an_indented_line_stays_a_paragraph() -> None:
    (chunk,) = _split("A paragraph\n    # that goes on.\n")

    assert chunk.page_content == "A paragraph # that goes on."
    assert chunk.metadata["heading_path"] == ""


def test_small_blocks_under_the_same_headings_share_a_chunk() -> None:
    (chunk,) = _split("# Notes\n\nOne.\n\nTwo.\n\n- An item\n")

    assert chunk.page_content == "One.\nTwo.\n- An item"


def test_a_whitespace_only_text_makes_no_chunk() -> None:
    assert MarkdownSplitter().split(" \n\n") == []


def test_a_markdown_rewrite_that_changes_the_text_is_refused() -> None:
    # Docling drops the escape, so the Chunk reads as a list item without its number.
    assert _refusal("# Notes\n\n1\\. Not a list item.\n") == (
        UnsupportedElement(UNREADABLE_TEXT, 3),
    )


def test_chunks_holding_more_text_are_refused_at_the_last_line() -> None:
    assert first_changed_line("One.\n\nTwo.\n", ["One.", "Two.", "Three."]) == 3


def test_the_text_reader_sees_is_compared_not_its_markdown() -> None:
    assert (
        first_changed_line(
            "A [link](http://x.y) and ![an image](i.png).\n", ["A link and an image."]
        )
        is None
    )


def test_sizes_are_counted_in_characters() -> None:
    tokenizer = CharacterTokenizer(max_tokens=10)

    assert (tokenizer.count_tokens("café"), tokenizer.get_max_tokens()) == (4, 10)
    assert tokenizer.get_tokenizer()("abc") == 3


def test_a_one_line_paragraph_longer_than_a_chunk_is_cut_at_a_sentence_end() -> None:
    sentence = "The frobnicator turns every input into a well-formed output. "
    paragraph = sentence * (CHUNK_SIZE // len(sentence) + 1)

    first, second = MarkdownSplitter().split(f"# Notes\n\n{paragraph}\n")

    assert len(first.page_content) <= CHUNK_SIZE
    assert first.page_content.endswith(".")
    assert first.page_content + " " + second.page_content == paragraph.strip()
