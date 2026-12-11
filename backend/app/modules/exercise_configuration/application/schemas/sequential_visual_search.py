"""Sequential Visual Search configuration schema and difficulty profiles.

Medium baseline: SEQUENTIAL_TOTAL = 50 with fixed ring layout
(frontend/lib/tests/sequential-visual-search/layout.ts).

The layout algorithm currently supports only total=50 (rings sum to 50).
Distinct Easy/Hard densities are therefore not justified until the layout
engine accepts variable totals — profiles share the same total with an
explicit limitation.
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

# Only value supported by the current ring layout (1+6+12+15+16).
SUPPORTED_TOTALS = frozenset({50})


class SequentialVisualSearchParameters(CoachParametersModel):
    total_numbers: int = Field(ge=50, le=50)

    @model_validator(mode="after")
    def _supported_total(self) -> SequentialVisualSearchParameters:
        if self.total_numbers not in SUPPORTED_TOTALS:
            raise ValueError(
                f"total_numbers={self.total_numbers} is not supported by the "
                f"current layout engine; allowed: {sorted(SUPPORTED_TOTALS)}"
            )
        return self


SYSTEM_PARAMETERS: dict[str, Any] = {
    "rings": [1, 6, 12, 15, 16],
    "radii": [0, 10, 18, 26, 34],
    "layout_algorithm": "session-seeded-rings-v1",
    "scoring_version_label": "sequential-time-1",
}

PARAMETER_DEFINITIONS: tuple[ParameterDefinition, ...] = (
    ParameterDefinition(
        key="total_numbers",
        type=ParameterType.INTEGER,
        default=50,
        configurable=True,
        minimum=50,
        maximum=50,
        unit="count",
        description="Numbers to find in ascending order (layout-constrained)",
        difficulty_impact="Density changes require layout engine support (not yet)",
    ),
)

PROFILES: dict[Difficulty, dict[str, Any]] = {
    Difficulty.EASY: {"total_numbers": 50},
    Difficulty.MEDIUM: {"total_numbers": 50},
    Difficulty.HARD: {"total_numbers": 50},
}

LIMITATIONS: tuple[str, ...] = (
    "Easy/Medium/Hard currently share total_numbers=50 — the ring layout only supports 50.",
    "Do not invent alternate totals until layout.py supports them.",
    "Layout geometry and session-seeded shuffle remain system-controlled.",
)
