# EXERCISE CONFIGURATION — PHASE 3 AUDIT

**Date :** 2026-12-04  
**Périmètre :** Cognitif Connexion Foot V2 uniquement (`football-vision-test`)  
**Mode :** Audit strict read-only — aucune implémentation Phase 3 commencée

---

## 1. Executive Summary

Le snapshot persisté de `session_exercises.configuration` est **bien présent côté backend** et **bien projeté dans les API de progression**, mais il **n’est pas encore consommé par le frontend runtime**.

Constat principal :

`Session -> SessionExercise.configuration -> PlayerSessionProgressResponse` fonctionne côté backend, puis la configuration est **perdue dans le mapping frontend** avant l’entrée dans `SessionTestRunner`.

En conséquence :

- la source de vérité historique existe ;
- les exercices continuent néanmoins d’exécuter leurs **constantes hardcodées frontend** ;
- les deux moteurs serveur (`digit-memory`, `dual-target-tracking`) continuent d’utiliser leurs **constantes backend** internes ;
- la Phase 3 peut être mise en oeuvre progressivement, **sans nouvelle architecture**, en commençant par `visual-tracking`.

Blocages/incompatibilités confirmés avant une injection sûre :

1. le frontend ne transporte pas encore `configuration` dans ses types/mappers ;
2. `football-visual-scanning` garde `SCANNING_LIMIT_MS = 12000` en dur ;
3. `digit-memory` duplique des timings dans le composant frontend (`wait(800)` / `wait(300)`) ;
4. `dual-target-tracking` Hard autorise `16` objets dans le Configuration Core, alors que le moteur serveur est plafonné à `14` ;
5. les exercices client-observed restent falsifiables côté navigateur, indépendamment du snapshot.

---

## 2. Architecture réelle constatée

### Backend

- Snapshot stocké dans `backend/app/modules/cognitive_tests/infrastructure/models.py` via `SessionExercise.configuration` (JSONB).
- Snapshot résolu/persisté dans `backend/app/modules/test_sessions/application/session_service.py` :
  - `_resolved_snapshot_payload()`
  - `_resolve_session_exercises()`
  - `create_session()`
  - `replace_exercises()`
- Projection API sûre dans `backend/app/modules/test_sessions/application/configuration_projection.py` :
  - `project_session_exercise_configuration()`
- Snapshot renvoyé dans :
  - `SessionExerciseResponse`
  - `SessionDashboardExercise`
  - `PlayerExerciseProgressItem`
  dans `backend/app/modules/test_sessions/application/schemas.py`

### Frontend

- Récupération progression joueur : `frontend/lib/api/sessions.service.ts` via `playerProgress()`
- Mapping de la réponse : `frontend/lib/sessions/player-v2.ts` via `mapPlayerProgress()`
- Sélection et lancement du runtime : `frontend/components/sessions/SessionTestRunner.tsx`

### Fait observé

Le backend expose désormais le snapshot, mais `frontend/lib/api/types.ts` et `frontend/lib/sessions/player-v2.ts` **ne le transportent pas jusqu’aux composants runtime**.

---

## 3. Flux complet Session → Runtime

### 3.1 Flux réel constaté

```text
Create / Replace Session
  -> session_service.resolve_configuration(...)
  -> session_exercises.configuration (JSONB persisted snapshot)
  -> player_access_service.get_progress()
  -> PlayerSessionProgressResponse.exercises[].configuration
  -> sessionsService.playerProgress()
  -> mapPlayerProgress()  [configuration dropped here]
  -> PlayerPlayHub / SessionTestRunner
  -> slug switch -> exercise component
  -> hardcoded frontend runtime constants
  -> result submission
```

### 3.2 Réponses aux questions clés

1. **Le joueur reçoit-il effectivement le snapshot ?**  
   **Oui côté backend/API.**  
   Fichiers :  
   - `backend/app/modules/test_sessions/application/player_access_service.py` (`get_progress`)  
   - `backend/app/modules/test_sessions/application/schemas.py` (`PlayerExerciseProgressItem`)

2. **Le composant runtime reçoit-il cette configuration ?**  
   **Non.** `SessionTestRunner` ne reçoit ni ne passe de config runtime.

3. **Le snapshot est-il perdu à un moment du parcours ?**  
   **Oui.** Il est perdu dans `frontend/lib/sessions/player-v2.ts` (`mapPlayerProgress`), qui ne conserve que :
   - `sessionExerciseId`
   - `testSlug`
   - `name`
   - `completed`
   - `displayOrder`

4. **Existe-t-il plusieurs chemins d’exécution ?**  
   **Oui.**
   - 6 exercices client-observed soumis via `POST /player/exercises/{slug}/complete`
   - 2 moteurs serveur via `challenge-engines.service.ts` puis `challenge_service.py`

5. **Une même configuration pourrait-elle être remplacée par une valeur frontend ?**  
   **Oui actuellement en pratique**, puisque le runtime lit encore ses constantes locales et ignore le snapshot.

6. **Comment garantir l’association résultat <-> bonne configuration ?**  
   À ce stade, l’association forte n’est garantie que par :
   - `session_exercise_id`
   - l’ordre de progression
   - l’appartenance de l’exercice à la session  
   **Pas** par consommation effective du snapshot au runtime.

---

## 4. Audit détaillé des huit exercices

## 4.1 `visual-tracking`

| Élément | Constat |
|---|---|
| Runtime | `frontend/components/tests/VisualTrackingTest.tsx`, `frontend/hooks/useVisualTrackingTest.ts` |
| Configuration actuelle | `VISUAL_TRACKING_CONFIG`, `VISUAL_TRACKING_SCORING`, `TIMER_TICK_MS` |
| Source actuelle | `frontend/lib/tests/visual-tracking/config.ts` |
| Snapshot disponible | Oui via `PlayerExerciseProgressItem.configuration`, mais perdu avant runtime |
| Paramètres injectables | `item_count`, `duration_ms`, `min_speed`, `max_speed` |
| Paramètres système | `min_number`, `max_number`, `item_size`, `max_frame_delta_ms`, `spawn_attempts`, `timer_tick_ms`, scoring weights |
| Scoring | Local (`buildVisualTrackingResult`, `calculateVisualTrackingScore`) |
| Résultats | `SaveResultEffect` -> `submitExerciseResultV2()` -> observation endpoint |
| Modifications nécessaires | `frontend/lib/api/types.ts`, `frontend/lib/sessions/player-v2.ts`, `SessionTestRunner.tsx`, `VisualTrackingTest.tsx`, `useVisualTrackingTest.ts`, `visual-tracking/config.ts` |
| Risques | fallback silencieux vers constantes hardcodées ; besoin de préserver Medium exact |

## 4.2 `visual-memory`

| Élément | Constat |
|---|---|
| Runtime | `frontend/components/tests/VisualMemoryTest.tsx`, `frontend/hooks/useVisualMemoryTest.ts` |
| Configuration actuelle | `VISUAL_MEMORY_CONFIG`, `VISUAL_MEMORY_SCORING`, `TIMER_TICK_MS` |
| Source actuelle | `frontend/lib/tests/visual-memory/config.ts` |
| Snapshot disponible | Oui backend/API, non consommé runtime |
| Paramètres injectables | `grid_columns`, `grid_rows`, `targets_per_round`, `memorize_ms`, `duration_ms` |
| Paramètres système | `timer_tick_ms`, scoring weights |
| Scoring | Local |
| Résultats | Observation payload |
| Modifications nécessaires | composant, hook, config module, DTO/session mapping |
| Risques | divergence grid/targets si fallback local conservé |

## 4.3 `reaction-time`

| Élément | Constat |
|---|---|
| Runtime | `frontend/components/tests/ReactionTimeTest.tsx`, `frontend/hooks/useReactionTimeTest.ts` |
| Configuration actuelle | `REACTION_TIME_CONFIG`, `REACTION_TIME_SCORING` |
| Source actuelle | `frontend/lib/tests/reaction-time/config.ts` |
| Snapshot disponible | Oui backend/API, non injecté |
| Paramètres injectables | `attempts`, `min_delay_ms`, `max_delay_ms` |
| Paramètres système | `too_early_ms`, scoring bands, penalties |
| Scoring | Local |
| Résultats | Observation payload |
| Modifications nécessaires | runtime props/hooks + mapping snake_case -> camelCase |
| Risques | incohérence UX si `too_early_ms` reste local sans décision explicite |

## 4.4 `peripheral-vision`

| Élément | Constat |
|---|---|
| Runtime | `frontend/components/tests/PeripheralVisionTest.tsx`, `frontend/hooks/usePeripheralVisionTest.ts` |
| Configuration actuelle | `PERIPHERAL_VISION_CONFIG`, `PERIPHERAL_VISION_SCORING`, `PERIPHERAL_POSITIONS`, `TIMER_TICK_MS` |
| Source actuelle | `frontend/lib/tests/peripheral-vision/config.ts`, `positions.ts` |
| Snapshot disponible | Oui backend/API, non consommé |
| Paramètres injectables | `duration_ms`, `min_interval_ms`, `max_interval_ms`, `stimulus_visible_ms` |
| Paramètres système | `slot_count`, `timer_tick_ms`, positions fixes, scoring |
| Scoring | Local |
| Résultats | Observation payload |
| Modifications nécessaires | hook, composant, interval/visibility sourcing, DTO mapping |
| Risques | si les intervalles viennent du snapshot mais positions restent système, bien distinguer les deux |

## 4.5 `football-visual-scanning`

| Élément | Constat |
|---|---|
| Runtime | `frontend/components/tests/FootballVisualScanningTest.tsx` |
| Configuration actuelle | `SCANNING_LIMIT_MS`, `SCANNING_SEQUENCES`, `PITCH_WIDTH_M`, `PITCH_HEIGHT_M` |
| Source actuelle | `frontend/lib/tests/football-visual-scanning/answers.ts`, `sequences.json` |
| Snapshot disponible | Oui backend/API, non consommé |
| Paramètres injectables | `time_limit_ms` uniquement, à ce stade |
| Paramètres système | séquences, contenu, pitch metrics, answer derivation |
| Scoring | Local dans le composant |
| Résultats | Observation payload avec `attempts[]` et métriques de catégories |
| Modifications nécessaires | `FootballVisualScanningTest.tsx`, `answers.ts`, DTO mapping |
| Risques | mapping `time_limit_ms` backend -> `timeLimitMs` frontend ; ne pas modifier les 9 séquences |

## 4.6 `sequential-visual-search`

| Élément | Constat |
|---|---|
| Runtime | `frontend/components/tests/SequentialVisualSearchTest.tsx`, `engine.ts`, `layout.ts`, `result.ts` |
| Configuration actuelle | `SEQUENTIAL_TOTAL=50`, `RINGS`, `RADII`, session-seeded layout |
| Source actuelle | `frontend/lib/tests/sequential-visual-search/layout.ts` |
| Snapshot disponible | Oui backend/API, non consommé |
| Paramètres injectables | théoriquement `total_numbers`, mais le moteur courant supporte seulement `50` |
| Paramètres système | rings, radii, layout algorithm |
| Scoring | Local |
| Résultats | Observation payload |
| Modifications nécessaires | probablement d’abord lecture passive du snapshot ; pas de variation fonctionnelle tant que `50` est la seule valeur supportée |
| Risques | faible ; Easy/Medium/Hard identiques par contrainte moteur |

## 4.7 `digit-memory`

| Élément | Constat |
|---|---|
| Runtime | `frontend/components/tests/DigitMemoryTest.tsx`, backend `digit_memory.py`, bridge `challenge-engines.service.ts` |
| Configuration actuelle | `DIGIT_LEVELS=(3..10)`, `DIGIT_VISIBLE_MS=800`, frontend waits `800/300` |
| Source actuelle | backend `digit_memory.py` + frontend literals dans `DigitMemoryTest.tsx` |
| Snapshot disponible | Oui backend/API, non utilisé par challenge engine ni frontend |
| Paramètres injectables | `levels`, `visible_ms`, `gap_ms` |
| Paramètres système | `stop_on_fail`, `start_level_index`, `digit_range`, HMAC/token flow |
| Scoring | Serveur |
| Résultats | challenge `start/digit/answer`, puis persistance backend |
| Modifications nécessaires | `DigitMemoryTest.tsx`, `challenge-engines.service.ts` (si API enrichie), `digit_memory.py`, `challenge_service.py` |
| Risques | duplication FE/BE ; ne pas casser stop-on-fail ; ne pas laisser le client imposer la séquence |

## 4.8 `dual-target-tracking`

| Élément | Constat |
|---|---|
| Runtime | `frontend/components/tests/DualTargetTrackingTest.tsx`, `motion.ts`, backend `dual_target.py`, bridge `challenge-engines.service.ts` |
| Configuration actuelle | `DUAL_LEVELS` (5 niveaux, max 14), `DUAL_HIGHLIGHT_MS=2000`, `ORB_RADIUS=0.045` |
| Source actuelle | backend `dual_target.py`, frontend `dual-target-tracking/config.ts`, `motion.ts` |
| Snapshot disponible | Oui backend/API, non utilisé |
| Paramètres injectables | `levels`, `highlight_ms` |
| Paramètres système | `targets_per_level`, `orb_radius`, `grade_early_reject_slack_ms`, target selection |
| Scoring | Serveur |
| Résultats | challenge `start/submit`, puis persistance backend |
| Modifications nécessaires | `DualTargetTrackingTest.tsx`, `dual-target-tracking/config.ts`, `motion.ts`, `dual_target.py`, `challenge_service.py` |
| Risques | incompatibilité Hard 16 vs moteur 14 ; Easy 3 niveaux vs protocole actuel 5 niveaux |

---

## 5. Analyse des deux moteurs serveur

## 5.1 Digit Memory

### Fichiers

- `backend/app/modules/cognitive_engines/digit_memory.py`
- `backend/app/modules/cognitive_engines/application/challenge_service.py`
- `frontend/components/tests/DigitMemoryTest.tsx`
- `frontend/lib/api/challenge-engines.service.ts`

### Constat

- Le moteur serveur définit `DIGIT_LEVELS = (3..10)` et `DIGIT_VISIBLE_MS = 800`.
- Le frontend attend aussi `800` ms pour l’affichage et `300` ms de gap, mais ces valeurs sont **littérales** dans `DigitMemoryTest.tsx` (`playLevel()`), pas lues depuis un snapshot.
- Le protocole est actuellement :
  - start au niveau 1
  - présentation séquentielle
  - passage au niveau suivant si exact
  - arrêt au premier échec

### Compatibilité snapshot

Techniquement, le snapshot pourrait piloter :

- la ladder `levels`
- `visible_ms`
- `gap_ms`

à condition que :

1. le backend challenge engine lise le snapshot de la séance ;
2. le frontend lise les mêmes timings pour l’animation ;
3. le client **ne choisisse jamais** sa propre séquence ni son propre niveau.

### Risques

- dérive frontend/backend si seul un côté lit le snapshot ;
- changement implicite d’interprétation métier si Easy raccourcit la ladder ;
- aucun mécanisme actuel ne transmet la config résolue dans les endpoints challenge.

## 5.2 Dual Target Tracking

### Fichiers

- `backend/app/modules/cognitive_engines/dual_target.py`
- `backend/app/modules/cognitive_engines/application/challenge_service.py`
- `frontend/components/tests/DualTargetTrackingTest.tsx`
- `frontend/lib/tests/dual-target-tracking/config.ts`
- `frontend/lib/tests/dual-target-tracking/motion.ts`

### Constat

- Le moteur serveur porte `DUAL_LEVELS` en dur : 5 niveaux, max `14` objets.
- `challenge_view()` retourne `objects`, `durationMs`, `speed`, `highlightIds`.
- Le frontend utilise `DUAL_HIGHLIGHT_MS` local pour la fenêtre de highlight.
- Les orbes sont générés côté frontend via `createOrbs(sessionId, level)` et animés localement.

### Blocage confirmé

Le profile Hard du Configuration Core monte à `16` objets alors que `dual_target.py` s’arrête à `14`.

### Source exacte de la limite

- `backend/app/modules/cognitive_engines/dual_target.py`
  - constante `DUAL_LEVELS`
  - `dual_level(level)` n’expose que ces 5 niveaux
  - `challenge_view()` et `grade_dual_round()` dépendent directement de cette ladder

### Solutions techniques possibles (non implémentées)

1. **Aligner Phase 3 pilote sur Medium uniquement** pour ce moteur tant que la ladder runtime n’est pas injectée.
2. **Injecter le snapshot dans le moteur serveur** et remplacer `DUAL_LEVELS` par la config résolue validée de la séance.
3. **Conserver un mode compatibilité** : rejeter tout snapshot hors capacité moteur lors de l’appel challenge tant que le runtime n’est pas prêt.

### Risques

- Hard cassé si le frontend seul lit `16` mais le backend grade avec `14` ;
- Easy à `3` niveaux incompatible avec le protocole de progression serveur actuel à `5` niveaux si aucune adaptation n’est faite des conditions de fin ;
- animation frontend et validation backend doivent rester alignées sur `objects`, `speed`, `duration`.

---

## 6. Incompatibilités et blocages

### Dual Target Tracking

- Hard autorise `16` objets dans le Configuration Core.
- Le moteur runtime/backend actuel est limité à `14`.
- Easy ne propose que `3` niveaux, alors que le protocole moteur actuel s’appuie sur `len(DUAL_LEVELS) == 5`.

### Football Visual Scanning

- `time_limit_ms` est configurable côté backend Phase 1/2.
- Le runtime lit encore `SCANNING_LIMIT_MS = 12_000` dans `answers.ts`.
- Le mapping de paramètres backend/frontend n’existe pas encore ; il faudra un bridge `time_limit_ms` -> `timeLimitMs` ou usage direct du snapshot.

### Digit Memory

- duplication des timings :
  - backend `DIGIT_VISIBLE_MS = 800`
  - frontend `wait(800)` / `wait(300)`
- le snapshot n’est consommé ni par le composant ni par l’engine challenge.

### Autres exercices

- Les profils Medium restent cohérents avec les valeurs historiques observées.
- Le risque principal n’est pas la valeur Medium elle-même, mais la **non-consommation du snapshot** qui laisse le frontend retomber sur les anciens modules `config.ts`.

---

## 7. Analyse sécurité

### Protections déjà existantes

1. appartenance session/exercice contrôlée côté backend :
   - `player_access_service.start_exercise()`
   - `player_access_service.complete_exercise()`
   - `challenge_service._resolve_open_exercise()`
2. ordre séquentiel imposé ;
3. snapshot non modifiable après démarrage via règle `draft` only côté session service ;
4. HMAC/token flow présent pour `digit-memory` et `dual-target-tracking`.

### Risques déjà présents

1. les 6 exercices client-observed peuvent falsifier leurs métriques côté navigateur ;
2. le backend ne rejoue pas les stimuli observation ;
3. le hash de configuration n’authentifie pas l’événement joueur.

### Risques Phase 3

1. si le frontend reçoit le snapshot mais garde un fallback silencieux local, dérive non visible ;
2. si seuls certains paramètres sont injectés, incohérence partielle frontend/backend ;
3. si les moteurs serveur acceptent des paramètres dérivés du client plutôt que du snapshot persisté, perte d’intégrité.

### Protections à ajouter en Phase 3

- lecture du snapshot uniquement depuis la progression/API/session backend ;
- aucun paramètre challenge sensible ne doit être fourni librement par le client ;
- si le snapshot est absent/invalide pour une séance supposée Phase 3, échec contrôlé plutôt que fallback implicite ;
- journaliser/propager la `configuration_hash` ou le `session_exercise_id` dans les logs/flows d’exécution pour diagnostic.

---

## 8. Reproductibilité historique

### Ce qui existe déjà

- snapshot complet persisté par `session_service.py`
- versions `schema_version`, `exercise_version`, `scoring_version`
- hash canonique
- verrouillage hors `draft`

### Limites actuelles

1. le runtime n’utilise pas encore ce snapshot ;
2. les anciens résultats ont été produits avec des constantes hardcodées, pas avec un snapshot consommé ;
3. pour les exercices observation, la reproductibilité reste limitée si le RNG n’est pas encore piloté par snapshot/seed ;
4. `test_results.result_data` ne stocke pas encore le snapshot d’exécution effectif (prévu plus tard).

### Garantie historique visée

Une ancienne séance ne doit jamais être réinterprétée via les defaults courants ; elle doit être rejouée/interprétée avec :

- son snapshot de séance ;
- sa version d’exercice ;
- sa version de scoring ;
- et, plus tard, sa seed/runtime snapshot quand applicable.

---

## 9. Proposition de découpage Phase 3

## Sous-phase 3.1 — DTO frontend + transport du snapshot

**Objectif**  
Faire circuler `configuration` du backend jusqu’au `SessionTestRunner`.

**Fichiers concernés**

- `frontend/lib/api/types.ts`
- `frontend/lib/sessions/player-v2.ts`
- `frontend/components/sessions/PlayerPlayHub.tsx`
- `frontend/components/sessions/SessionTestRunner.tsx`

**Modifications nécessaires**

- ajouter `configuration` aux types frontend ;
- conserver `configuration` dans `mapPlayerProgress()` ;
- exposer la config à `SessionTestRunner`.

**Risques**

- rupture de typing frontend si les réponses backend historiques portent `null`.

**Critères d’acceptation**

- un snapshot persistant est visible dans l’arbre runtime sans fallback.

**Rollback**

- retirer le champ du mapping sans toucher au backend.

## Sous-phase 3.2 — Pilote `visual-tracking`

**Objectif**  
Premier exercice consommant réellement le snapshot.

**Fichiers concernés**

- `frontend/components/tests/VisualTrackingTest.tsx`
- `frontend/hooks/useVisualTrackingTest.ts`
- `frontend/lib/tests/visual-tracking/config.ts`
- éventuellement `targets.ts` / `motion.ts`

**Modifications nécessaires**

- accepter une config runtime explicite ;
- éliminer le fallback implicite aux constantes de module pour les paramètres injectables ;
- conserver les paramètres système internes.

**Tests à écrire**

- snapshot Medium => comportement historique inchangé ;
- Easy/Hard => runtime lit bien le snapshot ;
- absence/invalidité snapshot => erreur contrôlée.

**Rollback**

- revenir au mode hardcoded de ce seul exercice.

## Sous-phase 3.3 — Exercices observation simples

Ordre recommandé :

1. `visual-memory`
2. `reaction-time`
3. `peripheral-vision`
4. `football-visual-scanning`
5. `sequential-visual-search`

Raison :

- moteurs frontend uniquement ;
- pas de challenge HMAC ;
- injection progressive et testable ;
- `football-visual-scanning` demande seulement un premier pont pour `time_limit_ms` ;
- `sequential-visual-search` peut d’abord consommer le snapshot sans changer le comportement (`50` partout).

## Sous-phase 3.4 — Moteurs serveur

Ordre :

1. `digit-memory`
2. `dual-target-tracking`

**Dépendances**

- contrat clair sur ce qui reste système ;
- récupération du snapshot depuis `session_exercise_id` / séance côté challenge service ;
- décision produit sur Easy Digit ;
- stratégie pour Dual Hard/Easy incompatibles.

## Sous-phase 3.5 — Durcissement et invariants

- rejet explicite des snapshots incompatibles avec un moteur non encore migré ;
- tests de non-régression Medium sur les 8 exercices ;
- audit des résultats soumis vs snapshot de séance.

---

## 10. Matrice des fichiers concernés

| Zone | Fichiers clés |
|---|---|
| Snapshot backend session | `backend/app/modules/test_sessions/application/session_service.py`, `schemas.py`, `player_access_service.py`, `configuration_projection.py` |
| Routes joueur | `backend/app/modules/test_sessions/presentation/player_router.py`, `backend/app/modules/cognitive_engines/presentation/router.py` |
| Challenge orchestration | `backend/app/modules/cognitive_engines/application/challenge_service.py`, `observation_service.py` |
| Moteurs serveur | `backend/app/modules/cognitive_engines/digit_memory.py`, `dual_target.py` |
| DTO frontend | `frontend/lib/api/types.ts`, `frontend/lib/api/sessions.service.ts`, `frontend/lib/sessions/player-v2.ts` |
| Lancement runtime | `frontend/components/sessions/PlayerPlayHub.tsx`, `SessionTestRunner.tsx` |
| Runtimes FE | `frontend/components/tests/*.tsx`, `frontend/hooks/*.ts`, `frontend/lib/tests/*/config.ts` |

---

## 11. Plan de tests

### Backend/API

- progression joueur retourne bien le snapshot persistant ;
- snapshot historique `{}` / `null` reste lisible sans conversion en Medium ;
- moteurs challenge lisent la config de séance et non une valeur client (quand Phase 3 challenge arrivera).

### Frontend transport

- `mapPlayerProgress()` conserve `configuration` ;
- `SessionTestRunner` transmet la config à l’exercice courant ;
- aucun exercice ne peut démarrer sur un fallback silencieux si un snapshot attendu est invalide.

### Exercices

- chaque exercice conserve son comportement historique avec `Medium` ;
- `visual-tracking` pilote : paramètres injectés visibles à l’exécution ;
- `football-visual-scanning` utilise le `time_limit_ms` de séance ;
- `digit-memory` frontend/backend restent alignés sur `visible_ms` / `gap_ms` ;
- `dual-target-tracking` rejette ou gère explicitement les snapshots incompatibles.

### Sécurité

- le joueur ne peut pas substituer une autre configuration ;
- `session_exercise_id` et slug restent cohérents ;
- les paramètres système ne sont pas exposés inutilement.

---

## 12. Critères d’acceptation

Phase 3 sera sûre à démarrer si :

1. le snapshot atteint effectivement le runtime ;
2. l’exercice pilote n’utilise plus ses constantes hardcodées pour les paramètres injectables ;
3. Medium reste identique au comportement historique ;
4. aucun moteur serveur n’accepte un paramètre challenge non dérivé du snapshot de séance ;
5. les incompatibilités `digit-memory` / `dual-target-tracking` ont un traitement explicite.

---

## 13. Risques et recommandations

### Recommandations prioritaires

1. commencer par **transport du snapshot frontend** avant toute injection ;
2. piloter **`visual-tracking`** en premier ;
3. ne pas toucher aux moteurs challenge tant que le contrat snapshot -> runtime n’est pas stabilisé ;
4. interdire les fallbacks silencieux pour les paramètres injectables ;
5. traiter explicitement `dual-target-tracking` comme cas de compatibilité produit+technique.

### Risques majeurs

- faux sentiment de sécurité si l’API expose le snapshot mais que le runtime ne le consomme pas ;
- incohérence FE/BE si les noms `snake_case` / `camelCase` ne sont pas normalisés ;
- divergence historique si un moteur Phase 3 réinterprète un ancien exercice via ses nouveaux defaults.

---

## 14. Décisions produit encore nécessaires

1. `digit-memory` Easy doit-il modifier la ladder, les timings, ou les deux ?
2. `dual-target-tracking` Easy à 3 niveaux doit-il être autorisé tel quel, ou le protocole runtime doit-il rester à 5 niveaux ?
3. `dual-target-tracking` Hard à 16 objets doit-il être supporté au moteur, ou rétrogradé avant injection ?
4. `football-visual-scanning` : `time_limit_ms` seul suffit-il comme variation de difficulté en V1 runtime injection ?
5. faut-il exposer `configuration_hash` au frontend runtime seulement pour trace/debug, ou aussi dans les logs/résultats ultérieurs ?

---

## Fichiers consultés

- `backend/app/modules/cognitive_tests/infrastructure/models.py`
- `backend/app/modules/test_sessions/application/schemas.py`
- `backend/app/modules/test_sessions/application/session_service.py`
- `backend/app/modules/test_sessions/application/player_access_service.py`
- `backend/app/modules/test_sessions/application/configuration_projection.py`
- `backend/app/modules/test_sessions/presentation/router.py`
- `backend/app/modules/test_sessions/presentation/player_router.py`
- `backend/app/modules/cognitive_engines/application/challenge_service.py`
- `backend/app/modules/cognitive_engines/application/observation_service.py`
- `backend/app/modules/cognitive_engines/observation.py`
- `backend/app/modules/cognitive_engines/presentation/router.py`
- `backend/app/modules/cognitive_engines/digit_memory.py`
- `backend/app/modules/cognitive_engines/dual_target.py`
- `frontend/lib/api/types.ts`
- `frontend/lib/api/sessions.service.ts`
- `frontend/lib/api/challenge-engines.service.ts`
- `frontend/lib/sessions/player-v2.ts`
- `frontend/components/sessions/PlayerPlayHub.tsx`
- `frontend/components/sessions/SessionTestRunner.tsx`
- `frontend/components/tests/VisualTrackingTest.tsx`
- `frontend/hooks/useVisualTrackingTest.ts`
- `frontend/hooks/usePeripheralVisionTest.ts`
- `frontend/components/tests/DigitMemoryTest.tsx`
- `frontend/components/tests/DualTargetTrackingTest.tsx`
- `frontend/lib/tests/football-visual-scanning/answers.ts`
- `frontend/lib/tests/sequential-visual-search/layout.ts`

---

## Statut final

- Repository V2 uniquement inspecté : **oui**
- Code modifié : **non**, hors création de ce document d’audit
- Migration créée : **non**
- Écriture DB effectuée : **non**
- V1 touché : **non**

**AUDIT TERMINÉ — STOP AVANT TOUTE IMPLÉMENTATION DE LA PHASE 3.**
