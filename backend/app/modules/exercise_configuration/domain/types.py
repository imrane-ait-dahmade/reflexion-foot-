"""Shared typed structures for Exercise Configuration."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any

from pydantic import BaseModel


class Difficulty(StrEnum):
    EASY = "easy"
    MEDIUM = "medium"
    HARD = "hard"


class ExecutionMode(StrEnum):
    CLIENT_OBSERVED = "client_observed"
    SERVER_CHALLENGE = "server_challenge"


class ParameterType(StrEnum):
    INTEGER = "integer"
    NUMBER = "number"
    BOOLEAN = "boolean"
    STRING = "string"
    ENUM = "enum"
    OBJECT = "object"
    ARRAY = "array"


@dataclass(frozen=True, slots=True)
class ParameterDefinition:
    """Metadata for one configuration parameter (public projection + docs)."""

    key: str
    type: ParameterType
    default: Any
    configurable: bool
    description: str
    minimum: float | int | None = None
    maximum: float | int | None = None
    unit: str | None = None
    difficulty_impact: str | None = None
    enum_values: tuple[str, ...] | None = None


@dataclass(frozen=True, slots=True)
class ExerciseDefinition:
    """Registry entry for one cognitive exercise.

    ``profiles`` and ``system_parameters`` must hold deep-frozen nested
    structures (see ``application.immutability.deep_freeze``).
    """

    slug: str
    name: str
    schema_version: int
    exercise_version: str
    scoring_version: str
    execution_mode: ExecutionMode
    randomization_capable: bool
    adaptive_capable: bool
    parameter_model: type[BaseModel]
    parameter_definitions: tuple[ParameterDefinition, ...]
    profiles: Mapping[Difficulty, Mapping[str, Any]]
    system_parameters: Mapping[str, Any] = field(default_factory=dict)
    limitations: tuple[str, ...] = ()
    stop_on_fail: bool = False
