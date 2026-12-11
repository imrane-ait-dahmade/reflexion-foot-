# EXERCISE CONFIGURATION — PHASE 3.2 REPORT

**Date :** 2026-12-04  
**Périmètre :** Cognitif Connexion Foot V2 — Visual Memory Runtime Injection  
**Statut :** Terminé — STOP avant tout autre exercice / hardening

---

## 1. Objectif de la phase

Faire utiliser à Visual Memory les paramètres configurables du snapshot de séance (`grid_columns`, `grid_rows`, `targets_per_round`, `memorize_ms`, `duration_ms`), avec validation stricte, compatibilité historique, et comportement Medium inchangé.

---

## 2. Architecture avant modification

```text
SessionTestRunner
  -> exerciseConfiguration (transport)
  -> <VisualMemoryTest … />   // sans configuration
       -> useVisualMemoryTest()
            -> VISUAL_MEMORY_CONFIG (module const)
            -> createRoundTargets() hardcodé (5 / 25)
       -> MemoryGrid(cellCount=25, columns=5)
```

---

## 3. Architecture après modification

```text
SessionTestRunner
  -> exerciseConfiguration
  -> <VisualMemoryTest configuration={…} />
       -> resolveVisualMemoryRuntime(configuration)
            A: snapshot valide → params camelCase
            B: null/undefined → legacy
            C: invalide → erreur contrôlée (pas de lancement)
       -> VisualMemoryTestRuntime(runtimeParams)
            -> useVisualMemoryTest(runtimeParams)
                 -> createRoundTargets(targetsPerRound, cellCount)
                 -> reducer(durationMs, targetsPerRound)
                 -> memorize timeout = memorizeMs
            -> MemoryGrid(cellCount, columns)
```

---

## 4. Fichiers inspectés

- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/components/tests/VisualMemoryTest.tsx`
- `frontend/components/tests/visual-memory/MemoryGrid.tsx`
- `frontend/hooks/useVisualMemoryTest.ts`
- `frontend/lib/tests/visual-memory/config.ts`
- `frontend/lib/tests/visual-memory/rounds.ts`
- `frontend/lib/tests/scoring.ts`
- `backend/app/modules/exercise_configuration/application/schemas/visual_memory.py`
- `frontend/lib/tests/visual-tracking/runtime-config.ts` (référence pattern, non mutualisé)

---

## 5. Fichiers créés et modifiés

### Créés

| Fichier | Rôle |
|---|---|
| `frontend/lib/tests/visual-memory/runtime-config.ts` | Validation + mapping snake_case → camelCase |
| `frontend/unit/visual-memory-runtime.test.ts` | Tests Phase 3.2 |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_2_REPORT.md` | Rapport |

### Modifiés

| Fichier | Rôle |
|---|---|
| `frontend/components/sessions/SessionTestRunner.tsx` | Passe `configuration` à Visual Memory |
| `frontend/components/tests/VisualMemoryTest.tsx` | Résolution, erreur, injection |
| `frontend/hooks/useVisualMemoryTest.ts` | Hook paramétré + reducer factory |
| `frontend/lib/tests/visual-memory/rounds.ts` | `createRoundTargets(targetsPerRound, cellCount)` |

Aucune mutualisation prématurée avec Visual Tracking. Aucune dépendance partagée de Visual Tracking n’a nécessité de modification dans cette phase.

---

## 6. Paramètres injectés

| Backend | Runtime |
|---|---|
| `grid_columns` | `gridColumns` |
| `grid_rows` | `gridRows` |
| `targets_per_round` | `targetsPerRound` |
| `memorize_ms` | `memorizeMs` |
| `duration_ms` | `durationMs` |

Profils canoniques confirmés :

| Difficulté | Grille | Cibles | Mémorisation | Durée |
|---|---|---:|---:|---:|
| Easy | 5×5 | 3 | 2200 ms | 40000 ms |
| Medium | 5×5 | 5 | 1500 ms | 30000 ms |
| Hard | 5×5 | 7 | 1000 ms | 25000 ms |

---

## 7. Paramètres système préservés

Toujours contrôlés localement :

- `TIMER_TICK_MS` (= 100)
- `VISUAL_MEMORY_SCORING` (goal, poids, bandes de vitesse)
- mécanismes RNG (`sampleUniqueInts`)
- validation d’interaction (sélection unique, wrong flash)

Les clés internes éventuellement présentes dans `parameters` sont ignorées.

---

## 8. Validation des snapshots

`resolveVisualMemoryRuntime()` rejette :

- mauvais slug
- `schema_version` ≠ 1
- difficulté invalide
- paramètres manquants
- types non stricts (pas de coercition)
- dimensions hors bornes (3–8)
- `targets_per_round` > grille
- durées hors bornes (`memorize_ms` 500–5000, `duration_ms` 10000–120000)

Le hash n’est pas utilisé comme preuve d’authenticité.

---

## 9. Gestion des configurations historiques

- `null` / `undefined` → `VISUAL_MEMORY_LEGACY_RUNTIME_PARAMS`
- aucune synthèse Medium artificielle
- mode pratique hors séance (prop omise) → legacy

---

## 10. Comparaison Medium avant/après

| Critère | Avant | Après (Medium / legacy) |
|---|---|---|
| Grille | 5×5 | 5×5 |
| Cibles / round | 5 | 5 |
| Mémorisation | 1500 ms | 1500 ms |
| Durée | 30000 ms | 30000 ms |
| Cell count | 25 | 25 |
| Flux rounds | memorize → answer → next | inchangé |
| Scoring | `VISUAL_MEMORY_SCORING` | inchangé |
| Résultat | `buildVisualMemoryResult` | inchangé |
| Soumission | `SaveResultEffect` | inchangé |

---

## 11. Tests exécutés et résultats

### Ciblés

```bash
npm test -- unit/visual-memory-runtime.test.ts unit/scoring.test.ts unit/visual-tracking-runtime.test.ts
```

- **48 tests passed**

### Suite frontend complète

```bash
npm test
```

- 20 fichiers / **162 tests passed**

`unit/visual-memory-runtime.test.ts` couvre les 20 critères demandés (injection Easy/Medium/Hard, legacy, rejets, système, hook/reducer, génération grille/cibles, rounds, scoring, non-régression autres exercices).

---

## 12. Résultat ESLint

```bash
npm run lint
```

- exit 0 — 0 erreur, 6 warnings préexistants hors périmètre

---

## 13. Résultat TypeScript

```bash
npx tsc --noEmit
```

- exit 0

---

## 14. Analyse du git diff

Fichiers Phase 3.2 :

```text
frontend/lib/tests/visual-memory/runtime-config.ts          (new)
frontend/unit/visual-memory-runtime.test.ts                 (new)
frontend/components/sessions/SessionTestRunner.tsx
frontend/components/tests/VisualMemoryTest.tsx
frontend/hooks/useVisualMemoryTest.ts
frontend/lib/tests/visual-memory/rounds.ts
docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_2_REPORT.md
```

Les fichiers Visual Tracking déjà présents dans le working tree proviennent de la Phase 3.1 ; ils n’ont pas été retouchés pour la Phase 3.2.

---

## 15. Confirmation que les autres exercices sont intacts

Confirmé :

- Visual Tracking : non modifié dans cette phase
- Reaction Time, Peripheral Vision, Football Visual Scanning, Sequential Visual Search, Digit Memory, Dual Target Tracking : intacts
- `SessionTestRunner` n’injecte `configuration` que pour Visual Tracking et Visual Memory

---

## 16. Confirmation qu’aucune migration ou écriture DB n’a eu lieu

Confirmé.

---

## 17. Confirmation que V1 n’a pas été touchée

Confirmé. Aucun accès à `football-vision-lab` / `dream_care`.

---

## 18. Problèmes éventuels et recommandations

1. `authorizeResult` (hors chemin session observation) utilise encore les constantes Medium hardcodées pour Visual Memory — à traiter si ce chemin doit supporter Easy/Hard.
2. Les profils actuels gardent une grille 5×5 pour Easy/Medium/Hard ; seule la charge mémorielle / timing change. C’est cohérent avec le Configuration Core.
3. Prochaine étape uniquement sur autorisation explicite : Reaction Time (ou autre exercice nommé).

---

## STOP

**Phase 3.2 terminée.**

Ne pas démarrer Reaction Time, Peripheral Vision, Football Visual Scanning, Sequential Visual Search, Digit Memory, Dual Target Tracking, ni un hardening global sans autorisation explicite.
