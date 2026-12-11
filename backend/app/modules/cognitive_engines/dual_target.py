"""Dual Target Tracking engine — port of frontend/lib/tests/dual-target-tracking/*."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from app.modules.cognitive_engines.challenge_token import (
    challenge_seed,
    read_challenge,
    sign_challenge,
    unit_float,
)
from app.modules.cognitive_engines.digit_memory import calculate_accuracy

# Historical Medium ladder. Also the fallback for tokens minted before
# configuration injection (they carry no ``levels`` field).
DUAL_LEVELS = (
    {"objects": 6, "durationMs": 5000, "speed": 0.12},
    {"objects": 8, "durationMs": 7000, "speed": 0.15},
    {"objects": 10, "durationMs": 8000, "speed": 0.18},
    {"objects": 12, "durationMs": 10000, "speed": 0.2},
    {"objects": 14, "durationMs": 12000, "speed": 0.22},
)
DUAL_HIGHLIGHT_MS = 2000
MAX_OBJECTS = 14
MIN_OBJECTS = 4
_EARLY_REJECT_SLACK_MS = 1500


def _as_level(row: Mapping[str, Any]) -> dict[str, Any]:
    if "durationMs" in row:
        duration = row["durationMs"]
    elif "duration_ms" in row:
        duration = row["duration_ms"]
    else:
        raise ValueError("duration manquante")
    objects = row["objects"]
    speed = row["speed"]
    if isinstance(objects, bool) or not isinstance(objects, int):
        raise ValueError("objects invalide")
    if objects < MIN_OBJECTS or objects > MAX_OBJECTS:
        raise ValueError(
            f"objects={objects} is outside the engine range {MIN_OBJECTS}–{MAX_OBJECTS}"
        )
    if isinstance(duration, bool) or not isinstance(duration, int):
        raise ValueError("duration invalide")
    if isinstance(speed, bool) or not isinstance(speed, (int, float)):
        raise ValueError("speed invalide")
    return {
        "objects": objects,
        "durationMs": duration,
        "speed": float(speed),
    }


def coerce_levels(
    levels: Sequence[Mapping[str, Any]] | None,
) -> tuple[dict[str, Any], ...]:
    """Return a ladder the engine can run.

    ``None`` is the historical Medium ladder. Unsupported object counts raise;
    they are never clamped.
    """

    source: Sequence[Mapping[str, Any]] = DUAL_LEVELS if levels is None else levels
    if len(source) < 1:
        raise ValueError("levels must not be empty")
    coerced = tuple(_as_level(row) for row in source)
    objects = [level["objects"] for level in coerced]
    if objects != sorted(objects):
        raise ValueError("level object counts must be non-decreasing")
    return coerced


def dual_level(
    level: int,
    ladder: Sequence[Mapping[str, Any]] | None = None,
) -> dict[str, Any] | None:
    rows = DUAL_LEVELS if ladder is None else tuple(ladder)
    if level < 1 or level > len(rows):
        return None
    return dict(rows[level - 1])


def _token_ladder(token: dict[str, Any]) -> tuple[dict[str, Any], ...] | None:
    raw = token.get("levels")
    if raw is None:
        return coerce_levels(None)
    if not isinstance(raw, list):
        return None
    try:
        return coerce_levels(raw)
    except (TypeError, ValueError, KeyError):
        return None


def _token_highlight_ms(token: dict[str, Any]) -> int | None:
    raw = token.get("highlightMs")
    if raw is None:
        return DUAL_HIGHLIGHT_MS
    if isinstance(raw, bool) or not isinstance(raw, int):
        return None
    if raw < 500 or raw > 5_000:
        return None
    return raw


def target_pair(
    seed: str,
    level: int,
    secret: str,
    ladder: Sequence[Mapping[str, Any]] | None = None,
) -> list[int]:
    config = dual_level(level, ladder)
    if config is None:
        raise ValueError("Niveau inconnu.")
    order = list(range(int(config["objects"])))
    for index in range(len(order) - 1, 0, -1):
        swap = int(unit_float(secret, f"{seed}:dual-targets:{level}:{index}") * (index + 1))
        order[index], order[swap] = order[swap], order[index]
    pair = sorted([order[0], order[1]])
    return pair


def grade_target_selection(targets: list[int], selected: list[int]) -> dict[str, Any]:
    if len(selected) != 2 or selected[0] == selected[1]:
        return {"error": "Sélectionne deux cibles différentes."}
    if any((not isinstance(i, int)) or isinstance(i, bool) or i < 0 for i in selected):
        return {"error": "Sélection invalide."}
    correct = sum(1 for i in selected if i in targets)
    incorrect = sum(1 for i in selected if i not in targets)
    return {
        "correctlyIdentifiedTargets": correct,
        "missedTargets": len(targets) - correct,
        "incorrectSelections": incorrect,
        "both": correct == len(targets),
    }


def challenge_view(token: dict[str, Any], secret: str) -> dict[str, Any] | None:
    ladder = _token_ladder(token)
    highlight_ms = _token_highlight_ms(token)
    if ladder is None or highlight_ms is None:
        return None
    config = dual_level(int(token["level"]), ladder)
    if config is None:
        return None
    return {
        "level": int(token["level"]),
        "totalLevels": len(ladder),
        "objects": config["objects"],
        "durationMs": config["durationMs"],
        "speed": config["speed"],
        "highlightMs": highlight_ms,
        "highlightIds": target_pair(str(token["seed"]), int(token["level"]), secret, ladder),
    }


def begin_dual_attempt(
    *,
    session_player_id: str,
    session_id: str,
    now_ms: int,
    secret: str,
    levels: Sequence[Mapping[str, Any]] | None = None,
    highlight_ms: int | None = None,
    session_exercise_id: str | None = None,
    configuration_hash: str | None = None,
) -> dict[str, Any]:
    ladder = coerce_levels(levels)
    if highlight_ms is None:
        highlight = DUAL_HIGHLIGHT_MS
    elif isinstance(highlight_ms, bool) or not isinstance(highlight_ms, int):
        raise ValueError("highlight_ms invalid")
    elif highlight_ms < 500 or highlight_ms > 5_000:
        raise ValueError("highlight_ms out of range")
    else:
        highlight = highlight_ms
    token = {
        "kind": "dual-target-tracking",
        "sessionPlayerId": session_player_id,
        "sessionId": session_id,
        "seed": challenge_seed(),
        "level": 1,
        "levels": [dict(level) for level in ladder],
        "highlightMs": highlight,
        "movementReadyAt": now_ms + highlight,
        "correctTargets": 0,
        "missedTargets": 0,
        "incorrectSelections": 0,
        "bothCount": 0,
        "identificationTimeMs": 0,
        "movementDurationMs": 0,
        "difficultyLevelReached": 0,
        "startedAt": now_ms,
    }
    if session_exercise_id is not None:
        token["sessionExerciseId"] = session_exercise_id
    if configuration_hash is not None:
        token["configurationHash"] = configuration_hash
    return {
        "token": sign_challenge(token, secret),
        "challenge": challenge_view(token, secret),
    }


def build_dual_result(token: dict[str, Any], now_ms: int) -> dict[str, Any]:
    ladder = _token_ladder(token) or coerce_levels(None)
    target_count = len(ladder) * 2
    accuracy = calculate_accuracy(int(token["correctTargets"]), int(token["missedTargets"]))
    return {
        "score": int(round(accuracy)),
        "accuracy": accuracy,
        "correct_answers": int(token["correctTargets"]),
        "errors": int(token["incorrectSelections"]),
        "duration_ms": max(1, now_ms - int(token["startedAt"])),
        "metrics": {
            "totalObjects": ladder[-1]["objects"],
            "targetCount": target_count,
            "correctlyIdentifiedTargets": int(token["correctTargets"]),
            "missedTargets": int(token["missedTargets"]),
            "incorrectSelections": int(token["incorrectSelections"]),
            "completeSuccess": int(token["bothCount"]) == len(ladder),
            "identificationTimeMs": int(token["identificationTimeMs"]),
            "movementDurationMs": int(token["movementDurationMs"]),
            "difficultyLevelReached": int(token["difficultyLevelReached"]),
            "completionTimeMs": max(1, now_ms - int(token["startedAt"])),
            "completionStatus": "completed",
            "scoringVersion": "dual-target-1",
        },
    }


def grade_dual_round(
    signed: str,
    selected: list[int],
    secret: str,
    now_ms: int,
) -> dict[str, Any]:
    token = read_challenge(signed, secret)
    if not token or token.get("kind") != "dual-target-tracking" or not token.get("seed"):
        return {"error": "Jeton invalide."}
    ladder = _token_ladder(token)
    highlight_ms = _token_highlight_ms(token)
    if ladder is None or highlight_ms is None:
        return {"error": "Jeton invalide."}
    config = dual_level(int(token["level"]), ladder)
    if config is None:
        return {"error": "Niveau inconnu."}
    if now_ms + _EARLY_REJECT_SLACK_MS < int(token["movementReadyAt"]) + int(config["durationMs"]):
        return {"error": "Le mouvement n'est pas terminé."}
    if any(isinstance(i, bool) or i < 0 or i >= int(config["objects"]) for i in selected):
        return {"error": "Sélection invalide."}
    targets = target_pair(str(token["seed"]), int(token["level"]), secret, ladder)
    grade = grade_target_selection(targets, selected)
    if "error" in grade:
        return grade
    identification_ms = max(
        0,
        now_ms - (int(token["movementReadyAt"]) + int(config["durationMs"])),
    )
    next_token = {
        **token,
        "correctTargets": int(token["correctTargets"]) + grade["correctlyIdentifiedTargets"],
        "missedTargets": int(token["missedTargets"]) + grade["missedTargets"],
        "incorrectSelections": int(token["incorrectSelections"]) + grade["incorrectSelections"],
        "bothCount": int(token["bothCount"]) + (1 if grade["both"] else 0),
        "identificationTimeMs": int(token["identificationTimeMs"]) + identification_ms,
        "movementDurationMs": int(token["movementDurationMs"]) + int(config["durationMs"]),
        "difficultyLevelReached": (
            max(int(token["difficultyLevelReached"]), int(token["level"]))
            if grade["both"]
            else int(token["difficultyLevelReached"])
        ),
    }
    finished = int(token["level"]) >= len(ladder)
    if not finished:
        advanced = {
            **next_token,
            "level": int(token["level"]) + 1,
            "movementReadyAt": now_ms + highlight_ms,
        }
        return {
            "both": grade["both"],
            "correctlyIdentifiedTargets": grade["correctlyIdentifiedTargets"],
            "finished": False,
            "token": sign_challenge(advanced, secret),
            "challenge": challenge_view(advanced, secret),
        }
    return {
        "both": grade["both"],
        "correctlyIdentifiedTargets": grade["correctlyIdentifiedTargets"],
        "finished": True,
        "sessionPlayerId": token["sessionPlayerId"],
        "result": build_dual_result(next_token, now_ms),
    }
