# EXERCISE CONFIGURATION — PHASE 1.1 REPORT

**Date :** 2026-12-02  
**Périmètre :** Cognitif Connexion Foot V2 — Configuration Core Hardening  
**Statut :** Terminé — STOP avant Phase 2

---

## 1. Problems addressed

| ID | Issue | Severity |
|---|---|---|
| H1 | Dual Target nested level dicts shared across `MEDIUM_LEVELS`, Medium profile, and parameter defaults | High |
| H2 | Registry `profiles` / `system_parameters` mutable via returned references despite frozen dataclasses | High |
| H3 | Medium tests locked coach params only — system baselines unverified | High |
| M1 | Pydantic soft coercion accepted `"30"` / `30.0` for int fields | Medium |

**Not changed (scoped):** Dual Target Hard `objects=16` vs engine max 14 — documented only (Phase 3). Easy/Hard product values unchanged.

---

## 2. Exact files modified

### Created

| Path |
|---|
| `backend/app/modules/exercise_configuration/application/immutability.py` |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_1_1_REPORT.md` |

### Modified

| Path |
|---|
| `backend/app/modules/exercise_configuration/application/schemas/base.py` |
| `backend/app/modules/exercise_configuration/application/schemas/dual_target_tracking.py` |
| `backend/app/modules/exercise_configuration/application/registry.py` |
| `backend/app/modules/exercise_configuration/application/resolver.py` |
| `backend/app/modules/exercise_configuration/application/public_schema.py` |
| `backend/app/modules/exercise_configuration/domain/types.py` |
| `backend/tests/test_exercise_configuration.py` |
| `docs/project-status/EXERCISE_CONFIGURATION_ARCHITECTURE.md` (banner Phase 1.1) |

---

## 3. Fixes applied

### H1 — Independent Dual Target level graphs

- Added `_level_rows()` deep-copy helper.
- Medium profile, Easy/Hard ladders, and `PARAMETER_DEFINITIONS` defaults each receive independent nested dicts.
- No shared object identity between `MEDIUM_LEVELS[0]`, profile levels, and defaults.

### H2 — Registry / resolver immutability

- `deep_freeze` / `deep_thaw` utilities (`MappingProxyType` + tuples).
- Registry `_seal_definition()` freezes profiles, system parameters, and parameter defaults at build time.
- Resolver deep-thaws profile into a working copy, then deep-freezes returned `parameters` / `system_parameters`.
- `to_snapshot_dict()` returns thawed plain dicts for future JSONB (no registry refs).
- Public schema deep-thaws defaults/profiles before exposure.

### H3 — Medium system baselines

- Added `MEDIUM_SYSTEM_BASELINES` in tests with values taken from historical FE/BE sources (not from registry modules).
- Parametrized `test_medium_system_baselines_locked` for all eight exercises.

### M1 — Strict validation

- `CoachParametersModel`: `ConfigDict(extra="forbid", strict=True)`.
- `DualLevelSpec` inherits the same base.
- Coercion of str/float/bool into ints rejected at schema and resolver layers.

---

## 4. New regression tests

- `test_medium_system_baselines_locked` (×8)
- `test_strict_rejects_string_integer_coercion`
- `test_strict_rejects_float_integer_coercion`
- `test_strict_rejects_bool_for_integer`
- `test_registry_profiles_reject_mutation`
- `test_dual_level_dicts_are_independent`
- `test_resolved_mutation_does_not_affect_registry`
- `test_public_schema_mutation_does_not_affect_registry`
- `test_hash_payload_excludes_timestamps` (corrected vs Phase 1 weak test)

---

## 5. Test results

### Ruff

```text
ruff check app/modules/exercise_configuration tests/test_exercise_configuration.py
All checks passed!
ruff format --check ...
22 files already formatted
```

### Targeted

```text
python -m pytest tests/test_exercise_configuration.py -q
76 passed in 0.41s
```

### Full backend suite

```text
python -m pytest -q
143 passed, 3 skipped in 354.85s
```

No Phase-1.1-caused failures. Skips unchanged (pre-existing).

---

## 6. Confirmations

| Check | Status |
|---|---|
| No Alembic migrations | Confirmed |
| No database writes | Confirmed |
| No frontend changes | Confirmed |
| No session API / CreateSessionRequest changes | Confirmed |
| No exercise runtime / engine changes | Confirmed |
| V1 (`football-vision-lab`, `dream_care`) untouched | Confirmed |
| Dual Hard=16 left as Phase 3 note | Confirmed |

---

## 7. Remaining deferred items (not Phase 1.1)

- Dual Hard objects=16 vs engine ladder max 14 (Phase 3).
- Digit Easy shorter ladder product confirmation (before Digit injection).
- Football `time_limit_ms` vs authorize hardcoded 12000 (Phase 3).
- Snake_case ↔ camelCase runtime mapping (Phase 3).

---

## 8. Next step

**Phase 2 — Session Snapshot** after explicit GO.

**STOP.**
