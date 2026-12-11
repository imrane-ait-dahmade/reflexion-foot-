# EXERCISE CONFIGURATION — PHASE 3.3 REPORT

**Date :** 2026-12-04  
**Périmètre :** Cognitif Connexion Foot V2 — Reaction Time Runtime Injection  
**Statut :** Terminé — STOP avant tout autre exercice / hardening

---

## 1. Fichiers inspectés

- `backend/app/modules/exercise_configuration/application/schemas/reaction_time.py`
- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/components/tests/ReactionTimeTest.tsx`
- `frontend/hooks/useReactionTimeTest.ts`
- `frontend/lib/tests/reaction-time/config.ts`
- `frontend/lib/tests/reaction-time/delay.ts`
- `frontend/lib/tests/reaction-time/types.ts`
- `frontend/lib/tests/scoring.ts`
- `frontend/lib/tests/visual-tracking/runtime-config.ts` (pattern de référence, non mutualisé)
- `frontend/lib/tests/visual-memory/runtime-config.ts` (pattern de référence, non mutualisé)

Profils canoniques backend confirmés avant implémentation :

| Difficulté | Attempts | Min delay | Max delay |
|---|---:|---:|---:|
| Easy | 8 | 2000 ms | 5000 ms |
| Medium | 10 | 1500 ms | 4000 ms |
| Hard | 12 | 1000 ms | 2500 ms |

---

## 2. Fichiers créés et modifiés

### Créés

| Fichier | Rôle |
|---|---|
| `frontend/lib/tests/reaction-time/runtime-config.ts` | Validation + mapping snake_case → camelCase |
| `frontend/unit/reaction-time-runtime.test.ts` | Tests Phase 3.3 |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_3_REPORT.md` | Rapport |

### Modifiés

| Fichier | Rôle |
|---|---|
| `frontend/components/sessions/SessionTestRunner.tsx` | Passe `configuration` à Reaction Time |
| `frontend/components/tests/ReactionTimeTest.tsx` | Résolution, erreur contrôlée, injection |
| `frontend/hooks/useReactionTimeTest.ts` | Hook paramétré + reducer factory |
| `frontend/lib/tests/reaction-time/delay.ts` | `randomStimulusDelay(min, max)` |

---

## 3. Paramètres réellement injectés

| Backend | Runtime | Usage effectif |
|---|---|---|
| `attempts` | `attempts` | Fin d’exercice après N réactions réussies (`createReactionTimeReducer`) |
| `min_delay_ms` | `minDelayMs` | Borne basse de `randomStimulusDelay` |
| `max_delay_ms` | `maxDelayMs` | Borne haute de `randomStimulusDelay` |

Chemin :

```text
SessionTestRunner
  -> configuration
  -> resolveReactionTimeRuntime()
  -> ReactionTimeTestRuntime(runtimeParams)
  -> useReactionTimeTest(runtimeParams)
       -> attempts / delays réellement utilisés
```

---

## 4. Règles de validation

`resolveReactionTimeRuntime()` :

1. `null` / `undefined` → legacy OK
2. slug ≠ `reaction-time` → rejet
3. `schema_version` ≠ 1 → rejet
4. difficulté hors `easy|medium|hard` → rejet
5. paramètres manquants → rejet
6. types non stricts → rejet (pas de coercition)
7. bornes backend :
   - `attempts` 5–30
   - `min_delay_ms` 500–8000
   - `max_delay_ms` 500–10000
8. `min_delay_ms > max_delay_ms` → rejet

Snapshot présent mais invalide → UI d’erreur, **pas de lancement**, pas de fallback Medium.

---

## 5. Comportement historique préservé

- Snapshot absent → `REACTION_TIME_LEGACY_RUNTIME_PARAMS`
- Medium snapshot = legacy exact : 10 / 1500 / 4000
- Mode pratique hors séance (prop omise) → legacy
- Structure résultat + `SaveResultEffect` inchangés

---

## 6. Mécanismes système non modifiés

- `tooEarlyMs` (= 1000) — feedback « Trop tôt ! »
- `REACTION_TIME_SCORING` (bandes, pénalité faux départ)
- `buildReactionTimeResult` / `calculateReactionTimeScore`
- RNG (`randomInt`)
- Soumission observation backend
- Aucun autre exercice

---

## 7. Tests exécutés et résultats exacts

### Ciblés

```bash
npm test -- unit/reaction-time-runtime.test.ts unit/scoring.test.ts unit/visual-memory-runtime.test.ts unit/visual-tracking-runtime.test.ts
```

- 4 fichiers / **70 tests passed**

### Suite frontend complète

```bash
npm test
```

- 21 fichiers / **184 tests passed**

### ESLint

```bash
npm run lint
```

- exit 0 — 0 erreur, 6 warnings préexistants hors périmètre

### TypeScript

```bash
npx tsc --noEmit
```

- exit 0

Couverture `unit/reaction-time-runtime.test.ts` (22 cas) :

- Easy / Medium / Hard
- null / undefined → legacy
- mauvais slug, schema, difficulté
- paramètre manquant, types incorrects, hors limites
- `min_delay_ms > max_delay_ms`
- mapping snake_case → camelCase
- système non écrasé (`too_early_ms`, scoring)
- délais injectés réellement utilisés
- attempts Easy (8) et Hard (12) contrôlent la fin
- flux premature-response préservé
- scoring/format résultat Medium compatibles
- non-régression autres exercices

---

## 8. Problèmes éventuels / limites restantes

1. `authorizeResult` (hors chemin session observation actuel) utilise encore les constantes Medium hardcodées pour Reaction Time — à traiter si ce chemin doit supporter Easy/Hard.
2. Les délais restent aléatoires dans la bande configurée ; seuls les bornes sont injectées (comportement historique).
3. Prochaine étape uniquement sur autorisation explicite : Peripheral Vision (ou autre exercice nommé).

---

## 9. Confirmations de sécurité / périmètre

- Aucune migration Alembic
- Aucune écriture SQL / DB
- Aucune modification backend
- Aucune modification V1 (`football-vision-lab`, `dream_care`)
- Aucun déploiement

---

## STOP

**Phase 3.3 terminée.**

Ne pas démarrer Peripheral Vision, Football Visual Scanning, Sequential Visual Search, Digit Memory, Dual Target Tracking, ni un hardening global sans autorisation explicite.
