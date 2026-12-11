"""Shared Pydantic base for coach-facing exercise parameters."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict


class CoachParametersModel(BaseModel):
    """Strict coach parameters: unknown keys and type coercion rejected."""

    model_config = ConfigDict(extra="forbid", strict=True)
