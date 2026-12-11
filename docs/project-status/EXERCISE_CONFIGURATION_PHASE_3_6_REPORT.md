# EXERCISE CONFIGURATION — PHASE 3.6 REPORT

**Date :** 2026-12-05  
**Périmètre :** Cognitif Connexion Foot V2 — Sequential Visual Search Runtime Injection  
**Statut :** Terminé — STOP avant Digit Memory / Dual Target / hardening

---

## 1. Fichiers inspectés

- `backend/app/modules/exercise_configuration/application/schemas/sequential_visual_search.py`
- `backend/app/modules/exercise_configuration/application/registry.py`
- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/components/tests/SequentialVisualSearchTest.tsx`
- `frontend/lib/tests/sequential-visual-search/layout.ts`
- `frontend/lib/tests/sequential-visual-search/engine.ts`
- `frontend/lib/tests/sequential-visual-search/result.ts`
- `frontend/components/tests/sequential-visual-search/NumberField.tsx`
- `frontend/unit/sequential-search.test.ts`
- patterns de référence : `football-visual-scanning/runtime-config.ts`, `peripheral-vision/runtime-config.ts`

### Confirmation backend (avant implémentation)

| Élément | Valeur confirmée |
|---|---|
| Paramètre coach | `total_numbers` uniquement |
| Bornes Pydantic | `ge=50`, `le=50` |
| `SUPPORTED_TOTALS` | `{50}` |
| Easy | `total_numbers: 50` |
| Medium | `total_numbers: 50` |
| Hard | `total_numbers: 50` |
| Limite moteur | anneaux `1+6+12+15+16 = 50` |

Aucune incompatibilité bloquante : les trois profils et le moteur convergent sur 50. Aucune densité Easy/Hard inventée.

---

## 2. Fichiers créés et modifiés

### Créés

| Fichier | Rôle |
|---|---|
| `frontend/lib/tests/sequential-visual-search/runtime-config.ts` | Validation + mapping snake_case → camelCase |
| `frontend/unit/sequential-visual-search-runtime.test.ts` | Tests Phase 3.6 |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_6_REPORT.md` | Rapport |

### Modifiés

| Fichier | Rôle |
|---|---|
| `frontend/components/sessions/SessionTestRunner.tsx` | Passe `configuration` à Sequential Visual Search |
| `frontend/components/tests/SequentialVisualSearchTest.tsx` | Résolution, erreur contrôlée, injection de `totalNumbers` |
| `frontend/lib/api/types.ts` | Correction syntaxe Phase 3.0 (voir §11) |

### Non modifiés

- `layout.ts` / `engine.ts` / `result.ts` (moteur, scoring, format résultats)
- Profils / schémas backend
- Autres exercices

---

## 3. Paramètres canoniques confirmés

| Backend | Runtime | Bornes |
|---|---|---|
| `total_numbers` | `totalNumbers` | 50–50 ; set supporté `{50}` |

Paramètres système (non injectés via snapshot public) : `rings`, `radii`, `layout_algorithm`, `scoring_version_label`.

---

## 4. Valeurs Easy / Medium / Hard

| Difficulté | total_numbers |
|---|---:|
| Easy | 50 |
| Medium | 50 |
| Hard | 50 |

Les trois profils sont intentionnellement identiques. Medium = historique (`SEQUENTIAL_TOTAL = 50`).

---

## 5. Mapping backend → frontend

```text
SessionTestRunner
  -> configuration
  -> resolveSequentialVisualSearchRuntime()
  -> SequentialVisualSearchTestRuntime({ totalNumbers })
  -> vérifie layout.length === totalNumbers
  -> UI progression / consignes utilisent totalNumbers
  -> layoutForSession / engine / result inchangés (50)
```

`mapSequentialVisualSearchParameters({ total_numbers })` → `{ totalNumbers }`.

---

## 6. Règles de validation

`resolveSequentialVisualSearchRuntime()` :

1. `null` / `undefined` → legacy (`SEQUENTIAL_TOTAL` = 50)
2. slug ≠ `sequential-visual-search` → rejet
3. `schema_version` ≠ 1 → rejet
4. difficulté invalide → rejet
5. `parameters` absents / non-objet → rejet
6. `total_numbers` manquant → rejet
7. type non entier strict → rejet
8. hors bornes 50–50 → rejet
9. hors `SUPPORTED_TOTALS` → rejet

Snapshot invalide → UI d’erreur, pas de lancement, pas de fallback Medium.

Contrôle runtime supplémentaire : si `layout.length !== totalNumbers`, blocage contrôlé (défense moteur).

---

## 7. Paramètres réellement injectés

| Paramètre | Usage effectif |
|---|---|
| `totalNumbers` | Consignes intro, texte running, compteur `found/totalNumbers`, garde de compatibilité layout |

Le layout / shuffle / progression engine restent basés sur `SEQUENTIAL_TOTAL` (égal à 50).  
Aucune prop inutilisée : le total injecté pilote l’affichage et la vérification de capacité.

---

## 8. Compatibilité moteur de disposition

- `circleSlots()` produit 50 emplacements (anneaux fixes).
- `shuffleNumbers` / `layoutForSession` produisent 50 nombres.
- Le resolver n’accepte que 50 ; le moteur n’a **pas** été modifié pour d’autres quantités.
- Easy / Medium / Hard restent à 50 — pas de densités artificielles.

---

## 9. Mécanismes système préservés

- Ordre de recherche 1→50 et `applySelection`
- Seed de session / shuffle Fisher–Yates
- Géométrie des anneaux
- Scoring `sequential-time-1` et `buildSequentialResult`
- `sequentialSubmissionError` / `SaveResultEffect`
- HMAC / RNG / API / backend / V1

---

## 10. Tests exécutés et résultats exacts

### Ciblés + non-régression 5 exercices

```bash
npm test -- unit/sequential-visual-search-runtime.test.ts unit/sequential-search.test.ts unit/football-visual-scanning-runtime.test.ts unit/peripheral-vision-runtime.test.ts unit/visual-tracking-runtime.test.ts unit/visual-memory-runtime.test.ts unit/reaction-time-runtime.test.ts
```

- **7 fichiers / 131 tests passed**

### Suite frontend complète

```bash
npm test
```

- **24 fichiers / 241 tests passed**
- Dont `unit/sequential-visual-search-runtime.test.ts` : **19 tests**
- Non-régression : VT 19, VM 22, RT 22, PV 22, FVS 16, sequential-search 11 — tous verts

### ESLint

```bash
npm run lint
```

- exit 0 — 0 erreur, 6 warnings préexistants hors périmètre

### TypeScript

```bash
npx tsc --noEmit
```

- exit 0 (`EXIT=0` sur la chaîne complète)

---

## 11. Problèmes / limites restantes

1. Easy / Medium / Hard ne différencient pas encore la densité — limitation canonique Phase 1 tant que le layout n’accepte que 50.
2. `authorizeResult` / chemins hors observation peuvent encore s’appuyer sur des constantes Medium — hors périmètre.
3. Digit Memory et Dual Target Tracking non injectés.
4. Hardening global Phase 3 non démarré.
5. **Correctif collatéral :** `frontend/lib/api/types.ts` présentait une erreur de syntaxe Phase 3.0 (`SessionDashboardExercise` fermé trop tôt ; `attempt_status` manquant sur `PlayerExerciseProgressItem`). Corrigé pour rétablir le type Phase 3.0 attendu et débloquer `tsc` / eslint. Aucun changement métier de configuration.

---

## 12. Confirmations

- Aucune migration Alembic
- Aucune écriture SQL / DB Neon
- Aucune modification backend / schémas / profils canoniques
- Aucune modification du moteur de disposition pour dépasser 50
- Aucune modification V1 (`football-vision-lab`, `dream_care`)
- Aucun déploiement production

---

## STOP

**Phase 3.6 terminée.**

Ne pas démarrer Digit Memory, Dual Target Tracking, hardening global, ni une extension du moteur / des profils, sans autorisation explicite.
