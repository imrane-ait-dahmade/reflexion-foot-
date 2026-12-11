# ruff: noqa: F811 — pytest fixtures (client, clock) are imported from the Digit Memory suite.
"""Dual Target Tracking configuration, authorization and snapshot-integrity tests.

Runs the real authenticated HTTP API against a **disposable** PostgreSQL only
(same guard as the Digit Memory suite: localhost or TEST_DB_DISPOSABLE=1).
"""

from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.exc import IntegrityError

from app.modules.cognitive_engines import dual_target
from app.modules.cognitive_engines.application import challenge_service
from app.modules.cognitive_engines.challenge_token import challenge_secret, read_challenge
from app.modules.exercise_configuration import Difficulty, resolve_configuration
from app.shared.infrastructure.database.enums import SessionPlayerStatus
from tests.test_digit_memory_authorization_api import (  # noqa: F401
    SessionCtx,
    _assert_error,
    _attempts,
    _create_player,
    _forge,
    _open_session,
    _require_disposable_db,
    _result_count,
    _set_configuration,
    _set_player_status,
    _staff_and_team,
    client,
    clock,
)

DUAL_URL = "/api/v1/player/exercises/dual-target-tracking"
SLUG = "dual-target-tracking"


async def _dual_session(
    client: AsyncClient,
    *,
    players: int = 1,
    difficulty: str = "easy",
    before_start: Any = None,
) -> SessionCtx:
    coach_h, team_id = await _staff_and_team(client)
    participants = [await _create_player(client, coach_h, team_id) for _ in range(players)]
    return await _open_session(
        client,
        coach_h,
        team_id,
        participants,
        exercises=[(SLUG, difficulty)],
        before_start=before_start,
    )


async def _post(client: AsyncClient, headers: dict[str, str], body: dict[str, Any]):
    return await client.post(DUAL_URL, headers=headers, json=body)


async def _start(client: AsyncClient, headers: dict[str, str]) -> dict[str, Any]:
    resp = await _post(client, headers, {"action": "start"})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _after_movement(clock: dict[str, int], challenge: dict[str, Any]) -> None:
    clock["now"] += int(challenge["highlightMs"]) + int(challenge["durationMs"]) + 100


async def _play_to_last_round(
    client: AsyncClient, headers: dict[str, str], clock: dict[str, int]
) -> tuple[str, dict[str, Any]]:
    """Answer every non-final level correctly; return the final-round token/challenge."""

    data = await _start(client, headers)
    token, challenge = data["token"], data["challenge"]
    while challenge["level"] < challenge["totalLevels"]:
        _after_movement(clock, challenge)
        resp = await _post(
            client,
            headers,
            {"action": "submit", "token": token, "selected": challenge["highlightIds"]},
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["finished"] is False
        token, challenge = resp.json()["token"], resp.json()["challenge"]
    _after_movement(clock, challenge)
    return token, challenge


def _snapshot(difficulty: Difficulty) -> dict[str, Any]:
    snapshot = resolve_configuration(SLUG, difficulty).to_snapshot_dict()
    snapshot["resolved_at"] = "2026-12-11T00:00:00+00:00"
    return snapshot


def _expected_ladder(difficulty: Difficulty) -> list[dict[str, Any]]:
    params = resolve_configuration(SLUG, difficulty).parameters
    return [
        {"objects": lvl["objects"], "durationMs": lvl["duration_ms"], "speed": float(lvl["speed"])}
        for lvl in params["levels"]
    ]


# --------------------------------------------------------------------------- runtime injection


@pytest.mark.parametrize(
    ("difficulty", "total", "highlight"),
    [("easy", 3, 2_500), ("medium", 5, 2_000), ("hard", 5, 1_400)],
)
async def test_snapshot_drives_runtime_ladder(
    client, clock, difficulty: str, total: int, highlight: int
) -> None:
    ctx = await _dual_session(client, difficulty=difficulty)
    p = ctx.participants[0]
    expected = resolve_configuration(SLUG, difficulty)

    progress = await client.get("/api/v1/player/session", headers=p.headers)
    item = progress.json()["exercises"][0]
    assert item["configuration_status"] == "valid"
    assert "system_parameters" not in (item["configuration"] or {})

    data = await _start(client, p.headers)
    payload = read_challenge(data["token"], challenge_secret())
    assert payload["configurationHash"] == expected.configuration_hash
    assert payload["sessionExerciseId"] == ctx.exercise_ids[SLUG]
    assert payload["levels"] == _expected_ladder(Difficulty(difficulty))
    assert data["challenge"]["totalLevels"] == total
    assert data["challenge"]["highlightMs"] == highlight
    assert max(lvl["objects"] for lvl in payload["levels"]) <= dual_target.MAX_OBJECTS


async def test_medium_snapshot_matches_historical_engine_exactly(client, clock) -> None:
    ctx = await _dual_session(client, difficulty="medium")
    data = await _start(client, ctx.participants[0].headers)
    payload = read_challenge(data["token"], challenge_secret())
    assert payload["levels"] == [dict(level) for level in dual_target.DUAL_LEVELS]
    assert payload["highlightMs"] == dual_target.DUAL_HIGHLIGHT_MS


async def test_legacy_empty_configuration_keeps_medium_challenge(client, clock) -> None:
    async def make_legacy(exercise_ids: dict[str, str]) -> None:
        await _set_configuration(exercise_ids[SLUG], {})

    ctx = await _dual_session(client, before_start=make_legacy)
    p = ctx.participants[0]
    progress = await client.get("/api/v1/player/session", headers=p.headers)
    item = progress.json()["exercises"][0]
    assert item["configuration"] is None
    assert item["configuration_status"] == "absent"

    data = await _start(client, p.headers)
    payload = read_challenge(data["token"], challenge_secret())
    assert payload["levels"] == [dict(level) for level in dual_target.DUAL_LEVELS]
    assert payload["configurationHash"] == (
        resolve_configuration(SLUG, Difficulty.MEDIUM).configuration_hash
    )
    assert data["challenge"]["totalLevels"] == 5


async def test_easy_attempt_persists_unchanged_result_format(client, clock) -> None:
    ctx = await _dual_session(client, difficulty="easy")
    p = ctx.participants[0]
    token, challenge = await _play_to_last_round(client, p.headers, clock)
    resp = await _post(
        client,
        p.headers,
        {"action": "submit", "token": token, "selected": challenge["highlightIds"]},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["finished"] is True
    assert body["summary"]["difficultyLevelReached"] == 3
    assert body["summary"]["accuracy"] == 100
    assert await _result_count(p.session_player_id) == 1
    assert [s for _, s in await _attempts(p.session_player_id)] == ["completed"]


# --------------------------------------------------------------------------- invalid snapshot


@pytest.mark.parametrize(
    "corruption", ["params_without_rehash", "sixteen_objects", "partial_payload", "wrong_slug"]
)
async def test_invalid_snapshot_blocks_start_without_creating_attempt(
    client, clock, corruption: str
) -> None:
    async def corrupt(exercise_ids: dict[str, str]) -> None:
        snapshot = _snapshot(Difficulty.HARD)
        if corruption == "params_without_rehash":
            snapshot["parameters"]["highlight_ms"] = 900
        elif corruption == "sixteen_objects":
            snapshot["parameters"]["levels"][-1]["objects"] = 16
        elif corruption == "partial_payload":
            snapshot = {"slug": SLUG}
        else:
            snapshot["slug"] = "digit-memory"
        await _set_configuration(exercise_ids[SLUG], snapshot)

    ctx = await _dual_session(client, before_start=corrupt)
    p = ctx.participants[0]

    progress = await client.get("/api/v1/player/session", headers=p.headers)
    assert progress.json()["exercises"][0]["configuration_status"] == "invalid"

    resp = await _post(client, p.headers, {"action": "start"})
    assert resp.status_code == 422, resp.text
    assert await _attempts(p.session_player_id) == []

    generic = await client.post(
        f"/api/v1/player/session/exercises/{ctx.exercise_ids[SLUG]}/start", headers=p.headers
    )
    assert generic.status_code == 422, generic.text
    assert await _attempts(p.session_player_id) == []
    assert await _result_count(p.session_player_id) == 0


@pytest.mark.parametrize("change", ["replaced_by_valid_hard", "params_edited_in_place"])
async def test_snapshot_modified_after_token_issuance_is_rejected(
    client, clock, change: str
) -> None:
    ctx = await _dual_session(client, difficulty="easy")
    p = ctx.participants[0]
    token, challenge = await _play_to_last_round(client, p.headers, clock)

    if change == "replaced_by_valid_hard":
        modified = _snapshot(Difficulty.HARD)
        expected_detail = "Configuration modifiée depuis le début du défi."
    else:
        modified = _snapshot(Difficulty.EASY)
        modified["parameters"]["highlight_ms"] = 900
        expected_detail = "configuration_hash incohérent avec la configuration."
    await _set_configuration(ctx.exercise_ids[SLUG], modified)

    resp = await _post(
        client,
        p.headers,
        {"action": "submit", "token": token, "selected": challenge["highlightIds"]},
    )
    _assert_error(resp, 422, expected_detail)
    assert await _result_count(p.session_player_id) == 0


# --------------------------------------------------------------------------- authorization


async def test_token_of_player_a_rejected_for_player_b(client, clock) -> None:
    ctx = await _dual_session(client, players=2)
    a, b = ctx.participants
    token, challenge = await _play_to_last_round(client, a.headers, clock)
    resp = await _post(
        client,
        b.headers,
        {"action": "submit", "token": token, "selected": challenge["highlightIds"]},
    )
    _assert_error(resp, 422, "Jeton invalide.")
    assert await _result_count(a.session_player_id) == 0
    assert await _result_count(b.session_player_id) == 0
    assert await _attempts(b.session_player_id) == []


async def test_token_of_session_a_rejected_for_session_b(client, clock) -> None:
    coach_h, team_id = await _staff_and_team(client)
    player = await _create_player(client, coach_h, team_id)
    s1 = await _open_session(client, coach_h, team_id, [player], exercises=[(SLUG, "easy")])
    s2 = await _open_session(client, coach_h, team_id, [player], exercises=[(SLUG, "easy")])
    p1, p2 = s1.participants[0], s2.participants[0]
    token, challenge = await _play_to_last_round(client, p1.headers, clock)

    forged = _forge(token, sessionPlayerId=p2.session_player_id)
    resp = await _post(
        client,
        p2.headers,
        {"action": "submit", "token": forged, "selected": challenge["highlightIds"]},
    )
    _assert_error(resp, 422, "Jeton invalide.")
    assert await _result_count(p2.session_player_id) == 0


async def test_withdrawn_player_cannot_submit(client, clock) -> None:
    ctx = await _dual_session(client)
    p = ctx.participants[0]
    token, challenge = await _play_to_last_round(client, p.headers, clock)
    await _set_player_status(p.session_player_id, SessionPlayerStatus.WITHDRAWN)
    resp = await _post(
        client,
        p.headers,
        {"action": "submit", "token": token, "selected": challenge["highlightIds"]},
    )
    _assert_error(resp, 401, "Session participation not found")
    assert await _result_count(p.session_player_id) == 0


@pytest.mark.parametrize("transition", ["cancel", "complete"])
async def test_closed_session_cannot_submit(client, clock, transition: str) -> None:
    ctx = await _dual_session(client)
    p = ctx.participants[0]
    token, challenge = await _play_to_last_round(client, p.headers, clock)
    closed = await client.post(
        f"/api/v1/sessions/{ctx.session_id}/{transition}", headers=ctx.coach_h
    )
    assert closed.status_code == 200, closed.text
    resp = await _post(
        client,
        p.headers,
        {"action": "submit", "token": token, "selected": challenge["highlightIds"]},
    )
    _assert_error(resp, 401, "Session is not available")
    assert await _result_count(p.session_player_id) == 0


async def test_completed_exercise_rejects_replayed_and_old_tokens(client, clock) -> None:
    ctx = await _dual_session(client)
    p = ctx.participants[0]
    old = await _start(client, p.headers)
    token, challenge = await _play_to_last_round(client, p.headers, clock)
    body = {"action": "submit", "token": token, "selected": challenge["highlightIds"]}
    first = await _post(client, p.headers, body)
    assert first.status_code == 200, first.text
    assert first.json()["finished"] is True

    _assert_error(await _post(client, p.headers, body), 409, "Déjà enregistré.")
    resp = await _post(
        client,
        p.headers,
        {"action": "submit", "token": old["token"], "selected": old["challenge"]["highlightIds"]},
    )
    _assert_error(resp, 409, "Déjà enregistré.")
    _assert_error(await _post(client, p.headers, {"action": "start"}), 409, "Déjà enregistré.")
    assert await _result_count(p.session_player_id) == 1


async def test_token_for_exercise_outside_session_rejected(client, clock) -> None:
    coach_h, team_id = await _staff_and_team(client)
    player = await _create_player(client, coach_h, team_id)
    ctx = await _open_session(
        client,
        coach_h,
        team_id,
        [player],
        exercises=[(SLUG, "easy"), ("reaction-time", "medium")],
    )
    p = ctx.participants[0]
    token, challenge = await _play_to_last_round(client, p.headers, clock)
    forged = _forge(token, sessionExerciseId=ctx.exercise_ids["reaction-time"])
    resp = await _post(
        client,
        p.headers,
        {"action": "submit", "token": forged, "selected": challenge["highlightIds"]},
    )
    _assert_error(resp, 422, "Ce test ne fait pas partie de la session.")
    assert await _result_count(p.session_player_id) == 0


CLIENT_SIDE_SLUGS = [
    "reaction-time",
    "peripheral-vision",
    "visual-memory",
    "visual-tracking",
    "football-visual-scanning",
    "sequential-visual-search",
]


@pytest.mark.parametrize("slug", CLIENT_SIDE_SLUGS)
@pytest.mark.parametrize("corruption", ["hash_mismatch", "partial_payload", "legacy", "valid"])
async def test_generic_start_guards_client_side_snapshots(
    client, clock, slug: str, corruption: str
) -> None:
    async def mutate(exercise_ids: dict[str, str]) -> None:
        if corruption == "valid":
            return
        if corruption == "legacy":
            await _set_configuration(exercise_ids[slug], {})
            return
        snapshot = resolve_configuration(slug, Difficulty.MEDIUM).to_snapshot_dict()
        if corruption == "hash_mismatch":
            snapshot["configuration_hash"] = "0" * 64
        else:
            snapshot = {"slug": slug}
        await _set_configuration(exercise_ids[slug], snapshot)

    coach_h, team_id = await _staff_and_team(client)
    player = await _create_player(client, coach_h, team_id)
    ctx = await _open_session(
        client, coach_h, team_id, [player], exercises=[(slug, "medium")], before_start=mutate
    )
    p = ctx.participants[0]
    expected_status = {"hash_mismatch": "invalid", "partial_payload": "invalid"}.get(
        corruption, "absent" if corruption == "legacy" else "valid"
    )
    progress = await client.get("/api/v1/player/session", headers=p.headers)
    assert progress.json()["exercises"][0]["configuration_status"] == expected_status

    resp = await client.post(
        f"/api/v1/player/session/exercises/{ctx.exercise_ids[slug]}/start", headers=p.headers
    )
    if expected_status == "invalid":
        _assert_error(resp, 422, "Configuration d'exercice invalide.")
        assert await _attempts(p.session_player_id) == []
    else:
        assert resp.status_code == 200, resp.text
        assert [s for _, s in await _attempts(p.session_player_id)] == ["in_progress"]


async def test_unique_result_violation_maps_to_conflict(
    client, clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    ctx = await _dual_session(client)
    p = ctx.participants[0]
    token, challenge = await _play_to_last_round(client, p.headers, clock)

    async def losing_persist(*_args: Any, **_kwargs: Any) -> None:
        raise IntegrityError("INSERT INTO test_results", {}, Exception("attempt_id unique"))

    monkeypatch.setattr(challenge_service, "_persist_result", losing_persist)
    resp = await _post(
        client,
        p.headers,
        {"action": "submit", "token": token, "selected": challenge["highlightIds"]},
    )
    _assert_error(resp, 409, "Déjà enregistré.")
    assert await _result_count(p.session_player_id) == 0
