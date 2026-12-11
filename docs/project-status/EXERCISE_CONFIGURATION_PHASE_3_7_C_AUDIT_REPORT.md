# Exercise Configuration — Phase 3.7-C — Final Independent Audit (Digit Memory)

Scope: security, runtime and regression audit of the Digit Memory server-authoritative configuration introduced in Phase 3.7-B.
Mode: **READ-ONLY**. Evidence comes from source reading and test execution performed during this audit; the 3.7-B report is not used as proof.

Evidence markers:

- **CONFIRMED** — verified by reading current source and/or by an executed test in this audit.
- **NOT TESTED** — no executed test covers it; behaviour may be correct by code reading but is not proven by a test.
- **INFERRED** — deduced from code reading only, not executed.

---

## 1. Verdict

**GO WITH CONDITIONS**

- No P0 finding.
- The configuration trust boundary is correct: the browser cannot impose `levels` / `visible_ms` / `gap_ms`; they are resolved server-side from the raw `session_exercises.configuration` JSONB and sealed in the HMAC token (CONFIRMED).
- Conditions before treating Digit Memory as production-hardened:
  1. Add the missing authorization / replay / invalid-snapshot tests at service or API level (P1-2).
  2. Product decision on unlimited `start` restarts (P1-1, pre-existing, requires server-side state — out of scope of a stateless fix).

---

## 2. Verified implementation findings

| # | Item | Evidence | Status |
|---|------|----------|--------|
| I-1 | Config resolved from **raw JSONB**, not the public projection | `challenge_service.py` L51–73 (`_load_raw_session_exercise_configuration` → `SessionExerciseRepository.get_by_id` → `resolve_digit_memory_configuration`) | CONFIRMED (code) |
| I-2 | `None` / `{}` → legacy Medium (levels 3..10, 800 ms, 300 ms) with Medium hash | `digit_configuration.py` L41–58; test `test_resolve_digit_configuration_legacy_empty` PASSED | CONFIRMED |
| I-3 | Easy / Medium / Hard snapshots resolve to canonical values | test `test_resolve_digit_configuration_profiles` PASSED; `test_all_profiles_resolve[*-digit-memory]` PASSED | CONFIRMED |
| I-4 | Invalid snapshot (wrong slug, version, difficulty, missing params, missing hash, non-mapping) rejected with `ValidationError` | `digit_configuration.py` L62–112; test `test_resolve_digit_configuration_rejects_invalid` PASSED (subset: bad slug, bad version, missing levels, corrupt partial) | CONFIRMED (subset) / others INFERRED |
| I-5 | Token carries `sessionPlayerId`, `sessionId`, `sessionExerciseId`, `configurationHash`, `levels`, `visibleMs`, `seed` | `digit_memory.py` L83–128 (L108–111) | CONFIRMED (code) |
| I-6 | Rate-limit uses token `visibleMs`, slack 0 ms, first digit of a level not rate-limited | `digit_memory.py` L146–147; tests `test_digit_memory_visible_ms_rate_limit[easy-1000/medium-800/hard-550]` PASSED | CONFIRMED |
| I-7 | Ladder end uses token levels; Easy stops after level 7 | `digit_memory.py` L223; test `test_digit_memory_easy_ladder_stops_at_seven` PASSED | CONFIRMED |
| I-8 | `stop_on_fail` always true | `digit_memory.py` L222–223; test `test_digit_memory_wrong_answer_finishes` PASSED | CONFIRMED |
| I-9 | Medium full ladder unchanged (3..10) | test `test_digit_memory_full_ladder_then_finish` PASSED; `test_medium_matches_observed_defaults[digit-memory-expected6]` PASSED | CONFIRMED |
| I-10 | Scoring unchanged (`digit-memory-1`, score = `maximumDigitsMemorized`) | `digit_memory.py` L165–186 | CONFIRMED (code) |
| I-11 | Frontend timing from resolved config; no 800/300 literals in the runtime path | `DigitMemoryTest.tsx` `playLevel` uses `visibleMs` / `gapMs`; `unit/digit-memory-runtime.test.ts` 8 tests PASSED | CONFIRMED |
| I-12 | Frontend sends no config parameters to the API | `challenge-engines.service.ts` bodies are `{action}`, `{action, token}`, `{action, token, answer}` | CONFIRMED (code) |
| I-13 | Dual Target untouched | `test_dual_target_grade_and_advance` PASSED; Dual Target branch of `challenge_service.py` not modified in 3.7-B scope | CONFIRMED (test) |
| I-14 | `gap_ms` is not enforced server-side (only `visibleMs` window) | `digit_memory.py` L146 | CONFIRMED (code) — by design, see P2-6 |

---

## 3. Token security evidence

| Property | Evidence | Status |
|----------|----------|--------|
| HMAC-SHA256 signature, constant-time compare | `challenge_token.py` (`sign_challenge` / `read_challenge` with `hmac.compare_digest`); unchanged in 3.7-B | CONFIRMED (code) |
| Malformed / wrong-secret token rejected | `test_challenge_token_roundtrip` PASSED (tamper / wrong secret → `None`) | CONFIRMED |
| `levels` / `visibleMs` cannot be modified by client | Fields are inside the signed body (`digit_memory.py` L108–111); any change breaks MAC → `read_challenge` returns `None` | CONFIRMED (code + roundtrip test); field-level tamper test NOT TESTED |
| Digits never stored in token | Token holds `seed` only; digits derived via `unit_float(secret, "{seed}:digit-memory:{level}:{index}")` (`digit_memory.py` L59) | CONFIRMED (code) |
| Token body is readable (base64url, not encrypted) | Body exposes seed, levels, visibleMs, hash; seed is useless without server secret | CONFIRMED (code) — acceptable |
| No `system_parameters`, secret, or digit sequence exposed in responses | `begin` / `reveal` / `answer` responses contain `token`, current `digit` only after reveal, counters | CONFIRMED (code) |
| Token expiry | **None** in challenge token; bounded only by player JWT `exp` and session/exercise state checks | CONFIRMED (code) — P2-1 |
| One-time use | **Not provided** (stateless). Not claimed. | CONFIRMED (code) — see §6 |
| `configurationHash` verification | Signed but never re-compared to DB snapshot nor recomputed from parameters | CONFIRMED (code) — P2-2 |
| Secret source | `challenge_secret()` → `jwt_secret` (shared with player JWT) | CONFIRMED (code) — pre-existing, P2-7 |

---

## 4. Authorization matrix

Checks performed by `_assert_digit_token_authorized` (`challenge_service.py` L76–121) on `digit` and `answer`; `start` relies on `_resolve_open_exercise` (L25–48).

| Scenario | Expected | Code path | Code status | Test status |
|----------|----------|-----------|-------------|-------------|
| No / invalid Bearer player JWT | 401 | presentation deps (`PlayerSessionPrincipal`) | CONFIRMED (code) | NOT TESTED in this audit |
| Token signed for another `sessionPlayerId` | 422 "Jeton invalide." | L88–89 | CONFIRMED (code) | **NOT TESTED** |
| Token for another `sessionId` | 422 | L90–91 | CONFIRMED (code) | **NOT TESTED** |
| `sessionExerciseId` missing / not UUID | 422 | L93–99 | CONFIRMED (code) | **NOT TESTED** |
| `sessionExerciseId` not in player's session / not digit-memory | 422 | L108–117 | CONFIRMED (code) | **NOT TESTED** |
| Session not `IN_PROGRESS` (closed / cancelled) | auth error | `get_progress` → `_load_participation` (L102–107) | CONFIRMED (code) | **NOT TESTED** |
| Player withdrawn | auth error | same | CONFIRMED (code) | **NOT TESTED** |
| `digit` / `answer` after exercise completed | 409 | L118–119 | CONFIRMED (code) | **NOT TESTED** |
| `start` after completion | 409 | L39–40 | CONFIRMED | Covered by `test_player_exercises_api.py` — **NOT EXECUTED** in this audit (DB-writing, see §7) |
| Final persist re-checks principal | 422 | L243–248 and `_persist_result` L132–152 | CONFIRMED (code) | Happy path only (DB test, not executed) |
| Kind ≠ `digit-memory` (e.g. Dual Target token) | 422 | L85–86 | CONFIRMED (code) | **NOT TESTED** |

---

## 5. Snapshot integrity matrix

| Raw `configuration` value | Backend `start` | Frontend (via projection) | Status |
|---------------------------|-----------------|---------------------------|--------|
| `NULL` | legacy Medium | `null` → legacy Medium | CONFIRMED (code + unit) |
| `{}` | legacy Medium | `null` → legacy Medium | CONFIRMED (unit) |
| Valid Easy / Medium / Hard | canonical values sealed in token | strict resolver → same values | CONFIRMED (unit backend + frontend) |
| Wrong slug | 422 at `start` | projection likely `null` → frontend shows legacy waits, then API error | backend CONFIRMED (unit); UX INFERRED — P2-4 |
| Wrong `schema_version` | 422 | same | backend CONFIRMED (unit) |
| Invalid difficulty | 422 | same | INFERRED (code L90) — NOT TESTED |
| Missing / extra / out-of-bounds parameter | 422 (Pydantic strict) | same | missing CONFIRMED (unit); bounds INFERRED |
| Missing / blank `configuration_hash` | 422 | same | INFERRED (code L110–112) — NOT TESTED |
| Hash present but **not matching parameters** | **accepted** | accepted | CONFIRMED (code) — P2-2 |
| Non-dict JSONB (list / scalar) | 422 | `null` | INFERRED (code L63–64) — NOT TESTED |
| Snapshot modified after session start | Not possible through API (draft-only mutation, previous phases) | — | INFERRED — not re-verified in this audit |

Side effect: on an invalid snapshot, `start` has already committed the attempt as `in_progress` (`_resolve_open_exercise` L41–47 runs before `_resolve_digit_runtime_config` L202). CONFIRMED (code) — P2-3.

---

## 6. Replay / concurrency analysis

| Scenario | Behaviour | Status |
|----------|-----------|--------|
| Unlimited `start` | Each `start` issues a fresh seed/token; previous runs are not invalidated. Player can abandon a bad run and restart; `startedAt` resets. Only the finished run persists. | CONFIRMED (code) — **P1-1, pre-existing** |
| Replay of an old `digit` token | Re-reveals the same digit (rate-limit computed against that token's old `lastDigitAt`). Player can re-view digits of the current level. | INFERRED (code L131–162) — inherent to stateless design |
| Replay of an `answer`-phase token after a correct answer | Re-grades same level; returns a new advanced token; no persistence unless finished. Gives no score advantage over the legitimate path. | INFERRED |
| Answer after completion with any old token | 409 via `_assert` L118 | CONFIRMED (code) — NOT TESTED |
| Two concurrent finishing answers | Both may pass `_assert`; `complete_exercise` checks completion/`existing_result`; final backstop is unique `TestResult.attempt_id`. An `IntegrityError` is **not mapped** (no `IntegrityError` handler under `backend/app`) → likely 500 for the losing request; no duplicate row. | INFERRED — P2-5 |
| Recording digits client-side | Digits are returned in plaintext per reveal; a modified client can record them. Cannot be prevented server-side. | INFERRED — accepted threat model |
| One-time token claim | Not claimed anywhere. Correct. | CONFIRMED |

---

## 7. Regression test results

All commands executed during this audit on the current working tree.

| # | Directory | Command | Exit | Result | Duration |
|---|-----------|---------|------|--------|----------|
| T-1 | `backend` | `.\.venv\Scripts\python.exe -m pytest tests/test_cognitive_engines_unit.py tests/test_exercise_configuration.py -v --tb=short -p no:cacheprovider` | 0 | **88 passed**, 0 failed, 0 skipped (12 cognitive engines + 76 exercise configuration) | 0.76 s pytest / 3.4 s wall |
| T-2 | `frontend` | `npm test` | 0 | **25 files, 249 tests passed**, incl. `unit/digit-memory-runtime.test.ts` (8) | 12.95 s |
| T-3 | `frontend` | `npm run lint` | 0 | 0 errors, 6 warnings (see below) | included in 75.6 s combined wall |
| T-4 | `frontend` | `npx tsc --noEmit` | 0 | no errors | included in 75.6 s combined wall |

Lint warnings (none are errors): `HomeDemoVideo.tsx:40`, `CoachSignOutButton.tsx:20`, `DigitMemoryTest.tsx:84` (`_sessionPlayerId` unused), `DualTargetTrackingTest.tsx:38/460/485`. Only `DigitMemoryTest.tsx:84` concerns Digit Memory (cosmetic).

**Not executed (by rule "Do not modify database schemas or data"):**

- `backend/tests/test_player_exercises_api.py::test_digit_memory_challenge_persists_result` — inserts staff, session, attempt and result rows in the configured database.
- Remaining DB-backed backend suites (`test_sessions_api.py`, `test_alembic_migrations.py`, `test_ai_report_e2e.py`, `test_dual_target_soak.py`, …).

These are reported as **NOT EXECUTED**, not as passed. They can be run on an explicitly authorized disposable test database.

---

## 8. Missing tests

| Missing test | Level | Priority |
|--------------|-------|----------|
| Cross-player token (`sessionPlayerId` mismatch) on `digit` and `answer` | service / API | P1 |
| Cross-session token (`sessionId` mismatch) | service / API | P1 |
| Token with foreign / non-digit `sessionExerciseId` | service / API | P1 |
| Session closed / cancelled → `digit` / `answer` refused | API | P1 |
| Withdrawn player → refused | API | P1 |
| `digit` / `answer` after completion → 409 | API | P1 |
| Double finishing answer (sequential and concurrent) → one row, controlled status | API | P1 |
| Invalid snapshot in DB → `start` refused (and attempt side-effect documented) | API | P1 |
| Field-level tamper of `levels` / `visibleMs` in token body | unit | P2 |
| Invalid difficulty, missing hash, non-dict JSONB in resolver | unit | P2 |
| Easy / Hard end-to-end start via API (token carries profile values) | API | P2 |
| Frontend: invalid configuration renders the blocking UI in `DigitMemoryTest` (component level) | frontend | P2 |

---

## 9. Findings

### P0

None.

### P1

- **P1-1 — Unlimited restarts (pre-existing).** `start` is idempotent on the attempt but issues a new seed each call; a player can discard unfavourable runs. Evidence: `challenge_service.py` L198–213, `_resolve_open_exercise` L25–48. CONFIRMED (code). Fix requires server-side state (attempt counter / active seed binding) → architectural decision, out of 3.7 scope.
- **P1-2 — Authorization / replay requirements not covered by tests.** All rows marked NOT TESTED in §4, §6 and §8. Code paths exist and look correct (CONFIRMED by code), but no executed test proves them.

### P2

- **P2-1 — No challenge-token expiry.** Bounded by player JWT `exp` and session state. CONFIRMED (code).
- **P2-2 — `configurationHash` not verified.** Neither recomputed from parameters nor compared to DB at `digit` / `answer`. Tamper-proof thanks to HMAC, but a corrupted snapshot with consistent params and a wrong hash is accepted. CONFIRMED (code).
- **P2-3 — Attempt committed before config validation.** Invalid snapshot leaves an `in_progress` attempt. CONFIRMED (code L41 vs L202).
- **P2-4 — Projection masks corruption.** Corrupt snapshot → public projection `null` → frontend legacy waits, backend 422 at `start` → generic error instead of the controlled invalid-config block. Security-safe, UX-degraded. INFERRED.
- **P2-5 — Concurrent finish → unmapped `IntegrityError`.** Likely 500 on the losing request; data integrity preserved by unique `attempt_id`. INFERRED.
- **P2-6 — `gap_ms` client-only.** Server only enforces the `visibleMs` window. By design (gap is a presentation delay). CONFIRMED (code).
- **P2-7 — Challenge secret = `jwt_secret` (pre-existing).** Key separation would be preferable. CONFIRMED (code).
- **P2-8 — Lint warning `DigitMemoryTest.tsx:84` unused `_sessionPlayerId`.** Cosmetic. CONFIRMED (T-3).

---

## 10. Minimal remediation plan (not executed)

1. **Tests first (P1-2):** add service-level tests calling `_assert_digit_token_authorized` with forged-but-signed tokens (cross-player, cross-session, foreign exercise, wrong kind), plus API tests on a disposable DB for closed session, withdrawn player, post-completion and double answer.
2. **P2-3:** resolve and validate the configuration before `start_exercise` in the `start` branch (read-only resolution, then start).
3. **P2-5:** catch `IntegrityError` in `_persist_result` and map to `ConflictError("Déjà enregistré.")`.
4. **P2-2:** in `resolve_digit_memory_configuration`, recompute the canonical hash from parameters and reject mismatch (no HMAC change).
5. **P2-1:** optional `expiresAt` field in the signed body, checked in `reveal` / `answer` (no algorithm change).
6. **P1-1:** separate design decision (server-side attempt/seed binding); requires schema or cache → needs explicit authorization.
7. **P2-4 / P2-7 / P2-8:** defer to global hardening.

---

## 11. Non-modification confirmation

- No application code, test, schema, migration, data, deployment, V1 file, or Dual Target code was modified during this audit.
- No DB-writing test was executed; no Neon / database write performed.
- Pre-existing working-tree changes preserved: `git status --porcelain` after test runs lists the same pre-existing modified/untracked set (93 tracked files changed, unchanged by this audit); a filesystem scan of `backend/app`, `backend/tests`, `frontend/components`, `frontend/lib`, `frontend/unit` found **no file modified in the 3 hours preceding the check**.
- pytest ran with `-p no:cacheprovider`; vitest / eslint / tsc wrote no tracked artifacts.
- Only file created: `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_7_C_AUDIT_REPORT.md`.

**STOP.** Findings are not fixed. Phase 3.8 not started. Awaiting explicit authorization.
