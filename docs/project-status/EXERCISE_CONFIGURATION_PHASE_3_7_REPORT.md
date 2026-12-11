# EXERCISE CONFIGURATION — PHASE 3.7 REPORT

**Date :** 2026-12-05  
**Périmètre :** Cognitif Connexion Foot V2 — Digit Memory Runtime Injection  
**Statut :** **STOP** — incompatibilité moteur serveur / snapshot ; aucune injection frontend seule

---

## 1. Fichiers inspectés

### Backend

- `backend/app/modules/exercise_configuration/application/schemas/digit_memory.py`
- `backend/app/modules/exercise_configuration/application/registry.py`
- `backend/app/modules/cognitive_engines/digit_memory.py`
- `backend/app/modules/cognitive_engines/application/challenge_service.py`
- `backend/app/modules/cognitive_engines/presentation/router.py`

### Frontend

- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/components/tests/DigitMemoryTest.tsx`
- `frontend/lib/api/challenge-engines.service.ts`
- `frontend/lib/tests/digit-memory/config.ts`
- `frontend/lib/tests/digit-memory/progress.ts`
- `frontend/lib/tests/digit-memory/sequence.ts`
- `frontend/unit/new-exercises.test.ts`
- `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_AUDIT.md` (§4.7, §5.1, §6)
- patterns runtime-config : Visual Memory / Reaction Time / Sequential Visual Search

---

## 2. Schéma backend et paramètres canoniques confirmés

Slug canonique : **`digit-memory`** · `schema_version` attendu : **1**

### Paramètres coach (`DigitMemoryParameters`)

| Clé | Type | Bornes / règles |
|---|---|---|
| `levels` | `list[int]` | longueur 1–12 ; chaque élément entier ∈ [2, 15] ; uniques ; strictement croissants |
| `visible_ms` | `int` | 300–2000 |
| `gap_ms` | `int` | 100–1000 |

### Paramètres système (non exposés au coach)

| Clé | Valeur |
|---|---|
| `stop_on_fail` | `True` (protocole, pas un toggle) |
| `start_level_index` | `1` |
| `digit_range` | `[0, 9]` |
| HMAC / challenge generation | jamais exposé |

---

## 3. Valeurs Easy / Medium / Hard (registre Phase 1)

| Profil | `levels` | `visible_ms` | `gap_ms` |
|---|---|---:|---:|
| Easy | `[3, 4, 5, 6, 7]` | 1000 | 400 |
| Medium | `[3, 4, 5, 6, 7, 8, 9, 10]` | 800 | 300 |
| Hard | `[3, 4, 5, 6, 7, 8, 9, 10]` | 550 | 200 |

Medium = baseline historique frontend (`DIGIT_LEVELS`, `DIGIT_VISIBLE_MS=800`, `DIGIT_GAP_MS=300`) et backend (`DIGIT_LEVELS`, `DIGIT_VISIBLE_MS=800`).

---

## 4. Mapping backend / frontend (attendu vs réel)

| Backend | Frontend attendu | État actuel |
|---|---|---|
| `levels` | ladder adaptive | **Moteur serveur** hardcodé `DIGIT_LEVELS = (3..10)` ; le client ne choisit pas la ladder |
| `visible_ms` | durée d’affichage + rate-limit reveal | Frontend : littéraux `wait(800)` ; Backend : `DIGIT_VISIBLE_MS = 800` (« Trop tôt ») |
| `gap_ms` | pause entre chiffres | Frontend uniquement : littéral `wait(300)` |
| `stop_on_fail` | arrêt au premier échec | Système ; `finished = not exact \|\| level >= len(DIGIT_LEVELS)` côté serveur |

Chemin runtime réel :

```text
SessionTestRunner
  -> DigitMemoryTest
  -> challengeEnginesService.digitStart / digitReveal / digitAnswer
  -> backend cognitive_engines.digit_memory (HMAC token)
  -> persistance résultat serveur
```

Le snapshot de séance **n’est lu ni** par `DigitMemoryTest` **ni** par `challenge_service` / `digit_memory.py`.

---

## 5. Fichiers créés et modifiés

| Action | Fichier |
|---|---|
| Créé | `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_7_REPORT.md` (ce rapport) |
| Non créés | `runtime-config.ts`, tests d’injection, modifications composant / SessionTestRunner |

**Aucune injection n’a été implémentée.**  
Conformément à la consigne : incompatibilité importante → documenter et STOP avant modification métier.

---

## 6. Règles de validation (non implémentées)

Un resolver frontend aurait dû valider slug / schema_version / difficulté / `levels` / `visible_ms` / `gap_ms` avec les bornes ci-dessus.  
Il n’a **pas** été écrit : une validation locale sans moteur serveur aligné donnerait une fausse impression de contrôle.

---

## 7. Paramètres réellement injectés

**Aucun.** Aucun paramètre snapshot ne contrôle actuellement le runtime Digit Memory.

---

## 8. Progression adaptative (état actuel)

- Démarrage niveau 1, longueur = `DIGIT_LEVELS[0]` (= 3).
- Succès exact → niveau + 1, nouvelle séquence serveur.
- Fin de ladder quand `level >= len(DIGIT_LEVELS)` (toujours 8 marches Medium).
- La ladder Easy `[3..7]` **ne peut pas** être appliquée sans que le moteur challenge lise le snapshot.

---

## 9. Vérification stop-on-fail

- Contrat Phase 1 : `stop_on_fail: True` système.
- Runtime serveur : `finished = (not grade["exact"]) or level >= len(DIGIT_LEVELS)`.
- Premier échec → exercice terminé, résultat persisté.
- **Préservé côté serveur actuel** ; ne doit pas devenir un toggle coach.

---

## 10. Scoring et résultats

- Scoring / métriques construits côté serveur (`build_digit_result`, `scoringVersion: digit-memory-1`).
- Soumission via challenge `answer` puis persistance dans `challenge_service`.
- Non modifiés dans cette phase (aucune implémentation).

---

## 11. Incompatibilités bloquantes (motif du STOP)

### A. `levels` — Easy vs moteur

| Source | Ladder |
|---|---|
| Snapshot Easy | `[3, 4, 5, 6, 7]` (5 marches) |
| Moteur challenge | toujours `(3..10)` (8 marches) |

Sans lecture du snapshot dans `digit_memory.py` / `challenge_service.py`, Easy continuerait jusqu’à 10 chiffres.  
Modifier le backend est **hors périmètre** Phase 3.7.

### B. `visible_ms` — Hard vs rate-limit serveur

| Source | Valeur |
|---|---:|
| Snapshot Hard | 550 ms |
| Backend `DIGIT_VISIBLE_MS` | 800 ms |

Si le client seul attendait 550 ms puis rappelait `digitReveal`, le serveur répondrait **« Trop tôt. »**  
Hard casserait. Medium (800) et Easy (1000 ≥ 800) seraient seuls « sûrs » côté timing — injection partielle ≠ critère de validation (« chaque paramètre influence réellement » + « trois profils respectent les valeurs canoniques »).

### C. Duplication FE / BE

Phase 1 `LIMITATIONS` et l’audit Phase 3 l’avaient anticipé :  
l’injection nécessite que **frontend et challenge engine** consomment la même config résolue.  
Le frontend ne peut pas imposer levels / visible rate-limit sans le serveur.

### D. Hors périmètre requis pour une injection sûre

D’après l’audit et l’inspection :

- `backend/.../digit_memory.py`
- `backend/.../challenge_service.py`
- éventuelle API enrichie (`challenge-engines.service.ts`)

Tous **interdits** dans cette phase.

---

## 12. Tests exécutés et résultats exacts

Aucun test d’injection Digit Memory n’a été ajouté (pas d’implémentation).

Suite existante Digit Memory (non réexécutée comme « preuve d’injection » — pas de changement de code runtime) :

- `frontend/unit/new-exercises.test.ts` couvre déjà progression / stop-on-fail / « Trop tôt » sur le moteur local miroir Medium.

**Pas de déclaration de succès d’injection.**  
Gates frontend complets non rejoués comme validation Phase 3.7 : aucun code applicatif Digit Memory modifié.

---

## 13. Limites restantes / suite autorisée

1. **Prérequis hors périmètre :** faire lire le snapshot de séance par le challenge engine Digit Memory (`levels`, `visible_ms` au minimum pour le rate-limit ; `gap_ms` côté UI).
2. Ensuite seulement : resolver frontend + injection des waits `visibleMs` / `gapMs` alignés sur le serveur.
3. Conserver `stop_on_fail` système.
4. Dual Target Tracking (Phase 3.8) a ses propres incompatibilités documentées (Hard 16 vs moteur 14) — non démarré ici.
5. Hardening global — non démarré.

---

## 14. Confirmations

- Aucune migration Alembic
- Aucune écriture SQL / DB Neon
- Aucune modification backend / schémas / profils canoniques
- Aucune modification frontend Digit Memory / SessionTestRunner (hors ce rapport)
- Aucune modification HMAC / RNG
- Aucune modification V1 (`football-vision-lab`, `dream_care`)
- Aucun déploiement production

---

## STOP

**Phase 3.7 non complétée côté injection** — arrêt volontaire après inspection.

Motif : le snapshot coach (`levels`, `visible_ms`, `gap_ms`) ne peut pas contrôler réellement et sûrement le runtime tant que le moteur challenge serveur reste figé sur Medium (`DIGIT_LEVELS` 3–10, `DIGIT_VISIBLE_MS=800`). Une injection frontend seule violerait les critères (Easy ladder, Hard timing) ou exigerait des changements backend interdits.

Ne pas démarrer Phase 3.8 Dual Target Tracking, ni hardening, ni modification des profils / backend / DB, sans autorisation explicite.
