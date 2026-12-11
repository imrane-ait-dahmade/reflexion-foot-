# EXERCISE CONFIGURATION — PHASE 3.5 REPORT

**Date :** 2026-12-05  
**Périmètre :** Cognitif Connexion Foot V2 — Football Visual Scanning Runtime Injection  
**Statut :** Terminé — STOP avant Sequential Visual Search / Digit Memory / Dual Target / hardening

---

## 1. Fichiers inspectés

- `backend/app/modules/exercise_configuration/application/schemas/football_visual_scanning.py`
- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/components/tests/FootballVisualScanningTest.tsx`
- `frontend/lib/tests/football-visual-scanning/answers.ts`
- `frontend/lib/tests/football-visual-scanning/sequences.json`
- `frontend/lib/tests/scoring.ts`
- patterns de référence : `visual-tracking/runtime-config.ts`, `peripheral-vision/runtime-config.ts`, `reaction-time/runtime-config.ts`, `visual-memory/runtime-config.ts`

### Clarification canonique

Paramètre coach unique : **`time_limit_ms`** (pas un nom inventé).  
Bornes : 5_000–30_000 ms.  
Profils Phase 1 :

| Difficulté | time_limit_ms |
|---|---:|
| Easy | 16_000 |
| Medium | 12_000 |
| Hard | 8_000 |

`sequence_count = 9` est un paramètre **système** (non injecté via le snapshot public). Les neuf séquences restent identiques entre profils.

Durée historique hardcodée : `SCANNING_LIMIT_MS = 12_000` dans `answers.ts`, utilisée pour le timeout d’observation, le compte à rebours UI, et `responseMs` des ratés.

---

## 2. Fichiers créés et modifiés

### Créés

| Fichier | Rôle |
|---|---|
| `frontend/lib/tests/football-visual-scanning/runtime-config.ts` | Validation + mapping snake_case → camelCase |
| `frontend/unit/football-visual-scanning-runtime.test.ts` | Tests Phase 3.5 |
| `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_5_REPORT.md` | Rapport |

### Modifiés

| Fichier | Rôle |
|---|---|
| `frontend/components/sessions/SessionTestRunner.tsx` | Passe `configuration` à Football Visual Scanning |
| `frontend/components/tests/FootballVisualScanningTest.tsx` | Résolution, erreur contrôlée, injection de `timeLimitMs` |

### Non modifiés (contenu / scoring)

- `answers.ts` (`SCANNING_LIMIT_MS`, `SCANNING_SEQUENCES`, `correctPlayer`)
- `sequences.json`
- Format résultat / `SaveResultEffect` / scoring observation

---

## 3. Paramètres canoniques utilisés

| Backend | Runtime | Usage effectif |
|---|---|---|
| `time_limit_ms` | `timeLimitMs` | `setTimeout` d’observation, compte à rebours restant, `responseMs` si miss |

Aucun autre paramètre coach n’existe dans le schéma. Aucun paramètre inventé.

---

## 4. Mapping backend → frontend

```text
SessionTestRunner
  -> configuration (snapshot public)
  -> resolveFootballVisualScanningRuntime()
  -> FootballVisualScanningTestRuntime({ timeLimitMs })
  -> setTimeout(..., timeLimitMs)
  -> remainingMs = timeLimitMs - elapsed
  -> miss responseMs = timeLimitMs
```

`mapFootballVisualScanningParameters({ time_limit_ms })` → `{ timeLimitMs }`.

---

## 5. Règles de validation

`resolveFootballVisualScanningRuntime()` :

1. `null` / `undefined` → legacy (`SCANNING_LIMIT_MS` = 12_000)
2. slug ≠ `football-visual-scanning` → rejet
3. `schema_version` ≠ 1 → rejet
4. difficulté hors `{easy, medium, hard}` → rejet
5. `parameters` absents / non-objet → rejet
6. `time_limit_ms` manquant → rejet
7. type non entier strict → rejet (pas de conversion implicite)
8. hors bornes 5_000–30_000 → rejet

Snapshot présent mais invalide → UI d’erreur, pas de lancement, **pas** de fallback silencieux Medium.

---

## 6. Durée réellement injectée

| Source | timeLimitMs | Effet runtime |
|---|---:|---|
| Snapshot Easy | 16000 | Timeout observation 16 s |
| Snapshot Medium | 12000 | Identique à l’historique |
| Snapshot Hard | 8000 | Timeout observation 8 s |
| Snapshot absent | 12000 (legacy) | Comportement historique inchangé |

Medium snapshot = `SCANNING_LIMIT_MS` exact.

---

## 7. Conservation des neuf séquences et réponses

- `SCANNING_SEQUENCES` toujours chargé depuis `sequences.json` (9 situations).
- `correctPlayer()` et règles (ballon, défenseur adverse, coéquipier libre) inchangés.
- Coordonnées joueurs / réponses attendues non modifiées.
- Aucune classification de contenu Easy/Hard improvisée.

---

## 8. Mécanismes système non modifiés

- Pack de 9 séquences + pitch metrics système
- Scoring client-observed et format de résultats
- Soumission backend via le chemin observation existant
- HMAC / RNG / API snapshots / profils canoniques backend
- Les quatre exercices déjà injectés (VT / VM / RT / PV) — non touchés hors non-régression tests

---

## 9. Tests exécutés et résultats exacts

### Ciblés

```bash
npm test -- unit/football-visual-scanning-runtime.test.ts unit/scanning.test.ts unit/peripheral-vision-runtime.test.ts unit/visual-tracking-runtime.test.ts
```

- **42 tests passed** (FVS runtime + scanning + PV + VT non-régression)

### Suite frontend complète

```bash
npm test
```

- **23 fichiers / 222 tests passed**
- Dont `unit/football-visual-scanning-runtime.test.ts` : **16 tests**
- Non-régression : `visual-tracking-runtime` 19, `visual-memory-runtime` 22, `reaction-time-runtime` 22, `peripheral-vision-runtime` 22 — tous verts

### ESLint

```bash
npm run lint
```

- exit 0 — 0 erreur, 6 warnings préexistants hors périmètre

### TypeScript

```bash
npx tsc --noEmit
```

- exit 0 (`EXIT=0` sur la chaîne `npm test; npm run lint; npx tsc --noEmit`)

Couverture resolver : Easy / Medium / Hard / null / undefined / mauvais slug / mauvaise version / difficulté invalide / paramètre manquant / type incorrect / hors limites / Medium = historique 12 s / mapping / conservation 9 séquences + `correctPlayer` / non-régression configs des 4 exercices injectés.

---

## 10. Problèmes / limites restantes

1. Classification / sous-ensembles de séquences Easy/Hard : travail distinct, non fait ici.
2. `authorizeResult` (hors chemin session observation) peut encore s’appuyer sur des constantes Medium hardcodées — hors périmètre Phase 3.5.
3. Exercices non injectés : Sequential Visual Search, Digit Memory, Dual Target Tracking.
4. Hardening global Phase 3 : non démarré.

---

## 11. Confirmations

- Aucune migration Alembic
- Aucune écriture SQL / DB Neon
- Aucune modification backend / schémas / profils canoniques
- Aucune modification V1 (`football-vision-lab`, `dream_care`)
- Aucun déploiement production
- Aucune modification des séquences, réponses, scoring, HMAC ou RNG

---

## STOP

**Phase 3.5 terminée.**

Ne pas démarrer Sequential Visual Search, Digit Memory, Dual Target Tracking, ni un hardening global, ni une classification de séquences, sans autorisation explicite.
