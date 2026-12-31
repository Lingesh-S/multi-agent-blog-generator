"""Tests for saved drafts: storage and HTTP routes."""

import pytest
from fastapi.testclient import TestClient

from src.api import app as app_module
from src.api import schemas
from src.storage.drafts import DraftStore

DOCUMENT = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Café ☕"}]}]}


@pytest.fixture
def store(tmp_path):
    return DraftStore(f"sqlite:///{(tmp_path / 'data' / 'drafts.db').as_posix()}")


@pytest.fixture
def use_store():
    """Swap the app's draft store; monkeypatch cannot restore attributes of app.state"""
    original = app_module.app.state.drafts

    def swap(replacement):
        app_module.app.state.drafts = replacement
        return TestClient(app_module.app)

    yield swap
    app_module.app.state.drafts = original


@pytest.fixture
def client(store, use_store):
    return use_store(store)


def create(client, **fields):
    response = client.post("/api/v1/drafts", json={"title": "First", "content": DOCUMENT, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def save(client, draft, **fields):
    body = {"title": draft["title"], "content": DOCUMENT, "word_count": 2, "version": draft["version"]}
    return client.put(f"/api/v1/drafts/{draft['id']}", json={**body, **fields})


def test_draft_round_trip(client):
    sources = [{"url": "https://example.com", "title": "Example", "snippet": "text"}]
    draft = create(client, topic="Coffee", sources=sources, quality_score=0.8, word_count=2)

    loaded = client.get(f"/api/v1/drafts/{draft['id']}").json()

    assert loaded == draft
    assert loaded["content"] == DOCUMENT
    assert loaded["sources"] == sources
    assert loaded["version"] == 1


def test_drafts_survive_a_restart(client, store):
    draft = create(client)

    assert DraftStore(store.database_url).get(draft["id"])["title"] == "First"


def test_list_shows_last_edited_first_without_content(client):
    first = create(client, title="First")
    create(client, title="Second")
    assert save(client, first, title="First, edited").status_code == 200

    drafts = client.get("/api/v1/drafts").json()

    assert [draft["title"] for draft in drafts] == ["First, edited", "Second"]
    assert "content" not in drafts[0]


def test_saving_moves_the_version_forward(client):
    draft = create(client)

    saved = save(client, draft, title="Better title").json()

    assert saved["version"] == 2
    assert client.get(f"/api/v1/drafts/{draft['id']}").json()["title"] == "Better title"


def test_stale_save_does_not_overwrite_newer_text(client):
    draft = create(client)
    save(client, draft, title="From another tab")

    response = save(client, draft, title="Old tab")

    assert response.status_code == 409
    assert client.get(f"/api/v1/drafts/{draft['id']}").json()["title"] == "From another tab"


def test_delete_removes_the_draft(client):
    draft = create(client)
    url = f"/api/v1/drafts/{draft['id']}"

    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404
    assert client.delete(url).status_code == 404
    assert save(client, draft).status_code == 404


def test_oversized_draft_is_rejected(client, monkeypatch):
    monkeypatch.setattr(schemas, "MAX_DRAFT_SIZE", 10)

    response = client.post("/api/v1/drafts", json={"title": "Big", "content": DOCUMENT})

    assert response.status_code == 422


@pytest.mark.parametrize("url", [None, "", "postgresql://localhost/blog", "sqlite:///", "sqlite:///:memory:"])
def test_unusable_database_url_returns_503(use_store, url):
    response = use_store(DraftStore(url)).get("/api/v1/drafts")

    assert response.status_code == 503
    assert "DATABASE_URL" in response.json()["detail"]


def test_unwritable_location_returns_503(use_store, tmp_path):
    blocker = tmp_path / "file"
    blocker.write_text("not a folder")
    client = use_store(DraftStore(f"sqlite:///{(blocker / 'x.db').as_posix()}"))

    assert client.get("/api/v1/drafts").status_code == 503


@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "DELETE"])
def test_browsers_on_allowed_origins_can_use_every_draft_method(client, method):
    origin = app_module.settings.cors_origins[0]
    headers = {
        "Origin": origin,
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "content-type",
    }

    response = client.options("/api/v1/drafts/some-id", headers=headers)

    assert response.status_code == 200, response.text
    assert response.headers["access-control-allow-origin"] == origin
    assert method in response.headers["access-control-allow-methods"]


def test_preflight_from_unknown_origin_is_rejected(client):
    headers = {"Origin": "https://unknown.example", "Access-Control-Request-Method": "DELETE"}

    response = client.options("/api/v1/drafts/some-id", headers=headers)

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers
