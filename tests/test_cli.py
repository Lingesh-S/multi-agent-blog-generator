"""Tests for the command line interface without external providers."""

import json

import pytest
from click.testing import CliRunner

from src.cli import main as cli_main

RESULT = {
    "blog_title": "Café culture “explained”",
    "blog_post": "First paragraph.\n\nSecond paragraph with an emoji ☕.",
    "blog_metadata": {"word_count": 9, "paragraph_count": 2, "estimated_reading_time": 1},
    "quality_score": 0.0,
}


class FakeOrchestrator:
    def __init__(self, fail_on=None):
        self.calls = []
        self.fail_on = fail_on

    def run(self, **kwargs):
        self.calls.append(kwargs)
        if kwargs["topic"] == self.fail_on:
            raise RuntimeError("provider unavailable")
        return dict(RESULT, topic=kwargs["topic"])


@pytest.fixture
def orchestrator(monkeypatch):
    fake = FakeOrchestrator(fail_on="Broken topic")
    monkeypatch.setattr(cli_main, "IterativeOrchestrator", lambda: fake)
    monkeypatch.setattr(cli_main, "validate_configuration", lambda: (True, None))
    return fake


def test_generate_saves_markdown_with_unicode(orchestrator, tmp_path):
    output = tmp_path / "posts" / "article.md"

    result = CliRunner().invoke(
        cli_main.cli,
        ["generate", "--topic", "Coffee", "--words", "700", "--format", "markdown", "--output", str(output)],
    )

    assert result.exit_code == 0, result.output
    assert output.read_text(encoding="utf-8").startswith("# Café culture “explained”")
    assert "☕" in output.read_text(encoding="utf-8")
    assert orchestrator.calls[0]["word_count"] == 700


def test_generate_saves_json(orchestrator, tmp_path):
    output = tmp_path / "article.json"

    result = CliRunner().invoke(
        cli_main.cli, ["generate", "--topic", "Coffee", "--format", "json", "--output", str(output)]
    )

    assert result.exit_code == 0, result.output
    assert json.loads(output.read_text(encoding="utf-8"))["topic"] == "Coffee"


def test_generate_stops_on_invalid_configuration(orchestrator, monkeypatch):
    error = "Missing required API keys: OPENAI_API_KEY"
    monkeypatch.setattr(cli_main, "validate_configuration", lambda: (False, error))

    result = CliRunner().invoke(cli_main.cli, ["generate", "--topic", "Coffee"])

    assert result.exit_code != 0
    assert "Missing required API keys" in result.output
    assert orchestrator.calls == []


def test_generate_reports_orchestrator_errors(orchestrator):
    result = CliRunner().invoke(cli_main.cli, ["generate", "--topic", "Broken topic"])

    assert result.exit_code != 0
    assert "provider unavailable" in result.output


def test_display_results_shows_zero_quality_score(capsys):
    cli_main._display_results(RESULT, "markdown")

    assert "Quality Score: 0.00" in capsys.readouterr().out


@pytest.mark.parametrize(
    "text",
    ["See [the docs](https://example.com/guide).", "Close it with [/b] here.", "Type :smile: to react."],
)
def test_display_results_prints_article_text_unchanged(capsys, text):
    cli_main._display_results({"blog_title": "Title", "blog_post": text}, "text")

    assert text in capsys.readouterr().out


def test_display_results_prints_valid_json(capsys):
    post = "A long line with [a link](https://example.com). " * 10
    cli_main._display_results({"blog_title": "Title", "blog_post": post}, "json")

    printed = capsys.readouterr().out
    assert json.loads(printed[printed.index("{"):printed.rindex("}") + 1])["blog_post"] == post


def test_generate_shows_brackets_in_topic(orchestrator):
    result = CliRunner().invoke(cli_main.cli, ["generate", "--topic", "Lists [/b] and list[int]"])

    assert result.exit_code == 0, result.output
    assert "Lists [/b] and list[int]" in result.output


def test_batch_continues_after_error_with_brackets(orchestrator, monkeypatch, tmp_path):
    def fail(**kwargs):
        orchestrator.calls.append(kwargs)
        raise RuntimeError("bad reply [/INST]")

    monkeypatch.setattr(orchestrator, "run", fail)
    config = tmp_path / "batch.json"
    config.write_text('{"topics": [{"topic": "Coffee"}, {"topic": "Tea"}]}', encoding="utf-8")

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code == 1, result.output
    assert result.output.count("bad reply [/INST]") == 2
    assert len(orchestrator.calls) == 2


def test_batch_processes_topics_and_continues_after_errors(orchestrator, tmp_path):
    config = tmp_path / "batch.json"
    first = tmp_path / "first.md"
    config.write_text(
        json.dumps({
            "topics": [
                {"topic": "Thé à la menthe", "audience": "travellers", "output": str(first)},
                {"topic": "Broken topic", "output": str(tmp_path / "broken.md")},
            ]
        }, ensure_ascii=False),
        encoding="utf-8",
    )

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code == 1, result.output
    assert first.read_text(encoding="utf-8").startswith("# Café culture")
    assert not (tmp_path / "broken.md").exists()
    assert orchestrator.calls[0]["target_audience"] == "travellers"
    assert orchestrator.calls[1]["word_count"] == 500


def test_batch_succeeds_when_every_post_is_saved(orchestrator, tmp_path):
    config = tmp_path / "batch.json"
    outputs = [tmp_path / "coffee.md", tmp_path / "tea.md"]
    config.write_text(
        json.dumps({"topics": [{"topic": path.stem, "output": str(path)} for path in outputs]}),
        encoding="utf-8",
    )

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code == 0, result.output
    assert "Saved 2 of 2 posts" in result.output
    assert "Batch processing complete!" in result.output
    assert all(path.exists() for path in outputs)


def test_batch_reports_how_many_posts_are_missing(orchestrator, tmp_path):
    config = tmp_path / "batch.json"
    config.write_text(
        json.dumps({"topics": [
            {"topic": "Coffee", "output": str(tmp_path / "coffee.md")},
            {"topic": "Broken topic"},
            {"topic": "Tea", "word_count": 10},
        ]}),
        encoding="utf-8",
    )

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code == 1
    assert "Saved 1 of 3 posts" in result.output
    assert "2 of 3 topics were not generated" in result.output
    assert "Batch processing complete!" not in result.output


def test_batch_with_no_topics(orchestrator, tmp_path):
    config = tmp_path / "empty.json"
    config.write_text('{"topics": []}', encoding="utf-8")

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code == 0
    assert "No topics found" in result.output
    assert orchestrator.calls == []


def test_batch_stops_on_invalid_configuration(orchestrator, monkeypatch, tmp_path):
    config = tmp_path / "batch.json"
    config.write_text('{"topics": [{"topic": "Coffee"}]}', encoding="utf-8")
    error = "Missing required API keys: OPENAI_API_KEY"
    monkeypatch.setattr(cli_main, "validate_configuration", lambda: (False, error))

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code != 0
    assert "Missing required API keys" in result.output
    assert orchestrator.calls == []


@pytest.mark.parametrize(
    "content",
    ['{"topics": [', '["Coffee"]', '{"topics": "Coffee"}'],
)
def test_batch_rejects_malformed_config(orchestrator, tmp_path, content):
    config = tmp_path / "batch.json"
    config.write_text(content, encoding="utf-8")

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code == 1
    assert "Error:" in result.output
    assert not isinstance(result.exception, (ValueError, AttributeError, TypeError))
    assert orchestrator.calls == []


def test_batch_skips_entries_without_topic(orchestrator, tmp_path):
    config = tmp_path / "batch.json"
    output = tmp_path / "coffee.md"
    config.write_text(
        json.dumps({"topics": [{"audience": "baristas"}, "Tea", {"topic": "Coffee", "output": str(output)}]}),
        encoding="utf-8",
    )

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code == 1, result.output
    assert result.output.count('missing a "topic"') == 2
    assert [call["topic"] for call in orchestrator.calls] == ["Coffee"]
    assert output.exists()


@pytest.mark.parametrize("words", ["50", "99", "5001", "abc"])
def test_generate_rejects_out_of_range_word_count(orchestrator, words):
    result = CliRunner().invoke(cli_main.cli, ["generate", "--topic", "Coffee", "--words", words])

    assert result.exit_code == 2
    assert "--words" in result.output
    assert orchestrator.calls == []


def test_batch_skips_entries_with_invalid_word_count(orchestrator, tmp_path):
    config = tmp_path / "batch.json"
    output = tmp_path / "coffee.md"
    config.write_text(
        json.dumps({"topics": [
            {"topic": "Tea", "word_count": 10},
            {"topic": "Milk", "word_count": "long"},
            {"topic": "Coffee", "word_count": 800, "output": str(output)},
        ]}),
        encoding="utf-8",
    )

    result = CliRunner().invoke(cli_main.cli, ["batch", str(config)])

    assert result.exit_code == 1, result.output
    assert result.output.count("word_count must be") == 2
    assert [call["topic"] for call in orchestrator.calls] == ["Coffee"]
    assert orchestrator.calls[0]["word_count"] == 800


class FakeResponse:
    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self._payload = payload or {}

    def json(self):
        return self._payload


@pytest.fixture
def check_env(monkeypatch):
    class Settings:
        llm_provider = "ollama"
        llm_model = "llama3"
        search_provider = "duckduckgo"
        ollama_base_url = "http://ollama.test"

    settings = Settings()
    monkeypatch.setattr(cli_main, "get_settings", lambda: settings)
    monkeypatch.setattr(cli_main, "validate_configuration", lambda: (True, None))
    return settings


def _patch_ollama(monkeypatch, response=None, error=None):
    import requests

    def fake_get(url, timeout):
        assert url == "http://ollama.test/api/tags"
        if error:
            raise error
        return response

    monkeypatch.setattr(requests, "get", fake_get)


def test_check_reports_available_model(check_env, monkeypatch):
    models = {"models": [{"name": "llama3:latest"}, {"name": "mistral:7b"}]}
    _patch_ollama(monkeypatch, FakeResponse(200, models))

    result = CliRunner().invoke(cli_main.cli, ["check"])

    assert result.exit_code == 0
    assert "Configuration valid" in result.output
    assert "Connected to Ollama" in result.output
    assert "Model 'llama3' available" in result.output


def test_check_reports_missing_model(check_env, monkeypatch):
    _patch_ollama(monkeypatch, FakeResponse(200, {"models": [{"name": "mistral:7b"}]}))

    result = CliRunner().invoke(cli_main.cli, ["check"])

    assert "Model 'llama3' not found" in result.output
    assert "Available: mistral:7b" in result.output


@pytest.mark.parametrize(
    ("configured", "installed", "available"),
    [
        ("mistral:7b", "mistral:7b", True),
        ("llama3:latest", "llama3:latest", True),
        ("mistral:7b", "mistral:latest", False),
        # Ollama resolves a name without a tag to :latest, not to any tag
        ("llama3", "llama3:8b", False),
        ("registry.test:5000/team/llama3", "registry.test:5000/team/llama3:latest", True),
    ],
)
def test_check_compares_model_tags(check_env, monkeypatch, configured, installed, available):
    check_env.llm_model = configured
    _patch_ollama(monkeypatch, FakeResponse(200, {"models": [{"name": installed}]}))

    result = CliRunner().invoke(cli_main.cli, ["check"])

    assert result.exit_code == 0
    status = "available" if available else "not found"
    assert f"Model '{configured}' {status}" in result.output


def test_check_reports_ollama_error_status(check_env, monkeypatch):
    _patch_ollama(monkeypatch, FakeResponse(503))

    result = CliRunner().invoke(cli_main.cli, ["check"])

    assert result.exit_code == 0
    assert "Ollama returned status 503" in result.output


def test_check_reports_unreachable_ollama(check_env, monkeypatch):
    _patch_ollama(monkeypatch, error=ConnectionError("refused"))

    result = CliRunner().invoke(cli_main.cli, ["check"])

    assert result.exit_code == 0
    assert "Cannot connect to Ollama: refused" in result.output
    assert "Check complete" in result.output


def test_check_skips_ollama_for_other_providers(check_env, monkeypatch):
    check_env.llm_provider = "openai"
    _patch_ollama(monkeypatch, error=AssertionError("ollama should not be queried"))

    result = CliRunner().invoke(cli_main.cli, ["check"])

    assert result.exit_code == 0
    assert "Ollama Connection" not in result.output


def test_check_shows_configuration_error(check_env, monkeypatch):
    monkeypatch.setattr(
        cli_main, "validate_configuration", lambda: (False, "Missing required API keys: x")
    )
    check_env.llm_provider = "openai"

    result = CliRunner().invoke(cli_main.cli, ["check"])

    assert result.exit_code == 0
    assert "Configuration error: Missing required API keys: x" in result.output


def test_check_reports_missing_dependency(check_env, monkeypatch):
    import builtins

    real_import = builtins.__import__

    def fake_import(name, *args, **kwargs):
        if name == "ddgs":
            raise ImportError(name)
        return real_import(name, *args, **kwargs)

    check_env.llm_provider = "openai"
    monkeypatch.setattr(builtins, "__import__", fake_import)

    result = CliRunner().invoke(cli_main.cli, ["check"])

    assert "DuckDuckGo Search (ddgs) not installed" in result.output
    assert "FastAPI" in result.output
