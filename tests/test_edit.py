"""Tests for AI edits of selected text and for streamed answers."""

import json
import threading
import time

import pytest
from fastapi.testclient import TestClient

from src.agents import assistant as assistant_module
from src.agents.assistant import INSTRUCTIONS, WritingAssistant, clean_edit
from src.agents.orchestrator import WorkflowExecutionError
from src.api import app as app_module
from src.api.streaming import StreamCancelledError, stream_events
from src.state.progress import report


class FakeLLM:
    def __init__(self, pieces=("New ", "text."), error=None):
        self.pieces = pieces
        self.error = error
        self.calls = []
        self.closed = False

    def stream(self, prompt, **options):
        self.calls.append((prompt, options))
        try:
            yield from self.pieces
            if self.error:
                raise self.error
        finally:
            self.closed = True


@pytest.fixture
def llm(monkeypatch):
    fake = FakeLLM()
    monkeypatch.setattr(assistant_module, "LLMProvider", lambda: fake)
    monkeypatch.setattr(app_module.app.state, "assistant", WritingAssistant(), raising=False)
    app_module.request_times.clear()
    yield fake
    app_module.request_times.clear()


def events(response):
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/event-stream")
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


def edit(**body):
    return TestClient(app_module.app).post("/api/v1/edit", json={"action": "rephrase", "text": "Old text.", **body})


def test_edit_streams_pieces_then_the_full_text(llm):
    assert events(edit()) == [
        {"type": "text", "text": "New "},
        {"type": "text", "text": "text."},
        {"type": "done", "text": "New text."},
    ]


@pytest.mark.parametrize("action", INSTRUCTIONS)
def test_every_action_is_accepted(llm, action):
    assert events(edit(action=action, tone="casual", note="I tried this"))[-1]["type"] == "done"


def test_prompt_has_the_context_the_model_needs(llm):
    edit(action="thoughts", note="I tried this", title="My post", before="Earlier.", after="Later.", sources=["A fact"])

    prompt, _ = llm.calls[0]
    for part in ("Old text.", "I tried this", "My post", "Earlier.", "Later.", "A fact"):
        assert part in prompt


def test_simple_rewrites_get_no_context_to_copy(llm):
    edit(action="shorten", title="My post", before="Earlier.", after="Later.", sources=["A fact"])

    for part in ("My post", "Earlier.", "Later.", "A fact"):
        assert part not in llm.calls[0][0]


def test_shorten_names_a_word_limit(llm):
    edit(action="shorten", text="word " * 50)

    assert "at most 30 words" in llm.calls[0][0]


def test_tone_reaches_the_prompt(llm):
    edit(action="tone", tone="technical")

    assert "in a technical tone" in llm.calls[0][0]


@pytest.mark.parametrize(
    "body",
    [
        {"action": "translate"},
        {"action": "tone"},
        {"action": "thoughts", "note": "  "},
        {"text": "  \n"},
        {"text": "x" * 6001},
    ],
)
def test_invalid_edits_are_rejected(llm, body):
    assert edit(**body).status_code == 422
    assert llm.calls == []


def test_model_failure_is_reported_without_details(llm):
    llm.error = ConnectionError("secret host")

    last = events(edit())[-1]

    assert last["type"] == "error"
    assert "secret host" not in last["detail"]


def test_empty_answer_is_an_error(llm):
    llm.pieces = ("  ", "\n")

    assert events(edit())[-1] == {"type": "error", "detail": "The model returned nothing; try again"}


@pytest.mark.parametrize(
    "answer, expected",
    [
        ("Here's the rephrased text:\n\nShort.", "Short."),
        ("Sure! Here is a shorter version:\nShort.", "Short."),
        ("**Bold** start.", "**Bold** start."),
        ('"Short."', "Short."),
        ('"Yes," she said, "no."', '"Yes," she said, "no."'),
        ("```markdown\n- a\n- b\n```", "- a\n- b"),
        ("Here is the thing: it works.", "Here is the thing: it works."),
        ("'Tis fine.", "'Tis fine."),
    ],
)
def test_clean_edit_removes_only_the_wrapping(answer, expected):
    assert clean_edit(answer, "Original text.") == expected


def test_clean_edit_cuts_a_copy_of_the_next_paragraph():
    after = "The next paragraph is long enough to be recognised as a copy."

    assert clean_edit(f"Short.\n\n{after}", "Original.", after) == "Short."
    assert clean_edit("Short.", "Original.", after) == "Short."


def test_clean_edit_keeps_quotes_the_author_had():
    assert clean_edit('"Better quote."', '"Quote."') == '"Better quote."'


def test_edits_and_articles_have_separate_limits(llm, monkeypatch):
    monkeypatch.setattr(app_module.settings, "rate_limit_requests", 1)

    assert edit().status_code == 200
    assert edit().status_code == 429
    # Reaches validation, so it was not blocked by the edit limit
    assert TestClient(app_module.app).post("/api/v1/generate/stream", json={}).status_code == 422
    assert TestClient(app_module.app).post("/api/v1/generate", json={}).status_code == 429


class FakeOrchestrator:
    error = None

    def run(self, **kwargs):
        report("agent", agent="Writer")
        report("text", text="Draft")
        if self.error:
            raise self.error
        return {"topic": kwargs["topic"], "blog_title": "Title", "blog_post": "Draft", "quality_score": 0.9}


def generate(monkeypatch, error=None):
    orchestrator = FakeOrchestrator()
    orchestrator.error = error
    app_module.request_times.clear()
    # Undone after each call: pytest 9.2 cannot undo two patches of the same app.state attribute
    with monkeypatch.context() as patch:
        patch.setattr(app_module.app.state, "orchestrator", orchestrator, raising=False)
        return events(TestClient(app_module.app).post("/api/v1/generate/stream", json={"topic": "Community solar"}))


def test_article_stream_ends_with_the_article(monkeypatch):
    result = generate(monkeypatch)

    assert [event["type"] for event in result] == ["agent", "text", "done"]
    assert result[-1]["article"]["title"] == "Title"
    assert result[-1]["article"]["content"] == "Draft"


def test_article_stream_reports_failures(monkeypatch):
    assert generate(monkeypatch, WorkflowExecutionError("research failed"))[-1] == {
        "type": "error", "detail": "research failed",
    }
    assert "secret" not in generate(monkeypatch, RuntimeError("secret internals"))[-1]["detail"]


def test_disconnecting_stops_the_work():
    import asyncio

    stopped = threading.Event()

    def work(send):
        try:
            while True:
                send({"type": "text", "text": "x"})
                time.sleep(0.01)
        except StreamCancelledError:
            stopped.set()
            raise

    async def read_one():
        body = stream_events(work).body_iterator
        assert (await anext(body)).startswith("data: ")
        await body.aclose()

    asyncio.run(read_one())

    assert stopped.wait(timeout=5)
