# EXERCISE CONFIGURATION — PHASE 3.7-B REPORT

**Date :** 2026-12-05  
**Périmètre :** Digit Memory — intégration snapshot serveur + présentation frontend  
**Référence :** `EXERCISE_CONFIGURATION_PHASE_3_7_A_DESIGN_REPORT.md`  
**Statut :** Terminé — STOP avant Dual Target / hardening

---

## 1. Fichiers créés et modifiés

### Créés

| Fichier | Rôle |
|---|---|
| `backend/app/modules/cognitive_engines/application/digit_configuration.py` | Lecture/validation snapshot brut → config effective |
| `frontend/lib/tests/digit-memory/runtime-config.ts` | Resolver présentation FE |
| `frontend/unit/digit-memory-runtime.test.ts` | Tests resolver FE |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_7_B_REPORT.md` | Ce rapport |

### Modifiés

| Fichier | Rôle |
|---|---|
| `backend/app/modules/cognitive_engines/digit_memory.py` | Ladder + `visible_ms` paramétrés ; bind HMAC |
| `backend/app/modules/cognitive_engines/application/challenge_service.py` | Load snapshot, start config, auth sur digit/answer |
| `backend/tests/test_cognitive_engines_unit.py` | Easy/Hard/rate-limit/legacy/invalid + Medium non-régression |
| `frontend/components/tests/DigitMemoryTest.tsx` | Resolve + waits injectés ; blocage invalide |
| `frontend/components/sessions/SessionTestRunner.tsx` | Passe `configuration` |

### Non modifiés

- Profils / schémas Phase 1  
- Algorithme HMAC (`challenge_token.py`)  
- Scoring / format `digit-memory-1`  
- Dual Target Tracking  
- Migrations / V1  

---

## 2. Architecture finale

```text
session_exercises.configuration (JSONB brut)
        │
        ▼
resolve_digit_memory_configuration()
  - {} / None → Medium legacy
  - présent → DigitMemoryParameters + slug/schema
        │
        ▼
begin_digit_attempt(levels, visible_ms, configuration_hash, sessionExerciseId, …)
        │
        ▼
HMAC token (levels, visibleMs, configurationHash, ids, seed, state)
        │
   digit / answer
        │
        ▼
_assert_digit_token_authorized (principal + progress + exercice ouvert)
        │
        ▼
reveal (rate-limit = token.visibleMs) / grade / complete_exercise
```

Frontend :

```text
progress.configuration (projection publique)
  → resolveDigitMemoryRuntime()
  → wait(visibleMs) / wait(gapMs)
  → API body sans paramètres coach
```

---

## 3. Comportement Easy / Medium / Hard

| Profil | levels | visible_ms | gap_ms (FE) |
|---|---|---:|---:|
| Easy | 3→7 | 1000 | 400 |
| Medium | 3→10 | 800 | 300 |
| Hard | 3→10 | 550 | 200 |

- Medium = comportement historique (mêmes constantes legacy).  
- Fin de ladder = `len(levels)`.  
- Stop-on-fail système toujours actif.  
- Rate-limit serveur = `visible_ms` du token (slack **0 ms**).

---

## 4. Snapshots legacy et invalides

| Cas | Comportement |
|---|---|
| `null` / `{}` | Medium legacy ; challenge émis |
| Présent valide | Config snapshot ; challenge émis |
| Présent invalide (slug, version, params, hash manquant) | `ValidationError` ; **aucun** token ; pas de fallback Medium |
| Projection publique FE invalide | UI bloquée (pattern 3.1–3.6) |

Le serveur valide le **JSONB brut**, pas uniquement la projection (qui peut masquer une corruption en `null`).

---

## 5. Sécurité HMAC et autorisations

### Token signé (inchangé algo)

Champs ajoutés : `sessionExerciseId`, `configurationHash`, `levels`, `visibleMs`  
(plus les champs challenge existants). Séquence jamais dans le token.

### Vérifications

| Action | Contrôles |
|---|---|
| `start` | Auth JWT ; exercice ouvert ; load JSONB ; resolve config ; sign |
| `digit` / `answer` | HMAC ; `sessionPlayerId` / `sessionId` vs principal ; `sessionExerciseId` vs progress ; session `in_progress` ; non withdrawn ; exercice non complété |

Le client **ne poste jamais** `levels` / `visible_ms` / `gap_ms`.

---

## 6. Tests exécutés et résultats exacts

### Backend unitaires

```bash
.\.venv\Scripts\python.exe -m pytest tests/test_cognitive_engines_unit.py tests/test_exercise_configuration.py -q --tb=short
```

- **88 passed** in 0.65s

Couverture ajoutée : Easy ladder 3→7, rate-limit 1000/800/550, legacy `None`/`{}`, rejets invalid, Medium full ladder + stop-on-fail, Dual Target non-régression.

### Backend intégration API

```bash
.\.venv\Scripts\python.exe -m pytest tests/test_player_exercises_api.py -q --tb=short
```

- **1 passed** in 89.66s (challenge persist + 409 double start après complete)

### Frontend ciblés

```bash
npm test -- unit/digit-memory-runtime.test.ts unit/new-exercises.test.ts … (6 runtimes injectés)
```

- **8 fichiers / 137 tests passed**

### Frontend complet + lint + tsc

```bash
npm test; npm run lint; npx tsc --noEmit
```

- **25 fichiers / 249 tests passed**  
- ESLint : 0 erreur, 6 warnings (préexistants / `_sessionPlayerId`)  
- `tsc` : EXIT=0  

---

## 7. Risques de rejeu et concurrence restants

Sans table/cache de challenge courant (hors périmètre / pas de migration) :

1. **Multi-`digitStart`** : chaque start émet un nouveau token HMAC valide tant que l’exercice n’est pas complété.  
2. **Ancien token** : reste cryptographiquement valide jusqu’à completion / annulation session ; authz refuse après complete ou session non `in_progress`.  
3. **Reveals parallèles** : état stateless ; UI mono-thread limite le risque pratique.  
4. **Double answer finished** : `complete_exercise` → ConflictError (**confirmé**).

Ces limites sont documentées ; une garantie one-time token exigerait un stockage serveur séparé (non introduit).

---

## 8. Limites connues

1. `gap_ms` n’est pas rate-limité serveur (présentation FE uniquement) — conforme design 3.7-A.  
2. Lib miroir `progress.ts` locale reste Medium pour tests hors API ; autorité runtime = serveur.  
3. Dual Target Tracking non injecté.  
4. Warning ESLint `_sessionPlayerId` inchangé (même pattern Dual Target).

---

## 9. Confirmations

- Aucune migration Alembic  
- Aucune écriture DB hors tests d’intégration locaux  
- Aucune modification des profils canoniques Phase 1  
- Aucune modification de l’algorithme HMAC  
- Aucune modification V1  
- Phase 3.8 Dual Target / hardening **non démarrés**  
- Aucun déploiement  

---

## STOP

**Phase 3.7-B terminée.**

Ne pas démarrer Dual Target Tracking, ni hardening global, ni migration, sans autorisation explicite.
