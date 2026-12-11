"""Reaction Time configuration schema and difficulty profiles.

Medium baseline verified against frontend/lib/tests/reaction-time/config.ts.
"""

from __future__ import annotations

from typing import Any

from pydantic import Field, model_validator

from app.modules.exercise_configuration.application.schemas.base import CoachParametersModel
from app.modules.exercise_configuration.domain.types import (
    Difficulty,
    ParameterDefinition,
    ParameterType,
)


class ReactionTimeParameters(CoachParametersModel):
    attempts: int = Field(ge=5, le=30)
    min_delay_ms: int = Field(ge=500, le=8_000)
    max_delay_ms: int = Field(ge=500, le=10_000)

    @model_validator(mode="after")
    def _delay_band(self) -> ReactionTimeParameters:
        if self.min_delay_ms > self.max_delay_ms:
            raise ValueError("min_delay_ms must be <= max_delay_ms")
        return self


SYSTEM_PARAMETERS: dict[str, Any] = {
    "too_early_ms": 1_000,
}

PARAMETER_DEFINITIONS: tuple[ParameterDefinition, ...] = (
    ParameterDefinition(
        key="attempts",
        type=ParameterType.INTEGER,
        default=10,
        configurable=True,
        minimum=5,
        maximum=30,
        unit="count",
        description="Number of valid reaction trials required",
        difficulty_impact="More attempts increase session length and fatigue",
    ),
    ParameterDefinition(
        key="min_delay_ms",
        type=ParameterType.INTEGER,
        default=1_500,
        configurable=True,
        minimum=500,
        maximum=8_000,
        unit="ms",
        description="Minimum random delay before stimulus",
        difficulty_impact="Shorter / tighter delays change anticipation pressure",
    ),
    ParameterDefinition(
        key="max_delay_ms",
        type=ParameterType.INTEGER,
        default=4_000,
        configurable=True,
        minimum=500,
        maximum=10_000,
        unit="ms",
        description="Maximum random delay before stimulus",
        difficulty_impact="Wider delay windows reduce predictability",
    ),
)

# Easy: longer delays (less anticipation stress). Hard: shorter, tighter window.
PROFILES: dict[Difficulty, dict[str, Any]] = {
    Difficulty.EASY: {
        "attempts": 8,
        "min_delay_ms": 2_000,
        "max_delay_ms": 5_000,
    },
    Difficulty.MEDIUM: {
        "attempts": 10,
        "min_delay_ms": 1_500,
        "max_delay_ms": 4_000,
    },
    Difficulty.HARD: {
        "attempts": 12,
        "min_delay_ms": 1_000,
        "max_delay_ms": 2_500,
    },
}

LIMITATIONS: tuple[str, ...] = (
    "Scoring bands (fast/slow reaction) and falseStartPenalty are system-controlled.",
    "too_early_ms UX feedback duration is system-controlled.",
)
