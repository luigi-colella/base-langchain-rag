"""Chunks are exact passages under their heading path; a split that changes the text is refused."""

from textwrap import dedent

import pytest
from langchain_core.documents import Document

from base_langchain_rag.ingestion.markdown_support import (
    FENCED_CODE_BLOCK,
    UnsupportedElement,
    UnsupportedMarkdownError,
)
from base_langchain_rag.ingestion.splitter import MarkdownSplitter, first_changed_line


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

    assert chunk.page_content == "A paragraph\n    # that goes on."
    assert chunk.metadata["heading_path"] == ""


def test_a_line_that_is_no_code_fence_does_not_hide_the_heading_after_it() -> None:
    chunks = _split("``` not a fence `` here\n\n# Title\n\nMore text.\n")

    assert [(chunk.metadata["heading_path"], chunk.page_content) for chunk in chunks] == [
        ("", "``` not a fence `` here"),
        ("Title", "More text."),
    ]


def test_a_chunk_is_the_exact_passage_of_its_blocks() -> None:
    content = (
        "# Notes\n\n   First paragraph,  \nwith a hard line break.\n\n\n> A quote.\n\n- An item\n"
    )

    (chunk,) = MarkdownSplitter().split(content)

    assert chunk.page_content == (
        "First paragraph,  \nwith a hard line break.\n\n\n> A quote.\n\n- An item"
    )
    assert chunk.page_content in content


def test_blocks_of_a_section_are_grouped_up_to_the_size_limit() -> None:
    chunks = _split("# Notes\n\nOne one.\n\nTwo two.\n\nThree three.\n", chunk_size=20)

    assert [chunk.page_content for chunk in chunks] == ["One one.\n\nTwo two.", "Three three."]


def test_the_heading_path_holds_the_text_a_reader_sees() -> None:
    content = (
        "# Using `frob` with **care** ##\n\nText.\n\n"
        "## See [the docs](https://example.com) and ![a logo](logo.png)\n\nMore.\n"
    )

    chunks = MarkdownSplitter().split(content)

    assert [chunk.metadata["heading_path"] for chunk in chunks] == [
        "Using frob with care",
        "Using frob with care › See the docs and a logo",  # noqa: RUF001
    ]


def test_a_split_that_loses_text_is_refused_at_the_line_where_it_differs() -> None:
    assert first_changed_line("# Notes\n\nOne.\n\nTwo.\n", ["One."]) == 5


def test_chunks_holding_more_text_are_refused_at_the_last_line_with_text() -> None:
    assert first_changed_line("One.\n\nTwo.\n\n", ["One.", "Two.", "Three."]) == 3


def test_sections_with_the_same_heading_path_make_separate_chunks() -> None:
    chunks = _split("## Same\n\nOne.\n\n## Same\n\nTwo.\n")

    assert [(chunk.metadata["heading_path"], chunk.page_content) for chunk in chunks] == [
        ("Same", "One."),
        ("Same", "Two."),
    ]
