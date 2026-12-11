"""Digit Memory authorization, replay and snapshot-integrity tests (Phase 3.7-D).

Runs the real authenticated HTTP API against a **disposable** PostgreSQL only.
Tests mutate rows directly (withdraw a player, corrupt a snapshot), so they skip
unless DATABASE_URL points to localhost or TEST_DB_DISPOSABLE=1 is set.
"""

from __future__ import annotations

import asyncio
import os
import uuid
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from app.core.config import clear_settings_cache, get_settings
from app.core.security import hash_password
from app.main import app
from app.modules.cognitive_engines import digit_memory
from app.modules.cognitive_engines.application import challenge_service
from app.modules.cognitive_engines.challenge_token import (
    challenge_secret,
    read_challenge,
    sign_challenge,
)
from app.modules.cognitive_tests.infrastructure.models import CognitiveTest, SessionExercise
from app.modules.exercise_configuration import Difficulty, resolve_configuration
from app.modules.identity.infrastructure.models import User, UserRole
from app.modules.identity.infrastructure.repositories import UserRepository
from app.modules.players.infrastructure.models import Position
from app.modules.results.infrastructure.models import TestAttempt as AttemptRow
from app.modules.results.infrastructure.models import TestResult as ResultRow
from app.modules.test_sessions.infrastructure.models import SessionPlayer
from app.shared.infrastructure.database.enums import SessionPlayerStatus
from app.shared.infrastructure.database.models import import_all_models
from app.shared.infrastructure.database.session import dispose_engine, get_session_factory

DIGIT_URL = "/api/v1/player/exercises/digit-memory"
PASSWORD = "AuthzPassw0rd!"


def _database_is_disposable(url: str) -> bool:
    if os.environ.get("TEST_DB_DISPOSABLE") == "1":
        return True
    host = urlparse(url.replace("+asyncpg", "").replace("+psycopg", "")).hostname
    return host in {"localhost", "127.0.0.1", "::1"}


@pytest.fixture(autouse=True)
async def _require_disposable_db():
    clear_settings_cache()
    settings = get_settings()
    if not settings.has_database_url or not settings.has_jwt_secret:
        pytest.skip("DATABASE_URL / JWT_SECRET required")
    if not _database_is_disposable(settings.database_url):
        pytest.skip("Disposable test database required (localhost or TEST_DB_DISPOSABLE=1)")
    import_all_models()
    yield
    await dispose_engine()
    clear_settings_cache()


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> dict[str, int]:
    """Deterministic server clock so visible_ms rate-limits need no real sleeps."""

    state = {"now": 1_700_000_000_000}
    monkeypatch.setattr(challenge_service, "_now_ms", lambda: state["now"])
    return state


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


# --------------------------------------------------------------------------- fixtures


@dataclass
class Participant:
    player_id: str
    personal_code: str
    headers: dict[str, str] | None = None
    session_player_id: str | None = None


@dataclass
class SessionCtx:
    coach_h: dict[str, str]
    team_id: str
    session_id: str
    session_code: str
    participants: list[Participant]
    exercise_ids: dict[str, str]


async def _ensure_staff(email: str, role_name: str) -> uuid.UUID:
    factory = get_session_factory()
    async with factory() as session:
        repo = UserRepository(session)
        role = await repo.get_role_by_name(role_name)
        assert role is not None
        user = User(
            full_name="Authz Staff",
            email=email,
            password_hash=hash_password(PASSWORD),
            is_active=True,
        )
        await repo.add(user)
        session.add(UserRole(user_id=user.id, role_id=role.id))
        await session.commit()
        return user.id


async def _login(client: AsyncClient, email: str) -> dict[str, str]:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


async def _test_ids() -> dict[str, uuid.UUID]:
    factory = get_session_factory()
    async with factory() as session:
        rows = (await session.scalars(select(CognitiveTest))).all()
        return {row.slug: row.id for row in rows}


async def _position_id() -> uuid.UUID:
    factory = get_session_factory()
    async with factory() as session:
        pos = await session.scalar(
            select(Position).where(Position.is_active.is_(True)).order_by(Position.display_order)
        )
        assert pos is not None
        return pos.id


async def _staff_and_team(client: AsyncClient) -> tuple[dict[str, str], str]:
    suffix = uuid.uuid4().hex[:8]
    admin_email = f"authz-admin-{suffix}@example.com"
    coach_email = f"authz-coach-{suffix}@example.com"
    await _ensure_staff(admin_email, "admin")
    coach_id = await _ensure_staff(coach_email, "coach")
    admin_h = await _login(client, admin_email)
    coach_h = await _login(client, coach_email)
    team = await client.post("/api/v1/teams", headers=admin_h, json={"name": f"Authz {suffix}"})
    assert team.status_code == 201, team.text
    team_id = team.json()["id"]
    staff = await client.post(
        f"/api/v1/teams/{team_id}/staff",
        headers=admin_h,
        json={"user_id": str(coach_id), "team_role": "head_coach"},
    )
    assert staff.status_code == 201, staff.text
    return coach_h, team_id


async def _create_player(client: AsyncClient, coach_h: dict[str, str], team_id: str) -> Participant:
    resp = await client.post(
        "/api/v1/players",
        headers=coach_h,
        json={
            "first_name": "Authz",
            "last_name": f"P{uuid.uuid4().hex[:6]}",
            "primary_position_id": str(await _position_id()),
            "team_id": team_id,
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    return Participant(player_id=body["id"], personal_code=body["access_code"])


async def _open_session(
    client: AsyncClient,
    coach_h: dict[str, str],
    team_id: str,
    participants: list[Participant],
    *,
    exercises: list[tuple[str, str]],
    before_start: Any = None,
) -> SessionCtx:
    ids = await _test_ids()
    created = await client.post(
        "/api/v1/sessions",
        headers=coach_h,
        json={
            "player_ids": [p.player_id for p in participants],
            "exercises": [
                {"cognitive_test_id": str(ids[slug]), "difficulty": difficulty, "parameters": {}}
                for slug, difficulty in exercises
            ],
            "team_id": team_id,
        },
    )
    assert created.status_code == 201, created.text
    session_id = created.json()["id"]
    exercise_ids = {
        next(slug for slug, test_id in ids.items() if str(test_id) == ex["cognitive_test_id"]): ex[
            "id"
        ]
        for ex in created.json()["exercises"]
    }
    if before_start is not None:
        await before_start(exercise_ids)
    started = await client.post(f"/api/v1/sessions/{session_id}/start", headers=coach_h)
    assert started.status_code == 200, started.text
    session_code = started.json()["session_code"]
    joined: list[Participant] = []
    for p in participants:
        join = await client.post(
            "/api/v1/player/session/join",
            json={"personal_code": p.personal_code, "session_code": session_code},
        )
        assert join.status_code == 200, join.text
        joined.append(
            Participant(
                player_id=p.player_id,
                personal_code=p.personal_code,
                headers={"Authorization": f"Bearer {join.json()['access_token']}"},
                session_player_id=join.json()["session_player_id"],
            )
        )
    return SessionCtx(coach_h, team_id, session_id, session_code, joined, exercise_ids)


async def _digit_session(
    client: AsyncClient,
    *,
    players: int = 1,
    difficulty: str = "medium",
    before_start: Any = None,
) -> SessionCtx:
    coach_h, team_id = await _staff_and_team(client)
    participants = [await _create_player(client, coach_h, team_id) for _ in range(players)]
    return await _open_session(
        client,
        coach_h,
        team_id,
        participants,
        exercises=[("digit-memory", difficulty)],
        before_start=before_start,
    )


# --------------------------------------------------------------------------- helpers


async def _post(client: AsyncClient, headers: dict[str, str], body: dict[str, Any]):
    return await client.post(DIGIT_URL, headers=headers, json=body)


async def _start(client: AsyncClient, headers: dict[str, str]) -> str:
    resp = await _post(client, headers, {"action": "start"})
    assert resp.status_code == 200, resp.text
    return resp.json()["token"]


async def _reveal_level(
    client: AsyncClient, headers: dict[str, str], token: str, clock: dict[str, int]
) -> str:
    """Reveal every digit of the current level; returns the answer-phase token."""

    visible_ms = int(read_challenge(token, challenge_secret())["visibleMs"])
    while True:
        resp = await _post(client, headers, {"action": "digit", "token": token})
        assert resp.status_code == 200, resp.text
        token = resp.json()["token"]
        if resp.json()["answer"]:
            return token
        clock["now"] += visible_ms


def _expected_digits(token: str) -> list[int]:
    payload = read_challenge(token, challenge_secret())
    assert payload is not None
    return digit_memory.digit_sequence(
        str(payload["seed"]), int(payload["level"]), challenge_secret(), payload["levels"]
    )


def _wrong(digits: list[int]) -> list[int]:
    return [(d + 1) % 10 for d in digits]


def _forge(token: str, **changes: Any) -> str:
    payload = read_challenge(token, challenge_secret())
    assert payload is not None
    return sign_challenge({**payload, **changes}, challenge_secret())


async def _result_count(session_player_id: str) -> int:
    factory = get_session_factory()
    async with factory() as session:
        return int(
            await session.scalar(
                select(func.count(ResultRow.id))
                .join(AttemptRow, AttemptRow.id == ResultRow.attempt_id)
                .where(AttemptRow.session_player_id == uuid.UUID(session_player_id))
            )
            or 0
        )


async def _attempts(session_player_id: str) -> list[tuple[str, str]]:
    factory = get_session_factory()
    async with factory() as session:
        rows = (
            await session.scalars(
                select(AttemptRow).where(
                    AttemptRow.session_player_id == uuid.UUID(session_player_id)
                )
            )
        ).all()
        return [
            (str(r.session_exercise_id), str(getattr(r.status, "value", r.status))) for r in rows
        ]


async def _set_configuration(session_exercise_id: str, configuration: dict[str, Any]) -> None:
    factory = get_session_factory()
    async with factory() as session:
        await session.execute(
            update(SessionExercise)
            .where(SessionExercise.id == uuid.UUID(session_exercise_id))
            .values(configuration=configuration)
        )
        await session.commit()


async def _set_player_status(session_player_id: str, status: SessionPlayerStatus) -> None:
    factory = get_session_factory()
    async with factory() as session:
        await session.execute(
            update(SessionPlayer)
            .where(SessionPlayer.id == uuid.UUID(session_player_id))
            .values(status=status)
        )
        await session.commit()


def _snapshot(difficulty: Difficulty) -> dict[str, Any]:
    snapshot = resolve_configuration("digit-memory", difficulty).to_snapshot_dict()
    snapshot["resolved_at"] = "2026-12-11T00:00:00+00:00"
    return snapshot


def _assert_error(resp, status: int, detail: str | None = None) -> None:
    assert resp.status_code == status, resp.text
    body = resp.json()
    assert "code" in body
    if detail is not None:
        assert body["detail"] == detail


# --------------------------------------------------------------------------- 1. cross-player


async def test_token_of_player_a_rejected_for_player_b(client, clock) -> None:
    ctx = await _digit_session(client, players=2)
    a, b = ctx.participants
    start_token = await _start(client, a.headers)
    answer_token = await _reveal_level(client, a.headers, start_token, clock)

    resp = await _post(client, b.headers, {"action": "digit", "token": start_token})
    _assert_error(resp, 422, "Jeton invalide.")
    resp = await _post(
        client,
        b.headers,
        {"action": "answer", "token": answer_token, "answer": _expected_digits(answer_token)},
    )
    _assert_error(resp, 422, "Jeton invalide.")

    assert await _result_count(a.session_player_id) == 0
    assert await _result_count(b.session_player_id) == 0
    assert await _attempts(b.session_player_id) == []
    assert [s for _, s in await _attempts(a.session_player_id)] == ["in_progress"]


# --------------------------------------------------------------------------- 2. cross-session


async def test_token_of_session_a_rejected_for_session_b(client, clock) -> None:
    coach_h, team_id = await _staff_and_team(client)
    player = await _create_player(client, coach_h, team_id)
    s1 = await _open_session(
        client, coach_h, team_id, [player], exercises=[("digit-memory", "medium")]
    )
    s2 = await _open_session(
        client, coach_h, team_id, [player], exercises=[("digit-memory", "medium")]
    )
    p1, p2 = s1.participants[0], s2.participants[0]

    start_token = await _start(client, p1.headers)
    answer_token = await _reveal_level(client, p1.headers, start_token, clock)

    # Genuine session-A token presented with the session-B principal.
    resp = await _post(client, p2.headers, {"action": "digit", "token": start_token})
    _assert_error(resp, 422, "Jeton invalide.")
    resp = await _post(
        client,
        p2.headers,
        {"action": "answer", "token": answer_token, "answer": _expected_digits(answer_token)},
    )
    _assert_error(resp, 422, "Jeton invalide.")

    # Signed token isolating the sessionId check (participant id matches session B).
    forged_start = _forge(start_token, sessionPlayerId=p2.session_player_id)
    forged_answer = _forge(answer_token, sessionPlayerId=p2.session_player_id)
    resp = await _post(client, p2.headers, {"action": "digit", "token": forged_start})
    _assert_error(resp, 422, "Jeton invalide.")
    resp = await _post(
        client,
        p2.headers,
        {"action": "answer", "token": forged_answer, "answer": _expected_digits(answer_token)},
    )
    _assert_error(resp, 422, "Jeton invalide.")

    # Signed token naming session B but pointing at session A's exercise.
    foreign_exercise = _forge(
        answer_token, sessionPlayerId=p2.session_player_id, sessionId=s2.session_id
    )
    resp = await _post(
        client,
        p2.headers,
        {
            "action": "digit",
            "token": _forge(
                start_token, sessionPlayerId=p2.session_player_id, sessionId=s2.session_id
            ),
        },
    )
    _assert_error(resp, 422, "Ce test ne fait pas partie de la session.")
    resp = await _post(
        client,
        p2.headers,
        {"action": "answer", "token": foreign_exercise, "answer": _expected_digits(answer_token)},
    )
    _assert_error(resp, 422, "Ce test ne fait pas partie de la session.")

    assert await _result_count(p1.session_player_id) == 0
    assert await _result_count(p2.session_player_id) == 0


# --------------------------------------------------------------------------- 3. withdrawn player


async def test_withdrawn_player_cannot_reveal_or_answer(client, clock) -> None:
    ctx = await _digit_session(client)
    p = ctx.participants[0]
    start_token = await _start(client, p.headers)
    answer_token = await _reveal_level(client, p.headers, start_token, clock)

    await _set_player_status(p.session_player_id, SessionPlayerStatus.WITHDRAWN)

    resp = await _post(client, p.headers, {"action": "digit", "token": start_token})
    _assert_error(resp, 401, "Session participation not found")
    resp = await _post(
        client,
        p.headers,
        {"action": "answer", "token": answer_token, "answer": _expected_digits(answer_token)},
    )
    _assert_error(resp, 401, "Session participation not found")
    assert await _result_count(p.session_player_id) == 0


# --------------------------------------------------------------------------- 4. closed session


@pytest.mark.parametrize("transition", ["cancel", "complete"])
async def test_closed_session_cannot_continue_challenge(client, clock, transition: str) -> None:
    ctx = await _digit_session(client)
    p = ctx.participants[0]
    start_token = await _start(client, p.headers)
    answer_token = await _reveal_level(client, p.headers, start_token, clock)

    closed = await client.post(
        f"/api/v1/sessions/{ctx.session_id}/{transition}", headers=ctx.coach_h
    )
    assert closed.status_code == 200, closed.text

    resp = await _post(client, p.headers, {"action": "digit", "token": start_token})
    _assert_error(resp, 401, "Session is not available")
    resp = await _post(
        client,
        p.headers,
        {
            "action": "answer",
            "token": answer_token,
            "answer": _wrong(_expected_digits(answer_token)),
        },
    )
    _assert_error(resp, 401, "Session is not available")
    resp = await _post(client, p.headers, {"action": "start"})
    _assert_error(resp, 401, "Session is not available")
    assert await _result_count(p.session_player_id) == 0


# ------------------------------------------------- 5 + 6. completed exercise / sequential double answer


async def test_completed_exercise_rejects_reveal_and_second_answer(client, clock) -> None:
    ctx = await _digit_session(client)
    p = ctx.participants[0]
    start_token = await _start(client, p.headers)
    answer_token = await _reveal_level(client, p.headers, start_token, clock)
    wrong = _wrong(_expected_digits(answer_token))

    first = await _post(
        client, p.headers, {"action": "answer", "token": answer_token, "answer": wrong}
    )
    assert first.status_code == 200, first.text
    assert first.json()["finished"] is True
    assert await _result_count(p.session_player_id) == 1

    resp = await _post(client, p.headers, {"action": "digit", "token": start_token})
    _assert_error(resp, 409, "Déjà enregistré.")
    resp = await _post(
        client, p.headers, {"action": "answer", "token": answer_token, "answer": wrong}
    )
    _assert_error(resp, 409, "Déjà enregistré.")
    resp = await _post(client, p.headers, {"action": "start"})
    _assert_error(resp, 409, "Déjà enregistré.")

    assert await _result_count(p.session_player_id) == 1


# --------------------------------------------------------------------------- 6. concurrent answers


async def test_concurrent_finishing_answers_persist_a_single_result(
    client, clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    ctx = await _digit_session(client)
    p = ctx.participants[0]
    answer_token = await _reveal_level(client, p.headers, await _start(client, p.headers), clock)
    body = {
        "action": "answer",
        "token": answer_token,
        "answer": _wrong(_expected_digits(answer_token)),
    }

    # Hold every request after authorization so all of them race on persistence.
    barrier = asyncio.Barrier(3)
    real_persist = challenge_service._persist_result

    async def racing_persist(*args: Any, **kwargs: Any) -> None:
        await asyncio.wait_for(barrier.wait(), timeout=10)
        await real_persist(*args, **kwargs)

    monkeypatch.setattr(challenge_service, "_persist_result", racing_persist)

    responses = await asyncio.gather(*(_post(client, p.headers, body) for _ in range(3)))
    statuses = sorted(r.status_code for r in responses)
    assert statuses == [200, 409, 409], [r.text for r in responses]
    for r in responses:
        if r.status_code == 409:
            assert r.json()["detail"] == "Déjà enregistré."
    assert await _result_count(p.session_player_id) == 1


async def test_unique_result_violation_maps_to_conflict(
    client, clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    ctx = await _digit_session(client)
    p = ctx.participants[0]
    answer_token = await _reveal_level(client, p.headers, await _start(client, p.headers), clock)

    async def losing_persist(*_args: Any, **_kwargs: Any) -> None:
        raise IntegrityError("INSERT INTO test_results", {}, Exception("attempt_id unique"))

    monkeypatch.setattr(challenge_service, "_persist_result", losing_persist)
    resp = await _post(
        client,
        p.headers,
        {
            "action": "answer",
            "token": answer_token,
            "answer": _wrong(_expected_digits(answer_token)),
        },
    )
    _assert_error(resp, 409, "Déjà enregistré.")
    assert await _result_count(p.session_player_id) == 0


# --------------------------------------------------------------------------- 7. old challenge token


async def test_old_challenge_token_cannot_bypass_exercise_state(client, clock) -> None:
    ctx = await _digit_session(client)
    p = ctx.participants[0]
    old_start = await _start(client, p.headers)
    new_start = await _start(client, p.headers)

    # Stateless design: both tokens are valid while the exercise is open (documented).
    assert (
        read_challenge(old_start, challenge_secret())["seed"]
        != read_challenge(new_start, challenge_secret())["seed"]
    )
    old_answer = await _reveal_level(client, p.headers, old_start, clock)
    assert [s for _, s in await _attempts(p.session_player_id)] == ["in_progress"]

    new_answer = await _reveal_level(client, p.headers, new_start, clock)
    finish = await _post(
        client,
        p.headers,
        {"action": "answer", "token": new_answer, "answer": _wrong(_expected_digits(new_answer))},
    )
    assert finish.status_code == 200, finish.text

    resp = await _post(client, p.headers, {"action": "digit", "token": old_start})
    _assert_error(resp, 409, "Déjà enregistré.")
    resp = await _post(
        client,
        p.headers,
        {"action": "answer", "token": old_answer, "answer": _expected_digits(old_answer)},
    )
    _assert_error(resp, 409, "Déjà enregistré.")
    assert await _result_count(p.session_player_id) == 1


# --------------------------------------------------------------------------- 8. not in session


async def test_start_refused_when_digit_memory_not_in_session(client, clock) -> None:
    coach_h, team_id = await _staff_and_team(client)
    player = await _create_player(client, coach_h, team_id)
    ctx = await _open_session(
        client, coach_h, team_id, [player], exercises=[("reaction-time", "medium")]
    )
    p = ctx.participants[0]

    resp = await _post(client, p.headers, {"action": "start"})
    _assert_error(resp, 422, "Ce test ne fait pas partie de la session.")

    forged = sign_challenge(
        {
            "kind": "digit-memory",
            "sessionPlayerId": p.session_player_id,
            "sessionId": ctx.session_id,
            "sessionExerciseId": ctx.exercise_ids["reaction-time"],
            "configurationHash": "x",
            "levels": [3],
            "visibleMs": 800,
            "seed": "s",
            "level": 1,
            "phase": "answer",
            "shown": 3,
            "lastDigitAt": 0,
            "startedAt": 0,
        },
        challenge_secret(),
    )
    resp = await _post(client, p.headers, {"action": "digit", "token": forged})
    _assert_error(resp, 422, "Ce test ne fait pas partie de la session.")
    resp = await _post(
        client, p.headers, {"action": "answer", "token": forged, "answer": [1, 2, 3]}
    )
    _assert_error(resp, 422, "Ce test ne fait pas partie de la session.")
    assert await _attempts(p.session_player_id) == []


# --------------------------------------------------------------------------- tampering


async def test_tampered_token_rejected_for_digit_and_answer(client, clock) -> None:
    ctx = await _digit_session(client)
    p = ctx.participants[0]
    start_token = await _start(client, p.headers)
    answer_token = await _reveal_level(client, p.headers, start_token, clock)

    def tamper(token: str) -> str:
        body, mac = token.split(".")
        flipped = body[:-2] + ("A" if body[-2] != "A" else "B") + body[-1]
        return f"{flipped}.{mac}"

    resp = await _post(client, p.headers, {"action": "digit", "token": tamper(start_token)})
    _assert_error(resp, 422, "Jeton invalide.")
    resp = await _post(
        client,
        p.headers,
        {
            "action": "answer",
            "token": tamper(answer_token),
            "answer": _expected_digits(answer_token),
        },
    )
    _assert_error(resp, 422, "Jeton invalide.")
    assert await _result_count(p.session_player_id) == 0


# --------------------------------------------------------------------------- invalid snapshot at start


@pytest.mark.parametrize(
    "corruption",
    ["params_without_rehash", "partial_payload", "wrong_slug"],
)
async def test_invalid_snapshot_blocks_start_without_creating_attempt(
    client, clock, corruption: str
) -> None:
    async def corrupt(exercise_ids: dict[str, str]) -> None:
        snapshot = _snapshot(Difficulty.MEDIUM)
        if corruption == "params_without_rehash":
            snapshot["parameters"]["visible_ms"] = 1500
        elif corruption == "partial_payload":
            snapshot = {"slug": "digit-memory"}
        else:
            snapshot["slug"] = "visual-tracking"
        await _set_configuration(exercise_ids["digit-memory"], snapshot)

    ctx = await _digit_session(client, before_start=corrupt)
    p = ctx.participants[0]
    exercise_id = ctx.exercise_ids["digit-memory"]

    progress = await client.get("/api/v1/player/session", headers=p.headers)
    assert progress.status_code == 200, progress.text
    item = progress.json()["exercises"][0]
    assert item["configuration_status"] == "invalid"
    assert "system_parameters" not in (item["configuration"] or {})

    resp = await _post(client, p.headers, {"action": "start"})
    assert resp.status_code == 422, resp.text
    assert await _attempts(p.session_player_id) == []

    generic = await client.post(
        f"/api/v1/player/session/exercises/{exercise_id}/start", headers=p.headers
    )
    assert generic.status_code == 422, generic.text
    assert await _attempts(p.session_player_id) == []
    assert await _result_count(p.session_player_id) == 0


# --------------------------------------------------------------------------- hash consistency


@pytest.mark.parametrize("difficulty", ["easy", "medium", "hard"])
async def test_matching_snapshot_hash_allows_progress(client, clock, difficulty: str) -> None:
    ctx = await _digit_session(client, difficulty=difficulty)
    p = ctx.participants[0]
    expected = resolve_configuration("digit-memory", difficulty)

    progress = await client.get("/api/v1/player/session", headers=p.headers)
    assert progress.json()["exercises"][0]["configuration_status"] == "valid"

    start_token = await _start(client, p.headers)
    payload = read_challenge(start_token, challenge_secret())
    assert payload["configurationHash"] == expected.configuration_hash
    assert payload["levels"] == list(expected.parameters["levels"])
    assert payload["visibleMs"] == expected.parameters["visible_ms"]

    first = await _post(client, p.headers, {"action": "digit", "token": start_token})
    assert first.status_code == 200, first.text
    clock["now"] += payload["visibleMs"] - 1
    early = await _post(client, p.headers, {"action": "digit", "token": first.json()["token"]})
    _assert_error(early, 422, "Trop tôt.")
    clock["now"] += 1

    answer_token = await _reveal_level(client, p.headers, start_token, clock)
    resp = await _post(
        client,
        p.headers,
        {"action": "answer", "token": answer_token, "answer": _expected_digits(answer_token)},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["finished"] is False
    assert resp.json()["level"] == 2


@pytest.mark.parametrize("change", ["replaced_by_valid_hard", "params_edited_in_place"])
async def test_snapshot_modified_after_token_issuance_is_rejected(
    client, clock, change: str
) -> None:
    ctx = await _digit_session(client, difficulty="easy")
    p = ctx.participants[0]
    start_token = await _start(client, p.headers)
    answer_token = await _reveal_level(client, p.headers, start_token, clock)

    if change == "replaced_by_valid_hard":
        modified = _snapshot(Difficulty.HARD)
        expected_detail = "Configuration modifiée depuis le début du défi."
    else:
        modified = _snapshot(Difficulty.EASY)
        modified["parameters"]["visible_ms"] = 300
        expected_detail = "configuration_hash incohérent avec la configuration."
    await _set_configuration(ctx.exercise_ids["digit-memory"], modified)

    resp = await _post(client, p.headers, {"action": "digit", "token": start_token})
    _assert_error(resp, 422, expected_detail)
    resp = await _post(
        client,
        p.headers,
        {"action": "answer", "token": answer_token, "answer": _expected_digits(answer_token)},
    )
    _assert_error(resp, 422, expected_detail)
    assert await _result_count(p.session_player_id) == 0


async def test_legacy_empty_configuration_keeps_medium_challenge(client, clock) -> None:
    async def make_legacy(exercise_ids: dict[str, str]) -> None:
        await _set_configuration(exercise_ids["digit-memory"], {})

    ctx = await _digit_session(client, before_start=make_legacy)
    p = ctx.participants[0]
    medium = resolve_configuration("digit-memory", Difficulty.MEDIUM)

    progress = await client.get("/api/v1/player/session", headers=p.headers)
    item = progress.json()["exercises"][0]
    assert item["configuration"] is None
    assert item["configuration_status"] == "absent"

    start_token = await _start(client, p.headers)
    payload = read_challenge(start_token, challenge_secret())
    assert payload["configurationHash"] == medium.configuration_hash
    assert payload["levels"] == [3, 4, 5, 6, 7, 8, 9, 10]
    assert payload["visibleMs"] == 800

    answer_token = await _reveal_level(client, p.headers, start_token, clock)
    resp = await _post(
        client,
        p.headers,
        {"action": "answer", "token": answer_token, "answer": _expected_digits(answer_token)},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["level"] == 2
