"""Canonical deterministic configuration hashing (SHA-256)."""

from __future__ import annotations

import hashlib
import json
from typing import Any


def canonical_json_bytes(payload: dict[str, Any]) -> bytes:
    """Serialize with stable key ordering and compact separators.

    Timestamps and non-deterministic fields must be excluded by the caller.
    """

    return json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
        allow_nan=False,
    ).encode("utf-8")


def configuration_hash(payload: dict[str, Any]) -> str:
    """Return hex SHA-256 of the canonical JSON representation."""

    digest = hashlib.sha256(canonical_json_bytes(payload)).hexdigest()
    return digest
