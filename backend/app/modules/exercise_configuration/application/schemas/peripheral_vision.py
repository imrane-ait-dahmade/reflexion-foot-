"""Peripheral Vision configuration schema and difficulty profiles.

Medium baseline verified against frontend/lib/tests/peripheral-vision/config.ts.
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


class PeripheralVisionParameters(CoachParametersModel):
    duration_ms: int = Field(ge=10_000, le=120_000)
    min_interval_ms: int = Field(ge=300, le=5_000)
    max_interval_ms: int = Field(ge=300, le=6_000)
    stimulus_visible_ms: int = Field(ge=150, le=2_000)

    @model_validator(mode="after")
    def _interval_band(self) -> PeripheralVisionParameters:
        if self.min_interval_ms > self.max_interval_ms:
            raise ValueError("min_interval_ms must be <= max_interval_ms")
        return self


SYSTEM_PARAMETERS: dict[str, Any] = {
    "slot_count": 6,
    "timer_tick_ms": 100,
}

PARAMETER_DEFINITIONS: tuple[ParameterDefinition, ...] = (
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
        key="min_interval_ms",
        type=ParameterType.INTEGER,
        default=800,
        configurable=True,
        minimum=300,
        maximum=5_000,
        unit="ms",
        description="Minimum inter-stimulus interval",
        difficulty_impact="Shorter intervals increase presentation rate",
    ),
    ParameterDefinition(
        key="max_interval_ms",
        type=ParameterType.INTEGER,
        default=1_800,
        configurable=True,
        minimum=300,
        maximum=6_000,
        unit="ms",
        description="Maximum inter-stimulus interval",
        difficulty_impact="Shorter intervals increase presentation rate",
    ),
    ParameterDefinition(
        key="stimulus_visible_ms",
        type=ParameterType.INTEGER,
        default=500,
        configurable=True,
        minimum=150,
        maximum=2_000,
        unit="ms",
        description="How long each peripheral flash remains visible",
        difficulty_impact="Shorter visibility increases detection demand",
    ),
)

PROFILES: dict[Difficulty, dict[str, Any]] = {
    Difficulty.EASY: {
        "duration_ms": 40_000,
        "min_interval_ms": 1_000,
        "max_interval_ms": 2_200,
        "stimulus_visible_ms": 700,
    },
    Difficulty.MEDIUM: {
        "duration_ms": 30_000,
        "min_interval_ms": 800,
        "max_interval_ms": 1_800,
        "stimulus_visible_ms": 500,
    },
    Difficulty.HARD: {
        "duration_ms": 25_000,
        "min_interval_ms": 500,
        "max_interval_ms": 1_200,
        "stimulus_visible_ms": 300,
    },
}

LIMITATIONS: tuple[str, ...] = (
    "Six peripheral slots are fixed content baseline (system-controlled).",
    "Scoring weights and reaction bands are system-controlled.",
)
