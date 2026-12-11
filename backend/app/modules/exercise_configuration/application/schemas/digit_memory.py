"""Digit Memory configuration schema and difficulty profiles.

Medium baseline verified against:
- frontend/lib/tests/digit-memory/config.ts (DIGIT_LEVELS, VISIBLE, GAP)
- backend/app/modules/cognitive_engines/digit_memory.py

Stop-on-first-failure is a protocol rule (system), not a coach toggle.
HMAC / challenge generation is never exposed here.
"""

from __future__ import annotations

from typing import Any

from pydantic import Field, field_validator, model_validator

from app.modules.exercise_configuration.application.schemas.base import CoachParametersModel
from app.modules.exercise_configuration.domain.types import (
    Difficulty,
    ParameterDefinition,
    ParameterType,
)


class DigitMemoryParameters(CoachParametersModel):
    levels: list[int] = Field(min_length=1, max_length=12)
    visible_ms: int = Field(ge=300, le=2_000)
    gap_ms: int = Field(ge=100, le=1_000)

    @field_validator("levels")
    @classmethod
    def _levels_valid(cls, value: list[int]) -> list[int]:
        if any(not isinstance(n, int) or n < 2 or n > 15 for n in value):
            raise ValueError("each level length must be an int in [2, 15]")
        if len(value) != len(set(value)):
            raise ValueError("level lengths must be unique")
        if value != sorted(value):
            raise ValueError("levels must be strictly ascending")
        return value

    @model_validator(mode="after")
    def _non_empty(self) -> DigitMemoryParameters:
        if not self.levels:
            raise ValueError("levels must not be empty")
        return self


SYSTEM_PARAMETERS: dict[str, Any] = {
    "stop_on_fail": True,
    "start_level_index": 1,
    "digit_range": [0, 9],
}

PARAMETER_DEFINITIONS: tuple[ParameterDefinition, ...] = (
    ParameterDefinition(
        key="levels",
        type=ParameterType.ARRAY,
        default=[3, 4, 5, 6, 7, 8, 9, 10],
        configurable=True,
        description="Ascending digit-span lengths for the ladder",
        difficulty_impact="Shorter ladder / shorter spans reduce peak demand",
    ),
    ParameterDefinition(
        key="visible_ms",
        type=ParameterType.INTEGER,
        default=800,
        configurable=True,
        minimum=300,
        maximum=2_000,
        unit="ms",
        description="Per-digit display duration",
        difficulty_impact="Shorter visibility increases encoding pressure",
    ),
    ParameterDefinition(
        key="gap_ms",
        type=ParameterType.INTEGER,
        default=300,
        configurable=True,
        minimum=100,
        maximum=1_000,
        unit="ms",
        description="Gap between digit presentations",
        difficulty_impact="Shorter gaps increase presentation rate",
    ),
)

# Easy: shorter ladder + longer display. Hard: full ladder + faster display.
# Medium: exact current levels 3–10, 800/300 ms.
PROFILES: dict[Difficulty, dict[str, Any]] = {
    Difficulty.EASY: {
        "levels": [3, 4, 5, 6, 7],
        "visible_ms": 1_000,
        "gap_ms": 400,
    },
    Difficulty.MEDIUM: {
        "levels": [3, 4, 5, 6, 7, 8, 9, 10],
        "visible_ms": 800,
        "gap_ms": 300,
    },
    Difficulty.HARD: {
        "levels": [3, 4, 5, 6, 7, 8, 9, 10],
        "visible_ms": 550,
        "gap_ms": 200,
    },
}

LIMITATIONS: tuple[str, ...] = (
    "stop_on_fail protocol is system-controlled and always true.",
    "Server challenge integrity controls are never coach-configurable.",
    "Frontend still hardcodes digit display waits in places — runtime "
    "injection (Phase 3+) must reconcile that duplication; Phase 1 does not.",
)
