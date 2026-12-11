"""Exercise Configuration registry — single catalogue of typed definitions."""

from __future__ import annotations

from app.core.exceptions import NotFoundError, ValidationError
from app.modules.exercise_configuration.application.immutability import deep_freeze
from app.modules.exercise_configuration.application.schemas import (
    digit_memory,
    dual_target_tracking,
    football_visual_scanning,
    peripheral_vision,
    reaction_time,
    sequential_visual_search,
    visual_memory,
    visual_tracking,
)
from app.modules.exercise_configuration.domain.types import (
    Difficulty,
    ExecutionMode,
    ExerciseDefinition,
    ParameterDefinition,
)

EXERCISE_SLUGS: tuple[str, ...] = (
    "visual-tracking",
    "visual-memory",
    "reaction-time",
    "peripheral-vision",
    "football-visual-scanning",
    "sequential-visual-search",
    "digit-memory",
    "dual-target-tracking",
)


def _seal_definition(entry: ExerciseDefinition) -> ExerciseDefinition:
    """Deep-freeze nested profiles, system parameters, and parameter defaults."""

    sealed_parameters = tuple(
        ParameterDefinition(
            key=param.key,
            type=param.type,
            default=deep_freeze(param.default),
            configurable=param.configurable,
            description=param.description,
            minimum=param.minimum,
            maximum=param.maximum,
            unit=param.unit,
            difficulty_impact=param.difficulty_impact,
            enum_values=param.enum_values,
        )
        for param in entry.parameter_definitions
    )
    return ExerciseDefinition(
        slug=entry.slug,
        name=entry.name,
        schema_version=entry.schema_version,
        exercise_version=entry.exercise_version,
        scoring_version=entry.scoring_version,
        execution_mode=entry.execution_mode,
        randomization_capable=entry.randomization_capable,
        adaptive_capable=entry.adaptive_capable,
        parameter_model=entry.parameter_model,
        parameter_definitions=sealed_parameters,
        profiles=deep_freeze(dict(entry.profiles)),
        system_parameters=deep_freeze(dict(entry.system_parameters)),
        limitations=entry.limitations,
        stop_on_fail=entry.stop_on_fail,
    )


def _build_registry() -> dict[str, ExerciseDefinition]:
    entries: tuple[ExerciseDefinition, ...] = (
        ExerciseDefinition(
            slug="visual-tracking",
            name="Suivi de numéros",
            schema_version=1,
            exercise_version="1.0.0",
            scoring_version="visual-tracking-1",
            execution_mode=ExecutionMode.CLIENT_OBSERVED,
            randomization_capable=True,
            adaptive_capable=False,
            parameter_model=visual_tracking.VisualTrackingParameters,
            parameter_definitions=visual_tracking.PARAMETER_DEFINITIONS,
            profiles=visual_tracking.PROFILES,
            system_parameters=visual_tracking.SYSTEM_PARAMETERS,
            limitations=visual_tracking.LIMITATIONS,
        ),
        ExerciseDefinition(
            slug="visual-memory",
            name="Mémoire visuelle",
            schema_version=1,
            exercise_version="1.0.0",
            scoring_version="visual-memory-1",
            execution_mode=ExecutionMode.CLIENT_OBSERVED,
            randomization_capable=True,
            adaptive_capable=False,
            parameter_model=visual_memory.VisualMemoryParameters,
            parameter_definitions=visual_memory.PARAMETER_DEFINITIONS,
            profiles=visual_memory.PROFILES,
            system_parameters=visual_memory.SYSTEM_PARAMETERS,
            limitations=visual_memory.LIMITATIONS,
        ),
        ExerciseDefinition(
            slug="reaction-time",
            name="Temps de réaction",
            schema_version=1,
            exercise_version="1.0.0",
            scoring_version="reaction-time-1",
            execution_mode=ExecutionMode.CLIENT_OBSERVED,
            randomization_capable=True,
            adaptive_capable=False,
            parameter_model=reaction_time.ReactionTimeParameters,
            parameter_definitions=reaction_time.PARAMETER_DEFINITIONS,
            profiles=reaction_time.PROFILES,
            system_parameters=reaction_time.SYSTEM_PARAMETERS,
            limitations=reaction_time.LIMITATIONS,
        ),
        ExerciseDefinition(
            slug="peripheral-vision",
            name="Vision périphérique",
            schema_version=1,
            exercise_version="1.0.0",
            scoring_version="peripheral-vision-1",
            execution_mode=ExecutionMode.CLIENT_OBSERVED,
            randomization_capable=True,
            adaptive_capable=False,
            parameter_model=peripheral_vision.PeripheralVisionParameters,
            parameter_definitions=peripheral_vision.PARAMETER_DEFINITIONS,
            profiles=peripheral_vision.PROFILES,
            system_parameters=peripheral_vision.SYSTEM_PARAMETERS,
            limitations=peripheral_vision.LIMITATIONS,
        ),
        ExerciseDefinition(
            slug="football-visual-scanning",
            name="Lecture du jeu",
            schema_version=1,
            exercise_version="1.0.0",
            scoring_version="football-visual-scanning-1",
            execution_mode=ExecutionMode.CLIENT_OBSERVED,
            randomization_capable=False,
            adaptive_capable=False,
            parameter_model=football_visual_scanning.FootballVisualScanningParameters,
            parameter_definitions=football_visual_scanning.PARAMETER_DEFINITIONS,
            profiles=football_visual_scanning.PROFILES,
            system_parameters=football_visual_scanning.SYSTEM_PARAMETERS,
            limitations=football_visual_scanning.LIMITATIONS,
        ),
        ExerciseDefinition(
            slug="sequential-visual-search",
            name="Recherche Visuelle Séquentielle",
            schema_version=1,
            exercise_version="1.0.0",
            scoring_version="sequential-time-1",
            execution_mode=ExecutionMode.CLIENT_OBSERVED,
            randomization_capable=True,
            adaptive_capable=False,
            parameter_model=sequential_visual_search.SequentialVisualSearchParameters,
            parameter_definitions=sequential_visual_search.PARAMETER_DEFINITIONS,
            profiles=sequential_visual_search.PROFILES,
            system_parameters=sequential_visual_search.SYSTEM_PARAMETERS,
            limitations=sequential_visual_search.LIMITATIONS,
        ),
        ExerciseDefinition(
            slug="digit-memory",
            name="Mémoire numérique séquentielle",
            schema_version=1,
            exercise_version="1.0.0",
            scoring_version="digit-memory-1",
            execution_mode=ExecutionMode.SERVER_CHALLENGE,
            randomization_capable=True,
            adaptive_capable=True,
            parameter_model=digit_memory.DigitMemoryParameters,
            parameter_definitions=digit_memory.PARAMETER_DEFINITIONS,
            profiles=digit_memory.PROFILES,
            system_parameters=digit_memory.SYSTEM_PARAMETERS,
            limitations=digit_memory.LIMITATIONS,
            stop_on_fail=True,
        ),
        ExerciseDefinition(
            slug="dual-target-tracking",
            name="Suivi de deux cibles mobiles",
            schema_version=1,
            exercise_version="1.0.0",
            scoring_version="dual-target-1",
            execution_mode=ExecutionMode.SERVER_CHALLENGE,
            randomization_capable=True,
            adaptive_capable=False,
            parameter_model=dual_target_tracking.DualTargetTrackingParameters,
            parameter_definitions=dual_target_tracking.PARAMETER_DEFINITIONS,
            profiles=dual_target_tracking.PROFILES,
            system_parameters=dual_target_tracking.SYSTEM_PARAMETERS,
            limitations=dual_target_tracking.LIMITATIONS,
        ),
    )

    registry: dict[str, ExerciseDefinition] = {}
    for entry in entries:
        sealed = _seal_definition(entry)
        if sealed.slug in registry:
            raise ValidationError(f"Duplicate exercise registration: {sealed.slug}")
        missing = set(Difficulty) - set(sealed.profiles)
        if missing:
            raise ValidationError(
                f"Exercise {sealed.slug} missing profiles: {sorted(d.value for d in missing)}"
            )
        registry[sealed.slug] = sealed

    if tuple(registry.keys()) != EXERCISE_SLUGS:
        raise ValidationError(
            "Registry slug order/set mismatch with EXERCISE_SLUGS canonical tuple"
        )
    return registry


_REGISTRY: dict[str, ExerciseDefinition] = _build_registry()


def get_exercise(slug: str) -> ExerciseDefinition:
    try:
        return _REGISTRY[slug]
    except KeyError as exc:
        raise NotFoundError(f"Unknown exercise slug: {slug}") from exc


def list_exercises() -> tuple[ExerciseDefinition, ...]:
    return tuple(_REGISTRY[slug] for slug in EXERCISE_SLUGS)
