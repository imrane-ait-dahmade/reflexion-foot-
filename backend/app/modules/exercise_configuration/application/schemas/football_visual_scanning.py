"""Football Visual Scanning configuration schema and difficulty profiles.

Medium baseline: 9 fixed sequences, SCANNING_LIMIT_MS = 12000
(frontend/lib/tests/football-visual-scanning/answers.ts).

Content classification for Easy/Hard sequence subsets is future work.
Profiles therefore vary only the per-question time limit while keeping the
same nine-sequence pack.
"""

from __future__ import annotations

from typing import Any

from pydantic import Field

from app.modules.exercise_configuration.application.schemas.base import CoachParametersModel
from app.modules.exercise_configuration.domain.types import (
    Difficulty,
    ParameterDefinition,
    ParameterType,
)


class FootballVisualScanningParameters(CoachParametersModel):
    time_limit_ms: int = Field(ge=5_000, le=30_000)


SYSTEM_PARAMETERS: dict[str, Any] = {
    "sequence_count": 9,
    "pitch_width_m": 105,
    "pitch_height_m": 68,
    "content_pack": "sequences.json",
    "content_version": "1.0.0",
}

PARAMETER_DEFINITIONS: tuple[ParameterDefinition, ...] = (
    ParameterDefinition(
        key="time_limit_ms",
        type=ParameterType.INTEGER,
        default=12_000,
        configurable=True,
        minimum=5_000,
        maximum=30_000,
        unit="ms",
        description="Per-question answer time limit",
        difficulty_impact="Shorter limit increases scanning time pressure",
    ),
)

PROFILES: dict[Difficulty, dict[str, Any]] = {
    Difficulty.EASY: {"time_limit_ms": 16_000},
    Difficulty.MEDIUM: {"time_limit_ms": 12_000},
    Difficulty.HARD: {"time_limit_ms": 8_000},
}

LIMITATIONS: tuple[str, ...] = (
    "Easy/Hard do NOT change sequence content — the same 9 sequences are used.",
    "Sequence subset / content classification is deferred (architecture decision).",
    "Answer derivation and pitch metrics are system-controlled.",
)
