"""Resolve Dual Target Tracking runtime config from a raw session snapshot.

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
from app.modules.exercise_configuration.application.immutability import deep_thaw
from app.modules.exercise_configuration.application.resolver import (
    compute_configuration_hash,
)
from app.modules.exercise_configuration.application.schemas.dual_target_tracking import (
    DualTargetTrackingParameters,
)

DUAL_TARGET_SLUG = "dual-target-tracking"
DUAL_TARGET_SCHEMA_VERSION = 1


@dataclass(frozen=True, slots=True)
class EffectiveDualLevel:
    objects: int
    duration_ms: int
    speed: float


@dataclass(frozen=True, slots=True)
class EffectiveDualTargetConfig:
    """Coach parameters that the challenge engine may apply."""

    levels: tuple[EffectiveDualLevel, ...]
    highlight_ms: int
    configuration_hash: str
    source: Literal["legacy", "snapshot"]
    difficulty: str | None

    def engine_levels(self) -> list[dict[str, Any]]:
        return [
            {
                "objects": level.objects,
                "duration_ms": level.duration_ms,
                "speed": level.speed,
            }
            for level in self.levels
        ]


def _legacy_medium() -> EffectiveDualTargetConfig:
    resolved = resolve_configuration(DUAL_TARGET_SLUG, Difficulty.MEDIUM)
    dumped = DualTargetTrackingParameters.model_validate(deep_thaw(resolved.parameters)).model_dump(
        mode="json"
    )
    return EffectiveDualTargetConfig(
        levels=_levels_from_dump(dumped),
        highlight_ms=int(dumped["highlight_ms"]),
        configuration_hash=resolved.configuration_hash,
        source="legacy",
        difficulty=None,
    )


def _levels_from_dump(dumped: Mapping[str, Any]) -> tuple[EffectiveDualLevel, ...]:
    return tuple(
        EffectiveDualLevel(
            objects=int(level["objects"]),
            duration_ms=int(level["duration_ms"]),
            speed=float(level["speed"]),
        )
        for level in dumped["levels"]
    )


def _is_empty_raw(raw: Mapping[str, Any] | None) -> bool:
    if raw is None:
        return True
    if not isinstance(raw, Mapping):
        raise ValidationError("Configuration Dual Target Tracking invalide.")
    return len(raw) == 0


def resolve_dual_target_configuration(
    raw: Mapping[str, Any] | dict[str, Any] | None,
) -> EffectiveDualTargetConfig:
    """Resolve effective Dual Target config from raw JSONB.

    - ``None`` / ``{}`` → historical Medium (legacy)
    - present payload → strict validation; never silent Medium fallback
    """

    if _is_empty_raw(raw):
        return _legacy_medium()

    assert raw is not None
    slug = raw.get("slug") or raw.get("exercise_slug")
    if slug != DUAL_TARGET_SLUG:
        raise ValidationError(
            f"Configuration invalide : slug attendu « {DUAL_TARGET_SLUG} », reçu « {slug} »."
        )

    schema_version = raw.get("schema_version")
    if schema_version != DUAL_TARGET_SCHEMA_VERSION:
        raise ValidationError(f"Version de schéma non supportée ({schema_version!s}).")

    difficulty = raw.get("difficulty")
    if difficulty not in {"easy", "medium", "hard"}:
        raise ValidationError("Difficulté de configuration invalide.")

    parameters = raw.get("parameters")
    if parameters is None or not isinstance(parameters, Mapping) or isinstance(parameters, list):
        raise ValidationError("Paramètres de configuration manquants ou invalides.")

    for key in ("levels", "highlight_ms"):
        if key not in parameters:
            raise ValidationError(f"Paramètre manquant : {key}.")

    try:
        validated = DualTargetTrackingParameters.model_validate(dict(parameters))
    except PydanticValidationError as exc:
        raise ValidationError(f"Configuration Dual Target Tracking invalide : {exc}") from exc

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
        exercise_slug=DUAL_TARGET_SLUG,
        difficulty=str(difficulty),
        schema_version=DUAL_TARGET_SCHEMA_VERSION,
        exercise_version=exercise_version,
        scoring_version=scoring_version,
        parameters=dumped,
        system_parameters=system_parameters,
    )
    if not hmac.compare_digest(expected_hash, configuration_hash.strip()):
        raise ValidationError("configuration_hash incohérent avec la configuration.")

    return EffectiveDualTargetConfig(
        levels=_levels_from_dump(dumped),
        highlight_ms=int(dumped["highlight_ms"]),
        configuration_hash=expected_hash,
        source="snapshot",
        difficulty=str(difficulty),
    )
