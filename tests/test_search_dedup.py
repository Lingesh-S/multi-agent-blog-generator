"""Tests for dropping repeated links from search results."""

from src.tools.search import SearchTool


def make_tool(results):
    tool = SearchTool(provider="serper", api_key="test-key", cache_enabled=False)
    tool.provider.search = lambda query, max_results: [item.copy() for item in results]
    return tool


def test_search_drops_repeated_links_keeping_first():
    tool = make_tool([
        {"title": "First", "link": "https://example.com/post", "snippet": "a"},
        {"title": "Again", "link": "https://Example.com/post/", "snippet": "b"},
        {"title": "Other", "link": "https://example.com/other", "snippet": "c"},
    ])

    results = tool.search("topic")

    assert [item["title"] for item in results] == ["First", "Other"]


def test_search_keeps_results_without_links():
    tool = make_tool([
        {"title": "No link", "link": "", "snippet": "a"},
        {"title": "Also no link", "snippet": "b"},
        {"title": "Linked", "link": "https://example.com", "snippet": "c"},
    ])

    results = tool.search("topic")

    assert len(results) == 3


def test_search_keeps_links_that_differ_by_query_string():
    tool = make_tool([
        {"title": "Page 1", "link": "https://example.com/list?page=1"},
        {"title": "Page 2", "link": "https://example.com/list?page=2"},
    ])

    results = tool.search("topic")

    assert len(results) == 2


def test_search_drops_links_that_differ_only_by_surrounding_whitespace():
    tool = make_tool([
        {"title": "First", "link": "https://example.com/post"},
        {"title": "Padded", "link": "  https://example.com/post \n"},
    ])

    results = tool.search("topic")

    assert [item["title"] for item in results] == ["First"]


def test_search_drops_links_that_differ_only_by_fragment():
    tool = make_tool([
        {"title": "Top", "link": "https://example.com/post"},
        {"title": "Section", "link": "https://example.com/post#intro"},
    ])

    results = tool.search("topic")

    assert [item["title"] for item in results] == ["Top"]


def test_search_keeps_links_that_differ_by_scheme():
    tool = make_tool([
        {"title": "Secure", "link": "https://example.com/post"},
        {"title": "Plain", "link": "http://example.com/post"},
    ])

    results = tool.search("topic")

    assert len(results) == 2


def test_search_keeps_other_results_when_a_link_is_malformed():
    tool = make_tool([
        {"title": "Broken", "link": "http://[broken"},
        {"title": "Good", "link": "https://example.com/post"},
    ])

    results = tool.search("topic")

    assert [item["title"] for item in results] == ["Broken", "Good"]


def test_search_drops_repeated_malformed_links():
    tool = make_tool([
        {"title": "Broken", "link": "http://[broken"},
        {"title": "Broken again", "link": "http://[broken"},
    ])

    results = tool.search("topic")

    assert [item["title"] for item in results] == ["Broken"]
