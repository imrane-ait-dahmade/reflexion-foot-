"""Deep-freeze / deep-copy helpers for configuration structures.

``frozen=True`` on dataclasses does not protect nested dict/list graphs.
Registry-owned data is frozen with ``MappingProxyType`` + tuples so callers
cannot mutate SoT through returned references.
"""

from __future__ import annotations

from collections.abc import Mapping
from copy import deepcopy
from types import MappingProxyType
from typing import Any


def deep_freeze(value: Any) -> Any:
    """Recursively freeze dicts as MappingProxyType and lists as tuples."""

    if isinstance(value, MappingProxyType):
        return value
    if isinstance(value, Mapping) and not isinstance(value, (str, bytes)):
        return MappingProxyType({key: deep_freeze(item) for key, item in value.items()})
    if isinstance(value, list):
        return tuple(deep_freeze(item) for item in value)
    if isinstance(value, tuple):
        return tuple(deep_freeze(item) for item in value)
    return value


def deep_thaw(value: Any) -> Any:
    """Deep-copy frozen or mutable nested data into plain dict/list trees."""

    if isinstance(value, MappingProxyType):
        return {key: deep_thaw(item) for key, item in value.items()}
    if isinstance(value, dict):
        return {key: deep_thaw(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [deep_thaw(item) for item in value]
    return deepcopy(value)
