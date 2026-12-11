# EXERCISE CONFIGURATION V2 — PHASE 1 : FULL EXERCISES AUDIT

**Date :** 2026-12-01  
**Périmètre :** Cognitif Connexion Foot V2 (`football-vision-test`) uniquement  
**Mode :** AUDIT READ-ONLY — aucun fichier applicatif modifié ; aucun déploiement ; aucune migration.  
**Légende :** **FAIT** = observé dans le code · **HYPOTHÈSE** = proposition non vérifiée métier · **RECO** = recommandation.

Cahier d’architecture canonique (validé Phase 0) :  
[`EXERCISE_CONFIGURATION_ARCHITECTURE.md`](./EXERCISE_CONFIGURATION_ARCHITECTURE.md)

Document de proposition antérieur (supersédé) :  
`frontend/docs/exercise-configuration/EXERCISE_CONFIGURATION_ARCHITECTURE.md` — cité uniquement comme historique, jamais comme comportement runtime.

---

## 1. Executive Summary

Les **huit exercices** sont opérationnels en V2 via un catalogue partagé (`TestSlug` / `cognitive_tests`) et un runner de séance (`SessionTestRunner`). Deux modes d’intégrité coexistent :

| Mode | Exercices | Scoring | Intégrité |
|---|---|---|---|
| **Client-observed** | visual-tracking, visual-memory, reaction-time, peripheral-vision, football-visual-scanning, sequential-visual-search | Calculé dans le navigateur (`lib/tests/scoring.ts` ou module dédié), soumis via `POST /api/v1/player/exercises/{slug}/complete` | Serveur : plages + ownership (`observation.py`) ; **pas** de rejouabilité serveur des stimuli |
| **Server challenge** | digit-memory, dual-target-tracking | Calculé côté FastAPI (`digit_memory.py`, `dual_target.py`) avec jetons HMAC | Stimuli dérivés d’une seed serveur ; réponses vérifiées serveur |

**Configuration coach aujourd’hui :** sélection d’exercices + ordre uniquement (`CreateSessionRequest.exercise_ids`).  
Les colonnes JSONB `cognitive_tests.configuration` et `session_exercises.configuration` existent mais restent `{}` et **ne sont exposées ni lues** par l’API / le frontend.

**Lacunes critiques pour Exercise Configuration :** absence de profils easy/medium/hard, absence de snapshot de configuration sur la tentative, paramètres entièrement hardcodés, aléatoire non reproductible pour 4 exercices client-observed, validation observation trop permissive sur le contenu de `metrics`.

---

## 2. Architecture actuelle

### 2.1 Flux de séance (FAIT)

```
Coach CreateSessionDialog
  → POST /api/v1/sessions { player_ids, exercise_ids }
  → SessionExercise(display_order, configuration={})

Joueur dual-code join
  → /play/[code]/[slug]
  → SessionTestRunner (startExerciseBySlugV2)
  → composant d’exercice
  → complete (observation ou challenge)
  → TestAttempt + TestResult(result_data JSONB)
```

### 2.2 Couches et responsabilités (FAIT)

| Couche | Rôle actuel | Fichiers clés |
|---|---|---|
| Catalogue FE | Labels + slugs | `frontend/lib/tests/registry.ts`, `frontend/lib/db/types.ts` (`TestSlug`) |
| Runner FE | Dispatch + ordre de séance | `frontend/components/sessions/SessionTestRunner.tsx` |
| Engines FE | Stimuli, timers, scoring client | `frontend/lib/tests/<slug>/`, `frontend/hooks/use*Test.ts`, `frontend/components/tests/*Test.tsx` |
| Submit FE | Dédup + POST | `frontend/lib/sessions/submit-client.ts`, `SaveResultEffect.tsx`, `challenge-engines.service.ts` |
| Catalogue BE | Seed 8 tests | `backend/app/shared/infrastructure/database/seeds.py` |
| Sessions BE | CRUD séances, exercices par IDs | `test_sessions/application/session_service.py`, `schemas.py` |
| Engines BE | Observation + challenges | `cognitive_engines/*` |
| Persistance | Attempts / results | `results/infrastructure/models.py` |

### 2.3 Modèles JSONB existants (FAIT)

| Table / colonne | Usage runtime | Snapshot historique |
|---|---|---|
| `cognitive_tests.configuration` | Toujours `{}` au seed ; non exposé dans `CognitiveTestResponse` | N/A |
| `session_exercises.configuration` | Jamais renseigné à la création (`SessionExerciseRepository.replace_for_session` n’écrit que `cognitive_test_id` + `display_order`) ; absent de `SessionExerciseResponse` | Non |
| `test_results.result_data` | Métriques + champs partagés (+ `integrity*` pour observation) | Oui (métriques) ; **pas** de config d’exercice |
| `test_attempts` | status / timestamps seulement | **Pas** de colonne configuration |

### 2.4 Ce qui existe déjà vs cible « Exercise Configuration » (FAIT / RECO)

| Brique cible | Existe ? | Réutilisable ? |
|---|---|---|
| Exercise Registry | Partiel (slugs FE + `cognitive_tests`) | Oui — étendre, ne pas dupliquer |
| Configuration Schema | Colonnes JSONB vides | Oui — peupler + valider Pydantic |
| Difficulty Profiles | Non | À créer |
| Session Configuration Snapshot | Colonne `session_exercises.configuration` inutilisée | Oui — **sans nouvelle table** en premier ressort |
| Attempt Configuration Snapshot | Non | **RECO** : étendre `result_data` et/ou ajouter JSONB attempt (évaluer avant migration) |
| Exercise Runtime | Engines FE/BE existants | Oui — injecter config résolue |
| Controlled Randomization | digit/dual + sequential seulement | À généraliser |
| Scoring + Raw Results | Oui, hétérogène | Préserver métriques brutes (règle métier 7) |

---

## 3. Fiches détaillées des huit exercices

### 3.1 `visual-tracking` — Suivi de numéros

**Mode :** client-observed (FAIT).

**Parcours (FAIT) :**  
`VisualTrackingTest` → `useVisualTrackingTest` → génère 30 bulles mobiles (`targets.ts` / `motion.ts`) → joueur clique la cible → `buildVisualTrackingResult` → `SaveResultEffect` → `submitClientResult`.

**Paramètres (FAIT) — `frontend/lib/tests/visual-tracking/config.ts` :**

| Paramètre | Valeur | Type |
|---|---|---|
| `itemCount` | 30 | Hardcodé |
| `minNumber` / `maxNumber` | 10–99 | Hardcodé |
| `durationMs` | 30_000 | Hardcodé |
| `itemSize` | 44 | Hardcodé (présentation) |
| `minSpeed` / `maxSpeed` | 0.12–0.25 | Hardcodé |
| `maxFrameDeltaMs` | 50 | Hardcodé (moteur) |
| `spawnAttempts` | 40 | Hardcodé (moteur) |
| `VISUAL_TRACKING_SCORING.*` | weights 60/20/20, `targetGoal=20`, bandes 500–3000 ms | Hardcodé scoring |

Aucun paramètre reçu depuis l’API. Aucun paramètre « présent mais inutilisé » identifié dans le module.

**Aléatoire (FAIT) :** `Math.random` / `sampleUniqueInts` (`lib/tests/random.ts`, `targets.ts`) — **non seedé**, non reproductible.

**Résultats (FAIT) :** score 0–100 côté client ; métriques `targetsFound`, `wrongClicks`, `reactionTimes` ; serveur tamponne `integrityMode: client_observed`.

**Profils easy/medium/hard — HYPOTHÈSE :**

| Profil | Variations candidates | Justification fonctionnelle (hypothèse) |
|---|---|---|
| easy | ↓ `itemCount` / `maxSpeed`, ↑ `durationMs` | Moins de charge visuelle |
| medium | valeurs actuelles | Baseline observée |
| hard | ↑ vitesse / densité, ↓ durée ou ↑ `targetGoal` | Charge + exigence de score |

**Contraintes :** `minSpeed ≤ maxSpeed` ; `targetGoal ≤ itemCount` (à valider côté schéma).

---

### 3.2 `visual-memory` — Mémoire visuelle

**Mode :** client-observed (FAIT).

**Parcours (FAIT) :** grille 5×5, 5 cellules mémorisées `memorizeMs`, rounds jusqu’à `durationMs` → `buildVisualMemoryResult`.

**Paramètres (FAIT) — `visual-memory/config.ts` :**  
`gridColumns/Rows=5`, `targetsPerRound=5`, `memorizeMs=1500`, `durationMs=30000` ; scoring progress/accuracy/speed 50/30/20, `correctCellsGoal=50`.

**Aléatoire (FAIT) :** `sampleUniqueInts` par round — non seedé.

**Résultats (FAIT) :** `roundsCompleted`, `correctCells`, `wrongClicks`, `responseTimes`.

**Profils — HYPOTHÈSE :** easy = ↑ `memorizeMs` / ↓ `targetsPerRound` ; medium = actuel ; hard = ↓ `memorizeMs` / ↑ `targetsPerRound` (contrainte : `targetsPerRound ≤ gridCells`).

---

### 3.3 `reaction-time` — Temps de réaction

**Mode :** client-observed (FAIT).

**Parcours (FAIT) :** 10 tentatives, délai aléatoire avant stimulus → `buildReactionTimeResult` ; faux départs pénalisés.

**Paramètres (FAIT) — `reaction-time/config.ts` :**  
`attempts=10`, `minDelayMs=1500`, `maxDelayMs=4000`, `tooEarlyMs=1000` ; scoring linéaire 150–650 ms, `falseStartPenalty=5`.

**Aléatoire (FAIT) :** `randomStimulusDelay()` — non seedé.

**Résultats (FAIT) :** `attempts`, `falseStarts`, `worstReactionTime`, `reactionTimes`.

**Profils — HYPOTHÈSE :** easy = fenêtres de délai plus prévisibles / moins d’attempts scoring-friendly ; hard = délais plus variables, pénalités plus strictes. **Attention :** modifier les bandes de scoring change l’interprétabilité historique (règle métier 10) — préférer snapshot des règles.

---

### 3.4 `peripheral-vision` — Vision périphérique

**Mode :** client-observed (FAIT).

**Parcours (FAIT) :** fixation centrale, flash latéral `stimulusVisibleMs`, réponse pendant la visibilité → `buildPeripheralVisionResult`.

**Paramètres (FAIT) — `peripheral-vision/config.ts` + `positions.ts` :**  
`durationMs=30000`, intervalle 800–1800, `stimulusVisibleMs=500` ; **6 slots fixes** ; scoring accuracy/speed 60/40.

**Aléatoire (FAIT) :** position + intervalle via `Math.random` — non seedé.

**Résultats (FAIT) :** `trials`, `missed`, `wrongAnswers`, left/right stats, `reactionTimes`.

**Profils — HYPOTHÈSE :** easy = ↑ `stimulusVisibleMs` / ↓ densité (intervalles plus longs) ; hard = ↓ visibilité / intervalles plus serrés. Contrainte : `fastReactionMs ≤ stimulusVisibleMs` (déjà couplé dans le scoring actuel).

---

### 3.5 `football-visual-scanning` — Lecture du jeu

**Mode :** client-observed (FAIT) — soumission **directe** via `submitClientResult` (pas `SaveResultEffect`).

**Parcours (FAIT) :** 9 séquences fixes (`sequences.json`) ; challenges `closest|defender|free` ; limite `SCANNING_LIMIT_MS=12000` ; score ≈ correct/9×100.

**Paramètres (FAIT) — `answers.ts` / `sequences.json` :**  
pack de contenu fixe (9), dimensions terrain 105×68, limite temps. **Pas de `config.ts`.**

**Aléatoire (FAIT) :** aucune — ordre linéaire du pack.

**Reproductibilité (FAIT) :** totale si le pack JSON et l’index de séquence sont connus ; aujourd’hui `result_data` contient `attempts[{index,playerId,responseMs}]` — utile pour relecture.

**Profils — HYPOTHÈSE :** easy/medium/hard pourraient varier la limite de temps, le sous-ensemble de séquences, ou le type de challenges — **nécessite décision métier sur le contenu** (datasets externes Metrica). Ne pas inventer de séquences absentes du repo.

---

### 3.6 `sequential-visual-search` — Recherche séquentielle

**Mode :** client-observed (FAIT).

**Parcours (FAIT) :** layout circulaire 50 nombres (`layout.ts`) → recherche 1→50 non chronométrée jusqu’à complétion → `buildSequentialResult` (`scoringVersion: sequential-time-1`).

**Paramètres (FAIT) :** `SEQUENTIAL_TOTAL=50`, anneaux/rayons fixes. Pas de `config.ts`.

**Aléatoire (FAIT) :** **déterministe** — `layoutForSession(sessionId)` via hash FNV-ish + `mulberry32` seedé par ``${sessionId}:sequential-visual-search``.

**Résultats (FAIT) :** `completionTimeMs`, `totalNumbers`, `numbersFound`, `completionStatus`, `scoringVersion`. Score = round(accuracy).

**Profils — HYPOTHÈSE :** easy = moins de nombres / layout plus espacé ; hard = plus de nombres. Aujourd’hui le moteur est figé à 50 — toute variation exige adaptation layout + scoring version.

---

### 3.7 `digit-memory` — Mémoire numérique

**Mode :** server challenge (FAIT).

**Parcours (FAIT) :**  
`DigitMemoryTest` → `challengeEnginesService` → `POST /api/v1/player/exercises/digit-memory` (`start|digit|answer`) → `handle_digit_memory` → `digit_memory.py` (miroir de `frontend/lib/tests/digit-memory/*`).

**Paramètres (FAIT) — FE `digit-memory/config.ts` + BE `digit_memory.py` :**  
`DIGIT_LEVELS=[3..10]`, `DIGIT_VISIBLE_MS=800`, `DIGIT_GAP_MS=300` (FE export ; UI utilise aussi des littéraux `wait(800)`/`wait(300)` — **risque de dérive**). Adaptive : arrêt au premier échec (FAIT).

**Aléatoire (FAIT) :** `challenge_seed()` (32 hex) ; digits via `unit_float(secret, "{seed}:digit-memory:{level}:{index}")` ; jeton HMAC (`challenge_token.py`, secret = JWT secret).

**Résultats (FAIT) :** métriques `levelsCompleted`, `maximumDigitsMemorized`, etc., `scoringVersion: digit-memory-1`. **Score colonne** = `maximumDigitsMemorized` (échelle 0–10 typique, toujours ≤ 100 CheckConstraint).

**Profils — HYPOTHÈSE :** easy = plafonner `DIGIT_LEVELS` (ex. 3–6) / ↑ temps d’affichage ; hard = démarrer plus haut / ↓ `DIGIT_VISIBLE_MS` / permettre niveaux plus longs. Adaptive déjà présent — profils doivent composer avec stop-on-fail (règle métier 8).

---

### 3.8 `dual-target-tracking` — Suivi deux cibles

**Mode :** server challenge (FAIT).

**Parcours (FAIT) :** highlight 2 cibles → mouvement client → sélection → `submit` serveur pour chaque niveau 1–5 (pas d’arrêt sur échec) → métriques agrégées.

**Paramètres (FAIT) — `DUAL_LEVELS` (FE+BE) :**  
L1–5 : objects 6→14, duration 5→12s, speed 0.12→0.22 ; `DUAL_HIGHLIGHT_MS=2000` ; `ORB_RADIUS=0.045` (FE motion).

**Aléatoire (FAIT) :**  
- Cibles : seed serveur + `unit_float` (`target_pair`) — reproductible avec seed+secret+level.  
- Orbes : motion/spawn client hashé sur `sessionId` (`createOrbs`) — **cosmétique** pour le grading (le serveur ne rejoue pas les positions).

**Résultats (FAIT) :** `difficultyLevelReached`, comptes cibles, temps, `scoringVersion: dual-target-1` ; score = round(accuracy).

**Profils — HYPOTHÈSE :** easy = sous-ensemble de niveaux / moins d’objets / plus de highlight ; hard = niveaux hauts / moins de highlight. Contrainte : `highlightIds` ∈ `[0, objects)`.

---

## 4. Tableau comparatif des paramètres

| Exercice | Timer | Densité / items | Vitesse | Niveaux / adaptive | Seed / RNG | Scoring principal | API config |
|---|---|---|---|---|---|---|---|
| visual-tracking | 30s | 30 items | 0.12–0.25 | non | non seedé | 60/20/20 | non |
| visual-memory | 30s | grille 5×5 / 5 cibles | n/a | non | non seedé | 50/30/20 | non |
| reaction-time | n/a (10 essais) | 10 | n/a | non | non seedé | bande 150–650 | non |
| peripheral-vision | 30s | 6 slots | n/a | non | non seedé | 60/40 | non |
| football-visual-scanning | 12s/item | 9 séquences | n/a | non | fixe | correct/9 | non |
| sequential-visual-search | illimité | 50 | n/a | non | seed sessionId | time/accuracy | non |
| digit-memory | reveal 800ms | niveaux 3–10 | n/a | **oui** stop-on-fail | seed HMAC | max digits | non |
| dual-target-tracking | par niveau | 6–14 | 0.12–0.22 | ladder fixe 5 | seed HMAC (+ motion client) | accuracy | non |

---

## 5. Analyse de la difficulté

**FAIT :** aucune notion de profil `easy|medium|hard` dans le code runtime, les seeds, ou les schémas API.

**FAIT :** seules des **échelles internes** existent :
- digit-memory : ladder adaptative stop-on-fail ;
- dual-target : ladder fixe 5 niveaux + métrique `difficultyLevelReached`.

**Alignement avec les règles métier décidées :**

| Règle | État actuel |
|---|---|
| 1. Difficulté indépendante par exercice | **Oui** par défaut (pas de couplage inter-exercices) — FAIT |
| 2. Trois profils easy/medium/hard | **Absent** — FAIT |
| 3. Coach modifie paramètres exposés | **Absent** — FAIT |
| 4. Limites système | Partiel (Pydantic ranges observation ; HMAC challenges) |
| 8. Adaptive optionnelle | digit-memory = adaptive forcé ; dual = ladder non optionnelle |

**RECO :** introduire des profils comme **presets validés serveur** résolvant vers un schéma de paramètres versionné ; ne pas laisser le client inventer des valeurs hors schéma.

---

## 6. Analyse de la génération aléatoire

| Exercice | RNG | Reproductible ? | À conserver pour rejouer |
|---|---|---|---|
| visual-tracking | `Math.random` | Non | seed + règles de sampling (**à introduire**) |
| visual-memory | `Math.random` | Non | idem |
| reaction-time | `Math.random` | Non | seed des délais |
| peripheral-vision | `Math.random` | Non | seed position/intervalle |
| football-visual-scanning | dataset fixe | Oui (pack + index) | `sequences` version / hash + indexes |
| sequential-visual-search | PRNG sessionId | Oui pour même sessionId | `sessionId` + version layout |
| digit-memory | seed serveur + HMAC | Oui (avec secret serveur) | `seed`, level path, `scoringVersion` |
| dual-target-tracking | seed serveur (+ motion client) | Cibles oui ; trajectoires client non nécessaires au grade | `seed`, levels, selected |

**RECO Controlled Randomization :**  
- Générer seed serveur à `start_exercise` (ou au premier stimulus) ;  
- Persister seed (+ `schema_version` + resolved config) dans snapshot ;  
- Interdire RNG non seedé pour tout exercice dont le résultat doit être interprétable (règles 6 et 10).

---

## 7. Analyse du scoring et des résultats bruts

### 7.1 Chemins (FAIT)

1. **Observation** : client calcule score → `ObservationCompleteRequest` → `validate_observation_payload` → `complete_exercise`.  
2. **Challenge** : serveur calcule score/métriques → `complete_exercise`.

### 7.2 Métriques brutes (FAIT)

Les `result_data` conservent des compteurs et timings bruts (pas de z-scores / normes cohortes dans le moteur d’exercice). Les rapports IA consomment ensuite ces bruts (`ai_analysis`) — hors périmètre de configuration, mais compatible avec la règle 7.

### 7.3 Risques de falsification (FAIT)

| Zone | Risque |
|---|---|
| 6 exercices observation | **Élevé** : score/métriques client ; serveur ne rejoue pas les stimuli ; validation = plages + note `integrityMode` |
| digit / dual | **Faible** sur le grade (HMAC + logique serveur) ; motion dual cosmétique |
| `metrics: dict[str, Any]` | Accepte des clés arbitraires (pas de schéma strict par slug) |

### 7.4 Interprétabilité historique (FAIT / RECO)

Aujourd’hui on peut lire les métriques, mais **pas** la configuration d’exécution (inexistante). Si les constantes `config.ts` changent demain, les anciennes tentatives restent numériquement présentes mais **comparables seulement si** on versionne les règles (`scoringVersion` déjà présent sur sequential/digit/dual — **pas** sur les quatre premiers scoring.ts).

**RECO :** généraliser `scoringVersion` + `configSnapshot` dans `result_data` pour tous les slugs.

---

## 8. Risques techniques et fonctionnels

| ID | Risque | Sévérité | Nature |
|---|---|---|---|
| R1 | Observation client falsifiable | Haute | Sécurité / confiance coach |
| R2 | JSONB `configuration` morts → dette silencieuse | Moyenne | Architecture |
| R3 | RNG non seedé → non reproductible | Haute (règles 6/10) | Qualité scientifique |
| R4 | Duplication FE/BE digit & dual (drift possible, ex. `DIGIT_GAP_MS` vs littéraux UI) | Moyenne | Maintenance |
| R5 | Score digit-memory hors échelle « /100 » conceptuelle | Basse/Moyenne | Interprétation dashboard |
| R6 | Changer hardcodes sans snapshot casse comparaisons longitudinales | Haute | Compatibilité |
| R7 | Couplage involontaire inter-exercices | Faible aujourd’hui | À préserver en design |
| R8 | `metrics` non validés par slug | Moyenne | Intégrité données |

---

## 9. Architecture cible recommandée (évaluation, non implémentée)

### 9.1 Responsabilités

| Brique | Backend | Frontend |
|---|---|---|
| **Exercise Registry** | `cognitive_tests` + schéma Pydantic par slug | `registry.ts` enrichi (métadonnées UI seulement) |
| **Configuration Schema** | Source de vérité : validation Pydantic v2 (min/max/enums) | Affichage / formulaires coach basés sur schéma publié |
| **Difficulty Profiles** | Presets `easy|medium|hard` → paramètres résolus serveur | Sélecteur de profil par exercice |
| **Session Configuration Snapshot** | Écrire `session_exercises.configuration` à la création | Envoyer profil/paramètres dans create/replace session |
| **Attempt / Result Snapshot** | Copier config résolue (+ seed) dans `result_data` à la complétion | N/A (ne pas faire confiance au client) |
| **Exercise Runtime** | Challenges : appliquer config serveur ; observation : valider que le client affirme la config session | Engines lisent config session (API progress) |
| **Controlled Randomization** | Émettre / stocker seed | Consommer seed (plus de `Math.random` nu) |
| **Scoring** | Challenges : serveur ; observation : à terme rejouer ou au minimum valider cohérence config/score | Calcul local pour UX, soumis avec version |

### 9.2 Tables

**RECO prioritaire :** **pas de nouvelle table** au démarrage.  
Réutiliser :
1. `session_exercises.configuration` pour le snapshot de séance ;  
2. `cognitive_tests.configuration` pour defaults catalogue / schémas publiés ;  
3. `test_results.result_data` pour seed + config effective + `scoringVersion`.

Évaluer plus tard seulement si un index/query sur config attempt devient nécessaire.

### 9.3 Indépendance inter-exercices

Respecter règle 1 : la résolution de config d’un `session_exercise` ne lit **jamais** la config d’un autre slug de la même séance.

---

## 10. Changements de données / API / frontend nécessaires (évaluation)

### Données
- Peupler et versionner le contenu de `configuration` (ex. `{ schema_version, profile, params }`).
- Persister seed + config effective dans `result_data` à la complétion.
- **Pas de migration obligatoire** si on reste sur JSONB existants (FAIT : colonnes déjà là).

### API
- Étendre `CreateSessionRequest` / `ReplaceSessionExercisesRequest` : liste `{ cognitive_test_id, profile?, params? }` au lieu de seuls UUIDs.
- Étendre `SessionExerciseResponse` + progress joueur avec `configuration` résolue.
- Challenges : accepter/appliquer config serveur au `start` (refuser mismatch client).
- Observation : valider `metrics` via schéma par slug ; idéalement exiger `configHash` aligné séance.

### Frontend
- Remplacer constantes hardcodées par config runtime injectée.
- UI coach : sélecteur de profil par exercice (pas d’admin users dans ce chantier).
- RNG seedée pour tracking / memory / reaction / peripheral.

---

## 11. Ordre d’implémentation recommandé

1. **Contrats & schémas** : définir Pydantic schemas par slug + `schema_version` + profils presets (sans UI).  
2. **Snapshot séance** : écrire/lire `session_exercises.configuration` ; exposer dans API progress.  
3. **Runtime injection** : engines FE consomment config séance ; challenges BE aussi.  
4. **Controlled RNG** : seed serveur + persistance dans `result_data` pour les 4 RNG ouverts.  
5. **Attempt snapshot** : toujours dupliquer config+seed dans `result_data` à complete.  
6. **UI coach profils** : easy/medium/hard + paramètres exposés bornés.  
7. **Durcissement observation** : schémas metrics stricts ; (plus tard) serveur authoritative si prioritaire.  
8. **Évolution future** : configs 100 % custom coach (règle métier 5) — après presets stables.

---

## 12. Tests nécessaires

| Type | Contenu |
|---|---|
| Unit BE | Validation schémas : bornes, params inconnus rejetés, profils résolus |
| Unit FE | Engines avec configs easy/medium/hard → comportements attendus |
| Property / seed | Même seed ⇒ mêmes stimuli (digit, dual, sequential, nouveaux seeded) |
| API | Create session avec configs ; progress renvoie config ; complete refuse config alien |
| Compat | Anciennes `result_data` sans snapshot restent lisibles |
| Régression | Suite actuelle 8 exercices inchangée sous profil « medium = defaults actuels » |
| E2E Playwright | Coach choisit profils → joueur exécute → dashboard montre résultats cohérents |
| Sécurité | Client envoie params hors limites / slug mismatch → 4xx |

---

## 13. Questions métier encore ouvertes

1. Les profils easy/medium/hard doivent-ils **uniquement** être des presets, ou le coach peut-il ajuster chaque paramètre exposé dès la V1 de la feature (règle 3 vs règle 5) ?  
2. Pour `football-visual-scanning`, la difficulté passe-t-elle par le **contenu** (sous-ensembles de séquences) ou seulement le temps limite ?  
3. Faut-il normaliser le **score digit-memory** sur 0–100 pour le dashboard, tout en gardant `maximumDigitsMemorized` brut ?  
4. L’adaptive digit-memory reste-t-elle **toujours on**, ou devient-elle un flag de profil (règle 8) ?  
5. Quel niveau d’intégrité est acceptable pour les 6 exercices observation à court terme (tampon integrity vs rejouabilité serveur) ?  
6. Qui est autorisé à changer la config après création de séance (draft only vs in_progress) ?  
7. Les bandes de **scoring weights** sont-elles coach-modifiables ou strictement système (règle 4) ?

---

## Références code (sélection)

- Catalogue FE : `frontend/lib/tests/registry.ts`, `frontend/lib/db/types.ts`  
- Runner : `frontend/components/sessions/SessionTestRunner.tsx`  
- Configs : `frontend/lib/tests/{visual-tracking,visual-memory,reaction-time,peripheral-vision,digit-memory,dual-target-tracking}/config.ts`  
- Scoring observation : `frontend/lib/tests/scoring.ts`  
- Sequential : `frontend/lib/tests/sequential-visual-search/layout.ts`  
- Scanning : `frontend/lib/tests/football-visual-scanning/answers.ts`, `sequences.json`  
- Submit : `frontend/lib/sessions/submit-client.ts`  
- Observation BE : `backend/app/modules/cognitive_engines/observation.py`, `application/observation_service.py`  
- Challenges BE : `digit_memory.py`, `dual_target.py`, `application/challenge_service.py`, `presentation/router.py`  
- Modèles : `cognitive_tests/infrastructure/models.py`, `results/infrastructure/models.py`  
- Session create : `test_sessions/application/schemas.py` (`CreateSessionRequest`), `repositories.py` (`SessionExerciseRepository.replace_for_session`)  
- Cahier canonique : `docs/project-status/EXERCISE_CONFIGURATION_ARCHITECTURE.md`  
- Proposition antérieure (supersédée) : `frontend/docs/exercise-configuration/EXERCISE_CONFIGURATION_ARCHITECTURE.md`

---

## Résumé concis

| Indicateur | Valeur |
|---|---|
| **Exercices audités** | **8 / 8** |
| **Déjà existant** | Catalogue, engines FE/BE, scoring, challenges HMAC (2), layout seedé (sequential), JSONB config columns, `result_data` métriques brutes, integrity stamp observation |
| **Principales lacunes** | Pas de profils easy/medium/hard ; config JSONB inutilisée ; pas de snapshot attempt ; RNG non seedé sur 4 exercices ; metrics observation non schéma-par-slug ; API create session sans paramètres |
| **Risques critiques** | R1 falsification observation · R3 non-reproductibilité · R6 casse historique si hardcodes changent sans snapshot |
| **Recommandations prioritaires** | (1) Schémas + presets serveur · (2) Activer `session_exercises.configuration` · (3) Seed + snapshot dans `result_data` · (4) Injecter config dans runtimes · (5) UI coach profils · **sans nouvelles tables au démarrage** |

---

*Fin de l’audit Phase 1 — STOP. Attente de validation avant toute implémentation.*
