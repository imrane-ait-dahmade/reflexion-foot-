# EXERCISE CONFIGURATION — PHASE 3.1 REPORT

**Date :** 2026-12-04  
**Périmètre :** Cognitif Connexion Foot V2 — Visual Tracking Runtime Injection  
**Statut :** Terminé — STOP avant tout autre exercice / hardening

---

## 1. Architecture avant modification

```text
SessionTestRunner
  -> exerciseConfiguration (state, transport only)
  -> <VisualTrackingTest sessionPlayerId/step… />   // no configuration prop
       -> useVisualTrackingTest()
            -> VISUAL_TRACKING_CONFIG.durationMs (module const)
            -> createTrackingNumbers() → itemCount hardcodé
       -> TrackingArea
            -> createMovingItems() → minSpeed/maxSpeed hardcodés
```

Le snapshot Phase 3.0 existait dans `SessionTestRunner`, mais n’influençait pas l’exécution.

---

## 2. Architecture après modification

```text
SessionTestRunner
  -> exerciseConfiguration
  -> <VisualTrackingTest configuration={exerciseConfiguration} … />
       -> resolveVisualTrackingRuntime(configuration)
            Cas A: snapshot valide → params camelCase
            Cas B: null/undefined → legacy constants
            Cas C: snapshot invalide → erreur contrôlée (pas de lancement)
       -> VisualTrackingTestRuntime(runtimeParams)
            -> useVisualTrackingTest(runtimeParams)
                 -> createTrackingNumbers(itemCount)
                 -> reducer(durationMs)
            -> TrackingArea(minSpeed, maxSpeed)
                 -> createMovingItems(..., speeds)
```

Les paramètres système (taille, plage numérique, spawn, scoring, timer tick) restent lus depuis `VISUAL_TRACKING_CONFIG` / `VISUAL_TRACKING_SCORING`.

---

## 3. Fichiers inspectés

- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/components/tests/VisualTrackingTest.tsx`
- `frontend/components/tests/visual-tracking/TrackingArea.tsx`
- `frontend/hooks/useVisualTrackingTest.ts`
- `frontend/lib/tests/visual-tracking/config.ts`
- `frontend/lib/tests/visual-tracking/targets.ts`
- `frontend/lib/tests/visual-tracking/motion.ts`
- `frontend/lib/tests/scoring.ts`
- `frontend/lib/tests/results/authorize.ts`
- `backend/app/modules/exercise_configuration/application/schemas/visual_tracking.py`
- `backend/app/modules/exercise_configuration/application/registry.py`
- `frontend/unit/scoring.test.ts`

---

## 4. Fichiers modifiés / créés

### Créés

| Fichier | Rôle |
|---|---|
| `frontend/lib/tests/visual-tracking/runtime-config.ts` | Validation + mapping snake_case → camelCase |
| `frontend/unit/visual-tracking-runtime.test.ts` | Tests Phase 3.1 |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_1_REPORT.md` | Rapport |

### Modifiés

| Fichier | Rôle |
|---|---|
| `frontend/components/sessions/SessionTestRunner.tsx` | Passe `configuration` à Visual Tracking uniquement |
| `frontend/components/tests/VisualTrackingTest.tsx` | Résolution, erreur contrôlée, injection runtime |
| `frontend/components/tests/visual-tracking/TrackingArea.tsx` | Accepte `minSpeed` / `maxSpeed` |
| `frontend/hooks/useVisualTrackingTest.ts` | Hook paramétré + reducer factory testable |
| `frontend/lib/tests/visual-tracking/targets.ts` | `createTrackingNumbers(itemCount)` |
| `frontend/lib/tests/visual-tracking/motion.ts` | `createMovingItems(..., speeds)` |

---

## 5. Paramètres injectés

| Backend (`snake_case`) | Runtime (`camelCase`) |
|---|---|
| `item_count` | `itemCount` |
| `duration_ms` | `durationMs` |
| `min_speed` | `minSpeed` |
| `max_speed` | `maxSpeed` |

Profils de référence :

- Easy : 20 / 40000 / 0.08 / 0.16
- Medium : 30 / 30000 / 0.12 / 0.25
- Hard : 40 / 25000 / 0.18 / 0.35

---

## 6. Paramètres système préservés

Toujours contrôlés par le module local, jamais par le snapshot coach :

- `minNumber` / `maxNumber`
- `itemSize`
- `maxFrameDeltaMs`
- `spawnAttempts`
- `TIMER_TICK_MS`
- poids et bandes de scoring (`VISUAL_TRACKING_SCORING`)

Même si un snapshot contenait des clés internes dans `parameters`, elles sont ignorées : seuls les quatre paramètres configurables sont lus.

---

## 7. Validation et gestion des erreurs

`resolveVisualTrackingRuntime()` :

1. `null` / `undefined` → legacy OK
2. slug ≠ `visual-tracking` → rejet
3. `schema_version` ≠ `1` → rejet
4. difficulté hors `easy|medium|hard` → rejet
5. paramètres manquants → rejet
6. types non stricts (`"30"`, `30.5`, bool) → rejet (pas de coercition)
7. bornes backend → rejet
8. `min_speed > max_speed` → rejet

UI : snapshot invalide affiche une erreur et **ne monte pas** le runtime (pas de start, pas de soumission).

Le `configuration_hash` n’est pas utilisé comme preuve d’authenticité.

---

## 8. Compatibilité des sessions historiques

- Snapshot absent (`null`) → constantes historiques exactes
- Aucune synthèse artificielle d’un snapshot Medium
- Mode pratique hors séance (`configuration` omis) → legacy

---

## 9. Comparaison du comportement Medium

| Critère | Avant | Après (Medium snapshot / legacy) |
|---|---|---|
| `itemCount` | 30 | 30 |
| `durationMs` | 30000 | 30000 |
| `minSpeed` | 0.12 | 0.12 |
| `maxSpeed` | 0.25 | 0.25 |
| plage numérique | 10–99 | 10–99 (système) |
| `itemSize` | 44 | 44 (système) |
| scoring | `VISUAL_TRACKING_SCORING` | inchangé |
| format résultat | `buildVisualTrackingResult` | inchangé |
| soumission | `SaveResultEffect` / observation | inchangé |

Le Medium snapshot résolu est strictement égal à `VISUAL_TRACKING_LEGACY_RUNTIME_PARAMS`.

---

## 10. Tests exécutés et résultats

### Ciblés

```bash
npm test -- unit/visual-tracking-runtime.test.ts unit/scoring.test.ts unit/player-v2.test.ts
```

- 3 fichiers / **40 tests passed**

### Suite frontend complète

```bash
npm test
```

- 19 fichiers / **140 tests passed**

Couverture Phase 3.1 (19 cas dans `visual-tracking-runtime.test.ts`) :

1. Easy injecté  
2. Medium injecté  
3. Hard injecté  
4. Medium = historique  
5. `null` → legacy  
6. snapshot invalide bloqué  
7. mauvais slug  
8. schema non supporté  
9. paramètres manquants  
10. types incorrects  
11. `min_speed > max_speed`  
12. paramètres système non écrasés  
13. hook/reducer + `createTrackingNumbers` / `createMovingItems` utilisent les params  
14. format/scoring résultat Medium compatibles  
15. autres exercices (configs visual-memory / reaction-time) intacts  

Note : pas de `@testing-library` dans le frontend ; le comportement runtime est vérifié via la factory de reducer et les fonctions purement utilisées par le hook/composant.

---

## 11. Résultats lint et TypeScript

```bash
npm run lint
npx tsc --noEmit
```

- ESLint : exit 0 — 0 erreur, 6 warnings préexistants hors périmètre
- `tsc --noEmit` : exit 0

---

## 12. Analyse du git diff

Fichiers Phase 3.1 :

```text
frontend/lib/tests/visual-tracking/runtime-config.ts          (new)
frontend/unit/visual-tracking-runtime.test.ts                 (new)
frontend/components/sessions/SessionTestRunner.tsx
frontend/components/tests/VisualTrackingTest.tsx
frontend/components/tests/visual-tracking/TrackingArea.tsx
frontend/hooks/useVisualTrackingTest.ts
frontend/lib/tests/visual-tracking/targets.ts
frontend/lib/tests/visual-tracking/motion.ts
docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_1_REPORT.md
```

Aucun backend, aucune migration, aucun autre exercice modifié dans cette phase.

---

## 13. Confirmation que les sept autres exercices sont intacts

Confirmé via inspection `git status` / absence de diff sur :

- visual-memory
- reaction-time
- peripheral-vision
- football-visual-scanning
- sequential-visual-search
- digit-memory
- dual-target-tracking

`SessionTestRunner` ne passe `configuration` qu’à `VisualTrackingTest`.

---

## 14. Confirmation qu’aucune migration ou écriture DB n’a eu lieu

Confirmé.

---

## 15. Confirmation que V1 n’a pas été touchée

Confirmé. Aucun accès à `football-vision-lab` / `dream_care`.

---

## 16. Limites restantes et recommandations

1. `authorizeResult` (hors chemin session observation actuel) utilise encore `VISUAL_TRACKING_CONFIG.durationMs` en dur — à traiter si ce chemin est réactivé pour des profils non Medium.
2. Les vitesses injectées influencent la génération initiale des orbes ; le redimensionnement ne régénère pas les vitesses (comportement historique inchangé).
3. Prochaine étape autorisée uniquement sur décision produit : Phase 3.2 Visual Memory (ou autre exercice nommé explicitement).
4. Ne pas généraliser l’injection aux moteurs challenge avant résolution des incompatibilités Dual Target Hard 16 vs 14.

---

## STOP

**Phase 3.1 terminée.**

Ne pas démarrer Visual Memory, Reaction Time, Peripheral Vision, Football Visual Scanning, Sequential Visual Search, Digit Memory, Dual Target Tracking, ni un hardening sans autorisation explicite.
