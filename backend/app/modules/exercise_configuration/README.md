# Exercise Configuration (Phase 1 — Configuration Core)

Backend source of truth for typed exercise parameters, Easy/Medium/Hard presets,
deterministic resolution, and public schema projection.

## Public API

```python
from app.modules.exercise_configuration import (
    resolve_configuration,
    build_public_schema,
    list_exercises,
    get_exercise,
    Difficulty,
)
```

## Scope

- In scope: registry, Pydantic schemas, profiles, resolver, SHA-256 hash, tests.
- Out of scope: session APIs, runtime injection, coach UI, migrations, DB writes.

See `docs/project-status/EXERCISE_CONFIGURATION_ARCHITECTURE.md` §19.
