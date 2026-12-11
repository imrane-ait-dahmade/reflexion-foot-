# Exercise Configuration — Phase 3.7-D — Digit Memory Final Remediation

Scope: Digit Memory only. References: 3.7-A design, 3.7-B implementation, 3.7-C audit.
Starting point: `master` at `38e14a2 v.02.04`, working tree clean before any change.

## 1. Summary

| 3.7-C finding | Outcome |
|---------------|---------|
| P1-2 Authorization / replay not tested | **Closed** — 20 API tests on a disposable PostgreSQL (all 8 required scenarios, `digit` and `answer` separately) |
| P1-1 Unlimited restarts | **Documented, deferred** — stateless architecture kept; closing it needs server-side state (§7) |
| P2-3 Attempt committed before config validation | **Fixed** — both start routes validate first; proven by test |
| P2-2 `configurationHash` not verified | **Fixed** — intrinsic snapshot hash check + token ↔ snapshot binding on `digit` / `answer` |
| P2-4 Projection masks corruption | **Fixed** — additive public `configuration_status`; frontend blocks before any start call |
| P2-5 Concurrent finish → unmapped `IntegrityError` | **Fixed** — mapped to 409 for Digit Memory; race reproduced by test |
| P2-1 No challenge-token expiry | **Deferred** — analysis in §8 |
| P2-7 Shared `jwt_secret` | **Deferred** — analysis in §8 |
| P2-8 `_sessionPlayerId` lint warning | **Fixed** |
| P2-6 `gap_ms` client-only | Unchanged by design |

## 2. Finding → location → correction → proof

| Finding | Code location (before) | Correction | Proving test |
|---------|-----------------------|-----------|--------------|
| P1-2 | `_assert_digit_token_authorized` (no tests) | none needed in code | `test_digit_memory_authorization_api.py` (§4) |
| P2-3 | `challenge_service.handle_digit_memory` start → `_resolve_open_exercise` committed before `_resolve_digit_runtime_config`; **also** the generic `POST /player/session/exercises/{id}/start` that `SessionTestRunner` calls first | Split into read-only `_find_open_exercise` → resolve config → `_start_attempt`; guard in `player_access_service.start_exercise` before `session.add(TestAttempt)` | `test_invalid_snapshot_blocks_start_without_creating_attempt[3 variants]` |
| P2-2 | `resolve_digit_memory_configuration` trusted stored hash; `_assert` never compared | Recompute with the shared canonical helper; compare token hash, `levels`, `visibleMs` with the current snapshot | `test_snapshot_modified_after_token_issuance_is_rejected[2]`, `test_matching_snapshot_hash_allows_progress[3]`, `test_legacy_empty_configuration_keeps_medium_challenge`, unit hash tests |
| P2-4 | `project_session_exercise_configuration` → `None` for corrupt and for absent | `configuration_status: absent | valid | invalid` on player progress items | backend unit `test_configuration_status_classification`, API status assertions, 6 frontend tests |
| P2-5 | `_persist_result` → `complete_exercise` commit | `except IntegrityError` → rollback → `ConflictError` in the Digit Memory answer branch | `test_concurrent_finishing_answers_persist_a_single_result`, `test_unique_result_violation_maps_to_conflict` |

## 3. Files changed

| File | Why |
|------|-----|
| `backend/app/modules/exercise_configuration/application/resolver.py` | `_hash_payload` replaced by public `compute_configuration_hash(...)`; `resolve_configuration` uses it. Same payload keys, same `configuration_hash()` SHA-256 — no second algorithm. All 76 existing configuration tests unchanged and passing. |
| `backend/app/modules/cognitive_engines/application/digit_configuration.py` | Requires `exercise_version`, `scoring_version`, `system_parameters`; recomputes the hash; rejects mismatch (`hmac.compare_digest`). Import style fix (ruff UP035). |
| `backend/app/modules/cognitive_engines/application/challenge_service.py` | Start ordering; raw snapshot read via `session.get` (identity map, no extra query after `get_progress`); token ↔ snapshot binding in `_assert_digit_token_authorized`; `IntegrityError` → 409 in the Digit Memory answer branch only. Dual Target path unchanged (`_resolve_open_exercise` keeps the same behaviour). |
| `backend/app/modules/test_sessions/application/player_access_service.py` | Digit Memory snapshot guard before attempt creation in generic `start_exercise`; `configuration_status` populated in `get_progress`. |
| `backend/app/modules/test_sessions/application/configuration_projection.py` | `session_exercise_configuration_status()` — classifies without exposing raw JSONB or system parameters. |
| `backend/app/modules/test_sessions/application/schemas.py` | `PlayerExerciseProgressItem.configuration_status` (additive, default `absent`). |
| `backend/tests/test_digit_memory_authorization_api.py` | **New** — 20 API tests (disposable DB only). |
| `backend/tests/test_cognitive_engines_unit.py` | +5 unit tests (hash consistency, invalid shapes, shared helper parity, field-level tamper, status classification). |
| `frontend/lib/api/types.ts` | `ExerciseConfigurationStatus`; optional `configuration_status` on progress items. |
| `frontend/lib/sessions/player-v2.ts` | `configurationStatus` on the mapped view; `preserveConfigurationStatus`, `resolveRunnerConfigurationStatus`. |
| `frontend/lib/tests/digit-memory/runtime-config.ts` | `resolveDigitMemoryRuntime(configuration, status)` — `invalid` always rejects; `canLaunchDigitMemory`. |
| `frontend/components/sessions/SessionTestRunner.tsx` | For Digit Memory, skips `startExerciseBySlugV2` when launch is not allowed; passes status down. |
| `frontend/components/tests/DigitMemoryTest.tsx` | Accepts `configurationStatus`; unused `_sessionPlayerId` removed. |
| `frontend/unit/digit-memory-runtime.test.ts` | +6 tests. |

Not changed: HMAC algorithm (`challenge_token.py`), canonical profiles, scoring / `digit-memory-1` result format, API request contract, ladders, rate-limit, other engines, schemas/migrations.

## 4. Authorization test matrix

All tests use the real FastAPI app through `httpx.ASGITransport`, real staff/player JWTs, and a disposable PostgreSQL. A deterministic clock replaces real sleeps (`challenge_service._now_ms` monkeypatched in tests only).

| # | Scenario | `digit` | `answer` | Side-effect assertions | Test |
|---|----------|---------|----------|------------------------|------|
| 1 | Player A token used by player B | 422 `Jeton invalide.` | 422 `Jeton invalide.` (with the correct digits) | 0 results A/B; B has no attempt; A attempt still `in_progress` | `test_token_of_player_a_rejected_for_player_b` |
| 2 | Session A token used in session B (same player) | 422 | 422 | 0 results | `test_token_of_session_a_rejected_for_session_b` |
| 2b | Signed token isolating the `sessionId` check | 422 `Jeton invalide.` | 422 | — | same test |
| 2c | Signed token naming session B but session A's exercise | 422 `Ce test ne fait pas partie de la session.` | 422 same | — | same test |
| 3 | Withdrawn player | 401 `Session participation not found` | 401 same | 0 results | `test_withdrawn_player_cannot_reveal_or_answer` |
| 4 | Session cancelled / completed by coach | 401 `Session is not available` | 401 same (`start` too) | 0 results | `test_closed_session_cannot_continue_challenge[cancel, complete]` |
| 5 | Exercise already completed | 409 `Déjà enregistré.` | 409 same (`start` too) | exactly 1 result | `test_completed_exercise_rejects_reveal_and_second_answer` |
| 6 | Second answer, sequential | — | 409 | exactly 1 result | same test |
| 6b | Three concurrent finishing answers (barrier after authorization) | — | `[200, 409, 409]` | exactly 1 result | `test_concurrent_finishing_answers_persist_a_single_result` |
| 6c | Unique-constraint loser | — | 409 | 0 results | `test_unique_result_violation_maps_to_conflict` |
| 7 | Old challenge token after a newer run finished | 409 | 409 (with correct digits) | exactly 1 result | `test_old_challenge_token_cannot_bypass_exercise_state` |
| 8 | Digit Memory not in session (`start`) | — | — | 422; no attempt | `test_start_refused_when_digit_memory_not_in_session` |
| 8b | Signed token pointing at another exercise of the session | 422 | 422 | no attempt | same test |
| — | Tampered token body | 422 `Jeton invalide.` | 422 | 0 results | `test_tampered_token_rejected_for_digit_and_answer` |

Regression proof (mutation check, performed then reverted, file hashes verified identical after restore):

- Restoring the HEAD `challenge_service.py` makes both snapshot-binding tests fail (`digit` returns 200), and makes the concurrency test fail with a real `asyncpg UniqueViolationError` on `test_results_attempt_id_key`.
- Removing both start protections makes all 3 invalid-snapshot tests fail with a stray `in_progress` attempt (the original P2-3 defect).

## 5. Attempt transaction ordering

`action=start` (challenge route):

1. `_find_open_exercise` — `get_progress` (session `in_progress`, participation not withdrawn, exercise in session, not completed). Read-only.
2. `_resolve_digit_runtime_config` — raw JSONB via `session.get` (identity map), strict validation + hash recomputation. Read-only. Invalid → 422, nothing written.
3. `_start_attempt` → `player_access_service.start_exercise` — ordering check, idempotent if already `in_progress`, re-validates the Digit Memory snapshot immediately before `session.add(TestAttempt)`, then commits.
4. `begin_digit_attempt` — HMAC token.

Generic `POST /player/session/exercises/{id}/start` (called by `SessionTestRunner` before the challenge) now applies the same guard for Digit Memory, so an invalid snapshot cannot leave an attempt through either route. Legacy `{}` remains Medium; present-but-invalid is always an explicit 422.

## 6. Hash consistency behaviour

- **Intrinsic check** (`resolve_digit_memory_configuration`): recompute `compute_configuration_hash(slug, difficulty, schema_version, exercise_version, scoring_version, parameters, system_parameters)` from the stored snapshot and compare with stored `configuration_hash`. Edited parameters, edited system parameters, or a forged hash → 422 `configuration_hash incohérent avec la configuration.`
- **Token binding** (`digit` / `answer`): token `configurationHash`, `levels`, `visibleMs` must equal the current snapshot's resolved values → otherwise 422 `Configuration modifiée depuis le début du défi.`
- **Legacy** `{}`: resolved to Medium with the canonical Medium hash at start and at every action → consistent.
- **Tampering**: any body change breaks the HMAC → 422 `Jeton invalide.` (unchanged mechanism).
- Cost: no extra query on `digit` / `answer` — the snapshot is served from the identity map populated by `get_progress`.
- Limit: this is a consistency safeguard, not protection against database compromise (anyone able to write both parameters and a recomputed hash produces a "valid" snapshot).

## 7. Frontend invalid snapshot handling

- Backend adds `configuration_status` to player progress items: `absent` (`{}` / `NULL`), `valid`, `invalid` (projection fails, slug mismatch, schema version, strict parameter model, missing system parameters, or hash mismatch). No raw JSONB, system parameters or internals are exposed (API test asserts `system_parameters` absent).
- `SessionTestRunner` reads the status; for Digit Memory, if `canLaunchDigitMemory(configuration, status)` is false it does **not** call the generic start and renders `DigitMemoryTest`, which shows the existing "Configuration invalide" block.
- `resolveDigitMemoryRuntime(configuration, "invalid")` rejects even when the projection is `null` — no silent fallback to Medium.
- Older backends without the field: presence-based fallback (`null` → `absent`, projection → `valid` + strict client validation).
- A backend 422 on a corrupt snapshot reaches the player as the server's explicit message (not 409, which would trigger navigation).
- The field is additive on all progress items; only Digit Memory consumes it in this phase.

## 8. Restart, replay, token lifetime and signing secret

### Restart policy (unchanged)

| Question | Answer | Evidence |
|----------|--------|----------|
| Repeated `start` | Each call returns a new seed/token; attempt row stays the same (`in_progress`, idempotent) | `test_old_challenge_token_cannot_bypass_exercise_state` |
| Multiple valid tokens coexist? | Yes, while the exercise is open | same test (old token still reveals with 200) |
| Can an earlier token progress? | Yes, until the exercise is completed; then 409 | same test |
| Results persisted more than once? | No — completion check + unique `TestResult.attempt_id`, concurrent losers mapped to 409 | §4 rows 5–7 |
| Score comparability | Affected: a player can abandon a poor run (reload, or "Réessayer" after an error) and restart; only the finishing run is stored, its duration starts at the last `start` | code + UI (`DigitMemoryTest` error phase calls `start` again) |

The UI intentionally allows restart for error recovery. Limiting restarts requires server-side state (attempt counter or active-seed binding on `test_attempts`, i.e. a schema change or cache) — left as an explicit architectural decision for a later phase. Old tokens are **not** revoked and this report does not claim otherwise.

### Token lifetime

- Challenge token: **no own expiry**. Effective lifetime is bounded by the player JWT (`PLAYER_SESSION_TOKEN_HOURS = 4`, enforced on every request) and by live state checks (session `in_progress`, participation, exercise not completed, snapshot binding).
- A bounded `expiresAt` could be added compatibly (optional signed field, absent ⇒ accepted) without changing the algorithm. **Deferred**: it would introduce a new product timeout mid-exercise without a product decision, and with unlimited restarts it adds no security value (a player can always start a fresh token).

### Shared `settings.jwt_secret`

- Used for player/staff JWT (HS256), challenge HMAC, and digit derivation (`unit_float`).
- No cross-protocol forgery: JWT signing input is `header.payload` (contains a dot, 3-part token); challenge MAC covers a dot-free base64url body (2-part token); `unit_float` messages have a distinct `seed:digit-memory:…` format.
- Impact: rotation is coupled (rotating invalidates player sessions and active challenges together); compromise of one is compromise of all.
- Key separation (e.g. derived sub-key) would invalidate active challenge tokens at deploy time → **deferred** to global hardening.

## 9. Test evidence

Environment: disposable PostgreSQL 16 in Docker (`postgres:16-alpine`, container `ccf-test-37d`, `127.0.0.1:55437`, database `ccf_test_37d`), created for this phase, migrated with the existing `alembic upgrade head` (ran from empty `0001 → 0006`, confirming a fresh local database) and seeded with the existing `seed_runner`. `DATABASE_URL`, `JWT_SECRET` (test-only value), `OPENAI_API_KEY=''`, `AI_ANALYSIS_ENABLED=false` were set as process environment variables only; `backend/.env` was not modified and the Neon database was never contacted. The new API tests skip unless the database host is local or `TEST_DB_DISPOSABLE=1`. The container and the environment variables were removed after the runs.

Backend commands run from `backend/` with `.\.venv\Scripts\python.exe -m pytest <target> -q -p no:cacheprovider` (Python 3.14.7). Frontend commands from `frontend/`.

| Gate | Command | Exit | Result | Duration |
|------|---------|------|--------|----------|
| 1 New authorization tests | `pytest tests/test_digit_memory_authorization_api.py` | 0 | 20 passed | 55.86 s |
| 2 Digit Memory unit | `pytest tests/test_cognitive_engines_unit.py` | 0 | 17 passed | 0.52 s |
| 3 Exercise configuration | `pytest tests/test_exercise_configuration.py` | 0 | 76 passed | 0.38 s |
| 4 Digit Memory API integration | `pytest tests/test_player_exercises_api.py` | 0 | 1 passed | 7.30 s |
| 5 Frontend Digit Memory | `npx vitest run unit/digit-memory-runtime.test.ts` | 0 | 14 passed | 2.05 s |
| 6 Full frontend | `npm test` | 0 | 25 files, 255 passed | 9.67 s |
| 7 ESLint | `npm run lint` | 0 | 0 errors, 5 warnings (was 6; none in Digit Memory files) | 47.7 s wall |
| 8 TypeScript | `npx tsc --noEmit` | 0 | no errors | 9.1 s wall |
| 9 Full backend | `pytest` (all) | 0 | 183 passed, 1 skipped (`test_ai_report_e2e`: needs real OpenAI, intentionally disabled) | 108.45 s |

Also: `ruff check` on all changed backend modules and tests → all checks passed. Baseline before changes: `test_player_exercises_api.py` 1 passed on the same disposable database.

Remaining lint warnings (unchanged, out of scope): `HomeDemoVideo.tsx:40`, `CoachSignOutButton.tsx:20`, `DualTargetTrackingTest.tsx:38/460/485`.

## 10. Remaining risks

### P0

None.

### P1

- **Unlimited restarts / score comparability** (pre-existing, product + architecture decision; needs server-side state).

### P2

- No dedicated challenge-token expiry (bounded by the 4 h player JWT and live state checks).
- Shared signing secret for JWT and challenge HMAC (no cross-protocol forgery; coupled rotation).
- Concurrent generic `start` calls can still hit the `TestAttempt` unique constraint unmapped (pre-existing, shared by all exercises, not Digit Memory specific).
- `configuration_status` is computed for all exercises but only consumed by Digit Memory; other exercises still treat a corrupt snapshot projected as `null` like legacy (their phases).
- Hash safeguard does not protect against an attacker with database write access.
- `gap_ms` remains a client-side presentation delay (by design).

## 11. Confirmations

- No production database access or writes; Neon never contacted (all DB tests on the local disposable container).
- No migrations created; no schema change; no new table, cache or challenge-state store.
- No deployment.
- No V1 change (`football-vision-lab`, `dream_care`).
- HMAC algorithm, canonical profiles, scoring and `digit-memory-1` format, API request contract unchanged.
- Dual Target engine untouched; Phase 3.8 and global hardening not started.

**STOP.** Awaiting explicit authorization.
