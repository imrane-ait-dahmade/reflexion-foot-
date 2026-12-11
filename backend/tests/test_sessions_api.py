"""Training sessions API integration tests against V2 TEST database."""

from __future__ import annotations

import uuid
from datetime import datetime

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.core.config import clear_settings_cache, get_settings
from app.core.security import hash_password
from app.main import app
from app.modules.cognitive_tests.infrastructure.models import CognitiveTest, SessionExercise
from app.modules.exercise_configuration import resolve_configuration
from app.modules.identity.infrastructure.models import User, UserRole
from app.modules.identity.infrastructure.repositories import UserRepository
from app.modules.players.infrastructure.models import Position
from app.modules.results.infrastructure.models import TestAttempt as AttemptRow
from app.shared.infrastructure.database.models import import_all_models
from app.shared.infrastructure.database.session import (
    dispose_engine,
    get_session_factory,
)


@pytest.fixture(autouse=True)
async def _require_db_and_jwt():
    clear_settings_cache()
    settings = get_settings()
    if not settings.has_database_url or not settings.has_jwt_secret:
        pytest.skip("DATABASE_URL / JWT_SECRET required for sessions API tests")
    import_all_models()
    yield
    await dispose_engine()
    clear_settings_cache()


async def _ensure_staff_user(
    *,
    email: str,
    password: str,
    role_name: str = "admin",
    full_name: str = "Sessions Test User",
) -> uuid.UUID:
    factory = get_session_factory()
    session = factory()
    try:
        repo = UserRepository(session)
        existing = await repo.get_by_email(email)
        if existing is not None:
            existing.password_hash = hash_password(password)
            existing.is_active = True
            existing.full_name = full_name
            role = await repo.get_role_by_name(role_name)
            assert role is not None
            if not any(ur.role_id == role.id for ur in existing.user_roles):
                session.add(UserRole(user_id=existing.id, role_id=role.id))
            await session.commit()
            return existing.id

        role = await repo.get_role_by_name(role_name)
        assert role is not None
        user = User(
            full_name=full_name,
            email=email,
            password_hash=hash_password(password),
            is_active=True,
        )
        await repo.add(user)
        session.add(UserRole(user_id=user.id, role_id=role.id))
        await session.commit()
        return user.id
    finally:
        await session.close()


async def _login(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


async def _first_position_id() -> uuid.UUID:
    factory = get_session_factory()
    session = factory()
    try:
        pos = await session.scalar(
            select(Position).where(Position.is_active.is_(True)).order_by(Position.display_order)
        )
        assert pos is not None
        return pos.id
    finally:
        await session.close()


async def _exercise_ids(n: int = 2) -> list[uuid.UUID]:
    factory = get_session_factory()
    session = factory()
    try:
        rows = list(
            (
                await session.scalars(
                    select(CognitiveTest)
                    .where(CognitiveTest.is_active.is_(True))
                    .order_by(CognitiveTest.name)
                    .limit(n)
                )
            ).all()
        )
        assert len(rows) >= n
        return [r.id for r in rows]
    finally:
        await session.close()


async def _exercise_id_by_slug(slug: str) -> uuid.UUID:
    factory = get_session_factory()
    session = factory()
    try:
        row = await session.scalar(
            select(CognitiveTest).where(
                CognitiveTest.slug == slug,
                CognitiveTest.is_active.is_(True),
            )
        )
        assert row is not None, f"{slug} seed missing"
        return row.id
    finally:
        await session.close()


async def _session_exercise_rows(session_id: str) -> list[SessionExercise]:
    factory = get_session_factory()
    session = factory()
    try:
        rows = list(
            (
                await session.scalars(
                    select(SessionExercise)
                    .where(SessionExercise.session_id == session_id)
                    .order_by(SessionExercise.display_order)
                )
            ).all()
        )
        return rows
    finally:
        await session.close()


@pytest.mark.asyncio
async def test_session_lifecycle_team_and_manual_and_player_progress() -> None:
    admin_email = f"sess-admin-{uuid.uuid4().hex[:8]}@example.com"
    coach_email = f"sess-coach-{uuid.uuid4().hex[:8]}@example.com"
    other_email = f"sess-other-{uuid.uuid4().hex[:8]}@example.com"
    password = "SessPassw0rd!"
    await _ensure_staff_user(email=admin_email, password=password, role_name="admin")
    coach_id = await _ensure_staff_user(email=coach_email, password=password, role_name="coach")
    await _ensure_staff_user(email=other_email, password=password, role_name="coach")
    primary_id = await _first_position_id()
    exercise_ids = await _exercise_ids(2)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        admin_h = {"Authorization": f"Bearer {await _login(client, admin_email, password)}"}
        coach_h = {"Authorization": f"Bearer {await _login(client, coach_email, password)}"}
        other_h = {"Authorization": f"Bearer {await _login(client, other_email, password)}"}

        team = await client.post(
            "/api/v1/teams",
            headers=admin_h,
            json={"name": f"Sess Team {uuid.uuid4().hex[:6]}"},
        )
        assert team.status_code == 201
        team_id = team.json()["id"]
        assert (
            await client.post(
                f"/api/v1/teams/{team_id}/staff",
                headers=admin_h,
                json={"user_id": str(coach_id), "team_role": "head_coach"},
            )
        ).status_code == 201

        # Catalog
        catalog = await client.get("/api/v1/cognitive-tests", headers=coach_h)
        assert catalog.status_code == 200
        assert len(catalog.json()) >= 2

        # Create player with access code
        player = await client.post(
            "/api/v1/players",
            headers=coach_h,
            json={
                "first_name": "Sess",
                "last_name": f"Player{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
                "team_id": team_id,
            },
        )
        assert player.status_code == 201, player.text
        player_id = player.json()["id"]
        personal_code = player.json()["access_code"]

        # Unauthorized player for other coach
        foreign = await client.post(
            "/api/v1/players",
            headers=admin_h,
            json={
                "first_name": "Foreign",
                "last_name": f"P{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )
        foreign_id = foreign.json()["id"]

        denied = await client.post(
            "/api/v1/sessions",
            headers=coach_h,
            json={
                "team_id": team_id,
                "player_ids": [foreign_id],
                "exercise_ids": [str(x) for x in exercise_ids],
            },
        )
        assert denied.status_code == 404

        created = await client.post(
            "/api/v1/sessions",
            headers=coach_h,
            json={
                "team_id": team_id,
                "player_ids": [player_id],
                "exercise_ids": [str(x) for x in exercise_ids],
            },
        )
        assert created.status_code == 201, created.text
        body = created.json()
        session_id = body["id"]
        assert body["title"].startswith("Session #")
        assert body["session_code"]
        assert body["status"] == "draft"
        assert len(body["exercises"]) == 2
        assert body["exercises"][0]["display_order"] == 0
        assert body["exercises"][0]["configuration"]["difficulty"] == "medium"
        assert "system_parameters" not in body["exercises"][0]["configuration"]
        session_code = body["session_code"]

        # Manual session without team
        player2 = await client.post(
            "/api/v1/players",
            headers=coach_h,
            json={
                "first_name": "Manual",
                "last_name": f"P{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
                "team_id": team_id,
            },
        )
        manual = await client.post(
            "/api/v1/sessions",
            headers=coach_h,
            json={
                "player_ids": [player2.json()["id"]],
                "exercise_ids": [str(exercise_ids[0])],
            },
        )
        assert manual.status_code == 201
        assert manual.json()["team_id"] is None
        assert manual.json()["title"] != body["title"]

        # Duplicate participant
        dup = await client.post(
            f"/api/v1/sessions/{session_id}/players",
            headers=coach_h,
            json={"player_ids": [player_id]},
        )
        assert dup.status_code == 409

        # Reorder exercises in draft
        reversed_ids = [str(exercise_ids[1]), str(exercise_ids[0])]
        replaced = await client.put(
            f"/api/v1/sessions/{session_id}/exercises",
            headers=coach_h,
            json={"exercise_ids": reversed_ids},
        )
        assert replaced.status_code == 200, replaced.text
        ordered = sorted(
            replaced.json()["exercises"],
            key=lambda e: e["display_order"],
        )
        assert [e["cognitive_test_id"] for e in ordered] == reversed_ids
        assert all(e["configuration"]["difficulty"] == "medium" for e in ordered)

        # Start
        started = await client.post(
            f"/api/v1/sessions/{session_id}/start",
            headers=coach_h,
        )
        assert started.status_code == 200
        assert started.json()["status"] == "in_progress"

        by_code = await client.get(
            f"/api/v1/sessions/code/{session_code}",
            headers=coach_h,
        )
        assert by_code.status_code == 200, by_code.text
        assert by_code.json()["id"] == session_id
        assert by_code.json()["session_code"] == session_code

        dash = await client.get(
            f"/api/v1/sessions/code/{session_code}/dashboard",
            headers=coach_h,
        )
        assert dash.status_code == 200, dash.text
        dash_body = dash.json()
        assert dash_body["session"]["id"] == session_id
        assert len(dash_body["exercises"]) == 2
        assert dash_body["exercises"][0]["configuration"]["difficulty"] == "medium"
        assert len(dash_body["players"]) == 1
        assert dash_body["players"][0]["player_id"] == player_id
        assert dash_body["results"] == []
        assert (
            await client.get(
                f"/api/v1/sessions/code/{session_code}/dashboard",
                headers=other_h,
            )
        ).status_code == 404

        # Frozen mutations
        assert (
            await client.post(
                f"/api/v1/sessions/{session_id}/players",
                headers=coach_h,
                json={"player_ids": [player2.json()["id"]]},
            )
        ).status_code == 422
        assert (
            await client.put(
                f"/api/v1/sessions/{session_id}/exercises",
                headers=coach_h,
                json={"exercise_ids": [str(exercise_ids[0])]},
            )
        ).status_code == 422

        # Other coach IDOR
        assert (
            await client.get(f"/api/v1/sessions/{session_id}", headers=other_h)
        ).status_code == 404

        # Player join — not registered denied uses wrong personal
        bad_join = await client.post(
            "/api/v1/player/session/join",
            json={"personal_code": "definitely-wrong-code", "session_code": session_code},
        )
        assert bad_join.status_code == 401

        join = await client.post(
            "/api/v1/player/session/join",
            json={"personal_code": personal_code, "session_code": session_code},
        )
        assert join.status_code == 200, join.text
        player_token = join.json()["access_token"]
        player_h = {"Authorization": f"Bearer {player_token}"}

        progress = await client.get("/api/v1/player/session", headers=player_h)
        assert progress.status_code == 200
        assert progress.json()["remaining_count"] == 2
        assert progress.json()["exercises"][0]["configuration"]["difficulty"] == "medium"
        first_ex = progress.json()["exercises"][0]["session_exercise_id"]
        second_ex = progress.json()["exercises"][1]["session_exercise_id"]

        # Skip ahead denied
        skip = await client.post(
            f"/api/v1/player/session/exercises/{second_ex}/start",
            headers=player_h,
        )
        assert skip.status_code == 422

        started_ex = await client.post(
            f"/api/v1/player/session/exercises/{first_ex}/start",
            headers=player_h,
        )
        assert started_ex.status_code == 200

        done1 = await client.post(
            f"/api/v1/player/session/exercises/{first_ex}/complete",
            headers=player_h,
            json={
                "score": 80,
                "accuracy": "75.0",
                "response_time_ms": 1200,
                "result_data": {"ok": True},
            },
        )
        assert done1.status_code == 200
        assert done1.json()["completed_count"] == 1

        done2 = await client.post(
            f"/api/v1/player/session/exercises/{second_ex}/complete",
            headers=player_h,
            json={
                "score": 90,
                "accuracy": "88.5",
                "response_time_ms": 900,
                "result_data": {},
            },
        )
        assert done2.status_code == 200, done2.text
        assert done2.json()["completed_count"] == 2
        assert done2.json()["remaining_count"] == 0
        assert done2.json()["participation_status"] == "completed"

        completed = await client.post(
            f"/api/v1/sessions/{session_id}/complete",
            headers=coach_h,
        )
        assert completed.status_code == 200
        assert completed.json()["status"] == "completed"
        # Staff responses keep the join code for dashboard navigation even after close.
        assert completed.json()["session_code"] == session_code

        # Attempts preserved
        factory = get_session_factory()
        db = factory()
        try:
            count = len(list((await db.scalars(select(AttemptRow))).all()))
            assert count >= 2
        finally:
            await db.close()


@pytest.mark.asyncio
async def test_cancel_and_draft_remove_participant() -> None:
    email = f"sess-cancel-{uuid.uuid4().hex[:8]}@example.com"
    password = "CancelPass1!"
    await _ensure_staff_user(email=email, password=password, role_name="admin")
    primary_id = await _first_position_id()
    exercise_ids = await _exercise_ids(1)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = {"Authorization": f"Bearer {await _login(client, email, password)}"}
        p1 = await client.post(
            "/api/v1/players",
            headers=headers,
            json={
                "first_name": "A",
                "last_name": f"X{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )
        p2 = await client.post(
            "/api/v1/players",
            headers=headers,
            json={
                "first_name": "B",
                "last_name": f"Y{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )
        created = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={
                "player_ids": [p1.json()["id"], p2.json()["id"]],
                "exercise_ids": [str(exercise_ids[0])],
            },
        )
        assert created.status_code == 201
        sid = created.json()["id"]

        removed = await client.delete(
            f"/api/v1/sessions/{sid}/players/{p2.json()['id']}",
            headers=headers,
        )
        assert removed.status_code == 200, removed.text
        remaining = [
            p
            for p in removed.json()["players"]
            if p["player_id"] == p2.json()["id"] and p["status"] != "withdrawn"
        ]
        assert remaining == []

        cancelled = await client.post(f"/api/v1/sessions/{sid}/cancel", headers=headers)
        assert cancelled.status_code == 200
        assert cancelled.json()["status"] == "cancelled"

        # Invalid transition
        assert (
            await client.post(f"/api/v1/sessions/{sid}/start", headers=headers)
        ).status_code == 422


@pytest.mark.asyncio
async def test_legacy_create_persists_medium_snapshots_and_safe_projection() -> None:
    email = f"sess-legacy-{uuid.uuid4().hex[:8]}@example.com"
    password = "LegacyPass1!"
    await _ensure_staff_user(email=email, password=password, role_name="admin")
    primary_id = await _first_position_id()
    exercise_ids = await _exercise_ids(2)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = {"Authorization": f"Bearer {await _login(client, email, password)}"}
        player = await client.post(
            "/api/v1/players",
            headers=headers,
            json={
                "first_name": "Legacy",
                "last_name": f"P{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )
        created = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={
                "player_ids": [player.json()["id"]],
                "exercise_ids": [str(x) for x in exercise_ids],
            },
        )
        assert created.status_code == 201, created.text
        body = created.json()
        assert [e["display_order"] for e in body["exercises"]] == [0, 1]
        for exercise in body["exercises"]:
            configuration = exercise["configuration"]
            assert configuration["difficulty"] == "medium"
            assert configuration["slug"]
            assert configuration["schema_version"] == 1
            assert "system_parameters" not in configuration
            assert "resolved_at" in configuration
            datetime.fromisoformat(configuration["resolved_at"])

        rows = await _session_exercise_rows(body["id"])
        assert len(rows) == 2
        for row in rows:
            assert row.configuration["difficulty"] == "medium"
            assert row.configuration["slug"]
            assert row.configuration["system_parameters"]
            assert row.configuration["configuration_hash"]
            assert row.configuration["resolved_at"]


@pytest.mark.asyncio
async def test_configured_create_persists_independent_snapshots_and_hashes() -> None:
    email = f"sess-config-{uuid.uuid4().hex[:8]}@example.com"
    password = "ConfigPass1!"
    await _ensure_staff_user(email=email, password=password, role_name="admin")
    primary_id = await _first_position_id()
    vt_id = await _exercise_id_by_slug("visual-tracking")
    vm_id = await _exercise_id_by_slug("visual-memory")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = {"Authorization": f"Bearer {await _login(client, email, password)}"}
        player = await client.post(
            "/api/v1/players",
            headers=headers,
            json={
                "first_name": "Configured",
                "last_name": f"P{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )
        payload = {
            "player_ids": [player.json()["id"]],
            "exercises": [
                {
                    "cognitive_test_id": str(vt_id),
                    "difficulty": "easy",
                    "parameters": {"duration_ms": 45_000},
                },
                {
                    "cognitive_test_id": str(vm_id),
                    "difficulty": "hard",
                    "parameters": {"memorize_ms": 1200},
                },
            ],
        }
        created = await client.post("/api/v1/sessions", headers=headers, json=payload)
        assert created.status_code == 201, created.text
        body = created.json()
        assert body["exercises"][0]["configuration"]["difficulty"] == "easy"
        assert body["exercises"][1]["configuration"]["difficulty"] == "hard"
        assert body["exercises"][0]["configuration"]["parameters"]["duration_ms"] == 45000
        assert body["exercises"][1]["configuration"]["parameters"]["memorize_ms"] == 1200

        rows = await _session_exercise_rows(body["id"])
        assert rows[0].configuration["parameters"]["duration_ms"] == 45000
        assert rows[1].configuration["parameters"]["memorize_ms"] == 1200
        assert rows[0].configuration["system_parameters"]
        assert rows[1].configuration["system_parameters"]
        expected_vt = resolve_configuration(
            "visual-tracking",
            "easy",
            {"duration_ms": 45_000},
        )
        expected_vm = resolve_configuration(
            "visual-memory",
            "hard",
            {"memorize_ms": 1200},
        )
        assert rows[0].configuration["configuration_hash"] == expected_vt.configuration_hash
        assert rows[1].configuration["configuration_hash"] == expected_vm.configuration_hash
        assert "resolved_at" not in expected_vt.to_snapshot_dict()
        datetime.fromisoformat(rows[0].configuration["resolved_at"])
        datetime.fromisoformat(rows[1].configuration["resolved_at"])


@pytest.mark.asyncio
async def test_create_rejects_mixed_formats_and_invalid_overrides() -> None:
    email = f"sess-invalid-{uuid.uuid4().hex[:8]}@example.com"
    password = "InvalidPass1!"
    await _ensure_staff_user(email=email, password=password, role_name="admin")
    primary_id = await _first_position_id()
    vt_id = await _exercise_id_by_slug("visual-tracking")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = {"Authorization": f"Bearer {await _login(client, email, password)}"}
        player = await client.post(
            "/api/v1/players",
            headers=headers,
            json={
                "first_name": "Invalid",
                "last_name": f"P{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )
        base = {"player_ids": [player.json()["id"]]}

        mixed = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={
                **base,
                "exercise_ids": [str(vt_id)],
                "exercises": [{"cognitive_test_id": str(vt_id), "difficulty": "medium"}],
            },
        )
        assert mixed.status_code == 422

        bad_param = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={
                **base,
                "exercises": [
                    {
                        "cognitive_test_id": str(vt_id),
                        "difficulty": "medium",
                        "parameters": {"targetGoal": 20},
                    }
                ],
            },
        )
        assert bad_param.status_code == 422

        system_override = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={
                **base,
                "exercises": [
                    {
                        "cognitive_test_id": str(vt_id),
                        "difficulty": "medium",
                        "parameters": {"item_size": 20},
                    }
                ],
            },
        )
        assert system_override.status_code == 422

        invalid_type = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={
                **base,
                "exercises": [
                    {
                        "cognitive_test_id": str(vt_id),
                        "difficulty": "medium",
                        "parameters": {"item_count": "30"},
                    }
                ],
            },
        )
        assert invalid_type.status_code == 422


@pytest.mark.asyncio
async def test_invalid_create_rolls_back_complete_session_creation() -> None:
    email = f"sess-rollback-{uuid.uuid4().hex[:8]}@example.com"
    password = "RollbackPass1!"
    await _ensure_staff_user(email=email, password=password, role_name="admin")
    primary_id = await _first_position_id()
    vt_id = await _exercise_id_by_slug("visual-tracking")
    vm_id = await _exercise_id_by_slug("visual-memory")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = {"Authorization": f"Bearer {await _login(client, email, password)}"}
        player = await client.post(
            "/api/v1/players",
            headers=headers,
            json={
                "first_name": "Rollback",
                "last_name": f"P{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )

        failed = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={
                "player_ids": [player.json()["id"]],
                "exercises": [
                    {"cognitive_test_id": str(vt_id), "difficulty": "medium"},
                    {
                        "cognitive_test_id": str(vm_id),
                        "difficulty": "hard",
                        "parameters": {"memorize_ms": -1},
                    },
                ],
            },
        )
        assert failed.status_code == 422

        sessions = await client.get("/api/v1/sessions", headers=headers)
        assert sessions.status_code == 200
        titles = [item["title"] for item in sessions.json()["items"]]
        assert all(not title.endswith("Rollback") for title in titles)


@pytest.mark.asyncio
async def test_invalid_replacement_keeps_original_exercises_unchanged() -> None:
    email = f"sess-replace-{uuid.uuid4().hex[:8]}@example.com"
    password = "ReplacePass1!"
    await _ensure_staff_user(email=email, password=password, role_name="admin")
    primary_id = await _first_position_id()
    vt_id = await _exercise_id_by_slug("visual-tracking")
    vm_id = await _exercise_id_by_slug("visual-memory")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = {"Authorization": f"Bearer {await _login(client, email, password)}"}
        player = await client.post(
            "/api/v1/players",
            headers=headers,
            json={
                "first_name": "Replace",
                "last_name": f"P{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )
        created = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={
                "player_ids": [player.json()["id"]],
                "exercise_ids": [str(vt_id), str(vm_id)],
            },
        )
        assert created.status_code == 201
        session_id = created.json()["id"]
        before = await client.get(f"/api/v1/sessions/{session_id}", headers=headers)
        before_ids = [e["cognitive_test_id"] for e in before.json()["exercises"]]

        failed = await client.put(
            f"/api/v1/sessions/{session_id}/exercises",
            headers=headers,
            json={
                "exercises": [
                    {"cognitive_test_id": str(vm_id), "difficulty": "medium"},
                    {
                        "cognitive_test_id": str(vt_id),
                        "difficulty": "medium",
                        "parameters": {"item_count": 0},
                    },
                ]
            },
        )
        assert failed.status_code == 422

        after = await client.get(f"/api/v1/sessions/{session_id}", headers=headers)
        assert [e["cognitive_test_id"] for e in after.json()["exercises"]] == before_ids
        assert [e["configuration"]["difficulty"] for e in after.json()["exercises"]] == [
            "medium",
            "medium",
        ]


@pytest.mark.asyncio
async def test_historical_empty_configuration_remains_readable() -> None:
    email = f"sess-historical-{uuid.uuid4().hex[:8]}@example.com"
    password = "HistoricalPass1!"
    await _ensure_staff_user(email=email, password=password, role_name="admin")
    primary_id = await _first_position_id()
    exercise_id = (await _exercise_ids(1))[0]

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = {"Authorization": f"Bearer {await _login(client, email, password)}"}
        player = await client.post(
            "/api/v1/players",
            headers=headers,
            json={
                "first_name": "Historical",
                "last_name": f"P{uuid.uuid4().hex[:5]}",
                "primary_position_id": str(primary_id),
            },
        )
        created = await client.post(
            "/api/v1/sessions",
            headers=headers,
            json={"player_ids": [player.json()["id"]], "exercise_ids": [str(exercise_id)]},
        )
        assert created.status_code == 201
        session_id = created.json()["id"]

        factory = get_session_factory()
        db = factory()
        try:
            row = await db.scalar(
                select(SessionExercise).where(SessionExercise.session_id == session_id)
            )
            assert row is not None
            row.configuration = {}
            await db.commit()
        finally:
            await db.close()

        fetched = await client.get(f"/api/v1/sessions/{session_id}", headers=headers)
        assert fetched.status_code == 200
        assert fetched.json()["exercises"][0]["configuration"] is None
