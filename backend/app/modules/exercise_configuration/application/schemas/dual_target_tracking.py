"""Dual Target Tracking configuration schema and difficulty profiles.

Medium baseline verified against:
- frontend/lib/tests/dual-target-tracking/config.ts (DUAL_LEVELS, HIGHLIGHT)
- backend/app/modules/cognitive_engines/dual_target.py

Challenge HMAC / target-pair generation remains system-controlled.

The challenge engine supports at most 14 objects per level (DUAL_LEVELS).
Profiles and snapshots must stay inside that limit. A 16-object level is
rejected; it is never clamped.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any

from pydantic import Field, model_validator

from app.modules.exercise_configuration.application.schemas.base import CoachParametersModel
from app.modules.exercise_configuration.domain.types import (
    Difficulty,
    ParameterDefinition,
    ParameterType,
)

# Engine ceiling. See cognitive_engines.dual_target.MAX_OBJECTS.
ENGINE_MAX_OBJECTS = 14


class DualLevelSpec(CoachParametersModel):
    objects: int = Field(ge=4, le=ENGINE_MAX_OBJECTS)
    duration_ms: int = Field(ge=2_000, le=30_000)
    speed: float = Field(ge=0.05, le=0.5)


class DualTargetTrackingParameters(CoachParametersModel):
    levels: list[DualLevelSpec] = Field(min_length=1, max_length=8)
    highlight_ms: int = Field(ge=500, le=5_000)

    @model_validator(mode="after")
    def _levels_ascending_load(self) -> DualTargetTrackingParameters:
        # Soft cognitive ladder: object count should not decrease across levels.
        objects = [level.objects for level in self.levels]
        if objects != sorted(objects):
            raise ValueError("level object counts must be non-decreasing")
        for level in self.levels:
            if level.objects < 2:
                raise ValueError("each level needs at least 2 objects for dual targets")
        return self


def _level_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Independent deep copies of level dicts (no shared nested objects)."""

    return deepcopy(rows)


MEDIUM_LEVELS: list[dict[str, Any]] = _level_rows(
    [
        {"objects": 6, "duration_ms": 5_000, "speed": 0.12},
        {"objects": 8, "duration_ms": 7_000, "speed": 0.15},
        {"objects": 10, "duration_ms": 8_000, "speed": 0.18},
        {"objects": 12, "duration_ms": 10_000, "speed": 0.2},
        {"objects": 14, "duration_ms": 12_000, "speed": 0.22},
    ]
)

SYSTEM_PARAMETERS: dict[str, Any] = {
    "targets_per_level": 2,
    "orb_radius": 0.045,
    "grade_early_reject_slack_ms": 1_500,
}

PARAMETER_DEFINITIONS: tuple[ParameterDefinition, ...] = (
    ParameterDefinition(
        key="levels",
        type=ParameterType.ARRAY,
        default=_level_rows(MEDIUM_LEVELS),
        configurable=True,
        description="Ladder of {objects, duration_ms, speed} challenge levels",
        difficulty_impact="More objects / higher speed / shorter highlight raise demand",
    ),
    ParameterDefinition(
        key="highlight_ms",
        type=ParameterType.INTEGER,
        default=2_000,
        configurable=True,
        minimum=500,
        maximum=5_000,
        unit="ms",
        description="How long the two targets are highlighted before motion",
        difficulty_impact="Shorter highlight reduces encoding time",
    ),
)

# Easy: first three Medium-like levels + longer highlight.
# Hard: five levels with higher speeds + shorter highlight.
# Medium: independent deep copy of MEDIUM_LEVELS (not shared nested refs).
PROFILES: dict[Difficulty, dict[str, Any]] = {
    Difficulty.EASY: {
        "levels": _level_rows(
            [
                {"objects": 6, "duration_ms": 6_000, "speed": 0.10},
                {"objects": 8, "duration_ms": 8_000, "speed": 0.12},
                {"objects": 10, "duration_ms": 9_000, "speed": 0.15},
            ]
        ),
        "highlight_ms": 2_500,
    },
    Difficulty.MEDIUM: {
        "levels": _level_rows(MEDIUM_LEVELS),
        "highlight_ms": 2_000,
    },
    Difficulty.HARD: {
        "levels": _level_rows(
            [
                {"objects": 8, "duration_ms": 5_000, "speed": 0.15},
                {"objects": 10, "duration_ms": 7_000, "speed": 0.18},
                {"objects": 12, "duration_ms": 8_000, "speed": 0.22},
                {"objects": 14, "duration_ms": 10_000, "speed": 0.25},
                {"objects": 14, "duration_ms": 12_000, "speed": 0.28},
            ]
        ),
        "highlight_ms": 1_400,
    },
}

LIMITATIONS: tuple[str, ...] = (
    "Engine maximum is 14 objects per level. Hard no longer declares a "
    "16-object level; the last Hard level stays at 14 objects with a higher speed.",
    "Target count per level, orb radius, and the early-grade slack are system-controlled.",
    "Client motion aesthetics are not fully server-reproducible (documented in audit).",
)
