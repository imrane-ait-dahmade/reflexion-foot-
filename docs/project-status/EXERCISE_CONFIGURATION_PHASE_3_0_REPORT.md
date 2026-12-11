# EXERCISE CONFIGURATION — PHASE 3.0 REPORT

**Date :** 2026-12-04  
**Périmètre :** Cognitif Connexion Foot V2 — Frontend Configuration Snapshot Transport  
**Statut :** Terminé — STOP avant Phase 3.1 (Visual Tracking)

---

## 1. Objectif de la phase

Faire circuler le snapshot public de configuration depuis la réponse API joueur jusqu’à `SessionTestRunner`, **sans** injecter encore ces paramètres dans l’exécution des exercices.

---

## 2. Fichiers inspectés

### Backend (lecture seule)

- `backend/app/modules/test_sessions/application/schemas.py`
- `backend/app/modules/test_sessions/application/configuration_projection.py`
- `backend/app/modules/test_sessions/application/player_access_service.py`

### Frontend

- `frontend/lib/api/types.ts`
- `frontend/lib/sessions/player-v2.ts`
- `frontend/lib/api/sessions.service.ts`
- `frontend/components/sessions/PlayerPlayHub.tsx`
- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/unit/player-v2.test.ts`
- `frontend/app/play/[code]/[slug]/page.tsx`

---

## 3. Fichiers modifiés

| Fichier | Rôle |
|---|---|
| `frontend/lib/api/types.ts` | Type public `SessionExerciseConfigurationResponse` + champs `configuration` |
| `frontend/lib/sessions/player-v2.ts` | Préservation du snapshot dans le mapping + helpers de transport |
| `frontend/components/sessions/SessionTestRunner.tsx` | Réception et conservation du snapshot pour l’exercice courant |
| `frontend/unit/player-v2.test.ts` | Tests de mapping / transport / null historique |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_0_REPORT.md` | Rapport Phase 3.0 |

### Fichiers autorisés non modifiés (justification)

| Fichier | Justification |
|---|---|
| `frontend/lib/api/sessions.service.ts` | `playerProgress()` renvoyait déjà le JSON brut typé ; aucun changement de contrat d’appel nécessaire |
| `frontend/components/sessions/PlayerPlayHub.tsx` | Stocke déjà `PlayerProgressView` ; dès que le mapping conserve `configuration`, le hub la transporte implicitement avant la navigation vers `/play/...` |

Aucun fichier hors périmètre n’a été modifié pour cette phase.

---

## 4. Description précise des modifications

1. **Types API**  
   Alignement sur `SessionExerciseConfigurationResponse` backend :
   - `slug`, `schema_version`, `exercise_version`, `scoring_version`, `difficulty`, `parameters`, `configuration_hash`, `resolved_at`
   - pas de `system_parameters`, pas de scoring interne, pas de `limitations` (absent du backend)

2. **Mapping**  
   `mapPlayerProgress()` conserve `configuration` via `preserveExerciseConfiguration()` :
   - valeur valide → inchangée (référence préservée)
   - `null` / `undefined` → `null`
   - aucune synthèse Medium

3. **SessionTestRunner**  
   Après `fetchPlayerProgressV2()` :
   - résout le snapshot avec `resolveRunnerConfiguration()`
   - le stocke en state
   - expose des marqueurs DOM de transport (`data-exercise-configuration`, `data-configuration-hash`)
   - **ne passe toujours aucune configuration aux composants d’exercice**

---

## 5. Nouveau type de configuration

```ts
export type ExerciseDifficulty = "easy" | "medium" | "hard";

export type SessionExerciseConfigurationResponse = {
  slug: string;
  schema_version: number;
  exercise_version: string;
  scoring_version: string;
  difficulty: ExerciseDifficulty;
  parameters: Record<string, unknown>;
  configuration_hash: string;
  resolved_at: string | null;
};
```

Champs ajoutés également sur :

- `PlayerExerciseProgressItem.configuration`
- `SessionExerciseResponse.configuration`
- `SessionDashboardExercise.configuration`

---

## 6. Chemin de transmission du snapshot

```text
sessionsService.playerProgress()
  -> PlayerSessionProgressResponse.exercises[].configuration
  -> mapPlayerProgress() / preserveExerciseConfiguration()
  -> PlayerProgressView.exercises[].configuration
  -> PlayerPlayHub (state progress, routing nextExercise)
  -> SessionTestRunner.fetchPlayerProgressV2()
  -> resolveRunnerConfiguration(progress, testSlug)
  -> exerciseConfiguration state + transport attrs
  -> exercise components (inchangés, aucune injection)
```

---

## 7. Gestion des configurations historiques `null` ou vides

| Cas | Comportement Phase 3.0 |
|---|---|
| `configuration: null` | reste `null` |
| champ absent (`undefined`) | normalisé en `null` |
| snapshot valide avec `parameters: {}` | conservé tel quel |
| session historique sans snapshot | aucune config Medium inventée |

Le runtime continue d’utiliser ses constantes hardcodées existantes. Phase 3.0 ne décide pas comment exécuter les anciens exercices.

---

## 8. Tests exécutés et résultats réels

### Ciblés

```bash
npm test -- unit/player-v2.test.ts unit/api-services.test.ts unit/sessions.test.ts
```

Résultat :

- Test Files : 3 passed
- Tests : 25 passed

### Suite frontend complète

```bash
npm test
```

Résultat :

- Test Files : 18 passed
- Tests : 121 passed

Couverture ajoutée dans `unit/player-v2.test.ts` :

1. champs publics alignés sur la projection backend
2. conservation d’une configuration valide
3. `null` reste `null`
4. `parameters: {}` non transformé
5. autres propriétés du mapping inchangées
6. chemin hub → next exercise conserve la config
7. `SessionTestRunner` reçoit le snapshot via `resolveRunnerConfiguration`
8. aucune synthèse Medium
9. aucun champ interne/confidentiel ajouté

Note : le frontend n’a pas de `@testing-library` / environnement DOM pour monter `PlayerPlayHub` / `SessionTestRunner`. Les tests vérifient donc le comportement réel du mapping et des helpers de transmission utilisés par ces composants.

---

## 9. Résultat du lint et du type-check

```bash
npm run lint
npx tsc --noEmit
```

- **ESLint :** exit 0 — 0 erreur, 6 warnings préexistants hors périmètre Phase 3.0
- **TypeScript (`tsc --noEmit`) :** exit 0 — aucune erreur

---

## 10. Résultat de l’inspection du `git diff`

Fichiers touchés par Phase 3.0 uniquement :

```text
frontend/lib/api/types.ts
frontend/lib/sessions/player-v2.ts
frontend/components/sessions/SessionTestRunner.tsx
frontend/unit/player-v2.test.ts
docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_0_REPORT.md
```

- `PlayerPlayHub.tsx` : non modifié (déjà compatible via `PlayerProgressView`)
- `sessions.service.ts` : non modifié
- aucun backend / engine / exercice runtime modifié dans cette phase

---

## 11. Confirmation qu’aucun moteur d’exercice n’a été modifié

Confirmé.

Aucun changement dans :

- `frontend/components/tests/*`
- `frontend/hooks/*`
- `frontend/lib/tests/*`
- `backend/app/modules/cognitive_engines/*`

Les props passées aux exercices restent `sessionPlayerId` / `stepIndex` / `stepTotal` (+ `sessionId` pour sequential/dual).

---

## 12. Confirmation qu’aucune migration ou écriture DB n’a été effectuée

Confirmé.

- aucune migration Alembic
- aucune écriture SQL
- aucun reset DB
- aucun snapshot existant modifié

---

## 13. Confirmation que V1 n’a pas été touchée

Confirmé.

Aucun accès ni modification de `football-vision-lab` / `dream_care`.

---

## 14. Problèmes éventuels et recommandations pour la suite

### Constats

- Le wrapper DOM `data-exercise-configuration` est un marqueur de transport Phase 3.0 uniquement ; il ne change pas la logique des exercices.
- `PlayerPlayHub` et `SessionTestRunner` restent sur deux routes distinctes : chacun recharge la progression mappée. C’est suffisant pour Phase 3.0, mais Phase 3.1 devra injecter explicitement le snapshot dans le runtime.

### Recommandations Phase 3.1

1. Injecter d’abord `visual-tracking` à partir de `exerciseConfiguration.parameters`.
2. Interdire tout fallback silencieux vers les constantes hardcodées quand un snapshot non-null est présent.
3. Définir le comportement exact si `configuration === null` (legacy) : conserver le runtime historique hardcodé, sans inventer Medium.
4. Prévoir le mapping snake_case backend → camelCase runtime dès l’injection.

---

## STOP

**Phase 3.0 terminée.**

Ne pas démarrer la Phase 3.1 (Visual Tracking) sans autorisation explicite.
