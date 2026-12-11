# EXERCISE CONFIGURATION — PHASE 2 REPORT

**Date :** 2026-12-04  
**Périmètre :** Cognitif Connexion Foot V2 TEST only — Session Snapshot backend  
**Statut :** Terminé — STOP avant Phase 3

---

## 1. Executive summary

Phase 2 intègre le Configuration Core backend dans le cycle de vie des séances :

- compat rétro avec `exercise_ids`
- nouveau contrat `exercises[]` configuré
- résolution obligatoire via `resolve_configuration()`
- persistance atomique d’un snapshot historique complet dans `session_exercises.configuration`
- projection sûre du snapshot dans les réponses staff / dashboard / player progress
- conservation des règles `draft` only et des permissions existantes

Cette phase **ne modifie pas** l’exécution des exercices, le scoring, les engines challenge, le RNG ou le frontend.

---

## 2. Exact files created and modified

### Created

| Path | Role |
|---|---|
| `backend/app/modules/test_sessions/application/configuration_projection.py` | Projection API sûre des snapshots persistés |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_2_REPORT.md` | Rapport Phase 2 |

### Modified

| Path | Role |
|---|---|
| `backend/app/modules/exercise_configuration/application/resolver.py` | `to_snapshot_dict()` publie `slug` |
| `backend/app/modules/test_sessions/application/schemas.py` | Contrats create/replace rétrocompatibles + réponses enrichies |
| `backend/app/modules/test_sessions/application/session_service.py` | Résolution / persistance atomique / sérialisation |
| `backend/app/modules/test_sessions/application/player_access_service.py` | Projection snapshot dans la progression joueur |
| `backend/app/modules/test_sessions/infrastructure/repositories.py` | `SessionExerciseCreate` + persistance configuration JSONB |
| `backend/tests/test_sessions_api.py` | Intégration Phase 2 |
| `docs/project-status/EXERCISE_CONFIGURATION_ARCHITECTURE.md` | Bandeau de statut mis à jour |

### Intacts

- Frontend (`frontend/**`)
- Engines d’exercices
- Scoring
- HMAC / challenge flows
- Alembic / DB schema
- V1 (`football-vision-lab`, `dream_care`)

---

## 3. Request contract and legacy compatibility

### Format A — Legacy

Toujours supporté :

```json
{
  "player_ids": ["..."],
  "exercise_ids": ["uuid-1", "uuid-2"]
}
```

Comportement :

- chaque exercice est transformé côté backend en sélection configurée `medium`
- `resolve_configuration(slug, "medium", {})`
- snapshot complet persisté
- ordre d’origine conservé

### Format B — Configured

Nouveau format supporté :

```json
{
  "player_ids": ["..."],
  "exercises": [
    {
      "cognitive_test_id": "uuid-1",
      "difficulty": "easy",
      "parameters": {}
    }
  ]
}
```

Validation :

- `exercise_ids` **ou** `exercises`, jamais les deux
- duplication rejetée dans les deux formats
- `difficulty` typé via enum `Difficulty`
- `parameters` strictement validés par le resolver Phase 1 / 1.1

---

## 4. Resolver integration

Le module session ne duplique aucune logique de profil.

Pipeline :

1. normaliser la requête en `ConfiguredSessionExerciseRequest[]`
2. charger les `CognitiveTest` actifs référencés
3. utiliser `test.slug`
4. appeler `resolve_configuration(slug, difficulty, parameters)`
5. sérialiser via `to_snapshot_dict()`
6. ajouter `resolved_at` côté backend
7. persister dans `session_exercises.configuration`

Code clé :

- `test_sessions/application/session_service.py`
- `exercise_configuration/application/resolver.py`

---

## 5. Snapshot JSON structure

Persisté en JSONB dans `session_exercises.configuration` :

```json
{
  "schema_version": 1,
  "exercise_version": "1.0.0",
  "scoring_version": "visual-tracking-1",
  "slug": "visual-tracking",
  "difficulty": "medium",
  "parameters": {},
  "system_parameters": {},
  "configuration_hash": "...",
  "limitations": [],
  "resolved_at": "2026-12-04T22:00:00+00:00"
}
```

Notes :

- `resolved_at` est généré côté backend en UTC aware ISO string
- `resolved_at` **n’entre pas** dans le hash canonique
- le hash stocké est exactement celui du resolver Phase 1

---

## 6. Transaction behavior

### Create session

- validation joueurs + exercices + résolution avant persistance des `SessionExercise`
- un seul `commit()` pour la création de séance et des snapshots
- si un exercice est invalide, la requête échoue sans séance partielle validée

### Replace exercises

- résolution complète avant remplacement
- persistance via `SessionExerciseRepository.replace_for_session(...)`
- un seul `commit()`
- `session.expire_all()` après commit pour recharger l’état final et éviter une collection stale en mémoire

Test de rollback :

- invalid second exercise on create
- invalid replace leaves original ordered list unchanged

---

## 7. Draft-only locking

Les règles existantes sont conservées :

- `draft` : remplacement autorisé
- `in_progress` : rejet
- `completed` : rejet
- `cancelled` : rejet

Aucun assouplissement côté backend.

---

## 8. Read API changes

Réponses enrichies :

- `SessionExerciseResponse.configuration`
- `SessionDashboardExercise.configuration`
- `PlayerExerciseProgressItem.configuration`

Projection volontairement sûre :

- exposés : `slug`, versions, `difficulty`, `parameters`, `configuration_hash`, `resolved_at`
- non exposés : `system_parameters`, coefficients de scoring, secrets, détails internes

Les réponses historiques avec `configuration = {}` (ou `None`) renvoient `configuration: null`.

---

## 9. Authorization checks

Les règles d’autorisation existantes sont conservées :

- `sessions.manage` requis pour create / replace / lifecycle mutations
- scoping coach / team inchangé
- admin inchangé
- player routes inchangées côté écriture
- lecture dashboard / session inchangée

Les tests existants de cross-coach / IDOR restent verts.

---

## 10. Historical compatibility behavior

- aucune re-résolution d’une séance historique à partir des defaults courants
- aucune conversion silencieuse en `medium`
- `{}` historique reste lisible et projeté en `null`
- aucun changement sur `test_results.result_data`
- aucun backfill automatique

---

## 11. Test coverage and exact results

### Targeted quality pass

```text
ruff check app/modules/test_sessions app/modules/exercise_configuration tests/test_sessions_api.py tests/test_exercise_configuration.py tests/test_player_exercises_api.py
All checks passed!

ruff format --check app/modules/test_sessions app/modules/exercise_configuration tests/test_sessions_api.py tests/test_exercise_configuration.py tests/test_player_exercises_api.py
39 files already formatted

python -m pytest tests/test_sessions_api.py tests/test_exercise_configuration.py -q
84 passed in 257.05s
```

### Full backend suite

```text
python -m pytest -q
149 passed, 3 skipped in 929.92s (0:15:29)
```

### New Phase 2 coverage highlights

- legacy create → medium snapshots persisted
- configured create → independent profiles + overrides + hash equality
- mixed formats rejected
- unknown/system override/strict-type validation rejected
- invalid replacement preserves original exercise list
- historical `{}` configuration readable as `null`
- player progress returns safe projected snapshot

---

## 12. Ruff results

All checks passed after import cleanup.

---

## 13. Database safety confirmation

- `session_exercises.configuration` JSONB already existed and was reused
- no schema change required
- tests use the repository’s existing V2 TEST integration strategy guarded by environment-based DB config
- no destructive SQL, no reset, no manual production data mutation

---

## 14. No migration confirmation

No Alembic revision created. No new tables. No column changes.

---

## 15. No frontend/runtime/engine changes confirmation

Confirmed:

- no frontend modifications
- no exercise runtime injection
- no challenge engine modification
- no scoring / HMAC / RNG change

---

## 16. V1 untouched confirmation

No access or modification to `football-vision-lab` or `dream_care`.

---

## 17. Remaining limitations

1. Snapshots are stored and exposed, but runtimes still consume hardcoded values until Phase 3.
2. `system_parameters` are intentionally stored internally but hidden from role-facing API responses.
3. Dual Target Hard still allows `objects=16` while the current engine tops at 14 — documented Phase 3 compatibility issue, unchanged by scope.
4. Historical `NULL` rows are handled by projection logic, but existing ORM defaults already write `{}` for new rows.

---

## 18. Recommendation for Phase 3

**Phase 3 — Runtime Injection**

- feed persisted session snapshots into exercise runtimes
- replace hardcoded FE defaults with snapshot consumption
- align challenge engines with persisted config where required
- keep historical snapshot as sole execution source for a session exercise

Do not start Phase 3 without explicit approval.

---

**STOP.**
