"""Resolve Digit Memory effective runtime config from a raw session snapshot.

Trust boundary: configuration is loaded from ``session_exercises.configuration``
JSONB — never from the client request body.
"""

from __future__ import annotations

import hmac
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import ValidationError as PydanticValidationError

from app.core.exceptions import ValidationError
from app.modules.exercise_configuration import Difficulty, resolve_configuration
from app.modules.exercise_configuration.application.resolver import (
    compute_configuration_hash,
)
from app.modules.exercise_configuration.application.schemas.digit_memory import (
    DigitMemoryParameters,
)

DIGIT_MEMORY_SLUG = "digit-memory"
DIGIT_MEMORY_SCHEMA_VERSION = 1

# Historical Medium baseline (pre-snapshot sessions).
LEGACY_LEVELS: tuple[int, ...] = (3, 4, 5, 6, 7, 8, 9, 10)
LEGACY_VISIBLE_MS = 800
LEGACY_GAP_MS = 300


@dataclass(frozen=True, slots=True)
class EffectiveDigitMemoryConfig:
    """Coach parameters that the challenge engine may apply."""

    levels: tuple[int, ...]
    visible_ms: int
    gap_ms: int
    configuration_hash: str
    source: Literal["legacy", "snapshot"]
    difficulty: str | None


def _legacy_medium() -> EffectiveDigitMemoryConfig:
    resolved = resolve_configuration(DIGIT_MEMORY_SLUG, Difficulty.MEDIUM)
    levels = tuple(int(n) for n in resolved.parameters["levels"])
    return EffectiveDigitMemoryConfig(
        levels=levels,
        visible_ms=int(resolved.parameters["visible_ms"]),
        gap_ms=int(resolved.parameters["gap_ms"]),
        configuration_hash=resolved.configuration_hash,
        source="legacy",
        difficulty=None,
    )


def _is_empty_raw(raw: Mapping[str, Any] | None) -> bool:
    if raw is None:
        return True
    if not isinstance(raw, Mapping):
        raise ValidationError("Configuration Digit Memory invalide.")
    return len(raw) == 0


def resolve_digit_memory_configuration(
    raw: Mapping[str, Any] | dict[str, Any] | None,
) -> EffectiveDigitMemoryConfig:
    """Resolve effective Digit Memory config from raw JSONB.

    - ``None`` / ``{}`` → historical Medium (legacy)
    - present payload → strict validation; never silent Medium fallback
    """

    if _is_empty_raw(raw):
        return _legacy_medium()

    assert raw is not None  # for type checkers
    slug = raw.get("slug") or raw.get("exercise_slug")
    if slug != DIGIT_MEMORY_SLUG:
        raise ValidationError(
            f"Configuration invalide : slug attendu « {DIGIT_MEMORY_SLUG} », reçu « {slug} »."
        )

    schema_version = raw.get("schema_version")
    if schema_version != DIGIT_MEMORY_SCHEMA_VERSION:
        raise ValidationError(f"Version de schéma non supportée ({schema_version!s}).")

    difficulty = raw.get("difficulty")
    if difficulty not in {"easy", "medium", "hard"}:
        raise ValidationError("Difficulté de configuration invalide.")

    parameters = raw.get("parameters")
    if parameters is None or not isinstance(parameters, Mapping) or isinstance(parameters, list):
        raise ValidationError("Paramètres de configuration manquants ou invalides.")

    required = ("levels", "visible_ms", "gap_ms")
    for key in required:
        if key not in parameters:
            raise ValidationError(f"Paramètre manquant : {key}.")

    try:
        validated = DigitMemoryParameters.model_validate(dict(parameters))
    except PydanticValidationError as exc:
        raise ValidationError(f"Configuration Digit Memory invalide : {exc}") from exc

    configuration_hash = raw.get("configuration_hash")
    if not isinstance(configuration_hash, str) or not configuration_hash.strip():
        raise ValidationError("configuration_hash manquant ou invalide.")

    exercise_version = raw.get("exercise_version")
    scoring_version = raw.get("scoring_version")
    system_parameters = raw.get("system_parameters")
    if (
        not isinstance(exercise_version, str)
        or not isinstance(scoring_version, str)
        or not isinstance(system_parameters, Mapping)
    ):
        raise ValidationError("Métadonnées de configuration manquantes ou invalides.")

    dumped = validated.model_dump(mode="json")
    expected_hash = compute_configuration_hash(
        exercise_slug=DIGIT_MEMORY_SLUG,
        difficulty=str(difficulty),
        schema_version=DIGIT_MEMORY_SCHEMA_VERSION,
        exercise_version=exercise_version,
        scoring_version=scoring_version,
        parameters=dumped,
        system_parameters=system_parameters,
    )
    if not hmac.compare_digest(expected_hash, configuration_hash.strip()):
        raise ValidationError("configuration_hash incohérent avec la configuration.")

    return EffectiveDigitMemoryConfig(
        levels=tuple(int(n) for n in dumped["levels"]),
        visible_ms=int(dumped["visible_ms"]),
        gap_ms=int(dumped["gap_ms"]),
        configuration_hash=expected_hash,
        source="snapshot",
        difficulty=str(difficulty),
    )
