"""Safe API projection for persisted session exercise snapshots."""

from __future__ import annotations

from typing import Any

from pydantic import ValidationError as PydanticValidationError

from app.modules.test_sessions.application.schemas import SessionExerciseConfigurationResponse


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
