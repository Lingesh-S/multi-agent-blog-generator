"""
Live progress of a running workflow.

The agents are shared between requests, so the listener is kept in a context
variable: each run only reports to whoever started it.
"""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

Listener = Callable[[dict[str, Any]], None]

_listener: ContextVar[Listener | None] = ContextVar("progress_listener", default=None)


@contextmanager
def listening(listener: Listener) -> Iterator[None]:
    """Send every progress event reported inside the block to the listener"""
    token = _listener.set(listener)
    try:
        yield
    finally:
        _listener.reset(token)


def has_listener() -> bool:
    return _listener.get() is not None


def report(event_type: str, **data: Any) -> None:
    """Report an event; does nothing when nobody is listening"""
    listener = _listener.get()
    if listener is not None:
        listener({"type": event_type, **data})
