"""Digit Memory engine — port of frontend/lib/tests/digit-memory/*."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from app.modules.cognitive_engines.application.digit_configuration import (
    LEGACY_LEVELS,
    LEGACY_VISIBLE_MS,
)
from app.modules.cognitive_engines.challenge_token import (
    challenge_seed,
    read_challenge,
    sign_challenge,
    unit_float,
)

# Historical Medium constants — retained for import compatibility / documentation.
# Runtime authority is the effective config bound into the HMAC token.
DIGIT_LEVELS = LEGACY_LEVELS
DIGIT_VISIBLE_MS = LEGACY_VISIBLE_MS


def digit_length(level: int, levels: Sequence[int] | None = None) -> int | None:
    ladder = tuple(levels) if levels is not None else DIGIT_LEVELS
    if level < 1 or level > len(ladder):
        return None
    return int(ladder[level - 1])


def _token_levels(token: dict[str, Any]) -> tuple[int, ...]:
    raw = token.get("levels")
    if not isinstance(raw, list) or not raw:
        raise ValueError("levels manquants dans le jeton.")
    if any(not isinstance(n, int) or isinstance(n, bool) for n in raw):
        raise ValueError("levels invalides dans le jeton.")
    return tuple(int(n) for n in raw)


def _token_visible_ms(token: dict[str, Any]) -> int:
    value = token.get("visibleMs")
    if not isinstance(value, int) or isinstance(value, bool) or value < 1:
        raise ValueError("visibleMs manquant dans le jeton.")
    return int(value)


def digit_sequence(
    seed: str,
    level: int,
    secret: str,
    levels: Sequence[int] | None = None,
) -> list[int]:
    length = digit_length(level, levels)
    if length is None:
        raise ValueError("Niveau inconnu.")
    digits: list[int] = []
    for index in range(length):
        unit = unit_float(secret, f"{seed}:digit-memory:{level}:{index}")
        digits.append(int(unit * 10))
    return digits


def grade_digit_sequence(expected: list[int], answer: list[int]) -> dict[str, Any]:
    positional = sum(
        1 for i, value in enumerate(expected) if i < len(answer) and answer[i] == value
    )
    exact = len(answer) == len(expected) and positional == len(expected)
    return {
        "exact": exact,
        "positional": positional,
        "position_errors": len(expected) - positional,
    }


def calculate_accuracy(correct: int, errors: int) -> float:
    attempts = correct + errors
    if attempts == 0:
        return 0.0
    return round((correct / attempts) * 1000) / 10


def begin_digit_attempt(
    *,
    session_player_id: str,
    session_id: str,
    session_exercise_id: str,
    now_ms: int,
    secret: str,
    levels: Sequence[int],
    visible_ms: int,
    configuration_hash: str,
) -> dict[str, Any]:
    ladder = tuple(int(n) for n in levels)
    if not ladder:
        raise ValueError("levels must not be empty")
    if not isinstance(visible_ms, int) or isinstance(visible_ms, bool) or visible_ms < 1:
        raise ValueError("visible_ms invalid")
    if not configuration_hash or not isinstance(configuration_hash, str):
        raise ValueError("configuration_hash invalid")

    length = digit_length(1, ladder)
    token = {
        "kind": "digit-memory",
        "sessionPlayerId": session_player_id,
        "sessionId": session_id,
        "sessionExerciseId": session_exercise_id,
        "configurationHash": configuration_hash,
        "levels": list(ladder),
        "visibleMs": int(visible_ms),
        "seed": challenge_seed(),
        "level": 1,
        "phase": "present",
        "shown": 0,
        "lastDigitAt": 0,
        "levelsCompleted": 0,
        "maximumDigitsMemorized": 0,
        "totalDigitsPresented": 0,
        "totalCorrectDigits": 0,
        "sequenceAttempts": 0,
        "incorrectSequences": 0,
        "startedAt": now_ms,
    }
    return {
        "token": sign_challenge(token, secret),
        "level": 1,
        "length": length,
    }


def reveal_next_digit(signed: str, secret: str, now_ms: int) -> dict[str, Any]:
    token = read_challenge(signed, secret)
    if not token or token.get("kind") != "digit-memory" or not token.get("seed"):
        return {"error": "Jeton invalide."}
    if token.get("phase") != "present":
        return {"error": "La séquence est déjà terminée."}
    try:
        ladder = _token_levels(token)
        visible_ms = _token_visible_ms(token)
    except ValueError:
        return {"error": "Jeton invalide."}

    length = digit_length(int(token["level"]), ladder)
    if not length or int(token["shown"]) >= length:
        return {"error": "Chiffre indisponible."}
    if int(token["shown"]) > 0 and now_ms < int(token["lastDigitAt"]) + visible_ms:
        return {"error": "Trop tôt."}
    digits = digit_sequence(str(token["seed"]), int(token["level"]), secret, ladder)
    shown = int(token["shown"]) + 1
    next_token = {
        **token,
        "shown": shown,
        "lastDigitAt": now_ms,
        "phase": "answer" if shown >= length else "present",
    }
    return {
        "digit": digits[shown - 1],
        "shown": shown,
        "length": length,
        "answer": next_token["phase"] == "answer",
        "token": sign_challenge(next_token, secret),
    }


def build_digit_result(token: dict[str, Any], now_ms: int) -> dict[str, Any]:
    presented = int(token["totalDigitsPresented"])
    missed = max(0, presented - int(token["totalCorrectDigits"]))
    accuracy = calculate_accuracy(int(token["totalCorrectDigits"]), missed)
    return {
        "score": int(token["maximumDigitsMemorized"]),
        "accuracy": accuracy,
        "correct_answers": int(token["totalCorrectDigits"]),
        "errors": int(token["incorrectSequences"]),
        "duration_ms": max(1, now_ms - int(token["startedAt"])),
        "metrics": {
            "levelsCompleted": int(token["levelsCompleted"]),
            "maximumDigitsMemorized": int(token["maximumDigitsMemorized"]),
            "totalDigitsPresented": presented,
            "totalCorrectDigits": int(token["totalCorrectDigits"]),
            "sequenceAttempts": int(token["sequenceAttempts"]),
            "incorrectSequences": int(token["incorrectSequences"]),
            "completionTimeMs": max(1, now_ms - int(token["startedAt"])),
            "completionStatus": "completed",
            "scoringVersion": "digit-memory-1",
        },
    }


def answer_digit_sequence(
    signed: str,
    answer: list[int],
    secret: str,
    now_ms: int,
) -> dict[str, Any]:
    token = read_challenge(signed, secret)
    if not token or token.get("kind") != "digit-memory" or not token.get("seed"):
        return {"error": "Jeton invalide."}
    if token.get("phase") != "answer":
        return {"error": "La séquence n'est pas terminée."}
    if not all(isinstance(d, int) and not isinstance(d, bool) and 0 <= d <= 9 for d in answer):
        return {"error": "Réponse invalide."}
    try:
        ladder = _token_levels(token)
    except ValueError:
        return {"error": "Jeton invalide."}

    expected = digit_sequence(str(token["seed"]), int(token["level"]), secret, ladder)
    grade = grade_digit_sequence(expected, answer)
    next_token = {
        **token,
        "sequenceAttempts": int(token["sequenceAttempts"]) + 1,
        "totalDigitsPresented": int(token["totalDigitsPresented"]) + len(expected),
        "totalCorrectDigits": int(token["totalCorrectDigits"]) + grade["positional"],
        "incorrectSequences": int(token["incorrectSequences"]) + (0 if grade["exact"] else 1),
        "levelsCompleted": int(token["levelsCompleted"]) + (1 if grade["exact"] else 0),
        "maximumDigitsMemorized": (
            max(int(token["maximumDigitsMemorized"]), len(expected))
            if grade["exact"]
            else int(token["maximumDigitsMemorized"])
        ),
    }
    # System rule: stop_on_fail is always true.
    finished = (not grade["exact"]) or int(token["level"]) >= len(ladder)
    if not finished:
        advanced = {
            **next_token,
            "level": int(token["level"]) + 1,
            "phase": "present",
            "shown": 0,
            "lastDigitAt": 0,
        }
        return {
            "exact": True,
            "positional": grade["positional"],
            "positionErrors": grade["position_errors"],
            "finished": False,
            "level": advanced["level"],
            "length": digit_length(int(advanced["level"]), ladder),
            "token": sign_challenge(advanced, secret),
        }
    return {
        "exact": grade["exact"],
        "positional": grade["positional"],
        "positionErrors": grade["position_errors"],
        "finished": True,
        "sessionPlayerId": token["sessionPlayerId"],
        "sessionId": token.get("sessionId"),
        "sessionExerciseId": token.get("sessionExerciseId"),
        "result": build_digit_result(next_token, now_ms),
    }
