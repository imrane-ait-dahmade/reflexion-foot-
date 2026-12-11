# EXERCISE CONFIGURATION — PHASE 1 REPORT

**Date :** 2026-12-02  
**Périmètre :** Cognitif Connexion Foot V2 (`football-vision-test`) — Configuration Core Backend  
**Statut :** Terminé — STOP avant Phase 2

---

## 1. Executive summary

Phase 1 livre un **Configuration Core** backend typé et testé pour les **huit** exercices :

- Registry unique (`application/registry.py`)
- Schémas Pydantic v2 stricts (`extra=forbid`)
- Profils Easy / Medium / Hard (Medium = baselines observées)
- Resolver déterministe + hash SHA-256 canonique
- Projection publique coach-safe
- **61** tests unitaires dédiés verts ; suite backend complète **128 passed, 3 skipped**

Aucune intégration séance/runtime/UI. Aucune migration. V1 non touché.

---

## 2. Files created and modified

### Created

| Path | Role |
|---|---|
| `backend/app/modules/exercise_configuration/__init__.py` | Public package exports |
| `backend/app/modules/exercise_configuration/README.md` | Module scope note |
| `backend/app/modules/exercise_configuration/domain/types.py` | Difficulty, ExecutionMode, definitions |
| `backend/app/modules/exercise_configuration/domain/__init__.py` | Domain exports |
| `backend/app/modules/exercise_configuration/application/registry.py` | Eight-exercise registry |
| `backend/app/modules/exercise_configuration/application/resolver.py` | `resolve_configuration` |
| `backend/app/modules/exercise_configuration/application/hashing.py` | Canonical JSON + SHA-256 |
| `backend/app/modules/exercise_configuration/application/public_schema.py` | Coach-safe projection |
| `backend/app/modules/exercise_configuration/application/schemas/*.py` | Eight schemas + profiles |
| `backend/app/modules/exercise_configuration/application/profiles/__init__.py` | Mapping note (profiles live in schema modules) |
| `backend/tests/test_exercise_configuration.py` | Phase 1 unit tests |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_1_REPORT.md` | This report |

### Modified (docs only)

| Path | Change |
|---|---|
| `docs/project-status/EXERCISE_CONFIGURATION_ARCHITECTURE.md` | Banner: Phase 1 done; next STOP = Phase 2 |

### Not modified

- Frontend (`frontend/**`)
- Session APIs / `CreateSessionRequest` / `ReplaceSessionExercisesRequest`
- Cognitive engines / observation / HMAC
- Alembic migrations / seeds / DB
- V1 projects

---

## 3. Registry structure

Location: `backend/app/modules/exercise_configuration/application/registry.py`

Canonical slugs (order fixed):

1. `visual-tracking`
2. `visual-memory`
3. `reaction-time`
4. `peripheral-vision`
5. `football-visual-scanning`
6. `sequential-visual-search`
7. `digit-memory`
8. `dual-target-tracking`

Each `ExerciseDefinition` exposes: slug, name, `schema_version`, `exercise_version`, `scoring_version`, `execution_mode`, randomization/adaptive flags, parameter model, parameter definitions, profiles, system parameters, limitations.

Unknown slug → `NotFoundError`. Duplicate / missing profile at build time → `ValidationError`.

---

## 4. Eight schema definitions

| Slug | Coach parameters | System parameters (non-overridable) |
|---|---|---|
| visual-tracking | `item_count`, `duration_ms`, `min_speed`, `max_speed` | `min_number`, `max_number`, `item_size`, `max_frame_delta_ms`, `spawn_attempts`, `timer_tick_ms` |
| visual-memory | `grid_columns`, `grid_rows`, `targets_per_round`, `memorize_ms`, `duration_ms` | `timer_tick_ms` |
| reaction-time | `attempts`, `min_delay_ms`, `max_delay_ms` | `too_early_ms` |
| peripheral-vision | `duration_ms`, `min_interval_ms`, `max_interval_ms`, `stimulus_visible_ms` | `slot_count=6`, `timer_tick_ms` |
| football-visual-scanning | `time_limit_ms` | `sequence_count=9`, pitch metrics, content pack version |
| sequential-visual-search | `total_numbers` (constrained to 50) | rings/radii, layout algorithm label |
| digit-memory | `levels`, `visible_ms`, `gap_ms` | `stop_on_fail=true`, digit range, start index |
| dual-target-tracking | `levels[{objects,duration_ms,speed}]`, `highlight_ms` | `targets_per_level=2`, orb radius, grade slack |

Scoring weights / bands / penalties are **not** in schemas.

---

## 5. Easy / Medium / Hard values

### visual-tracking

| | item_count | duration_ms | min_speed | max_speed |
|---|---|---|---|---|
| Easy | 20 | 40000 | 0.08 | 0.16 |
| Medium | 30 | 30000 | 0.12 | 0.25 |
| Hard | 40 | 25000 | 0.18 | 0.35 |

### visual-memory

| | grid | targets | memorize_ms | duration_ms |
|---|---|---|---|---|
| Easy | 5×5 | 3 | 2200 | 40000 |
| Medium | 5×5 | 5 | 1500 | 30000 |
| Hard | 5×5 | 7 | 1000 | 25000 |

### reaction-time

| | attempts | min_delay_ms | max_delay_ms |
|---|---|---|---|
| Easy | 8 | 2000 | 5000 |
| Medium | 10 | 1500 | 4000 |
| Hard | 12 | 1000 | 2500 |

### peripheral-vision

| | duration_ms | min_interval | max_interval | stimulus_visible_ms |
|---|---|---|---|---|
| Easy | 40000 | 1000 | 2200 | 700 |
| Medium | 30000 | 800 | 1800 | 500 |
| Hard | 25000 | 500 | 1200 | 300 |

### football-visual-scanning

| | time_limit_ms | content |
|---|---|---|
| Easy | 16000 | same 9 sequences |
| Medium | 12000 | same 9 sequences |
| Hard | 8000 | same 9 sequences |

**Limitation :** no distinct sequence packs until content classification.

### sequential-visual-search

| | total_numbers |
|---|---|
| Easy / Medium / Hard | 50 |

**Limitation :** ring layout only supports 50; profiles intentionally identical.

### digit-memory

| | levels | visible_ms | gap_ms |
|---|---|---|---|
| Easy | 3–7 | 1000 | 400 |
| Medium | 3–10 | 800 | 300 |
| Hard | 3–10 | 550 | 200 |

`stop_on_fail` remains system `true`.

### dual-target-tracking

| | highlight_ms | levels summary |
|---|---|---|
| Easy | 2500 | 3 levels (6/8/10 objects, slower) |
| Medium | 2000 | 5 levels 6→14 / 5–12s / 0.12–0.22 (exact current ladder) |
| Hard | 1400 | 5 levels 8→16, higher speeds |

---

## 6. Medium baseline verification

Verified against frontend `lib/tests/*/config.ts`, scanning `answers.ts` / `sequences.json` (9), sequential `layout.ts` (50), and backend `digit_memory.py` / `dual_target.py`.

Automated lock: `test_medium_matches_observed_defaults` asserts exact Medium dict equality for all eight slugs.

---

## 7. Resolver behavior

`resolve_configuration(exercise_slug, difficulty, custom_parameters=None)`:

1. Load registry entry (unknown slug → `NotFoundError`)
2. Parse difficulty (`easy|medium|hard`)
3. Start from profile values
4. Apply only coach-configurable overrides
5. Reject unknown keys and system-controlled keys (`ValidationError`)
6. Validate via exercise Pydantic model (bounds + cross-field)
7. Attach immutable `system_parameters` copy
8. Compute SHA-256 over canonical payload (**no timestamps**)

Exercises resolve independently (no cross-slug coupling).

---

## 8. Hash implementation

`application/hashing.py`:

- `json.dumps(..., sort_keys=True, separators=(",", ":"), allow_nan=False)`
- SHA-256 hex digest (64 chars)
- Hash input: slug, schema/exercise/scoring versions, difficulty, parameters, system_parameters
- Excludes `resolved_at` / random values

---

## 9. Public projection

`build_public_schema` / `list_public_schemas` expose slug, name, versions, execution mode, capabilities, profiles, configurable parameter metadata, limitations, `scoring_version` (label only).

Never exposes scoring coefficients or challenge secrets as fields.

---

## 10. Test coverage and exact results

### Phase 1 module

```text
.\.venv\Scripts\python.exe -m pytest tests/test_exercise_configuration.py -q
61 passed in 0.41s
```

Coverage areas: registry, schemas, profiles, resolver, hash, public projection.

### Ruff

```text
ruff check app/modules/exercise_configuration tests/test_exercise_configuration.py
All checks passed!
ruff format --check ...
21 files already formatted
```

### Full backend suite

```text
.\.venv\Scripts\python.exe -m pytest -q
128 passed, 3 skipped in 357.84s
```

No new failures attributed to Phase 1. The 3 skips are pre-existing (not introduced here).

---

## 11. Limitations and unresolved product questions

1. **Sequential Visual Search** — Easy/Hard identical until layout supports non-50 totals.
2. **Football Visual Scanning** — Easy/Hard only change time limit; content pack unchanged pending classification.
3. **Dual Target / Digit Memory** — schemas define intended ladders/timings; runtime engines still hardcode Medium until Phase 3+.
4. **Digit FE timing duplication** — `wait(800)` / `wait(300)` literals remain in UI (documented; not refactored).
5. **Public API endpoint** — projection helper only; no HTTP route in Phase 1.
6. Open product: whether Easy Digit shorter ladder (3–7) is acceptable vs timing-only changes.

---

## 12. Confirmation — no migrations

No Alembic revision created. No DB write. Seeds untouched (`configuration={}` remains).

---

## 13. Confirmation — no frontend / runtime changes

No frontend files modified. No injection into runners/engines. Session create/replace contracts unchanged.

---

## 14. Confirmation — V1 untouched

No access or modification to `football-vision-lab` or `dream_care`.

---

## 15. Recommended next phase

**Phase 2 — Session Snapshot** (architecture §13):

- Extend create/replace payloads (compat: keep `exercise_ids` ⇒ Medium defaults)
- Call `resolve_configuration` per exercise independently
- Persist into `session_exercises.configuration`
- Expose snapshots on progress APIs
- Lock edits outside `draft`

Do **not** start Phase 2 without explicit GO.

---

**STOP.** Attente validation avant Phase 2.
