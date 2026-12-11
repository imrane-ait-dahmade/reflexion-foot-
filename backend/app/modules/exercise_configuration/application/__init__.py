"""Application services for Exercise Configuration."""

from __future__ import annotations

from app.modules.exercise_configuration.application.public_schema import (
    build_public_schema,
    list_public_schemas,
)
from app.modules.exercise_configuration.application.registry import (
    EXERCISE_SLUGS,
    get_exercise,
    list_exercises,
)
from app.modules.exercise_configuration.application.resolver import (
    ResolvedExerciseConfiguration,
    resolve_configuration,
)

__all__ = [
    "EXERCISE_SLUGS",
    "ResolvedExerciseConfiguration",
    "build_public_schema",
    "get_exercise",
    "list_exercises",
    "list_public_schemas",
    "resolve_configuration",
]
