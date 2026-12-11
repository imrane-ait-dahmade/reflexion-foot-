"""Visual Memory configuration schema and difficulty profiles.

Medium baseline verified against frontend/lib/tests/visual-memory/config.ts.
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


class VisualMemoryParameters(CoachParametersModel):
    grid_columns: int = Field(ge=3, le=8)
    grid_rows: int = Field(ge=3, le=8)
    targets_per_round: int = Field(ge=2, le=32)
    memorize_ms: int = Field(ge=500, le=5_000)
    duration_ms: int = Field(ge=10_000, le=120_000)

    @model_validator(mode="after")
    def _targets_fit_grid(self) -> VisualMemoryParameters:
        cells = self.grid_columns * self.grid_rows
        if self.targets_per_round > cells:
            raise ValueError(
                f"targets_per_round ({self.targets_per_round}) must be <= "
                f"grid_columns × grid_rows ({cells})"
            )
        return self


SYSTEM_PARAMETERS: dict[str, Any] = {
    "timer_tick_ms": 100,
}

PARAMETER_DEFINITIONS: tuple[ParameterDefinition, ...] = (
    ParameterDefinition(
        key="grid_columns",
        type=ParameterType.INTEGER,
        default=5,
        configurable=True,
        minimum=3,
        maximum=8,
        unit="count",
        description="Number of grid columns",
        difficulty_impact="Larger grid increases search space",
    ),
    ParameterDefinition(
        key="grid_rows",
        type=ParameterType.INTEGER,
        default=5,
        configurable=True,
        minimum=3,
        maximum=8,
        unit="count",
        description="Number of grid rows",
        difficulty_impact="Larger grid increases search space",
    ),
    ParameterDefinition(
        key="targets_per_round",
        type=ParameterType.INTEGER,
        default=5,
        configurable=True,
        minimum=2,
        maximum=32,
        unit="count",
        description="Highlighted cells to memorize each round",
        difficulty_impact="More targets increases memory load",
    ),
    ParameterDefinition(
        key="memorize_ms",
        type=ParameterType.INTEGER,
        default=1_500,
        configurable=True,
        minimum=500,
        maximum=5_000,
        unit="ms",
        description="Encoding / memorization display duration",
        difficulty_impact="Shorter memorization increases difficulty",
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
)

PROFILES: dict[Difficulty, dict[str, Any]] = {
    Difficulty.EASY: {
        "grid_columns": 5,
        "grid_rows": 5,
        "targets_per_round": 3,
        "memorize_ms": 2_200,
        "duration_ms": 40_000,
    },
    Difficulty.MEDIUM: {
        "grid_columns": 5,
        "grid_rows": 5,
        "targets_per_round": 5,
        "memorize_ms": 1_500,
        "duration_ms": 30_000,
    },
    Difficulty.HARD: {
        "grid_columns": 5,
        "grid_rows": 5,
        "targets_per_round": 7,
        "memorize_ms": 1_000,
        "duration_ms": 25_000,
    },
}

LIMITATIONS: tuple[str, ...] = ("Scoring weights and correctCellsGoal remain system-controlled.",)
