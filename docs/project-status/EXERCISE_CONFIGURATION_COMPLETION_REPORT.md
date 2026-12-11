# Exercise Configuration — Completion Sprint Report

Date: 2026-12-11
Scope: football-vision-test (V2) only. V1 (`football-vision-lab`, `dream_care`) untouched.
No migration, no deployment, no production/demo database access. All DB tests ran on a
throw-away local Docker Postgres (`127.0.0.1:55438`, removed afterwards).

## Verdict

**COMPLETE WITH LIMITATIONS**

All 8 exercises resolve a server-side snapshot, inject it at runtime, keep Medium equal to the
historical behaviour, keep legacy `{}` sessions working, and now refuse invalid snapshots
(server and client). Remaining limitations are content/engine limits (Football Visual Scanning
sequence classification, Sequential Visual Search fixed at 50), not integration gaps.

## 1. Final status of the 8 exercises

| Exercise | Profiles E / M / H (key values) | Runtime source of truth | Invalid snapshot | Status |
|---|---|---|---|---|
| reaction-time | attempts 8/10/12; delay 2000–5000 / 1500–4000 / 1000–2500 ms | client resolver | blocked (new generic guard) | Complete |
| peripheral-vision | duration 40/30/25 s; visible 700/500/300 ms | client resolver | blocked (new generic guard) | Complete |
| visual-memory | targets 3/5/7; memorize 2200/1500/1000 ms; grid 5×5 | client resolver | blocked (new generic guard) | Complete |
| visual-tracking | items 20/30/40; speed .08–.16 / .12–.25 / .18–.35 | client resolver | blocked (new generic guard) | Complete |
| football-visual-scanning | time limit 16/12/8 s; same 9 sequences | client resolver | blocked (new generic guard) | Complete with limitation |
| sequential-visual-search | total_numbers 50/50/50 | client resolver | blocked (new generic guard) | Complete with limitation |
| digit-memory | levels 3–7 / 3–10 / 3–10; visible 1000/800/550 ms | server (HMAC challenge) | blocked (3.7-D) | Complete |
| dual-target-tracking | 3 / 5 / 5 levels; max objects 10/14/14; highlight 2500/2000/1400 ms | server (HMAC challenge) | blocked (this sprint) | Complete |

Common to all 8 (verified in code):
- **Coach boundary**: coach may only send keys declared configurable; values are validated by the
  strict per-exercise Pydantic model; system keys are rejected
  (`resolver.resolve_configuration`, "system-controlled and cannot be overridden").
- **System parameters**: stored in the snapshot, never projected
  (`configuration_projection.project_session_exercise_configuration` omits them).
- **Legacy `{}` / NULL**: status `absent`; client runners use the historical constants; the two
  server engines use the Medium profile (identical to the historical ladder).
- **Scoring / result formats**: unchanged (`digit-memory-1`, `dual-target-1`, existing client
  scoring builders). No scoring code was modified.

## 2. Work done in this sprint

### 2.1 Dual Target Tracking (priority)

The working tree already contained an uncommitted Dual Target integration (preserved). Completed:

- Fixed `dual_configuration._legacy_medium`: frozen registry mapping passed to the strict model
  → now `deep_thaw(...)` (unit test `test_resolve_dual_configuration_legacy_matches_medium_engine`
  was failing, now passes).
- Token binding: `begin_dual_attempt` adds `sessionExerciseId` and `configurationHash`
  (HMAC algorithm unchanged; older tokens without these fields remain accepted and play the
  historical ladder they embed).
- Submit-time authorization (`challenge_service._assert_dual_token_authorized`), run on **every**
  submit before grading: token kind, player, session, exercise in session, exercise not completed,
  and — for bound tokens — configuration hash, ladder and highlight duration equal to the current
  snapshot.
- `IntegrityError` on result persistence → 409 `Déjà enregistré.`
- Generic start (`player_access_service.start_exercise`) validates the Dual snapshot before
  creating the attempt.
- Engine limit honoured: max 14 objects; 16 is **rejected, never clamped**
  (`DualLevelSpec.objects le=14`, `dual_target.coerce_levels`). Hard profile last level is 14.
- Medium equals the historical engine exactly (`DUAL_LEVELS`, highlight 2000 ms) — asserted at
  unit and API level.
- Frontend: hooks in `DualTargetTrackingTest` are all declared before the invalid early return
  (verified); removed unused `_sessionPlayerId` prop destructuring (lint).

### 2.2 Global audit finding — reproducible defect fixed

For the 6 client-side exercises, a snapshot the server classifies as `invalid` could still run:
- params edited in range without re-hashing → client resolver accepts them;
- partially corrupt snapshot → projection `null` → client silently ran legacy Medium.

Fix (no change to any exercise engine, resolver or scoring):
- Backend: generic start refuses `configuration_status == "invalid"` with 422
  `Configuration d'exercice invalide.`; no attempt is created.
- Frontend: `invalidConfigurationBlockMessage` (`lib/sessions/player-v2.ts`) used by
  `SessionTestRunner` to show a blocking state before any start call. Digit/Dual keep their
  own invalid UI.

### 2.3 Football Visual Scanning — classification audit

Objective characteristics computed from `sequences.json` (no content changed):

| Sequence | Challenge | Answer margin (m) | Players < 10 m of ball |
|---|---|---|---|
| g1-1154 | closest | 4.81 | 7 |
| g1-3687 | defender | 1.21 | 3 |
| g1-7163 | free | 4.10 | 1 |
| g1-8919 | closest | 6.00 | 4 |
| g1-13549 | defender | 1.24 | 1 |
| g1-14854 | free | 5.23 | 7 |
| g1-15930 | closest | 1.71 | 5 |
| g1-20667 | defender | 2.78 | 3 |
| g1-21390 | free | 20.09 | 7 |

All 9 have 22 players; 3 sequences per challenge type. Metrics are computable, but:
- no validated evidence links margin/density to perceived difficulty;
- subsets (e.g. 3 per level) would change question count, breaking comparability of
  historical results.

Decision: keep the 9 sequences for all levels; difficulty varies by time limit (16/12/8 s).
**Proposed content task**: author/curate ≥ 9 sequences per level, pilot-test difficulty with
players, then version the content pack (`content_version`) and scoring comparability rules.

### 2.4 Sequential Visual Search — audit

50 is hard-wired in the ring layout (`1+6+12+15+16`), the engine end condition and result
validation (`result.ts` rejects `totalNumbers !== 50`). Varying the total requires an engine and
result-format change, out of scope. Kept 50 for all levels with the existing explicit limitation.

## 3. Files modified (this sprint)

Backend
- `app/modules/cognitive_engines/application/dual_configuration.py` (legacy fix)
- `app/modules/cognitive_engines/dual_target.py` (token binding fields)
- `app/modules/cognitive_engines/application/challenge_service.py` (Dual authz, 409 mapping)
- `app/modules/test_sessions/application/player_access_service.py` (Dual + generic start guards)
- `app/modules/test_sessions/application/configuration_projection.py` (shared error detail)
- `tests/test_dual_target_authorization_api.py` (new)
- Formatting only (`ruff format`): `digit_configuration.py`, `configuration_projection.py`,
  `tests/test_digit_memory_authorization_api.py`, `challenge_service.py`, `dual_configuration.py`

Frontend
- `lib/sessions/player-v2.ts` (`invalidConfigurationBlockMessage`)
- `components/sessions/SessionTestRunner.tsx` (generic invalid block)
- `components/tests/DualTargetTrackingTest.tsx` (unused prop)
- `unit/player-v2.test.ts` (4 tests)

Pre-existing uncommitted work preserved and completed: Dual schema/profile, `dual_target.py`
ladder support, frontend Dual runtime config, motion/present/service changes, Dual unit tests,
plus the Phase 3.7-D Digit Memory changes.

## 4. Test results (executed)

| Gate | Result |
|---|---|
| Backend unit (`test_cognitive_engines_unit.py`, `test_exercise_configuration.py`) | 98 passed (baseline: 1 failed / 97 passed) |
| Dual Target API (`test_dual_target_authorization_api.py`) | 44 passed |
| Focused API (Dual + Digit + player exercises + sessions) | 73 passed |
| Backend full suite (disposable DB) | **232 passed, 1 skipped** (real OpenAI E2E — AI disabled by design) |
| Frontend Vitest full | **26 files, 263 passed** |
| `tsc --noEmit` | 0 errors |
| ESLint | 0 errors, 4 pre-existing warnings in untouched files |
| Ruff check / format check | all passed / 167 files formatted |

Mutation checks (temporarily reverted, then restored):
- Dual submit authorization disabled → 5 Dual API tests fail.
- Generic invalid guard disabled → exactly the 12 invalid cases fail (6 exercises × 2 corruptions).

An earlier full run in the same sprint showed 207 passed / 2 skipped (second skip: one Docker
Alembic test, which passes in isolation and passed in the final run).

## 5. Remaining limitations

1. Football Visual Scanning: Easy/Hard use the same 9 sequences (time limit only).
2. Sequential Visual Search: total fixed at 50 for all levels.
3. Dual Target Hard is capped at 14 objects (engine limit); Hard is denser via speed and shorter
   highlight, not more objects than Medium's maximum.
4. Challenge tokens are stateless: two concurrently valid tokens may exist while an exercise is
   open (single result still enforced by state checks + unique constraint). Unchanged from 3.7-D.
5. Client-side exercises remain client-scored (pre-existing architecture).
6. **Coach UI cannot choose a difficulty.** `CreateSessionDialog.tsx:162` sends only
   `exercise_ids`; the backend defaults every exercise to Medium
   (`session_service.py` ~180–193). Easy/Hard are fully supported by the API and runtimes but are
   reachable only via direct API calls. Not changed in this sprint (UI feature, not an
   integration defect).
7. `frontend/lib/tests/results/authorize.ts` validates results against Medium constants
   (10 reaction attempts, 12 000 ms scanning limit). It would reject Easy/Hard results, but it is
   currently imported only by `unit/result-presentation.test.ts` (no runtime caller). Latent;
   must be made configuration-aware before any reuse.
8. Football Visual Scanning records a miss as `responseMs = time_limit_ms`, so average response
   time is not comparable across difficulties (score is correctness-only; `scoring_version`
   unchanged). Compare response-time metrics within one difficulty only.
9. Digit Memory `LIMITATIONS` text (`schemas/digit_memory.py:110-111`) still says the frontend
   hardcodes display waits (fixed in 3.7-B). The text is copied into snapshots but is not part of
   the hash; a wording fix is safe but was left for review.

## 6. Product decisions needed

1. **Dual Hard 16 → 14 objects.** Committed `v.02.04` declared Hard up to 16 objects. Any
   persisted Hard Dual snapshot with 16 objects is now `invalid` and blocked (previously the
   engine silently ignored it). Before deployment, run a read-only count of such snapshots on
   staging/production and decide: recreate those sessions, or accept the block.
2. **Invalid snapshots on client-side exercises** are now blocked instead of running. Same
   read-only pre-deployment check recommended (`configuration_status = invalid` count).
3. **Add a per-exercise difficulty selector to the coach session dialog** (limitation 6). Without
   it, every UI-created session is Medium and Easy/Hard profiles are unused in practice.
4. Approve the Football Visual Scanning content task (§2.3) and decide whether Sequential Visual
   Search density should become an engine roadmap item.

Stopping here for review.
