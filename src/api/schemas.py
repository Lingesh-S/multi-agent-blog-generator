"""Request and response models for the public API."""

import json
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, Field, field_validator, model_validator


class GenerateRequest(BaseModel):
    """Options accepted by the blog generation endpoint."""

    model_config = {"extra": "forbid", "str_strip_whitespace": True}

    topic: str = Field(min_length=3, max_length=200)
    user_requirements: str | None = Field(default=None, max_length=5000)
    target_audience: str = Field(default="general", min_length=1, max_length=200)
    tone: str = Field(default="professional", min_length=1, max_length=100)
    word_count: int = Field(default=500, ge=100, le=5000)

    @field_validator("user_requirements")
    @classmethod
    def blank_requirements_to_none(cls, value: str | None) -> str | None:
        """The dashboard sends an empty string when no requirements are given."""
        return value or None


class GenerateResponse(BaseModel):
    """Generated article and the useful workflow metadata."""

    topic: str
    title: str
    content: str
    metadata: dict[str, Any]
    sources: list[dict[str, str]]
    quality_score: float | None = None
    execution_time: dict[str, float]


class EditRequest(BaseModel):
    """A selected part of an article and what to do with it."""

    model_config = {"extra": "forbid"}

    action: Literal["rephrase", "shorten", "expand", "tone", "grammar", "thoughts"]
    text: str = Field(min_length=1, max_length=6000, pattern=r"\S", description="Selected text as Markdown")
    tone: str = Field(default="", max_length=100)
    note: str = Field(default="", max_length=2000, description="What the author wants to add or change")
    title: str = Field(default="", max_length=300)
    before: str = Field(default="", max_length=1000)
    after: str = Field(default="", max_length=1000)
    sources: list[Annotated[str, Field(max_length=1000)]] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def require_details(self) -> "EditRequest":
        if self.action == "tone" and not self.tone.strip():
            raise ValueError("choose a tone")
        if self.action == "thoughts" and not self.note.strip():
            raise ValueError("write what you want to add")
        return self


class HealthResponse(BaseModel):
    status: str
    application: str
    version: str


MAX_DRAFT_SIZE = 2_000_000


def _limit_size(value: dict[str, Any]) -> dict[str, Any]:
    if len(json.dumps(value)) > MAX_DRAFT_SIZE:
        raise ValueError("draft is too large")
    return value


EditorDocument = Annotated[
    dict[str, Any], AfterValidator(_limit_size), Field(description="Editor document as JSON")
]


class DraftUpdate(BaseModel):
    """Everything the editor saves, with the version it started from."""

    model_config = {"extra": "forbid"}

    title: str = Field(max_length=300)
    content: EditorDocument
    word_count: int = Field(default=0, ge=0)
    version: int = Field(ge=1)


class DraftCreate(BaseModel):
    """A new draft, either blank or from a generated article."""

    model_config = {"extra": "forbid"}

    title: str = Field(default="", max_length=300)
    content: EditorDocument
    word_count: int = Field(default=0, ge=0)
    topic: str | None = Field(default=None, max_length=200)
    sources: list[dict[str, str]] = Field(default_factory=list, max_length=100)
    quality_score: float | None = Field(default=None, ge=0, le=1)


class DraftSummary(BaseModel):
    id: str
    title: str
    word_count: int
    version: int
    created_at: datetime
    updated_at: datetime


class Draft(DraftSummary):
    topic: str | None
    content: dict[str, Any]
    sources: list[dict[str, str]]
    quality_score: float | None
