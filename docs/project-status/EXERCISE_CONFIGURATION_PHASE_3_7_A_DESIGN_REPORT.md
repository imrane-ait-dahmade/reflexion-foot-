# EXERCISE CONFIGURATION — PHASE 3.7-A DESIGN REPORT

**Date :** 2026-12-05  
**Nature :** Audit technique et conception uniquement (READ-ONLY)  
**Périmètre :** Digit Memory — intégration serveur du snapshot de séance dans le challenge engine  
**Statut :** Conception livrée — **STOP** avant toute implémentation

Légende des constats :

| Marqueur | Signification |
|---|---|
| **Confirmé** | Observé directement dans le code inspecté |
| **Déduit** | Conséquence logique de l’architecture existante |
| **Proposition** | Conception proposée pour une future phase autorisée |
| **À vérifier** | Point ouvert nécessitant une décision ou une mesure |

---

## 1. Résumé exécutif

Digit Memory est aujourd’hui un **moteur challenge serveur** (HMAC) qui ignore totalement le snapshot `session_exercises.configuration`. Les constantes Medium (`DIGIT_LEVELS = 3…10`, `DIGIT_VISIBLE_MS = 800`) pilotent ladder et rate-limit. Le frontend duplique les waits `800` / `300` en littéraux.

Une injection frontend seule est **insuffisante et dangereuse** (Phase 3.7) : Easy ne raccourcit pas la ladder serveur ; Hard (`visible_ms=550`) heurterait le rate-limit `800`.

**Proposition centrale :** au `action=start`, le serveur charge le snapshot **persisté** de l’exercice Digit Memory de la séance du joueur, le valide, applique Medium historique si absent, refuse si présent mais invalide, et **lie** `levels` + `visible_ms` (+ hash) au token HMAC. Le client utilise uniquement la projection publique pour `visible_ms` / `gap_ms` d’affichage — **jamais** comme source d’autorité.

Aucun code applicatif n’a été modifié dans cette phase.

---

## 2. Architecture actuelle réellement constatée

### 2.1 Snapshot de séance

| Élément | Constat | Statut |
|---|---|---|
| Stockage | `session_exercises.configuration` JSONB, défaut `'{}'` | **Confirmé** (`cognitive_tests/infrastructure/models.py`) |
| Contenu à la création | Snapshot complet via `resolve_configuration(...).to_snapshot_dict()` + `resolved_at` : slug, versions, difficulté, `parameters`, **`system_parameters`**, `configuration_hash` | **Confirmé** (`session_service._resolved_snapshot_payload`) |
| Mutation | Remplacement des exercices / config **uniquement en `draft`** | **Confirmé** (`replace_exercises`) |
| Projection publique | `project_session_exercise_configuration` omet `system_parameters` / `limitations` | **Confirmé** |
| Progress joueur | `PlayerExerciseProgressItem.configuration` = projection publique (ou `None` si vide/invalide) | **Confirmé** |

### 2.2 Challenge engine

| Élément | Constat | Statut |
|---|---|---|
| Route | `POST /api/v1/player/exercises/digit-memory` | **Confirmé** |
| Auth | Bearer player JWT → `PlayerSessionPrincipal(player_id, session_id, session_player_id)` | **Confirmé** |
| Body | `{ action, token?, answer? }` — **aucun** paramètre de config | **Confirmé** |
| `start` | `_resolve_open_exercise(..., "digit-memory")` puis `begin_digit_attempt(...)` **sans lire** `ex.configuration` | **Confirmé** |
| Ladder | `DIGIT_LEVELS = (3,4,5,6,7,8,9,10)` hardcodé | **Confirmé** |
| Rate-limit reveal | `DIGIT_VISIBLE_MS = 800` hardcodé | **Confirmé** |
| Stop-on-fail | `finished = (not exact) or level >= len(DIGIT_LEVELS)` | **Confirmé** |
| Token | Payload JSON signé HMAC : `sessionPlayerId`, `sessionId`, seed, level, phase, métriques… | **Confirmé** |
| Secret | `settings.jwt_secret` (≥ 32) | **Confirmé** |

### 2.3 Frontend

| Élément | Constat | Statut |
|---|---|---|
| Runner | `SessionTestRunner` **ne passe pas** `configuration` à `DigitMemoryTest` | **Confirmé** |
| Waits | `wait(800)` / `wait(300)` littéraux dans `playLevel` | **Confirmé** |
| API | `digitStart` / `digitReveal` / `digitAnswer` sans config | **Confirmé** |
| Lib locale | `config.ts` / `progress.ts` mirroir Medium (tests / legacy) | **Confirmé** |

### 2.4 Comment récupérer le snapshot aujourd’hui (serveur)

Chemin **déjà disponible** sans nouvelle table :

```text
principal.session_id + slug "digit-memory"
  -> player_access_service.get_progress(...)  # charge TrainingSession + exercises
  -> exercise = next(ex for ex in progress.exercises if ex.slug == slug)
  -> session_exercise_id
```

**Confirmé :** `_resolve_open_exercise` obtient déjà `session_exercise_id` puis appelle `start_exercise`.  
**Déduit :** l’objet ORM `SessionExercise` correspondant (avec `configuration` JSONB complète, y compris `system_parameters`) est accessible via la même session SQLAlchemy / relation `training.exercises` — mais **n’est pas lu** par le challenge service aujourd’hui.

**À vérifier (implémentation future) :** helper dédié `load_session_exercise_configuration(session, session_exercise_id)` pour éviter de dépendre uniquement de la projection publique (qui strippe `system_parameters`). Le moteur a besoin des **coach parameters** validés ; les system params peuvent rester lus depuis le registre ou le JSON stocké.

---

## 3. Flux actuel de création et de validation des challenges

```text
[Player JWT]
    |
    v
POST /digit-memory { action: "start" }
    -> auth principal
    -> get_progress : exercice digit-memory non complété ?
    -> start_exercise (ordre séquentiel, attempt in_progress)
    -> begin_digit_attempt(session_player_id, session_id)  // IGNORE snapshot
    -> token HMAC (level=1, length=3)
    |
    v
POST { action: "digit", token }
    -> reveal_next_digit(token, now)
    -> rate-limit: now >= lastDigitAt + 800
    -> digit dérivé HMAC(seed, level, index)  // jamais dans le token
    |
    v
POST { action: "answer", token, answer[] }
    -> grade exact / positional
    -> si exact et niveau < 8 : nouveau token level+1
    -> sinon : build_digit_result + complete_exercise
    -> vérifie sessionPlayerId == principal uniquement à la fin
```

**Confirmé :** `action=digit` ne revalide pas l’appartenance token ↔ principal.  
**Confirmé :** aucun store serveur de challenge actif (stateless token).  
**Confirmé :** la séquence n’est jamais envoyée dans le token.

---

## 4. Analyse de la frontière de confiance

### 4.1 Interdiction absolue

**Proposition :** le client ne doit **jamais** poster `levels` / `visible_ms` / `gap_ms` comme source de vérité. Toute API qui « fait confiance » au body client pour ces champs est refusée par conception.

### 4.2 Contrôles existants

| Contrôle | État | Statut |
|---|---|---|
| Joueur authentifié (Bearer) | Oui | **Confirmé** |
| Session `in_progress` | Oui (`_load_participation`) | **Confirmé** |
| Participation non withdrawn | Oui | **Confirmé** |
| Exercice appartient à la session | Oui (slug dans progress) | **Confirmé** |
| Ordre séquentiel des exercices | Oui (`start_exercise`) | **Confirmé** |
| Exercice non déjà complété | Oui | **Confirmé** |
| Config immuable après start session | Remplacement exercices = draft only | **Confirmé** |
| Token lié au `sessionPlayerId` | Au finish answer seulement | **Confirmé** |
| Snapshot lu / validé au challenge | **Non** | **Confirmé** |
| `schema_version` / slug snapshot vérifiés au challenge | **Non** | **Confirmé** |

### 4.3 Contrôles à ajouter (conception)

**Proposition :**

1. Sur `start` : charger JSONB brut `session_exercises.configuration` pour l’exercice résolu.
2. Valider slug `digit-memory`, `schema_version == 1`, paramètres via `DigitMemoryParameters`.
3. Binder dans le token : `sessionExerciseId`, `configurationHash`, `levels`, `visibleMs` (et éventuellement `schemaVersion`).
4. Sur `digit` / `answer` : après `read_challenge`, vérifier `token.sessionPlayerId == principal.session_player_id` et `token.sessionId == principal.session_id` (renforcer dès le reveal).
5. Optionnel : recharger le hash DB et le comparer au hash token (défense si mutation anormale) — **À vérifier** coût / nécessité car draft-lock existe déjà.

---

## 5. Analyse détaillée des trois paramètres

### 5.1 `levels`

| Profil | Valeur canonique |
|---|---|
| Easy | `[3, 4, 5, 6, 7]` |
| Medium | `[3, 4, 5, 6, 7, 8, 9, 10]` |
| Hard | `[3, 4, 5, 6, 7, 8, 9, 10]` |

**Confirmé :** indexation actuelle = niveau 1-based ; `digit_length(level) = DIGIT_LEVELS[level-1]` ; fin = `level >= len(DIGIT_LEVELS)` ; échec exact → finished.

**Proposition :** remplacer `DIGIT_LEVELS` global par la liste `levels` du snapshot (ou Medium legacy), passée / signée dans le token :

- `start_level_index` système reste `1` (premier élément de `levels`).
- `length = levels[level - 1]`.
- Fin de ladder : `level >= len(levels)`.
- Stop-on-fail inchangé : `not exact ⇒ finished`.
- Ne pas exposer `stop_on_fail` au coach.

**Note architecture doc ancienne :** proposait `startLevel` / `maxLevel` — **obsolète** face au schéma Phase 1 (`levels` array). Suivre le schéma Pydantic actuel.

### 5.2 `visible_ms`

| Profil | Valeur |
|---|---:|
| Easy | 1000 |
| Medium | 800 |
| Hard | 550 |

**Confirmé :** serveur et frontend Medium = 800.  
**Confirmé :** rate-limit = `now_ms < lastDigitAt + DIGIT_VISIBLE_MS` → « Trop tôt ».  
**Confirmé :** horloge = `time.time() * 1000` serveur (pas d’horloge client).

**Risques :**

| Risque | Analyse | Statut |
|---|---|---|
| Hard 550 vs serveur 800 | Client trop rapide → rejets | **Confirmé** (Phase 3.7) |
| Easy 1000 | Client plus lent que rate-limit 800 → OK fonctionnellement | **Déduit** |
| Latence réseau | Le rate-limit mesure l’intervalle entre **requêtes serveur**, pas l’affichage pixel-perfect | **Confirmé** / **Déduit** |
| Révélation prématurée | Si on baisse le rate-limit sans lier au snapshot, un client malveillant accélère | **Déduit** |

**Proposition — intégrité temporelle :**

1. `visible_ms` du snapshot devient la borne serveur **signée dans le token**.
2. `reveal_next_digit` utilise `token["visibleMs"]` (validé à la création), pas une constante globale.
3. Le frontend attend **la même** `visible_ms` (projection publique) avant d’appeler `digit`.
4. **Ne pas** ajouter un slack client-contrôlé qui réduirait la borne.
5. **À vérifier (décision produit) :** slack serveur fixe mineur (ex. 0–50 ms) pour jitter d’horloge uniquement — documenter si adopté ; défaut recommandé = **0** (comportement actuel Medium).

### 5.3 `gap_ms`

| Profil | Valeur |
|---|---:|
| Easy | 400 |
| Medium | 300 |
| Hard | 200 |

**Confirmé :** absent du moteur serveur ; pause UI entre `setDigit(null)` et le reveal suivant.

**Proposition — décision justifiée :**

- `gap_ms` reste une **propriété de présentation** lue depuis le snapshot **public** côté frontend.
- Le serveur n’a pas besoin de rate-limiter le gap séparément si `visible_ms` borne déjà l’intervalle minimum entre reveals (le gap s’ajoute après extinction visuelle, avant le prochain `digit` ; l’intervalle total client ≈ `visible_ms + gap_ms` ≥ `visible_ms`).
- Ne pas exposer `gap_ms` comme champ mutable dans le body API.
- Option future (non requise) : inclure `gapMs` dans le token pour audit — **pas nécessaire** pour l’intégrité challenge.

### 5.4 Paramètres système

**Confirmé :** `stop_on_fail=true`, `start_level_index=1`, `digit_range=[0,9]` dans `SYSTEM_PARAMETERS`.  
**Proposition :** rester hors DTO public ; forcer `stop_on_fail` côté moteur même si un JSON corrompu disait autrement (défense en profondeur : lire depuis registre pour Digit Memory).

---

## 6. Architecture cible proposée

```text
                    ┌─────────────────────────────┐
                    │ session_exercises.configuration │
                    │ (JSONB, draft-immutable)        │
                    └──────────────┬──────────────┘
                                   │ load + validate (serveur)
                                   v
┌──────────────┐   start    ┌──────────────────────┐
│ DigitMemory  │ ─────────► │ challenge_service      │
│ Test (FE)    │            │ + digit_memory engine  │
│ waits from   │ ◄─ token ─ │ HMAC binds levels,     │
│ public snap  │            │ visibleMs, hash, ids   │
└──────────────┘            └──────────────────────┘
        │ digit / answer              │
        └─────────────────────────────┘
              serveur autorité
```

Principes :

1. **Serveur = autorité** ladder + rate-limit + grade + persist.
2. **Snapshot DB = source** des paramètres coach.
3. **Frontend = présentation** (`visible_ms`, `gap_ms` affichage) alignée sur projection déjà transportée (Phase 3.0).
4. **HMAC = liaison** config effective ↔ challenge en cours.
5. **Legacy** : snapshot vide → constantes Medium actuelles.
6. **Invalid** : snapshot présent invalide → erreur contrôlée, pas de challenge.

---

## 7. Flux cible de bout en bout

### 7.1 Start

1. Auth principal (**Confirmé** existant).
2. `_resolve_open_exercise` → `session_exercise_id` (**Confirmé**).
3. **Proposition :** charger `SessionExercise.configuration` brut.
4. Résoudre runtime serveur :
   - `{}` / absent → legacy Medium ;
   - présent → validate slug/version/`DigitMemoryParameters` ;
   - invalide → `ValidationError` explicite, **pas** de token.
5. `begin_digit_attempt(..., levels, visible_ms, configuration_hash, session_exercise_id)`.
6. Réponse start inchangée fonctionnellement : `{ token, level, length }`  
   **Proposition optionnelle :** ajouter `presentation: { visible_ms, gap_ms }` **non autoritatif** pour éviter un second round-trip — **À vérifier** vs usage exclusif du progress snapshot déjà en FE.

### 7.2 Reveal / Answer

1. `read_challenge` + vérif `sessionPlayerId` / `sessionId` vs principal (**renforcement proposé**).
2. Rate-limit avec `token.visibleMs`.
3. Progression avec `token.levels` (ou structure équivalente).
4. Finish → `_persist_result` inchangé (**Confirmé** chemin).

### 7.3 Frontend

1. `SessionTestRunner` passe `configuration` (comme autres exercices).
2. Resolver FE (future 3.7-B) : legacy / valid / invalid block UI.
3. `playLevel` : `wait(visibleMs)` puis `wait(gapMs)`.
4. API body **sans** paramètres coach.

---

## 8. Contrat API actuel et proposé

### 8.1 Actuel (**Confirmé**)

**Request**

```json
{ "action": "start" }
{ "action": "digit", "token": "..." }
{ "action": "answer", "token": "...", "answer": [1,2,3] }
```

**Start response**

```json
{ "token": "...", "level": 1, "length": 3 }
```

**Digit response**

```json
{ "digit": 7, "shown": 1, "length": 3, "answer": false, "token": "..." }
```

**Answer (continue)**

```json
{ "exact": true, "positional": 3, "positionErrors": 0, "finished": false,
  "level": 2, "length": 4, "token": "..." }
```

**Answer (fini)**

```json
{ "exact": false, "positional": 1, "positionErrors": 2, "finished": true,
  "summary": { "maximumDigitsMemorized": 4, "levelsCompleted": 2, "incorrectSequences": 1 } }
```

Informations déjà au serveur : principal JWT, progress, `session_exercise_id`, JSONB configuration.  
Manquant aujourd’hui : **consommation** du JSONB dans le moteur.

### 8.2 Cible (**Proposition**)

- **Même routes et mêmes actions** — pas de nouvelles routes nécessaires.
- Body client : **inchangé** (pas de paramètres coach).
- Start response : optionnellement enrichie avec timings de présentation (redondants avec progress).
- Erreurs nouvelles possibles :
  - configuration invalide / slug / schema_version ;
  - (existantes) jeton, trop tôt, déjà enregistré, test hors session.

Ne jamais renvoyer `system_parameters`, secrets, seed brut, ou MAC internals.

---

## 9. Gestion des snapshots historiques et invalides

### Cas A — Snapshot absent / `{}` (**Proposition**, aligné Phase 3 FE)

| Comportement | Détail |
|---|---|
| Détection | `configuration` falsy ou `{}` (comme projection → `None`) |
| Runtime | Medium historique : levels `3…10`, visible `800`, gap FE `300` |
| Migration / backfill | **Interdit** |
| Challenge | Généré normalement |

### Cas B — Snapshot présent mais invalide (**Proposition**)

| Comportement | Détail |
|---|---|
| Exemples | mauvais slug, `schema_version ≠ 1`, levels non croissants, bornes hors limites, types incorrects |
| Runtime | **Aucun** fallback Medium silencieux |
| API | `ValidationError` explicite (message stable pour FE) |
| FE | Si projection publique aussi invalide / inconsistent : écran d’erreur avant start (pattern 3.1–3.6) |
| Token | Non émis |

**À vérifier :** `project_session_exercise_configuration` retourne `None` sur Pydantic fail — le FE verrait `null` (legacy) alors que le JSONB brut est corrompu. Le **serveur challenge** doit valider le JSONB brut, pas seulement la projection, pour éviter un faux legacy.

---

## 10. Préservation HMAC et protections anti-rejeu

### Cycle actuel (**Confirmé**)

1. `challenge_seed()` → seed dans token.  
2. `sign_challenge` body.mac.  
3. Digits dérivés à la volée via `unit_float(secret, seed:digit-memory:level:index)`.  
4. Chaque reveal / advance ré-émet un token signé avec état mis à jour.  
5. Ancien token d’un état antérieur reste **cryptographiquement valide** s’il n’est pas expiré autrement — pas de révocation serveur.

### Intégration config (**Proposition**)

| Mesure | But |
|---|---|
| Inclure `levels`, `visibleMs`, `configurationHash`, `sessionExerciseId` dans le payload signé | Empêcher un client de forger une ladder / timing |
| Vérifier principal ↔ token ids à chaque action | Réduire le vol de token cross-joueur |
| Ne pas mettre la séquence dans le token | Inchangé |
| Ne pas changer l’algorithme HMAC | Contrainte absolue de cette conception |

### Limites actuelles (**Confirmé** / **Déduit**)

- Pas de jeton one-time store : rejeu d’un token d’état antérieur possible tant que l’exercice n’est pas `completed`.
- Deux `start` successifs : deux tokens valides concurrents (**Confirmé** : `start_exercise` idempotent si attempt déjà `in_progress`, mais `begin_digit_attempt` crée quand même un **nouveau** seed/token).

**Proposition minimale (sans nouvelle table) :**

- Documenter le risque multi-start.
- Option légère : stocker `challenge_epoch` ou `attemptStartedAt` dans le token et exiger monotonicité — **À vérifier** vs complexité.
- Option plus forte (hors scope minimal) : colonne / cache du token courant — **ne pas ajouter** sans nécessité démontrée.

La complétion `complete_exercise` reste la barrière anti double-persist (**Confirmé** ConflictError).

---

## 11. Gestion de la concurrence

| Scénario | Comportement actuel | Proposition |
|---|---|---|
| 2× `digitStart` | 2 tokens ; attempt unique in_progress | Accepter le dernier token utilisé ; éventuellement renvoyer le même protocole. Documenter. **À vérifier** produit |
| 2× `digitReveal` | Course sur `shown` ; tokens divergents | Stateless ; le grade final impose cohérence séquence. Risque faible si UI single-thread |
| 2× `digitAnswer` | Premier finish persiste ; second Conflict/Validation | **Confirmé** garde-fou persist |
| Ancien token après nouveau start | Toujours vérifiable HMAC | Renforcer bind `sessionExerciseId` + refuse si exercise completed |
| Session cancelled mid-challenge | `_load_participation` échoue si status ≠ in_progress | **Confirmé** sur progress paths ; **À vérifier** que `digit`/`answer` appellent bien un path qui revalide la session (aujourd’hui `digit` **ne** recharge **pas** la participation — seulement `read_challenge`) |

**Proposition importante :** avant `digit` et `answer`, appeler un check participation léger (session in_progress, non withdrawn) — aujourd’hui **manquant** sur ces actions (**Confirmé** dans `handle_digit_memory`).

Configuration modifiée pendant challenge : impossible via API normale post-draft (**Confirmé**). Hash dans token couvre une altération DB anormale.

---

## 12. Plan de tests (future implémentation)

### Unitaires moteur (`digit_memory.py`)

- Easy ladder 3→7 ; Medium/Hard 3→10.  
- `visible_ms` 1000 / 800 / 550 dans rate-limit.  
- Stop-on-fail.  
- Fin de ladder exacte.  
- Legacy constants si config absente.  
- Rejet params invalides à la construction d’attempt.

### Intégration backend (`challenge_service` + API)

- Start charge snapshot séance.  
- Snapshot invalide → 4xx, pas de token.  
- Mauvais slug / schema_version.  
- Session non autorisée / exercice hors session / session terminée.  
- `digit` trop tôt selon `visible_ms` Hard.  
- Token d’un autre `sessionPlayerId` rejeté dès reveal.  
- Double complete → conflict.  
- Non-régression scoring `digit-memory-1`.

### Frontend

- Resolver Easy/Medium/Hard / null / invalid.  
- Injection réelle `wait(visibleMs)` / `wait(gapMs)`.  
- Blocage UI snapshot invalide.  
- Non-régression des 6 exercices déjà injectés + Sequential.

### Concurrence / sécurité

- Rejeu token après complete.  
- Réponses simultanées.  
- Start sans Digit Memory dans la session.

---

## 13. Risques et décisions encore ouvertes

| # | Question | Impact | Statut |
|---|---|---|---|
| 1 | Slack ms sur rate-limit `visible_ms` ? | Hard UX vs intégrité | **À vérifier** — défaut proposé 0 |
| 2 | Enrichir start response avec timings vs FE-only progress snapshot ? | Contrat API | **À vérifier** |
| 3 | Politique multi-`digitStart` (dernier gagne vs idempotent token) | Concurrence | **À vérifier** |
| 4 | Revalider hash DB à chaque reveal ? | Perf vs défense | **À vérifier** — start-bind peut suffire |
| 5 | Snapshot attempt (`test_attempts.configuration_snapshot`) de l’archi doc | Hors besoin minimal 3.7 ; session snapshot existe déjà | **Déduit** / différé |
| 6 | Aligner lib FE `progress.ts` locale (miroir) sur params injectés | Tests unitaires hors API | Future 3.7-B |
| 7 | `project_*` masque les JSON corrompus en `null` | Faux legacy FE | **Confirmé** risque — serveur doit valider le brut |

---

## 14. Liste minimale des fichiers à modifier (future phase autorisée)

### Backend (obligatoire)

1. `backend/app/modules/cognitive_engines/digit_memory.py` — ladder + `visible_ms` paramétrés ; bind token.  
2. `backend/app/modules/cognitive_engines/application/challenge_service.py` — load/validate snapshot ; checks participation sur digit/answer.  
3. Tests : `backend/tests/test_cognitive_engines_unit.py` (et/ou nouveaux tests challenge + session config).

### Backend (éventuel, minimal)

4. Petit helper dans `test_sessions` pour charger la config brute d’un `session_exercise_id` (éviter duplication).  
5. Messages d’erreur / codes stables si besoin FE.

### Frontend (après ou avec backend aligné)

6. `frontend/lib/tests/digit-memory/runtime-config.ts` (nouveau).  
7. `frontend/components/tests/DigitMemoryTest.tsx` — resolve + waits injectés.  
8. `frontend/components/sessions/SessionTestRunner.tsx` — passer `configuration`.  
9. `frontend/unit/digit-memory-runtime.test.ts` (nouveau).  
10. Ajustements tests `new-exercises.test.ts` si le miroir local est paramétré.

### Documentation

11. Rapport d’implémentation Phase 3.7-B (à créer lors de l’autorisation).

**Hors liste minimale :** migrations, profils canoniques, HMAC algo, Dual Target, V1.

---

## 15. Ordre recommandé d’implémentation

1. **Helper + validation snapshot serveur** (load brut, legacy vs invalid).  
2. **Paramétrer `digit_memory.py`** (`levels`, `visible_ms` via token) + tests unitaires moteur.  
3. **Brancher `challenge_service.handle_digit_memory`** (start + checks auth sur digit/answer).  
4. **Tests d’intégration API** Easy/Medium/Hard + legacy + invalid + authz.  
5. **Frontend resolver + injection waits + SessionTestRunner**.  
6. **Gates FE + non-régression**.  
7. **Rapport Phase 3.7-B** puis STOP avant Dual Target / hardening.

Ne pas livrer le frontend Hard avant que le serveur accepte `visible_ms=550`.

---

## 16. Confirmations READ-ONLY (cette phase)

| Contrôle | Résultat |
|---|---|
| Fichier livrable | `docs/project-status/EXERCISE_CONFIGURATION_PHASE_3_7_A_DESIGN_REPORT.md` uniquement |
| Code applicatif modifié par cette phase | **Non** (aucun changement intentionnel) |
| Migration Alembic | **Non** |
| Écriture DB / Neon | **Non** |
| Backend / profils / HMAC | **Non modifiés ici** |
| V1 | **Non touché** |
| Phase 3.8 / hardening | **Non démarrés** |

Note : le working tree peut déjà contenir des diffs antérieurs hors de cette phase ; cette phase n’y a rien ajouté côté applicatif.

---

## STOP

**Phase 3.7-A terminée (conception).**

Attendre une autorisation explicite avant toute implémentation (Phase 3.7-B serveur + frontend Digit Memory).

Ne pas démarrer Dual Target Tracking ni le hardening global.
