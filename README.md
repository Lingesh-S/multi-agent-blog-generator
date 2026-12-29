# Multi-Agent Blog Generator

Research a topic and turn it into an edited blog post with a coordinated team of AI agents. Use the web app, the command line, or the HTTP API.

## What it does

- Researches topics with DuckDuckGo, Serper, or Tavily.
- Drafts and reviews articles with Ollama or OpenAI.
- Revises low-scoring drafts using the editor's feedback and keeps the best one.
- Supports configurable audience, tone, and length.
- Caches successful search results with configurable TTL and size limits.
- Drops repeated links from search results so sources are cited once.
- Opens every article in an editor with formatting, autosave and Markdown export, or lets you start from a blank page.
- Rewrites selected text on request: rephrase, shorten, expand, fix grammar, change tone, or work in your own thoughts. You accept or reject each change.
- Shows the article and the current step live while it is being written.
- Includes a responsive web app, REST API, CLI, Docker setup, and optional Prometheus metrics.

## Quick start

Requires Python 3.10 or newer, and Node.js 22 or newer to build the editor. For local generation, install [Ollama](https://ollama.com/) and pull a model, or configure an OpenAI API key.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cd frontend
npm ci
npm run build
cd ..
ollama pull llama3
uvicorn src.api.app:app --reload
```

Open [http://localhost:8000](http://localhost:8000) for the web app, or use the CLI:

```bash
python -m src.cli.main generate --topic "Community solar" --audience "local leaders" --words 700 --format markdown --output article.md
```

## HTTP API

`POST /api/v1/generate` accepts JSON:

```json
{
  "topic": "Community solar",
  "user_requirements": "Focus on practical benefits and trade-offs",
  "target_audience": "local leaders",
  "tone": "professional",
  "word_count": 700
}
```

The response includes the article title and content, metadata, research sources, quality score, and per-agent execution times. Inputs are validated; provider/workflow failures return an error response. Interactive API docs are available at `/docs`, and `/health` reports service liveness. Generation requests are rate-limited in memory per client process; use an API gateway or shared limiter when deploying multiple workers.

Two endpoints answer with server-sent events, so a client can show text as it is written:

- `POST /api/v1/generate/stream` takes the same body as `/generate` and sends `agent`, `text` and `title` events, then `done` with the article.
- `POST /api/v1/edit` rewrites a piece of text. Send an `action` (`rephrase`, `shorten`, `expand`, `grammar`, `tone` or `thoughts`) and the `text`; `tone` also needs a `tone`, and `thoughts` a `note`. It sends `text` events, then `done` with the final text.

Both send `error` with a `detail` if something fails, and closing the connection stops the model. Articles and edits are rate-limited separately.

Drafts are stored under `/api/v1/drafts` with the usual list, create, read, save and delete requests. A save must include the version it started from and gets a `409` response if the draft was changed in the meantime. There are no user accounts, so anyone who can reach the server can read and change its drafts; keep it on your own machine or behind a login.

## Configuration

Settings are loaded from environment variables or a local `.env` file. Copy `.env.example` to `.env` to start from a template with every option. The table below lists common options; the remaining settings are defined in `src/config/settings.py`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `LLM_PROVIDER` | `ollama` | `ollama` or `openai` |
| `LLM_MODEL` | `llama3` | Model name for the selected provider; Ollama names without a tag mean `:latest`, e.g. use `llama3:8b` for another tag |
| `OPENAI_API_KEY` | unset | Required when using OpenAI |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama server address |
| `OLLAMA_NUM_CTX` | `8192` | Ollama context window in tokens; larger values use more memory and can slow generation |
| `SEARCH_PROVIDER` | `duckduckgo` | `duckduckgo`, `serper`, or `tavily` |
| `SERPER_API_KEY` / `TAVILY_API_KEY` | unset | Required by the matching search provider |
| `EDITOR_ENABLED` | `true` | Review drafts with the editor agent |
| `MAX_DRAFTS` | `2` | Most drafts per article (1 to 5); each revision adds model calls, `1` turns revision off |
| `CACHE_ENABLED` | `true` | Enable successful search result caching |
| `CACHE_TTL` | `3600` | Cache lifetime in seconds |
| `DATABASE_URL` | `sqlite:///./data/app.db` | SQLite file for saved drafts |
| `PROMETHEUS_ENABLED` | `false` | Expose HTTP metrics at `/metrics` |
| `CORS_ORIGINS` | `http://localhost:3000` | Allowed browser origins |

## Use cases

- Generate blog posts and newsletters for content marketing.
- Create technical explainers for developers and customers.
- Draft product descriptions based on researched features and audience needs.
- Turn current research into a first draft for editorial review.

## Docker

From the repository root, configure provider environment variables (or a local `.env` file) and start the API plus Ollama:

```bash
docker compose -f docker/docker-compose.yml up --build
```

The web app is available at `http://localhost:8000`. The compose setup starts Ollama and pulls the configured default model on first launch; first model download can take several minutes.

## Development

```bash
pip install -r requirements-dev.txt
pytest
```

The editor lives in `frontend` (React, TypeScript, Vite and Tiptap). `npm run dev` starts it with live reload and forwards API calls to port 8000, `npm test` runs its tests, and `npm run build` writes the files the API serves.

`pytest.ini` runs the suite with coverage and writes an HTML report to `htmlcov/`. Tests that need a live LLM or internet access are marked `requires_llm` and `requires_search`; skip them with `pytest -m "not requires_llm and not requires_search"`.

Core modules live under `src/agents`, `src/tools`, `src/api`, `src/cli`, and `src/state`. See [docs/architecture.md](docs/architecture.md) for the workflow and [docs/QUICKSTART.md](docs/QUICKSTART.md) for API and deployment examples. Planned work is tracked in [docs/ROADMAP.md](docs/ROADMAP.md).

## License

MIT. See [LICENSE](LICENSE).
