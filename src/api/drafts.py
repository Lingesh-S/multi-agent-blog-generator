"""HTTP routes for saved drafts."""

from fastapi import APIRouter, HTTPException, Request, status

from src.api.schemas import Draft, DraftCreate, DraftSummary, DraftUpdate
from src.storage.drafts import DraftConflictError, DraftNotFoundError, DraftStorageError, DraftStore

router = APIRouter(prefix="/api/v1/drafts", tags=["drafts"])

STATUS_CODES = {
    DraftNotFoundError: status.HTTP_404_NOT_FOUND,
    DraftConflictError: status.HTTP_409_CONFLICT,
    DraftStorageError: status.HTTP_503_SERVICE_UNAVAILABLE,
}


def _call(action, *args, **kwargs):
    """Run a storage call and turn its errors into HTTP responses"""
    try:
        return action(*args, **kwargs)
    except tuple(STATUS_CODES) as exc:
        raise HTTPException(status_code=STATUS_CODES[type(exc)], detail=str(exc)) from exc


def _store(request: Request) -> DraftStore:
    return request.app.state.drafts


@router.get("", response_model=list[DraftSummary], summary="List drafts, last edited first")
def list_drafts(request: Request):
    return _call(_store(request).list_all)


@router.post("", response_model=Draft, status_code=status.HTTP_201_CREATED, summary="Create a draft")
def create_draft(payload: DraftCreate, request: Request):
    return _call(_store(request).create, **payload.model_dump())


@router.get("/{draft_id}", response_model=Draft, summary="Open a draft")
def get_draft(draft_id: str, request: Request):
    return _call(_store(request).get, draft_id)


@router.put("/{draft_id}", response_model=DraftSummary, summary="Save a draft")
def update_draft(draft_id: str, payload: DraftUpdate, request: Request):
    return _call(_store(request).update, draft_id, **payload.model_dump())


@router.delete("/{draft_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a draft")
def delete_draft(draft_id: str, request: Request) -> None:
    _call(_store(request).delete, draft_id)
