"""Unit tests for Exercise Configuration Phase 1 / 1.1 (no DB)."""

from __future__ import annotations

import copy
from types import MappingProxyType

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.core.exceptions import NotFoundError, ValidationError
from app.modules.exercise_configuration import (
    EXERCISE_SLUGS,
    Difficulty,
    build_public_schema,
    get_exercise,
    list_exercises,
    list_public_schemas,
    resolve_configuration,
)
from app.modules.exercise_configuration.application.hashing import (
    canonical_json_bytes,
    configuration_hash,
)
from app.modules.exercise_configuration.application.immutability import deep_thaw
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
from app.modules.exercise_configuration.domain.types import ExecutionMode

# Observed Medium coach baselines — sources:
# frontend/lib/tests/*/config.ts, answers.ts, layout.ts,
# backend cognitive_engines digit_memory.py / dual_target.py
MEDIUM_BASELINES: dict[str, dict] = {
    "visual-tracking": {
        "item_count": 30,
        "duration_ms": 30_000,
        "min_speed": 0.12,
        "max_speed": 0.25,
    },
    "visual-memory": {
        "grid_columns": 5,
        "grid_rows": 5,
        "targets_per_round": 5,
        "memorize_ms": 1_500,
        "duration_ms": 30_000,
    },
    "reaction-time": {
        "attempts": 10,
        "min_delay_ms": 1_500,
        "max_delay_ms": 4_000,
    },
    "peripheral-vision": {
        "duration_ms": 30_000,
        "min_interval_ms": 800,
        "max_interval_ms": 1_800,
        "stimulus_visible_ms": 500,
    },
    "football-visual-scanning": {
        "time_limit_ms": 12_000,
    },
    "sequential-visual-search": {
        "total_numbers": 50,
    },
    "digit-memory": {
        "levels": [3, 4, 5, 6, 7, 8, 9, 10],
        "visible_ms": 800,
        "gap_ms": 300,
    },
    "dual-target-tracking": {
        "levels": [
            {"objects": 6, "duration_ms": 5_000, "speed": 0.12},
            {"objects": 8, "duration_ms": 7_000, "speed": 0.15},
            {"objects": 10, "duration_ms": 8_000, "speed": 0.18},
            {"objects": 12, "duration_ms": 10_000, "speed": 0.2},
            {"objects": 14, "duration_ms": 12_000, "speed": 0.22},
        ],
        "highlight_ms": 2_000,
    },
}

# Observed Medium system baselines — NOT derived from registry modules.
# Sources listed per key group in comments / report.
MEDIUM_SYSTEM_BASELINES: dict[str, dict] = {
    # frontend/lib/tests/visual-tracking/config.ts
    "visual-tracking": {
        "min_number": 10,
        "max_number": 99,
        "item_size": 44,
        "max_frame_delta_ms": 50,
        "spawn_attempts": 40,
        "timer_tick_ms": 100,
    },
    # frontend/lib/tests/visual-memory/config.ts
    "visual-memory": {
        "timer_tick_ms": 100,
    },
    # frontend/lib/tests/reaction-time/config.ts
    "reaction-time": {
        "too_early_ms": 1_000,
    },
    # frontend/lib/tests/peripheral-vision/config.ts + positions.ts (6 slots)
    "peripheral-vision": {
        "slot_count": 6,
        "timer_tick_ms": 100,
    },
    # frontend/.../football-visual-scanning/answers.ts + sequences.json (9)
    "football-visual-scanning": {
        "sequence_count": 9,
        "pitch_width_m": 105,
        "pitch_height_m": 68,
        "content_pack": "sequences.json",
        "content_version": "1.0.0",
    },
    # frontend/lib/tests/sequential-visual-search/layout.ts
    "sequential-visual-search": {
        "rings": [1, 6, 12, 15, 16],
        "radii": [0, 10, 18, 26, 34],
        "layout_algorithm": "session-seeded-rings-v1",
        "scoring_version_label": "sequential-time-1",
    },
    # backend/.../digit_memory.py + FE digit-memory/config.ts protocol
    "digit-memory": {
        "stop_on_fail": True,
        "start_level_index": 1,
        "digit_range": [0, 9],
    },
    # frontend dual-target-tracking/config.ts + backend dual_target.py
    "dual-target-tracking": {
        "targets_per_level": 2,
        "orb_radius": 0.045,
        "grade_early_reject_slack_ms": 1_500,
    },
}


# ---------------------------------------------------------------------------
# Registry
# ---------------------------------------------------------------------------


def test_registry_contains_exactly_eight_canonical_slugs() -> None:
    assert EXERCISE_SLUGS == (
        "visual-tracking",
        "visual-memory",
        "reaction-time",
        "peripheral-vision",
        "football-visual-scanning",
        "sequential-visual-search",
        "digit-memory",
        "dual-target-tracking",
    )
    listed = list_exercises()
    assert len(listed) == 8
    assert tuple(e.slug for e in listed) == EXERCISE_SLUGS


def test_registry_rejects_unknown_slug() -> None:
    with pytest.raises(NotFoundError, match="Unknown exercise slug"):
        get_exercise("not-an-exercise")


def test_registry_metadata_complete() -> None:
    for entry in list_exercises():
        assert entry.name
        assert entry.schema_version >= 1
        assert entry.exercise_version
        assert entry.scoring_version
        assert isinstance(entry.execution_mode, ExecutionMode)
        assert set(entry.profiles.keys()) == set(Difficulty)
        assert entry.parameter_model is not None
        assert entry.parameter_definitions
        assert all(p.configurable for p in entry.parameter_definitions)


def test_execution_modes() -> None:
    observed = {
        "visual-tracking",
        "visual-memory",
        "reaction-time",
        "peripheral-vision",
        "football-visual-scanning",
        "sequential-visual-search",
    }
    challenges = {"digit-memory", "dual-target-tracking"}
    for slug in observed:
        assert get_exercise(slug).execution_mode == ExecutionMode.CLIENT_OBSERVED
    for slug in challenges:
        assert get_exercise(slug).execution_mode == ExecutionMode.SERVER_CHALLENGE


def test_digit_memory_marked_adaptive_stop_on_fail() -> None:
    entry = get_exercise("digit-memory")
    assert entry.adaptive_capable is True
    assert entry.stop_on_fail is True
    assert entry.system_parameters["stop_on_fail"] is True


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


def test_schemas_accept_medium_defaults() -> None:
    visual_tracking.VisualTrackingParameters.model_validate(MEDIUM_BASELINES["visual-tracking"])
    visual_memory.VisualMemoryParameters.model_validate(MEDIUM_BASELINES["visual-memory"])
    reaction_time.ReactionTimeParameters.model_validate(MEDIUM_BASELINES["reaction-time"])
    peripheral_vision.PeripheralVisionParameters.model_validate(
        MEDIUM_BASELINES["peripheral-vision"]
    )
    football_visual_scanning.FootballVisualScanningParameters.model_validate(
        MEDIUM_BASELINES["football-visual-scanning"]
    )
    sequential_visual_search.SequentialVisualSearchParameters.model_validate(
        MEDIUM_BASELINES["sequential-visual-search"]
    )
    digit_memory.DigitMemoryParameters.model_validate(MEDIUM_BASELINES["digit-memory"])
    dual_target_tracking.DualTargetTrackingParameters.model_validate(
        MEDIUM_BASELINES["dual-target-tracking"]
    )


def test_unknown_keys_rejected() -> None:
    with pytest.raises(PydanticValidationError):
        visual_tracking.VisualTrackingParameters.model_validate(
            {**MEDIUM_BASELINES["visual-tracking"], "targetsWeight": 60}
        )


def test_invalid_types_rejected() -> None:
    with pytest.raises(PydanticValidationError):
        reaction_time.ReactionTimeParameters.model_validate(
            {"attempts": "ten", "min_delay_ms": 1500, "max_delay_ms": 4000}
        )


def test_strict_rejects_string_integer_coercion() -> None:
    payload = {**MEDIUM_BASELINES["visual-tracking"], "item_count": "30"}
    with pytest.raises(PydanticValidationError):
        visual_tracking.VisualTrackingParameters.model_validate(payload)
    with pytest.raises(ValidationError):
        resolve_configuration("visual-tracking", Difficulty.MEDIUM, {"item_count": "30"})


def test_strict_rejects_float_integer_coercion() -> None:
    payload = {**MEDIUM_BASELINES["visual-tracking"], "item_count": 30.0}
    with pytest.raises(PydanticValidationError):
        visual_tracking.VisualTrackingParameters.model_validate(payload)
    with pytest.raises(ValidationError):
        resolve_configuration("visual-tracking", Difficulty.MEDIUM, {"item_count": 30.0})


def test_strict_rejects_bool_for_integer() -> None:
    payload = {**MEDIUM_BASELINES["reaction-time"], "attempts": True}
    with pytest.raises(PydanticValidationError):
        reaction_time.ReactionTimeParameters.model_validate(payload)


def test_bounds_enforced() -> None:
    with pytest.raises(PydanticValidationError):
        visual_tracking.VisualTrackingParameters.model_validate(
            {**MEDIUM_BASELINES["visual-tracking"], "item_count": 2}
        )


def test_cross_field_visual_tracking_speed() -> None:
    with pytest.raises(PydanticValidationError, match="min_speed"):
        visual_tracking.VisualTrackingParameters.model_validate(
            {
                "item_count": 30,
                "duration_ms": 30_000,
                "min_speed": 0.4,
                "max_speed": 0.2,
            }
        )


def test_cross_field_visual_memory_targets() -> None:
    with pytest.raises(PydanticValidationError, match="targets_per_round"):
        visual_memory.VisualMemoryParameters.model_validate(
            {
                "grid_columns": 3,
                "grid_rows": 3,
                "targets_per_round": 10,
                "memorize_ms": 1500,
                "duration_ms": 30_000,
            }
        )


def test_cross_field_reaction_delay() -> None:
    with pytest.raises(PydanticValidationError, match="min_delay_ms"):
        reaction_time.ReactionTimeParameters.model_validate(
            {"attempts": 10, "min_delay_ms": 4000, "max_delay_ms": 1500}
        )


def test_cross_field_peripheral_interval() -> None:
    with pytest.raises(PydanticValidationError, match="min_interval_ms"):
        peripheral_vision.PeripheralVisionParameters.model_validate(
            {
                "duration_ms": 30_000,
                "min_interval_ms": 2000,
                "max_interval_ms": 800,
                "stimulus_visible_ms": 500,
            }
        )


def test_digit_levels_must_be_ascending_unique() -> None:
    with pytest.raises(PydanticValidationError):
        digit_memory.DigitMemoryParameters.model_validate(
            {"levels": [3, 5, 4], "visible_ms": 800, "gap_ms": 300}
        )
    with pytest.raises(PydanticValidationError):
        digit_memory.DigitMemoryParameters.model_validate(
            {"levels": [3, 3, 4], "visible_ms": 800, "gap_ms": 300}
        )


# ---------------------------------------------------------------------------
# Profiles
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("slug", EXERCISE_SLUGS)
@pytest.mark.parametrize("difficulty", list(Difficulty))
def test_all_profiles_resolve(slug: str, difficulty: Difficulty) -> None:
    resolved = resolve_configuration(slug, difficulty)
    assert resolved.exercise_slug == slug
    assert resolved.difficulty == difficulty
    assert resolved.configuration_hash
    assert len(resolved.configuration_hash) == 64


@pytest.mark.parametrize("slug,expected", list(MEDIUM_BASELINES.items()))
def test_medium_matches_observed_defaults(slug: str, expected: dict) -> None:
    resolved = resolve_configuration(slug, Difficulty.MEDIUM)
    assert deep_thaw(resolved.parameters) == expected


@pytest.mark.parametrize("slug,expected", list(MEDIUM_SYSTEM_BASELINES.items()))
def test_medium_system_baselines_locked(slug: str, expected: dict) -> None:
    """Lock system Medium values against historical sources (not registry modules)."""

    resolved = resolve_configuration(slug, Difficulty.MEDIUM)
    assert deep_thaw(resolved.system_parameters) == expected


def test_easy_hard_deterministic_and_differ_when_supported() -> None:
    vt_easy = resolve_configuration("visual-tracking", "easy")
    vt_hard = resolve_configuration("visual-tracking", "hard")
    assert vt_easy.parameters != vt_hard.parameters
    assert vt_easy.configuration_hash != vt_hard.configuration_hash

    # Sequential: profiles intentionally identical until layout supports denser packs.
    seq_easy = resolve_configuration("sequential-visual-search", Difficulty.EASY)
    seq_hard = resolve_configuration("sequential-visual-search", Difficulty.HARD)
    assert seq_easy.parameters == seq_hard.parameters
    assert any("share total_numbers=50" in note for note in seq_easy.limitations)

    # Football: same content pack; only time limit differs.
    fvs_easy = resolve_configuration("football-visual-scanning", Difficulty.EASY)
    fvs_hard = resolve_configuration("football-visual-scanning", Difficulty.HARD)
    assert fvs_easy.system_parameters["sequence_count"] == 9
    assert fvs_hard.system_parameters["sequence_count"] == 9
    assert fvs_easy.parameters["time_limit_ms"] > fvs_hard.parameters["time_limit_ms"]


# ---------------------------------------------------------------------------
# Resolver
# ---------------------------------------------------------------------------


def test_resolver_applies_valid_overrides() -> None:
    resolved = resolve_configuration(
        "visual-tracking",
        Difficulty.MEDIUM,
        {"item_count": 25, "duration_ms": 35_000},
    )
    assert resolved.parameters["item_count"] == 25
    assert resolved.parameters["duration_ms"] == 35_000
    assert resolved.parameters["min_speed"] == 0.12


def test_resolver_rejects_unknown_override() -> None:
    with pytest.raises(ValidationError, match="Unknown or non-configurable"):
        resolve_configuration(
            "visual-tracking",
            Difficulty.MEDIUM,
            {"targetGoal": 20},
        )


def test_resolver_rejects_system_override() -> None:
    with pytest.raises(ValidationError, match="system-controlled"):
        resolve_configuration(
            "visual-tracking",
            Difficulty.MEDIUM,
            {"item_size": 20},
        )


def test_resolver_rejects_invalid_difficulty() -> None:
    with pytest.raises(ValidationError, match="Invalid difficulty"):
        resolve_configuration("visual-tracking", "extreme")


def test_resolver_exercises_independent() -> None:
    a = resolve_configuration("visual-tracking", Difficulty.HARD)
    b = resolve_configuration("visual-memory", Difficulty.HARD)
    assert a.parameters != b.parameters
    assert a.configuration_hash != b.configuration_hash


def test_resolver_same_input_same_output() -> None:
    first = resolve_configuration(
        "peripheral-vision",
        "medium",
        {"stimulus_visible_ms": 450},
    )
    second = resolve_configuration(
        "peripheral-vision",
        Difficulty.MEDIUM,
        {"stimulus_visible_ms": 450},
    )
    assert first == second
    assert first.configuration_hash == second.configuration_hash


def test_resolver_includes_system_parameters_without_scoring_weights() -> None:
    resolved = resolve_configuration("visual-tracking", Difficulty.MEDIUM)
    assert "item_size" in resolved.system_parameters
    assert "targetsWeight" not in resolved.parameters
    assert "targetsWeight" not in resolved.system_parameters
    blob = str(resolved.to_snapshot_dict())
    assert "targetsWeight" not in blob
    assert "falseStartPenalty" not in blob


# ---------------------------------------------------------------------------
# Immutability / Phase 1.1 hardening
# ---------------------------------------------------------------------------


def test_registry_profiles_reject_mutation() -> None:
    entry = get_exercise("visual-tracking")
    assert isinstance(entry.profiles, MappingProxyType)
    with pytest.raises(TypeError):
        entry.profiles[Difficulty.MEDIUM]["item_count"] = 1  # type: ignore[index]
    with pytest.raises(TypeError):
        entry.system_parameters["item_size"] = 1  # type: ignore[index]


def test_dual_level_dicts_are_independent() -> None:
    medium_levels = dual_target_tracking.PROFILES[Difficulty.MEDIUM]["levels"]
    assert medium_levels[0] is not dual_target_tracking.MEDIUM_LEVELS[0]
    assert medium_levels[0] is not dual_target_tracking.PARAMETER_DEFINITIONS[0].default[0]
    medium_levels[0]["objects"] = 99
    assert dual_target_tracking.MEDIUM_LEVELS[0]["objects"] == 6
    assert dual_target_tracking.PARAMETER_DEFINITIONS[0].default[0]["objects"] == 6
    # restore module-level profile for other tests that read PROFILES directly
    medium_levels[0]["objects"] = 6


def test_resolved_mutation_does_not_affect_registry() -> None:
    before = resolve_configuration("visual-tracking", Difficulty.MEDIUM)
    with pytest.raises(TypeError):
        before.parameters["item_count"] = 999  # type: ignore[index]
    with pytest.raises(TypeError):
        before.system_parameters["item_size"] = 1  # type: ignore[index]

    snap = before.to_snapshot_dict()
    snap["parameters"]["item_count"] = 999
    snap["system_parameters"]["item_size"] = 1

    again = resolve_configuration("visual-tracking", Difficulty.MEDIUM)
    assert again.parameters["item_count"] == 30
    assert again.system_parameters["item_size"] == 44
    assert get_exercise("visual-tracking").system_parameters["item_size"] == 44


def test_public_schema_mutation_does_not_affect_registry() -> None:
    public = build_public_schema("dual-target-tracking")
    public["profiles"]["medium"]["levels"][0]["objects"] = 99
    public["parameters"][0]["default"][0]["objects"] = 99
    entry = get_exercise("dual-target-tracking")
    assert deep_thaw(entry.profiles[Difficulty.MEDIUM])["levels"][0]["objects"] == 6
    assert deep_thaw(entry.parameter_definitions[0].default)[0]["objects"] == 6


# ---------------------------------------------------------------------------
# Hash
# ---------------------------------------------------------------------------


def test_hash_stable_for_same_payload() -> None:
    payload = {"b": 2, "a": 1, "nested": {"z": 0, "y": [1, 2]}}
    assert configuration_hash(payload) == configuration_hash(copy.deepcopy(payload))


def test_hash_insensitive_to_key_insertion_order() -> None:
    left = {"exercise_slug": "x", "parameters": {"b": 1, "a": 2}}
    right = {"parameters": {"a": 2, "b": 1}, "exercise_slug": "x"}
    assert configuration_hash(left) == configuration_hash(right)
    assert canonical_json_bytes(left) == canonical_json_bytes(right)


def test_hash_changes_when_parameters_change() -> None:
    a = resolve_configuration("visual-tracking", Difficulty.MEDIUM)
    b = resolve_configuration(
        "visual-tracking",
        Difficulty.MEDIUM,
        {"item_count": 28},
    )
    assert a.configuration_hash != b.configuration_hash


def test_hash_payload_excludes_timestamps() -> None:
    """Same effective config hashed with/without resolved_at differs only if included."""

    resolved = resolve_configuration("reaction-time", Difficulty.MEDIUM)
    base_payload = {
        "difficulty": resolved.difficulty.value,
        "exercise_slug": resolved.exercise_slug,
        "exercise_version": resolved.exercise_version,
        "parameters": deep_thaw(resolved.parameters),
        "schema_version": resolved.schema_version,
        "scoring_version": resolved.scoring_version,
        "system_parameters": deep_thaw(resolved.system_parameters),
    }
    assert configuration_hash(base_payload) == resolved.configuration_hash
    tainted = {**base_payload, "resolved_at": "2026-12-02T00:00:00Z"}
    assert configuration_hash(tainted) != resolved.configuration_hash
    assert "resolved_at" not in resolved.to_snapshot_dict()


# ---------------------------------------------------------------------------
# Public projection
# ---------------------------------------------------------------------------


def test_public_schema_exposes_only_safe_fields() -> None:
    public = build_public_schema("digit-memory")
    assert public["slug"] == "digit-memory"
    assert public["available_profiles"] == ["easy", "medium", "hard"]
    assert all(p["configurable"] is True for p in public["parameters"])
    param_keys = {p["key"] for p in public["parameters"]}
    assert param_keys == {"levels", "visible_ms", "gap_ms"}
    for forbidden_key in (
        "targetsWeight",
        "falseStartPenalty",
        "progressWeight",
        "accuracyWeight",
        "speedWeight",
        "hmac_secret",
        "jwt_secret",
        "challenge_secret",
    ):
        assert forbidden_key not in public
        assert forbidden_key not in param_keys
        assert forbidden_key not in public["profiles"]["medium"]


def test_list_public_schemas_covers_all() -> None:
    schemas = list_public_schemas()
    assert [s["slug"] for s in schemas] == list(EXERCISE_SLUGS)


def test_public_schema_unknown_slug() -> None:
    with pytest.raises(NotFoundError):
        build_public_schema("missing")
