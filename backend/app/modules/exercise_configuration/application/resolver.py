"""Deterministic configuration resolver."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError as PydanticValidationError

from app.core.exceptions import ValidationError
from app.modules.exercise_configuration.application.hashing import configuration_hash
from app.modules.exercise_configuration.application.immutability import deep_freeze, deep_thaw
from app.modules.exercise_configuration.application.registry import get_exercise
from app.modules.exercise_configuration.domain.types import Difficulty, ExerciseDefinition


@dataclass(frozen=True, slots=True)
class ResolvedExerciseConfiguration:
    """Complete validated configuration ready for future snapshot persistence.

    Nested ``parameters`` / ``system_parameters`` are deep-frozen mappings.
    Use ``to_snapshot_dict()`` for JSON-serializable plain dicts.
    """

    exercise_slug: str
    difficulty: Difficulty
    schema_version: int
    exercise_version: str
    scoring_version: str
    parameters: Mapping[str, Any]
    system_parameters: Mapping[str, Any]
    configuration_hash: str
    limitations: tuple[str, ...]

    def to_snapshot_dict(self) -> dict[str, Any]:
        """JSON-ready snapshot payload (no timestamps — hash stays stable)."""

        return {
            "schema_version": self.schema_version,
            "exercise_version": self.exercise_version,
            "scoring_version": self.scoring_version,
            "slug": self.exercise_slug,
            "difficulty": self.difficulty.value,
            "parameters": deep_thaw(self.parameters),
            "system_parameters": deep_thaw(self.system_parameters),
            "configuration_hash": self.configuration_hash,
            "limitations": list(self.limitations),
        }


def _coach_keys(definition: ExerciseDefinition) -> frozenset[str]:
    return frozenset(p.key for p in definition.parameter_definitions if p.configurable)


def _system_keys(definition: ExerciseDefinition) -> frozenset[str]:
    return frozenset(definition.system_parameters.keys())


def _parse_difficulty(value: Difficulty | str) -> Difficulty:
    if isinstance(value, Difficulty):
        return value
    try:
        return Difficulty(str(value).strip().lower())
    except ValueError as exc:
        raise ValidationError(f"Invalid difficulty '{value}'; expected easy|medium|hard") from exc


def compute_configuration_hash(
    *,
    exercise_slug: str,
    difficulty: str,
    schema_version: int,
    exercise_version: str,
    scoring_version: str,
    parameters: Mapping[str, Any],
    system_parameters: Mapping[str, Any],
) -> str:
    """Canonical configuration hash — never timestamps or random values.

    Shared by the resolver and by persisted-snapshot consistency checks.
    """

    return configuration_hash(
        {
            "difficulty": difficulty,
            "exercise_slug": exercise_slug,
            "exercise_version": exercise_version,
            "parameters": deep_thaw(parameters),
            "schema_version": schema_version,
            "scoring_version": scoring_version,
            "system_parameters": deep_thaw(system_parameters),
        }
    )


def resolve_configuration(
    exercise_slug: str,
    difficulty: Difficulty | str,
    custom_parameters: dict[str, Any] | None = None,
) -> ResolvedExerciseConfiguration:
    """Resolve profile + allowed overrides into a hashed configuration.

    Deterministic: same slug, schema version, difficulty and overrides ⇒ same
    parameters and configuration_hash.
    """

    definition = get_exercise(exercise_slug)
    profile = _parse_difficulty(difficulty)

    # Independent mutable working copy — never mutate registry-owned structures.
    base = deep_thaw(definition.profiles[profile])
    overrides = custom_parameters or {}
    if not isinstance(overrides, dict):
        raise ValidationError("custom_parameters must be an object")

    allowed = _coach_keys(definition)
    system_keys = _system_keys(definition)

    for key in overrides:
        if key in system_keys:
            raise ValidationError(
                f"Parameter '{key}' is system-controlled and cannot be overridden"
            )
        if key not in allowed:
            raise ValidationError(
                f"Unknown or non-configurable parameter '{key}' for exercise '{definition.slug}'"
            )

    merged = {**base, **deep_thaw(overrides)}

    try:
        validated = definition.parameter_model.model_validate(merged)
    except PydanticValidationError as exc:
        raise ValidationError(f"Invalid configuration for '{definition.slug}': {exc}") from exc

    parameters = validated.model_dump(mode="json")
    system_parameters = deep_thaw(definition.system_parameters)

    digest = compute_configuration_hash(
        exercise_slug=definition.slug,
        difficulty=profile.value,
        schema_version=definition.schema_version,
        exercise_version=definition.exercise_version,
        scoring_version=definition.scoring_version,
        parameters=parameters,
        system_parameters=system_parameters,
    )

    return ResolvedExerciseConfiguration(
        exercise_slug=definition.slug,
        difficulty=profile,
        schema_version=definition.schema_version,
        exercise_version=definition.exercise_version,
        scoring_version=definition.scoring_version,
        parameters=deep_freeze(parameters),
        system_parameters=deep_freeze(system_parameters),
        configuration_hash=digest,
        limitations=definition.limitations,
    )
