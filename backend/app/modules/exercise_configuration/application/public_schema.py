"""Public schema projection for a future coach configuration UI.

Never exposes scoring coefficients, HMAC secrets, or integrity internals.
"""

from __future__ import annotations

from typing import Any

from app.modules.exercise_configuration.application.immutability import deep_thaw
from app.modules.exercise_configuration.application.registry import get_exercise, list_exercises
from app.modules.exercise_configuration.domain.types import Difficulty, ExerciseDefinition


def _parameter_public(definition: ExerciseDefinition) -> list[dict[str, Any]]:
    published: list[dict[str, Any]] = []
    for param in definition.parameter_definitions:
        if not param.configurable:
            continue
        item: dict[str, Any] = {
            "key": param.key,
            "type": param.type.value,
            "default": deep_thaw(param.default),
            "configurable": True,
            "description": param.description,
        }
        if param.minimum is not None:
            item["minimum"] = param.minimum
        if param.maximum is not None:
            item["maximum"] = param.maximum
        if param.unit is not None:
            item["unit"] = param.unit
        if param.difficulty_impact is not None:
            item["difficulty_impact"] = param.difficulty_impact
        if param.enum_values is not None:
            item["enum_values"] = list(param.enum_values)
        published.append(item)
    return published


def _profiles_public(definition: ExerciseDefinition) -> dict[str, dict[str, Any]]:
    return {
        difficulty.value: deep_thaw(values) for difficulty, values in definition.profiles.items()
    }


def build_public_schema(exercise_slug: str) -> dict[str, Any]:
    """Return coach-safe metadata for one exercise."""

    definition = get_exercise(exercise_slug)
    return {
        "slug": definition.slug,
        "name": definition.name,
        "schema_version": definition.schema_version,
        "exercise_version": definition.exercise_version,
        "execution_mode": definition.execution_mode.value,
        "randomization_capable": definition.randomization_capable,
        "adaptive_capable": definition.adaptive_capable,
        "available_profiles": [d.value for d in Difficulty],
        "profiles": _profiles_public(definition),
        "parameters": _parameter_public(definition),
        "limitations": list(definition.limitations),
        # scoring_version is version metadata, not coefficients — safe to publish.
        "scoring_version": definition.scoring_version,
    }


def list_public_schemas() -> list[dict[str, Any]]:
    return [build_public_schema(entry.slug) for entry in list_exercises()]
