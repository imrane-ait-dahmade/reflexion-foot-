# EXERCISE CONFIGURATION — PHASE 3.4 REPORT

**Date :** 2026-12-05  
**Périmètre :** Cognitif Connexion Foot V2 — Peripheral Vision Runtime Injection  
**Statut :** Terminé — STOP avant tout autre exercice / hardening

---

## 1. Fichiers inspectés

- `backend/app/modules/exercise_configuration/application/schemas/peripheral_vision.py`
- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/components/tests/PeripheralVisionTest.tsx`
- `frontend/hooks/usePeripheralVisionTest.ts`
- `frontend/lib/tests/peripheral-vision/config.ts`
- `frontend/lib/tests/peripheral-vision/positions.ts`
- `frontend/lib/tests/peripheral-vision/types.ts`
- `frontend/lib/tests/scoring.ts`
- patterns de référence : `visual-tracking/runtime-config.ts`, `reaction-time/runtime-config.ts`

### Clarification canonique importante

Le prompt mentionnait `stimulus_duration_ms`.  
Le schéma backend Phase 1 utilise **`stimulus_visible_ms`**.

Implémentation alignée sur le schéma canonique : `stimulus_visible_ms` → `stimulusVisibleMs`.

Profils backend confirmés :

| Paramètre | Easy | Medium | Hard |
|---|---:|---:|---:|
| duration_ms | 40000 | 30000 | 25000 |
| min_interval_ms | 1000 | 800 | 500 |
| max_interval_ms | 2200 | 1800 | 1200 |
| stimulus_visible_ms | 700 | 500 | 300 |

Cohérence temporelle du schéma canonique : uniquement `min_interval_ms <= max_interval_ms`. Aucune autre contrainte stimulus/interval n’est définie côté backend.

---

## 2. Fichiers créés et modifiés

### Créés

| Fichier | Rôle |
|---|---|
| `frontend/lib/tests/peripheral-vision/runtime-config.ts` | Validation + mapping snake_case → camelCase |
| `frontend/unit/peripheral-vision-runtime.test.ts` | Tests Phase 3.4 |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_4_REPORT.md` | Rapport |

### Modifiés

| Fichier | Rôle |
|---|---|
| `frontend/components/sessions/SessionTestRunner.tsx` | Passe `configuration` à Peripheral Vision |
| `frontend/components/tests/PeripheralVisionTest.tsx` | Résolution, erreur contrôlée, injection |
| `frontend/hooks/usePeripheralVisionTest.ts` | Hook paramétré + reducer factory |
| `frontend/lib/tests/peripheral-vision/positions.ts` | `randomTrialInterval(min, max)` |

---

## 3. Paramètres injectés et mapping

| Backend | Runtime | Usage effectif |
|---|---|---|
| `duration_ms` | `durationMs` | Fin d’exercice (`createPeripheralVisionReducer`) |
| `min_interval_ms` | `minIntervalMs` | Borne basse `randomTrialInterval` |
| `max_interval_ms` | `maxIntervalMs` | Borne haute `randomTrialInterval` |
| `stimulus_visible_ms` | `stimulusVisibleMs` | Timeout de visibilité du stimulus |

Chemin :

```text
SessionTestRunner
  -> configuration
  -> resolvePeripheralVisionRuntime()
  -> PeripheralVisionTestRuntime(runtimeParams)
  -> usePeripheralVisionTest(runtimeParams)
```

---

## 4. Règles de validation

`resolvePeripheralVisionRuntime()` :

1. `null` / `undefined` → legacy
2. slug ≠ `peripheral-vision` → rejet
3. `schema_version` ≠ 1 → rejet
4. difficulté invalide → rejet
5. paramètres manquants (dont `stimulus_visible_ms`) → rejet
6. types non stricts → rejet
7. bornes backend :
   - duration 10000–120000
   - min_interval 300–5000
   - max_interval 300–6000
   - stimulus_visible 150–2000
8. `min_interval_ms > max_interval_ms` → rejet
9. alias non canonique `stimulus_duration_ms` seul → rejeté (clé canonique absente)

Snapshot invalide → UI d’erreur, pas de lancement, pas de fallback Medium.

---

## 5. Comportements historiques préservés

- Snapshot absent → `PERIPHERAL_VISION_LEGACY_RUNTIME_PARAMS`
- Medium = legacy exact : 30000 / 800–1800 / 500
- Mode pratique hors séance → legacy
- Format résultat + `SaveResultEffect` inchangés

---

## 6. Mécanismes système non modifiés

- 6 slots (`PERIPHERAL_POSITIONS`)
- `TIMER_TICK_MS` (= 100)
- `PERIPHERAL_VISION_SCORING` (poids, bandes)
- RNG (`randomInt`)
- Format / scoring / soumission observation
- Aucun autre exercice

---

## 7. Tests exécutés et résultats exacts

### Ciblés

```bash
npm test -- unit/peripheral-vision-runtime.test.ts unit/scoring.test.ts unit/reaction-time-runtime.test.ts
```

- 3 fichiers / **51 tests passed**

### Suite frontend complète

```bash
npm test
```

- 22 fichiers / **206 tests passed**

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

`unit/peripheral-vision-runtime.test.ts` : 22 cas (Easy/Medium/Hard, legacy, rejets, mapping, système, intervalles injectés, durée/reducer, flux réponses, scoring, non-régression).

---

## 8. Problèmes / limites restantes

1. Le prompt utilisait le nom `stimulus_duration_ms` ; le canon backend est `stimulus_visible_ms`. Documenté et respecté.
2. `PERIPHERAL_VISION_SCORING.slowReactionMs` reste fixé à 500 (Medium historique) — scoring système non modifié volontairement.
3. `authorizeResult` (hors chemin session observation) utilise encore les constantes Medium hardcodées.
4. Prochaine étape uniquement sur autorisation explicite.

---

## 9. Confirmations

- Aucune migration Alembic
- Aucune écriture SQL / DB
- Aucune modification backend / schémas canoniques
- Aucune modification V1 (`football-vision-lab`, `dream_care`)
- Aucun déploiement

---

## STOP

**Phase 3.4 terminée.**

Ne pas démarrer Football Visual Scanning, Sequential Visual Search, Digit Memory, Dual Target Tracking, ni un hardening global sans autorisation explicite.
