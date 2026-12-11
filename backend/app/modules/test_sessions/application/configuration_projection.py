"""Safe API projection for persisted session exercise snapshots."""

from __future__ import annotations

import hmac
from collections.abc import Mapping
from typing import Any, Literal

from pydantic import ValidationError as PydanticValidationError

from app.core.exceptions import NotFoundError
from app.modules.exercise_configuration.application.registry import get_exercise
from app.modules.exercise_configuration.application.resolver import (
    compute_configuration_hash,
)
from app.modules.test_sessions.application.schemas import SessionExerciseConfigurationResponse

ConfigurationStatus = Literal["absent", "valid", "invalid"]

INVALID_CONFIGURATION_DETAIL = "Configuration d'exercice invalide."


def project_session_exercise_configuration(
    configuration: dict[str, Any] | None,
) -> SessionExerciseConfigurationResponse | None:
    """Return a safe role-facing projection or ``None`` for historical empties.

    Stored JSON keeps full historical context, including system parameters.
    Public session/progress APIs intentionally omit internal system-controlled
    values and any opaque internal fields.
    """

    if not configuration:
        return None

    payload = {
        "slug": configuration.get("slug") or configuration.get("exercise_slug"),
        "schema_version": configuration.get("schema_version"),
        "exercise_version": configuration.get("exercise_version"),
        "scoring_version": configuration.get("scoring_version"),
        "difficulty": configuration.get("difficulty"),
        "parameters": configuration.get("parameters", {}),
        "configuration_hash": configuration.get("configuration_hash"),
        "resolved_at": configuration.get("resolved_at"),
    }
    if not payload["slug"]:
        return None
    try:
        return SessionExerciseConfigurationResponse.model_validate(payload)
    except PydanticValidationError:
        return None


def session_exercise_configuration_status(
    configuration: dict[str, Any] | None,
    *,
    expected_slug: str,
) -> ConfigurationStatus:
    """Classify a raw snapshot without exposing it.

    ``absent`` is a historical session (``NULL`` / ``{}``); ``invalid`` is a
    present snapshot that the server would refuse, so clients must not fall
    back to defaults.
    """

    if not configuration:
        return "absent"
    if not isinstance(configuration, Mapping):
        return "invalid"
    projection = project_session_exercise_configuration(dict(configuration))
    if projection is None or projection.slug != expected_slug:
        return "invalid"
    try:
        definition = get_exercise(expected_slug)
    except NotFoundError:
        return "invalid"
    if projection.schema_version != definition.schema_version:
        return "invalid"
    try:
        parameters = definition.parameter_model.model_validate(projection.parameters).model_dump(
            mode="json"
        )
    except PydanticValidationError:
        return "invalid"
    system_parameters = configuration.get("system_parameters")
    if not isinstance(system_parameters, Mapping):
        return "invalid"
    expected_hash = compute_configuration_hash(
        exercise_slug=expected_slug,
        difficulty=projection.difficulty.value,
        schema_version=projection.schema_version,
        exercise_version=projection.exercise_version,
        scoring_version=projection.scoring_version,
        parameters=parameters,
        system_parameters=system_parameters,
    )
    if not hmac.compare_digest(expected_hash, projection.configuration_hash):
        return "invalid"
    return "valid"
