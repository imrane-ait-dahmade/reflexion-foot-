"""Orchestrate challenge start / grade / persist against V2 session attempts."""

from __future__ import annotations

import hmac
import time
import uuid
from decimal import Decimal
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, ValidationError
from app.modules.cognitive_engines import digit_memory, dual_target
from app.modules.cognitive_engines.application.digit_configuration import (
    EffectiveDigitMemoryConfig,
    resolve_digit_memory_configuration,
)
from app.modules.cognitive_engines.application.dual_configuration import (
    EffectiveDualTargetConfig,
    resolve_dual_target_configuration,
)
from app.modules.cognitive_engines.challenge_token import challenge_secret, read_challenge
from app.modules.cognitive_tests.infrastructure.models import SessionExercise
from app.modules.test_sessions.application import player_access_service
from app.modules.test_sessions.application.schemas import CompleteExerciseRequest
from app.modules.test_sessions.presentation.deps import PlayerSessionPrincipal


async def _find_open_exercise(
    session: AsyncSession,
    principal: PlayerSessionPrincipal,
    slug: str,
) -> uuid.UUID:
    """Read-only: locate the authorized, not yet completed exercise."""

    progress = await player_access_service.get_progress(
        session,
        player_id=principal.player_id,
        session_id=principal.session_id,
        session_player_id=principal.session_player_id,
    )
    exercise = next((ex for ex in progress.exercises if ex.slug == slug), None)
    if exercise is None:
        raise ValidationError("Ce test ne fait pas partie de la session.")
    if exercise.completed:
        raise ConflictError("Déjà enregistré.")
    return exercise.session_exercise_id


async def _start_attempt(
    session: AsyncSession,
    principal: PlayerSessionPrincipal,
    session_exercise_id: uuid.UUID,
) -> None:
    await player_access_service.start_exercise(
        session,
        player_id=principal.player_id,
        session_id=principal.session_id,
        session_player_id=principal.session_player_id,
        session_exercise_id=session_exercise_id,
    )


async def _resolve_open_exercise(
    session: AsyncSession,
    principal: PlayerSessionPrincipal,
    slug: str,
) -> uuid.UUID:
    session_exercise_id = await _find_open_exercise(session, principal, slug)
    await _start_attempt(session, principal, session_exercise_id)
    return session_exercise_id


async def _load_raw_session_exercise_configuration(
    session: AsyncSession,
    session_exercise_id: uuid.UUID,
    *,
    invalid_message: str = "Configuration Digit Memory invalide.",
) -> dict[str, Any] | None:
    """Load raw JSONB configuration — never the public projection."""

    # Served from the identity map when get_progress already loaded the session graph.
    row = await session.get(SessionExercise, session_exercise_id)
    if row is None:
        raise ValidationError("Exercice de séance introuvable.")
    raw = row.configuration
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise ValidationError(invalid_message)
    return raw


async def _resolve_digit_runtime_config(
    session: AsyncSession,
    session_exercise_id: uuid.UUID,
) -> EffectiveDigitMemoryConfig:
    raw = await _load_raw_session_exercise_configuration(session, session_exercise_id)
    return resolve_digit_memory_configuration(raw)


async def _resolve_dual_runtime_config(
    session: AsyncSession,
    session_exercise_id: uuid.UUID,
) -> EffectiveDualTargetConfig:
    raw = await _load_raw_session_exercise_configuration(
        session,
        session_exercise_id,
        invalid_message="Configuration Dual Target Tracking invalide.",
    )
    return resolve_dual_target_configuration(raw)


async def _assert_digit_token_authorized(
    session: AsyncSession,
    principal: PlayerSessionPrincipal,
    signed_token: str,
    secret: str,
) -> dict[str, Any]:
    """Verify HMAC token against principal and current session/exercise state."""

    payload = read_challenge(signed_token, secret)
    if not payload or payload.get("kind") != "digit-memory":
        raise ValidationError("Jeton invalide.")

    if payload.get("sessionPlayerId") != str(principal.session_player_id):
        raise ValidationError("Jeton invalide.")
    if payload.get("sessionId") != str(principal.session_id):
        raise ValidationError("Jeton invalide.")

    session_exercise_id_raw = payload.get("sessionExerciseId")
    if not session_exercise_id_raw:
        raise ValidationError("Jeton invalide.")
    try:
        session_exercise_id = uuid.UUID(str(session_exercise_id_raw))
    except (TypeError, ValueError) as exc:
        raise ValidationError("Jeton invalide.") from exc

    # Revalidates session in_progress + participation not withdrawn.
    progress = await player_access_service.get_progress(
        session,
        player_id=principal.player_id,
        session_id=principal.session_id,
        session_player_id=principal.session_player_id,
    )
    exercise = next(
        (ex for ex in progress.exercises if ex.session_exercise_id == session_exercise_id),
        None,
    )
    if exercise is None or exercise.slug != "digit-memory":
        raise ValidationError("Ce test ne fait pas partie de la session.")
    if exercise.completed:
        raise ConflictError("Déjà enregistré.")

    # Consistency safeguard: the token must still describe the stored snapshot.
    config = await _resolve_digit_runtime_config(session, session_exercise_id)
    token_hash = payload.get("configurationHash")
    if (
        not isinstance(token_hash, str)
        or not hmac.compare_digest(token_hash, config.configuration_hash)
        or payload.get("levels") != list(config.levels)
        or payload.get("visibleMs") != config.visible_ms
    ):
        raise ValidationError("Configuration modifiée depuis le début du défi.")

    return payload


async def _assert_dual_token_authorized(
    session: AsyncSession,
    principal: PlayerSessionPrincipal,
    signed_token: str,
    secret: str,
) -> uuid.UUID:
    """Verify a Dual Target token against principal, session state and snapshot.

    Tokens minted before configuration injection carry no ``sessionExerciseId``
    / ``configurationHash``; they are located by slug and played on the
    historical ladder they already embed.
    """

    payload = read_challenge(signed_token, secret)
    if not payload or payload.get("kind") != "dual-target-tracking":
        raise ValidationError("Jeton invalide.")
    if payload.get("sessionPlayerId") != str(principal.session_player_id):
        raise ValidationError("Jeton invalide.")
    if payload.get("sessionId") != str(principal.session_id):
        raise ValidationError("Jeton invalide.")

    token_exercise_id: uuid.UUID | None = None
    raw_exercise_id = payload.get("sessionExerciseId")
    if raw_exercise_id is not None:
        try:
            token_exercise_id = uuid.UUID(str(raw_exercise_id))
        except (TypeError, ValueError) as exc:
            raise ValidationError("Jeton invalide.") from exc

    progress = await player_access_service.get_progress(
        session,
        player_id=principal.player_id,
        session_id=principal.session_id,
        session_player_id=principal.session_player_id,
    )
    if token_exercise_id is not None:
        exercise = next(
            (ex for ex in progress.exercises if ex.session_exercise_id == token_exercise_id),
            None,
        )
    else:
        exercise = next(
            (ex for ex in progress.exercises if ex.slug == "dual-target-tracking"), None
        )
    if exercise is None or exercise.slug != "dual-target-tracking":
        raise ValidationError("Ce test ne fait pas partie de la session.")
    if exercise.completed:
        raise ConflictError("Déjà enregistré.")

    token_hash = payload.get("configurationHash")
    if token_hash is not None:
        config = await _resolve_dual_runtime_config(session, exercise.session_exercise_id)
        expected_levels = [
            dict(level) for level in dual_target.coerce_levels(config.engine_levels())
        ]
        if (
            not isinstance(token_hash, str)
            or not hmac.compare_digest(token_hash, config.configuration_hash)
            or payload.get("levels") != expected_levels
            or payload.get("highlightMs") != config.highlight_ms
        ):
            raise ValidationError("Configuration modifiée depuis le début du défi.")

    return exercise.session_exercise_id


async def _persist_result(
    session: AsyncSession,
    principal: PlayerSessionPrincipal,
    *,
    slug: str,
    result: dict[str, Any],
    session_exercise_id: uuid.UUID | None = None,
) -> None:
    progress = await player_access_service.get_progress(
        session,
        player_id=principal.player_id,
        session_id=principal.session_id,
        session_player_id=principal.session_player_id,
    )
    if session_exercise_id is not None:
        exercise = next(
            (ex for ex in progress.exercises if ex.session_exercise_id == session_exercise_id),
            None,
        )
    else:
        exercise = next((ex for ex in progress.exercises if ex.slug == slug), None)
    if exercise is None:
        raise ValidationError("Ce test ne fait pas partie de la session.")
    if exercise.completed:
        raise ConflictError("Déjà enregistré.")

    metrics = result.get("metrics") or {}
    payload = CompleteExerciseRequest(
        score=min(100, max(0, int(result["score"]))),
        accuracy=Decimal(str(result["accuracy"])),
        response_time_ms=max(0, int(result["duration_ms"])),
        result_data={
            "correctAnswers": result.get("correct_answers", 0),
            "errors": result.get("errors", 0),
            "averageReactionMs": 0,
            "bestReactionMs": 0,
            "durationMs": result.get("duration_ms"),
            **metrics,
        },
    )
    try:
        await player_access_service.complete_exercise(
            session,
            player_id=principal.player_id,
            session_id=principal.session_id,
            session_player_id=principal.session_player_id,
            session_exercise_id=exercise.session_exercise_id,
            payload=payload,
        )
    except ValidationError as exc:
        if "already completed" in exc.message.lower():
            raise ConflictError("Déjà enregistré.") from exc
        raise


def _now_ms() -> int:
    return int(time.time() * 1000)


async def handle_digit_memory(
    session: AsyncSession,
    principal: PlayerSessionPrincipal,
    *,
    action: str,
    token: str | None,
    answer: list[int] | None,
) -> dict[str, Any]:
    secret = challenge_secret()
    now = _now_ms()

    if action == "start":
        session_exercise_id = await _find_open_exercise(session, principal, "digit-memory")
        config = await _resolve_digit_runtime_config(session, session_exercise_id)
        await _start_attempt(session, principal, session_exercise_id)
        begun = digit_memory.begin_digit_attempt(
            session_player_id=str(principal.session_player_id),
            session_id=str(principal.session_id),
            session_exercise_id=str(session_exercise_id),
            now_ms=now,
            secret=secret,
            levels=config.levels,
            visible_ms=config.visible_ms,
            configuration_hash=config.configuration_hash,
        )
        return begun

    if action == "digit":
        if not token:
            raise ValidationError("Jeton requis.")
        await _assert_digit_token_authorized(session, principal, token, secret)
        revealed = digit_memory.reveal_next_digit(token, secret, now)
        if "error" in revealed:
            raise ValidationError(str(revealed["error"]))
        return revealed

    if action == "answer":
        if not token or answer is None:
            raise ValidationError("Réponse incomplète.")
        payload = await _assert_digit_token_authorized(session, principal, token, secret)
        graded = digit_memory.answer_digit_sequence(token, answer, secret, now)
        if "error" in graded:
            raise ValidationError(str(graded["error"]))
        if not graded.get("finished"):
            return {
                "exact": graded["exact"],
                "positional": graded["positional"],
                "positionErrors": graded["positionErrors"],
                "finished": False,
                "level": graded["level"],
                "length": graded["length"],
                "token": graded["token"],
            }
        if graded.get("sessionPlayerId") != str(principal.session_player_id):
            raise ValidationError("Jeton invalide.")
        try:
            persist_exercise_id = uuid.UUID(str(payload.get("sessionExerciseId")))
        except (TypeError, ValueError) as exc:
            raise ValidationError("Jeton invalide.") from exc
        try:
            await _persist_result(
                session,
                principal,
                slug="digit-memory",
                result=graded["result"],
                session_exercise_id=persist_exercise_id,
            )
        except IntegrityError as exc:
            # Concurrent finishing answer: unique TestResult.attempt_id rejected the loser.
            await session.rollback()
            raise ConflictError("Déjà enregistré.") from exc
        metrics = graded["result"]["metrics"]
        return {
            "exact": graded["exact"],
            "positional": graded["positional"],
            "positionErrors": graded["positionErrors"],
            "finished": True,
            "summary": {
                "maximumDigitsMemorized": metrics["maximumDigitsMemorized"],
                "levelsCompleted": metrics["levelsCompleted"],
                "incorrectSequences": graded["result"]["errors"],
            },
        }

    raise ValidationError("Action inconnue.")


async def handle_dual_target(
    session: AsyncSession,
    principal: PlayerSessionPrincipal,
    *,
    action: str,
    token: str | None,
    selected: list[int] | None,
) -> dict[str, Any]:
    secret = challenge_secret()
    now = _now_ms()

    if action == "start":
        session_exercise_id = await _find_open_exercise(session, principal, "dual-target-tracking")
        config = await _resolve_dual_runtime_config(session, session_exercise_id)
        await _start_attempt(session, principal, session_exercise_id)
        return dual_target.begin_dual_attempt(
            session_player_id=str(principal.session_player_id),
            session_id=str(principal.session_id),
            now_ms=now,
            secret=secret,
            levels=config.engine_levels(),
            highlight_ms=config.highlight_ms,
            session_exercise_id=str(session_exercise_id),
            configuration_hash=config.configuration_hash,
        )

    if action == "submit":
        if not token or selected is None:
            raise ValidationError("Sélection incomplète.")
        persist_exercise_id = await _assert_dual_token_authorized(session, principal, token, secret)
        graded = dual_target.grade_dual_round(token, selected, secret, now)
        if "error" in graded:
            raise ValidationError(str(graded["error"]))
        if not graded.get("finished"):
            return {
                "both": graded["both"],
                "correctlyIdentifiedTargets": graded["correctlyIdentifiedTargets"],
                "finished": False,
                "token": graded["token"],
                "challenge": graded["challenge"],
            }
        if graded.get("sessionPlayerId") != str(principal.session_player_id):
            raise ValidationError("Jeton invalide.")
        try:
            await _persist_result(
                session,
                principal,
                slug="dual-target-tracking",
                result=graded["result"],
                session_exercise_id=persist_exercise_id,
            )
        except IntegrityError as exc:
            await session.rollback()
            raise ConflictError("Déjà enregistré.") from exc
        metrics = graded["result"]["metrics"]
        return {
            "both": graded["both"],
            "correctlyIdentifiedTargets": graded["correctlyIdentifiedTargets"],
            "finished": True,
            "summary": {
                "correctlyIdentifiedTargets": metrics["correctlyIdentifiedTargets"],
                "incorrectSelections": metrics["incorrectSelections"],
                "difficultyLevelReached": metrics["difficultyLevelReached"],
                "accuracy": graded["result"]["accuracy"],
            },
        }

    raise ValidationError("Action inconnue.")
