"""Server-sent events for work that reports progress while it runs."""

import json
import logging
from collections.abc import AsyncIterator, Callable
from queue import Empty, SimpleQueue
from threading import Event, Thread
from typing import Any

from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

logger = logging.getLogger("api.streaming")

# How often to check that the browser is still there while nothing is reported
PING_SECONDS = 1.0

Report = Callable[[dict[str, Any]], None]


class StreamCancelledError(Exception):
    """Raised inside the work when the browser stopped listening"""


class StreamError(Exception):
    """An error whose message may be shown to the user"""


def stream_events(work: Callable[[Report], None]) -> StreamingResponse:
    """
    Run the work in its own thread and send everything it reports.

    When the browser disconnects, the next report raises StreamCancelledError,
    which also stops a model that is still writing.
    """
    events: SimpleQueue[dict[str, Any] | None] = SimpleQueue()
    cancelled = Event()

    def report(event: dict[str, Any]) -> None:
        if cancelled.is_set():
            raise StreamCancelledError
        events.put(event)

    def run() -> None:
        try:
            work(report)
        except StreamCancelledError:
            pass
        except StreamError as exc:
            events.put({"type": "error", "detail": str(exc)})
        except Exception:
            if not cancelled.is_set():
                logger.exception("Streaming request failed")
            events.put({"type": "error", "detail": "Something went wrong; check server logs for details"})
        finally:
            events.put(None)

    def next_event() -> dict[str, Any] | None:
        try:
            return events.get(timeout=PING_SECONDS)
        except Empty:
            return {"type": "ping"}

    async def body() -> AsyncIterator[str]:
        Thread(target=run, daemon=True).start()
        try:
            while (event := await run_in_threadpool(next_event)) is not None:
                yield ": ping\n\n" if event["type"] == "ping" else f"data: {json.dumps(event)}\n\n"
        finally:
            cancelled.set()

    return StreamingResponse(
        body(),
        media_type="text/event-stream",
        # Keep proxies from collecting the events before passing them on
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
