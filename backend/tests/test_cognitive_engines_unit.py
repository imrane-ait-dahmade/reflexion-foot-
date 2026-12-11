"""Unit tests for Digit Memory and Dual Target challenge engines."""

from __future__ import annotations

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.core.exceptions import ValidationError
from app.modules.cognitive_engines import digit_memory, dual_target
from app.modules.cognitive_engines.application.digit_configuration import (
    resolve_digit_memory_configuration,
)
from app.modules.cognitive_engines.application.dual_configuration import (
    resolve_dual_target_configuration,
)
from app.modules.cognitive_engines.challenge_token import (
    read_challenge,
    sign_challenge,
    unit_float,
)
from app.modules.cognitive_engines.digit_memory import DIGIT_LEVELS, DIGIT_VISIBLE_MS
from app.modules.exercise_configuration import Difficulty, resolve_configuration
from app.modules.exercise_configuration.application.schemas.dual_target_tracking import (
    DualTargetTrackingParameters,
)

SECRET = "x" * 48
SESSION_PLAYER = "11111111-1111-4111-8111-111111111111"
SESSION = "22222222-2222-4222-8222-222222222222"
SESSION_EXERCISE = "33333333-3333-4333-8333-333333333333"


def _medium_config():
    resolved = resolve_configuration("digit-memory", Difficulty.MEDIUM)
    return {
        "levels": tuple(resolved.parameters["levels"]),
        "visible_ms": int(resolved.parameters["visible_ms"]),
        "configuration_hash": resolved.configuration_hash,
    }


def _begin(**overrides):
    medium = _medium_config()
    params = {
        "session_player_id": SESSION_PLAYER,
        "session_id": SESSION,
        "session_exercise_id": SESSION_EXERCISE,
        "now_ms": 1_000_000,
        "secret": SECRET,
        "levels": medium["levels"],
        "visible_ms": medium["visible_ms"],
        "configuration_hash": medium["configuration_hash"],
    }
    params.update(overrides)
    return digit_memory.begin_digit_attempt(**params)


def test_challenge_token_roundtrip() -> None:
    payload = {"kind": "digit-memory", "seed": "abc", "level": 1}
    token = sign_challenge(payload, SECRET)
    assert read_challenge(token, SECRET) == payload
    assert read_challenge(token, SECRET + "y") is None


def test_unit_float_deterministic() -> None:
    a = unit_float(SECRET, "seed:digit-memory:1:0")
    b = unit_float(SECRET, "seed:digit-memory:1:0")
    c = unit_float(SECRET, "seed:digit-memory:1:1")
    assert a == b
    assert a != c
    assert 0.0 <= a < 1.0


def test_digit_memory_full_ladder_then_finish() -> None:
    begun = _begin()
    token = begun["token"]
    assert begun["level"] == 1
    assert begun["length"] == 3

    clock = 1_000_000
    for expected_level in range(1, len(DIGIT_LEVELS) + 1):
        length = digit_memory.digit_length(expected_level, DIGIT_LEVELS)
        assert length is not None
        for _ in range(length):
            clock += DIGIT_VISIBLE_MS + 50
            revealed = digit_memory.reveal_next_digit(token, SECRET, clock)
            assert "error" not in revealed, revealed
            token = revealed["token"]
        payload = read_challenge(token, SECRET)
        assert payload is not None
        expected = digit_memory.digit_sequence(
            str(payload["seed"]), expected_level, SECRET, DIGIT_LEVELS
        )
        clock += 1_000
        graded = digit_memory.answer_digit_sequence(token, expected, SECRET, clock)
        assert "error" not in graded
        if expected_level < len(DIGIT_LEVELS):
            assert graded["finished"] is False
            token = graded["token"]
        else:
            assert graded["finished"] is True
            assert graded["result"]["metrics"]["levelsCompleted"] == len(DIGIT_LEVELS)
            assert graded["result"]["metrics"]["scoringVersion"] == "digit-memory-1"


def test_digit_memory_wrong_answer_finishes() -> None:
    begun = _begin(now_ms=1_000)
    token = begun["token"]
    clock = 50_000
    for _ in range(3):
        clock += DIGIT_VISIBLE_MS + 50
        revealed = digit_memory.reveal_next_digit(token, SECRET, clock)
        assert "error" not in revealed, revealed
        token = revealed["token"]
    graded = digit_memory.answer_digit_sequence(token, [9, 9, 9], SECRET, clock + 1_000)
    if graded.get("exact"):
        payload = read_challenge(token, SECRET)
        assert payload is not None
        expected = digit_memory.digit_sequence(str(payload["seed"]), 1, SECRET, DIGIT_LEVELS)
        wrong = [(d + 1) % 10 for d in expected]
        graded = digit_memory.answer_digit_sequence(token, wrong, SECRET, 60_000)
    assert graded["finished"] is True
    assert graded["exact"] is False


def test_digit_memory_easy_ladder_stops_at_seven() -> None:
    easy = resolve_configuration("digit-memory", Difficulty.EASY)
    levels = tuple(easy.parameters["levels"])
    assert levels == (3, 4, 5, 6, 7)
    begun = _begin(
        levels=levels,
        visible_ms=int(easy.parameters["visible_ms"]),
        configuration_hash=easy.configuration_hash,
    )
    token = begun["token"]
    clock = 1_000_000
    for expected_level in range(1, len(levels) + 1):
        length = digit_memory.digit_length(expected_level, levels)
        assert length is not None
        for _ in range(length):
            clock += int(easy.parameters["visible_ms"]) + 50
            revealed = digit_memory.reveal_next_digit(token, SECRET, clock)
            assert "error" not in revealed, revealed
            token = revealed["token"]
        payload = read_challenge(token, SECRET)
        assert payload is not None
        expected = digit_memory.digit_sequence(str(payload["seed"]), expected_level, SECRET, levels)
        clock += 1_000
        graded = digit_memory.answer_digit_sequence(token, expected, SECRET, clock)
        assert "error" not in graded
        if expected_level < len(levels):
            assert graded["finished"] is False
            token = graded["token"]
        else:
            assert graded["finished"] is True
            assert graded["result"]["metrics"]["levelsCompleted"] == 5
            assert graded["result"]["metrics"]["maximumDigitsMemorized"] == 7


@pytest.mark.parametrize(
    ("difficulty", "visible_ms"),
    [
        (Difficulty.EASY, 1_000),
        (Difficulty.MEDIUM, 800),
        (Difficulty.HARD, 550),
    ],
)
def test_digit_memory_visible_ms_rate_limit(difficulty: Difficulty, visible_ms: int) -> None:
    resolved = resolve_configuration("digit-memory", difficulty)
    begun = _begin(
        levels=tuple(resolved.parameters["levels"]),
        visible_ms=int(resolved.parameters["visible_ms"]),
        configuration_hash=resolved.configuration_hash,
        now_ms=10_000,
    )
    token = begun["token"]
    first = digit_memory.reveal_next_digit(token, SECRET, 10_000)
    assert "error" not in first
    token = first["token"]
    too_soon = digit_memory.reveal_next_digit(token, SECRET, 10_000 + visible_ms - 1)
    assert too_soon.get("error") == "Trop tôt."
    ok = digit_memory.reveal_next_digit(token, SECRET, 10_000 + visible_ms)
    assert "error" not in ok


def test_resolve_digit_configuration_legacy_empty() -> None:
    for raw in (None, {}):
        config = resolve_digit_memory_configuration(raw)
        assert config.source == "legacy"
        assert config.levels == DIGIT_LEVELS
        assert config.visible_ms == 800
        assert config.gap_ms == 300


def test_resolve_digit_configuration_profiles() -> None:
    for difficulty, levels, visible, gap in (
        ("easy", [3, 4, 5, 6, 7], 1000, 400),
        ("medium", [3, 4, 5, 6, 7, 8, 9, 10], 800, 300),
        ("hard", [3, 4, 5, 6, 7, 8, 9, 10], 550, 200),
    ):
        resolved = resolve_configuration("digit-memory", difficulty)
        snapshot = resolved.to_snapshot_dict()
        snapshot["resolved_at"] = "2026-12-05T00:00:00+00:00"
        config = resolve_digit_memory_configuration(snapshot)
        assert config.source == "snapshot"
        assert list(config.levels) == levels
        assert config.visible_ms == visible
        assert config.gap_ms == gap
        assert config.configuration_hash == resolved.configuration_hash


def test_resolve_digit_configuration_rejects_invalid() -> None:
    base = resolve_configuration("digit-memory", Difficulty.MEDIUM).to_snapshot_dict()
    base["resolved_at"] = "2026-12-05T00:00:00+00:00"

    bad_slug = {**base, "slug": "visual-tracking"}
    with pytest.raises(ValidationError):
        resolve_digit_memory_configuration(bad_slug)

    bad_version = {**base, "schema_version": 99}
    with pytest.raises(ValidationError):
        resolve_digit_memory_configuration(bad_version)

    bad_params = {**base, "parameters": {"visible_ms": 800, "gap_ms": 300}}
    with pytest.raises(ValidationError):
        resolve_digit_memory_configuration(bad_params)

    # Present but corrupt — must not become legacy.
    with pytest.raises(ValidationError):
        resolve_digit_memory_configuration({"slug": "digit-memory"})


def _medium_snapshot() -> dict:
    snapshot = resolve_configuration("digit-memory", Difficulty.MEDIUM).to_snapshot_dict()
    snapshot["resolved_at"] = "2026-12-11T00:00:00+00:00"
    return snapshot


def test_resolve_digit_configuration_rejects_hash_inconsistent_with_parameters() -> None:
    edited = _medium_snapshot()
    edited["parameters"]["visible_ms"] = 1500
    with pytest.raises(ValidationError, match="incohérent"):
        resolve_digit_memory_configuration(edited)

    forged_hash = _medium_snapshot()
    forged_hash["configuration_hash"] = "0" * 64
    with pytest.raises(ValidationError, match="incohérent"):
        resolve_digit_memory_configuration(forged_hash)

    system_edit = _medium_snapshot()
    system_edit["system_parameters"]["stop_on_fail"] = False
    with pytest.raises(ValidationError, match="incohérent"):
        resolve_digit_memory_configuration(system_edit)


def test_resolve_digit_configuration_rejects_remaining_invalid_shapes() -> None:
    base = _medium_snapshot()
    for broken in (
        {**base, "difficulty": "extreme"},
        {**base, "configuration_hash": ""},
        {key: value for key, value in base.items() if key != "configuration_hash"},
        {key: value for key, value in base.items() if key != "system_parameters"},
        {key: value for key, value in base.items() if key != "exercise_version"},
        {**base, "parameters": {**base["parameters"], "visible_ms": 50}},
    ):
        with pytest.raises(ValidationError):
            resolve_digit_memory_configuration(broken)
    with pytest.raises(ValidationError):
        resolve_digit_memory_configuration(["not", "a", "mapping"])  # type: ignore[arg-type]


def test_shared_hash_helper_matches_resolver_for_every_profile() -> None:
    from app.modules.exercise_configuration.application.resolver import (
        compute_configuration_hash,
    )

    for difficulty in Difficulty:
        resolved = resolve_configuration("digit-memory", difficulty)
        snapshot = resolved.to_snapshot_dict()
        assert (
            compute_configuration_hash(
                exercise_slug=snapshot["slug"],
                difficulty=snapshot["difficulty"],
                schema_version=snapshot["schema_version"],
                exercise_version=snapshot["exercise_version"],
                scoring_version=snapshot["scoring_version"],
                parameters=snapshot["parameters"],
                system_parameters=snapshot["system_parameters"],
            )
            == resolved.configuration_hash
        )


def test_token_field_tamper_breaks_signature() -> None:
    import base64
    import json

    token = _begin()["token"]
    body, mac = token.split(".")
    payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    for field, value in (("levels", [3, 4]), ("visibleMs", 1), ("configurationHash", "x")):
        forged = {**payload, field: value}
        forged_body = (
            base64.urlsafe_b64encode(json.dumps(forged, separators=(",", ":")).encode())
            .decode()
            .rstrip("=")
        )
        assert read_challenge(f"{forged_body}.{mac}", SECRET) is None


def test_configuration_status_classification() -> None:
    from app.modules.test_sessions.application.configuration_projection import (
        session_exercise_configuration_status as status,
    )

    assert status(None, expected_slug="digit-memory") == "absent"
    assert status({}, expected_slug="digit-memory") == "absent"
    for difficulty in Difficulty:
        snapshot = resolve_configuration("digit-memory", difficulty).to_snapshot_dict()
        assert status(snapshot, expected_slug="digit-memory") == "valid"

    edited = _medium_snapshot()
    edited["parameters"]["visible_ms"] = 1500
    assert status(edited, expected_slug="digit-memory") == "invalid"
    assert status({"slug": "digit-memory"}, expected_slug="digit-memory") == "invalid"
    assert status(_medium_snapshot(), expected_slug="visual-tracking") == "invalid"
    out_of_bounds = _medium_snapshot()
    out_of_bounds["parameters"]["visible_ms"] = 50
    assert status(out_of_bounds, expected_slug="digit-memory") == "invalid"


def test_dual_target_grade_and_advance() -> None:
    begun = dual_target.begin_dual_attempt(
        session_player_id="sp-1",
        session_id="sess-1",
        now_ms=1_000,
        secret=SECRET,
    )
    token = begun["token"]
    challenge = begun["challenge"]
    assert challenge is not None
    assert challenge["level"] == 1
    targets = challenge["highlightIds"]

    early = dual_target.grade_dual_round(token, targets, SECRET, 1_500)
    assert "error" in early

    ready_at = 1_000 + dual_target.DUAL_HIGHLIGHT_MS
    duration = challenge["durationMs"]
    now = ready_at + duration + 100
    graded = dual_target.grade_dual_round(token, targets, SECRET, now)
    assert "error" not in graded
    assert graded["finished"] is False
    assert graded["both"] is True
    assert graded["challenge"]["level"] == 2
    assert challenge["highlightMs"] == dual_target.DUAL_HIGHLIGHT_MS
    assert challenge["objects"] == dual_target.DUAL_LEVELS[0]["objects"]
    assert challenge["totalLevels"] == len(dual_target.DUAL_LEVELS)


def _dual_snapshot(difficulty: str) -> dict:
    snapshot = resolve_configuration("dual-target-tracking", difficulty).to_snapshot_dict()
    snapshot["resolved_at"] = "2026-12-11T00:00:00+00:00"
    return snapshot


def test_resolve_dual_configuration_legacy_matches_medium_engine() -> None:
    for raw in (None, {}):
        config = resolve_dual_target_configuration(raw)
        assert config.source == "legacy"
        assert config.highlight_ms == dual_target.DUAL_HIGHLIGHT_MS
        assert config.engine_levels() == [
            {
                "objects": level["objects"],
                "duration_ms": level["durationMs"],
                "speed": level["speed"],
            }
            for level in dual_target.DUAL_LEVELS
        ]


def test_resolve_dual_configuration_profiles_stay_inside_engine_max() -> None:
    expected = {
        "easy": (3, 2_500, 10),
        "medium": (5, 2_000, 14),
        "hard": (5, 1_400, 14),
    }
    for difficulty, (count, highlight, max_objects) in expected.items():
        resolved = resolve_configuration("dual-target-tracking", difficulty)
        config = resolve_dual_target_configuration(_dual_snapshot(difficulty))
        assert config.source == "snapshot"
        assert config.configuration_hash == resolved.configuration_hash
        assert len(config.levels) == count
        assert config.highlight_ms == highlight
        assert max(level.objects for level in config.levels) == max_objects
        assert all(level.objects <= dual_target.MAX_OBJECTS for level in config.levels)


def test_dual_engine_rejects_sixteen_objects_without_clamping() -> None:
    with pytest.raises(PydanticValidationError):
        DualTargetTrackingParameters.model_validate(
            {
                "levels": [{"objects": 16, "duration_ms": 12_000, "speed": 0.28}],
                "highlight_ms": 1_400,
            }
        )
    with pytest.raises(ValueError, match="14"):
        dual_target.begin_dual_attempt(
            session_player_id=SESSION_PLAYER,
            session_id=SESSION,
            now_ms=1_000,
            secret=SECRET,
            levels=[{"objects": 16, "duration_ms": 12_000, "speed": 0.28}],
            highlight_ms=1_400,
        )


def test_dual_easy_ladder_finishes_after_three_levels() -> None:
    config = resolve_dual_target_configuration(_dual_snapshot("easy"))
    begun = dual_target.begin_dual_attempt(
        session_player_id=SESSION_PLAYER,
        session_id=SESSION,
        now_ms=1_000,
        secret=SECRET,
        levels=config.engine_levels(),
        highlight_ms=config.highlight_ms,
    )
    challenge = begun["challenge"]
    token = begun["token"]
    assert challenge["totalLevels"] == 3
    assert challenge["highlightMs"] == 2_500
    now = 1_000
    graded: dict = {}
    for expected_level in range(1, 4):
        assert challenge["level"] == expected_level
        now = now + challenge["highlightMs"] + challenge["durationMs"] + 100
        graded = dual_target.grade_dual_round(token, challenge["highlightIds"], SECRET, now)
        assert "error" not in graded
        if not graded["finished"]:
            token = graded["token"]
            challenge = graded["challenge"]
    assert graded["finished"] is True
    metrics = graded["result"]["metrics"]
    assert metrics["targetCount"] == 6
    assert metrics["totalObjects"] == 10
    assert metrics["completeSuccess"] is True
    assert metrics["scoringVersion"] == "dual-target-1"
    assert graded["result"]["accuracy"] == 100


def test_resolve_dual_configuration_rejects_invalid_and_does_not_fallback() -> None:
    base = _dual_snapshot("medium")
    edited = {**base, "parameters": {**base["parameters"], "highlight_ms": 1_200}}
    with pytest.raises(ValidationError, match="incohérent"):
        resolve_dual_target_configuration(edited)

    oversized = _dual_snapshot("hard")
    oversized["parameters"] = {
        **oversized["parameters"],
        "levels": oversized["parameters"]["levels"]
        + [{"objects": 16, "duration_ms": 12_000, "speed": 0.3}],
    }
    with pytest.raises(ValidationError, match="invalide"):
        resolve_dual_target_configuration(oversized)

    with pytest.raises(ValidationError):
        resolve_dual_target_configuration({"slug": "dual-target-tracking"})
