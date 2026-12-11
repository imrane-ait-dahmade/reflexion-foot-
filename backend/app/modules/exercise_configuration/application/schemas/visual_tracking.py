"""Visual Tracking configuration schema and difficulty profiles.

Medium baseline verified against frontend/lib/tests/visual-tracking/config.ts.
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


class VisualTrackingParameters(CoachParametersModel):
    item_count: int = Field(ge=5, le=60, description="Number of moving number bubbles")
    duration_ms: int = Field(ge=10_000, le=120_000, description="Exercise duration")
    min_speed: float = Field(ge=0.05, le=0.5, description="Min speed fraction of area/s")
    max_speed: float = Field(ge=0.05, le=0.8, description="Max speed fraction of area/s")

    @model_validator(mode="after")
    def _speed_band(self) -> VisualTrackingParameters:
        if self.min_speed > self.max_speed:
            raise ValueError("min_speed must be <= max_speed")
        return self


# System-controlled (not coach-overridable). From config.ts Medium baseline.
SYSTEM_PARAMETERS: dict[str, Any] = {
    "min_number": 10,
    "max_number": 99,
    "item_size": 44,
    "max_frame_delta_ms": 50,
    "spawn_attempts": 40,
    "timer_tick_ms": 100,
}

PARAMETER_DEFINITIONS: tuple[ParameterDefinition, ...] = (
    ParameterDefinition(
        key="item_count",
        type=ParameterType.INTEGER,
        default=30,
        configurable=True,
        minimum=5,
        maximum=60,
        unit="count",
        description="Number of moving number bubbles on screen",
        difficulty_impact="Higher density increases visual load",
    ),
    ParameterDefinition(
        key="duration_ms",
        type=ParameterType.INTEGER,
        default=30_000,
        configurable=True,
        minimum=10_000,
        maximum=120_000,
        unit="ms",
        description="Total exercise duration",
        difficulty_impact="Shorter duration increases time pressure",
    ),
    ParameterDefinition(
        key="min_speed",
        type=ParameterType.NUMBER,
        default=0.12,
        configurable=True,
        minimum=0.05,
        maximum=0.5,
        unit="fraction/s",
        description="Minimum bubble speed (fraction of min area side per second)",
        difficulty_impact="Higher speed increases tracking demand",
    ),
    ParameterDefinition(
        key="max_speed",
        type=ParameterType.NUMBER,
        default=0.25,
        configurable=True,
        minimum=0.05,
        maximum=0.8,
        unit="fraction/s",
        description="Maximum bubble speed (fraction of min area side per second)",
        difficulty_impact="Higher speed increases tracking demand",
    ),
)

# Easy: fewer items, slower, more time. Hard: denser, faster, less time.
# Medium: exact current runtime defaults.
PROFILES: dict[Difficulty, dict[str, Any]] = {
    Difficulty.EASY: {
        "item_count": 20,
        "duration_ms": 40_000,
        "min_speed": 0.08,
        "max_speed": 0.16,
    },
    Difficulty.MEDIUM: {
        "item_count": 30,
        "duration_ms": 30_000,
        "min_speed": 0.12,
        "max_speed": 0.25,
    },
    Difficulty.HARD: {
        "item_count": 40,
        "duration_ms": 25_000,
        "min_speed": 0.18,
        "max_speed": 0.35,
    },
}

LIMITATIONS: tuple[str, ...] = (
    "Scoring weights, targetGoal, and reaction bands remain system-controlled.",
    "Number range (10–99), itemSize, spawnAttempts, maxFrameDeltaMs are system-controlled.",
)
