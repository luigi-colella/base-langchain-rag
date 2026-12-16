"""A Chunk is found in its Document's text by its characters that are not whitespace."""

from base_langchain_rag.ingestion.splitter import MarkdownSplitter
from base_langchain_rag.library.passages import PassageSpan, locate_passage

CONTENT = "# Notes\n\n   First paragraph,  \nwith a hard line break.\n\n\n> A quote.\n\n- An item\n"


def test_a_chunk_is_found_although_the_splitter_changed_its_whitespace() -> None:
    (chunk,) = MarkdownSplitter().split(CONTENT)

    span = locate_passage(CONTENT, chunk.page_content)

    assert span == PassageSpan(start=CONTENT.index("First"), end=CONTENT.index("item") + 4)


def test_spans_count_code_points() -> None:
    content = "🙂 Smile.\n\nThe café opens.\n"

    span = locate_passage(content, "The café\nopens.")

    assert span is not None
    assert content[span.start : span.end] == "The café opens."
    assert span.start == 10


def test_the_first_occurrence_is_found() -> None:
    assert locate_passage("Tea. Tea.", "Tea.") == PassageSpan(start=0, end=4)


def test_a_passage_missing_from_the_text_or_without_characters_is_not_found() -> None:
    assert locate_passage(CONTENT, "Another paragraph.") is None
    assert locate_passage(CONTENT, " \n ") is None


def test_a_passage_is_found_where_the_document_has_markdown_it_does_not_show() -> None:
    content = "Intro.\n\nSee [the docs](https://example.com) &amp; more.\n"

    span = locate_passage(content, "See \n[the docs](https://example.com/)\n & more.")

    assert span is not None
    assert content[span.start : span.end] == content[content.index("See") : -1]


def test_the_shortest_span_is_chosen_among_those_that_start_alike() -> None:
    content = "Tea is hot, said nobody. Tea is cold.\n"

    span = locate_passage(content, "Tea is cold.")

    assert span == PassageSpan(start=content.index("Tea is cold"), end=len(content) - 1)


def test_a_passage_whose_letters_are_not_all_in_the_document_is_not_found() -> None:
    assert locate_passage("Tea is hot.", "Tea is cold.") is None
    assert locate_passage("Tea is hot.", "Zebra.") is None


def test_the_span_takes_in_the_punctuation_around_the_passage_where_the_document_has_it() -> None:
    content = "Intro.\n\n- An item.\n"

    assert locate_passage(content, "- An item.") == PassageSpan(start=8, end=18)
    assert locate_passage("An item.", "- An item.") == PassageSpan(start=0, end=8)


def test_punctuation_the_document_does_not_have_there_is_left_out() -> None:
    assert locate_passage("Intro: An item!", "- An item.") == PassageSpan(start=7, end=14)
