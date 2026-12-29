"""HTTP routes for blog generation."""

import logging
from contextlib import closing
from typing import Any

from fastapi import APIRouter, HTTPException, Request, status

from src.agents.assistant import clean_edit
from src.agents.orchestrator import WorkflowExecutionError
from src.api.schemas import EditRequest, GenerateRequest, GenerateResponse
from src.api.streaming import StreamError, stream_events
from src.state.progress import listening

router = APIRouter(prefix="/api/v1", tags=["generation"])
logger = logging.getLogger("api")


@router.post(
    "/generate",
    response_model=GenerateResponse,
    status_code=status.HTTP_200_OK,
    summary="Generate a researched blog post",
)
def generate_blog(payload: GenerateRequest, request: Request) -> GenerateResponse:
    """Run the synchronous agent workflow in FastAPI's worker thread pool."""
    try:
        result = request.app.state.orchestrator.run(**payload.model_dump())
    except WorkflowExecutionError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception("Unexpected blog generation error")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Blog generation failed; check server logs for details",
        ) from exc

    return _to_response(payload, result)


@router.post("/generate/stream", summary="Generate a blog post and follow its progress")
def generate_blog_stream(payload: GenerateRequest, request: Request):
    """
    Same as /generate, as server-sent events.

    Events: `agent` when an agent starts, `text` for each piece of the draft,
    `title`, and finally `done` with the article or `error`. A second Writer
    event means the draft is being revised and its text starts over.
    """
    def work(report):
        try:
            with listening(report):
                result = request.app.state.orchestrator.run(**payload.model_dump())
        except WorkflowExecutionError as exc:
            raise StreamError(str(exc)) from exc
        report({"type": "done", "article": _to_response(payload, result).model_dump()})

    return stream_events(work)


@router.post("/edit", summary="Rewrite a selected part of an article")
def edit_text(payload: EditRequest, request: Request):
    """
    Rewrite the text, as server-sent events.

    Events: `text` for each piece, then `done` with the complete cleaned-up
    text, or `error`.
    """
    def work(report):
        pieces = []
        try:
            with closing(request.app.state.assistant.edit(**payload.model_dump())) as stream:
                for piece in stream:
                    pieces.append(piece)
                    report({"type": "text", "text": piece})
        except (OSError, RuntimeError, ValueError) as exc:
            logger.exception("Edit failed")
            raise StreamError("The model did not answer; check that it is running") from exc
        text = clean_edit("".join(pieces), payload.text, payload.after)
        if not text:
            raise StreamError("The model returned nothing; try again")
        report({"type": "done", "text": text})

    return stream_events(work)


def _to_response(payload: GenerateRequest, result: dict[str, Any]) -> GenerateResponse:
    return GenerateResponse(
        topic=result["topic"],
        title=result.get("blog_title") or payload.topic,
        content=result["blog_post"],
        metadata=result.get("blog_metadata") or {},
        sources=result.get("research_sources") or [],
        quality_score=result.get("quality_score"),
        execution_time=result.get("execution_time") or {},
    )
