# Cognitif Connexion Foot V2 — Project Status & Development Roadmap

**Date d’audit :** 2026-11-23  
**Périmètre :** `football-vision-test` (Cognitif Connexion Foot V2) uniquement  
**Méthode :** lecture du code source, routers, services, modèles, tests ; commandes non destructives (ruff, pytest, vitest)  
**Hors périmètre :** V1 métier actif, `football-vision-lab`, `dream_care`, migrations appliquées, déploiement, modification de données  

**Légende des statuts :**  
`PASS` | `PARTIAL` | `FAIL` | `NOT IMPLEMENTED` | `NOT VERIFIED`

---

## 1. Executive Summary

Cognitif Connexion Foot V2 est un monolithe modulaire **FastAPI + PostgreSQL (SQLAlchemy async / Alembic)** consommé par un frontend **Next.js 16**. Le cœur métier backend (auth JWT, users, players, teams, training sessions, dual-code player join, engines digit/dual, observation complete, AI reports) est **implémenté et testé**. Le frontend coach/joueur est **largement branché sur `/api/v1`**.

**Niveau d’avancement global : ~80–85 % du parcours produit** — API métier mature ; cutover frontend quasi fait ; dette legacy (Better Auth / Neon / routes Next orphelines), UI admin absente, modules `organizations` / `progress` vides, `configuration` JSONB non exposée.

**Premier point de rupture E2E opérationnel :** inscription coach via `authBffClient.register` → route BFF `/api/bff/auth/register` **absente** ; création staff/équipes sans UI admin (API seule + bootstrap). Le flux joueur dual-code → exercices → dashboard est câblé V2.

**Vérifications exécutées le 2026-11-23 :**
| Commande | Résultat |
|---|---|
| `ruff check app tests` | **FAIL** — 9 erreurs `I001` (imports) |
| `ruff format --check app tests` | **FAIL** — 9 fichiers à reformater |
| `pytest -q` | **PASS** — 67 passed, 3 skipped |
| `npm test` (vitest) | **PARTIAL** — 90 passed, 1 failed (`auth-bff-cookies` path `/` vs `/api/bff/auth`) |

---

## 2. Architecture actuelle

```mermaid
flowchart LR
  subgraph fe [Next.js frontend]
    UI[Coach / Player UI]
    BFF[Auth BFF /api/bff/auth]
    Legacy["Legacy /api/sessions* + Better Auth"]
  end
  subgraph be [FastAPI backend]
    API["/api/v1/*"]
    Mods[identity players teams sessions engines ai_analysis]
  end
  DB[(PostgreSQL V2)]
  UI --> BFF
  UI --> API
  BFF --> API
  API --> Mods
  Mods --> DB
  Legacy -.-> DB
```

| Couche | Stack réelle |
|---|---|
| Frontend | Next.js **16.4.0**, React **19.3**, TypeScript, Tailwind 4, Vitest, Zod |
| Auth UI | BFF cookies → FastAPI JWT (`lib/auth-server.ts`, `app/api/bff/auth/*`) |
| Backend | FastAPI **0.162.6**, Pydantic 2, SQLAlchemy **2.0.57**, Alembic **1.20.1**, asyncpg, Argon2, PyJWT |
| DB | PostgreSQL (URL via `DATABASE_URL` ; environnement cible documenté Neon V2 — secrets non listés) |
| AI | OpenAI SDK optionnel (`AI_ANALYSIS_ENABLED`) |

**Structure backend (`backend/app/`) :**
- `api/v1/router.py` — agrégateur
- `core/` — config, security, exceptions, logging
- `modules/` — identity, players, teams, test_sessions, cognitive_tests, cognitive_engines, results (models), ai_analysis, organizations (stub), progress (stub)
- `shared/infrastructure/database/` — session, enums, seeds, models registry

**Structure frontend (`frontend/`) :**
- `app/` — pages coach, join, play, tests ; BFF auth ; routes API Next legacy
- `components/` — coach, sessions, tests
- `lib/api/` — client V2, endpoints, services
- `lib/sessions/` — player-v2, submit-client, player-session
- `lib/tests/` — registry + configs par exercice

**Migrations Alembic (6) :**  
`20261115_0001` … `0006_training_sessions_management` sous `backend/migrations/versions/`.

**Lancement :**
```bash
# Backend
cd backend && .\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
pytest -v

# Frontend
cd frontend && npm run dev
npm test
```

---

## 3. État détaillé du Backend

### 3.1 Infrastructure & Database — `PASS` (avec dette format)

- Engine async + `get_db` : `shared/infrastructure/database/session.py`
- Seeds rôles/permissions/positions/8 tests : `shared/infrastructure/database/seeds.py`
- Enums session/attempt/player/report : `shared/infrastructure/database/enums.py`

### 3.2 Identity & Authentication — `PASS`

| Élément | Détail |
|---|---|
| Endpoints | `POST /auth/login\|refresh\|logout`, `GET /auth/me`, `POST /auth/change-password` |
| Service | `modules/identity/application/auth_service.py` |
| Sécurité | JWT access + refresh family, Argon2, issuer/audience |
| Bootstrap | `BOOTSTRAP_ADMIN_EMAIL` / `PASSWORD` (ops) |
| Tests | `test_auth_api.py`, `test_auth_security.py`, `test_auth_audit.py` |

### 3.3 Users Management — `PASS` (API) / produit `PARTIAL`

| Endpoints | `GET\|POST /users`, `GET\|PATCH /users/{id}`, `PATCH .../status`, `PUT .../roles` |
| Permissions | `users.manage` |
| UI | **NOT IMPLEMENTED** (pas de page admin frontend) |

### 3.4 Players Management — `PASS`

| Endpoints | CRUD list/create/get/patch, status, import preview/confirm, access-code rotate, notes |
| Codes | Format mémorisable **3 lettres + 3 chiffres** (`credentials.py` L14–18) |
| Accès | Team-scoped via `team_access` |
| Tests | `test_players_api.py` |

### 3.5 Teams Management — `PASS` (API) / UI `PARTIAL`

| Endpoints | teams CRUD/status, staff assign/remove, players assign/remove |
| UI | List/assign via `PlayersPage` / `PlayerProfile` — **pas d’écran dédié création équipe** |
| Tests | `test_teams_api.py` |

### 3.6 Training Sessions — `PASS`

| Endpoints | list/create/get/by-code/dashboard, players add/remove, exercises replace, start/complete/cancel, code rotate |
| Catalogue | `GET /cognitive-tests` |
| Dual codes | `session_code` (verbal) + personal code joueur |
| Draft freeze | mutations participants/exercices draft-only |
| Tests | `test_sessions_api.py` |

**Problèmes connus (latents) :** soft-withdraw quasiment injoignable (remove draft-only vs attempts in_progress) ; rate-limit join in-process ; ré-ajout withdrawn → risque contrainte unique.

### 3.7 Exercise Execution (cognitive_engines) — `PASS`

| Route | Rôle |
|---|---|
| `POST /player/exercises/digit-memory` | Challenge serveur (token HMAC) |
| `POST /player/exercises/dual-target-tracking` | Challenge serveur |
| `POST /player/exercises/{slug}/complete` | 6 exercices observation (validation plages) |
| Fichiers | `challenge_service.py`, `observation_service.py`, `digit_memory.py`, `dual_target.py`, `observation.py` |
| Tests | `test_cognitive_engines_unit.py`, `test_player_exercises_api.py`, `test_dual_target_soak.py`, `test_observation_validation.py` |

### 3.8 Test Attempts / Results — `PASS` écriture / `PARTIAL` lecture dédiée

- Modèles : `modules/results/infrastructure/models.py` (`TestAttempt`, `TestResult`)
- Écriture via player complete / engines
- Lecture coach via `SessionDashboardResponse.results` (`schemas.py` L168–186)
- **Pas de router staff `/results` dédié** — module `results` sans presentation

### 3.9 AI Reports — `PASS` (API, feature-flag)

| Endpoints | `POST /ai/reports`, `GET /ai/reports/{id}`, `GET /ai/reports/sessions/{id}` |
| Service | `report_service.py` + safeguards + OpenAI provider |
| Permissions | `ai.generate`, `results.view` |
| Runtime | `AI_ANALYSIS_ENABLED` + clé — E2E `test_ai_report_e2e.py` **skipped** si désactivé |
| Tests unit safeguards | `test_ai_safeguards.py` |

### 3.10 Modules absents / stubs

| Module | Statut |
|---|---|
| `organizations` | **NOT IMPLEMENTED** (package docstring only) |
| `progress` | **NOT IMPLEMENTED** (cross-session) |
| `results` presentation | **NOT IMPLEMENTED** |

### 3.11 `configuration` JSONB — `PARTIAL`

- Colonnes sur `cognitive_tests` et `session_exercises` (`cognitive_tests/infrastructure/models.py` L46–50, L93–97)
- Seeds : toujours `{}`
- **Absentes** de `CognitiveTestResponse` / `SessionExerciseResponse` — non exposées ni consommées par les engines

---

## 4. État détaillé du Frontend

| Domaine | Statut | Preuve |
|---|---|---|
| Framework | Next 16.4 / React 19.3 | `package.json` |
| Auth coach login | **PASS** (BFF → FastAPI) | `app/api/bff/auth/login`, `CoachAuthForm`, `useStaffApiSession` |
| Auth coach register | **FAIL** / cassé | `authBffClient.register` → `/api/bff/auth/register` **n’existe pas** (seul login/refresh/me/logout/csrf) |
| Guards pages coach | **PASS** | `requireCoach()` → FastAPI me/refresh (`auth-server.ts`) |
| Better Auth + Neon | **PARTIAL** legacy | `lib/auth.ts`, `app/api/auth/[...all]`, `@neondatabase/serverless` encore présents |
| Users admin UI | **NOT IMPLEMENTED** | — |
| Players | **PASS** connecté V2 | `playersService`, pages `/coach/players` |
| Teams | **PARTIAL** | assign/list via players ; pas de CRUD équipes UI |
| Sessions coach | **PASS** | `CreateSessionDialog`, `CoachDashboard`, `CoachSessionDashboard` → `sessionsService` |
| Catalogue exercices | **PASS** | `exercisesService.listCognitiveTests` |
| Join joueur dual-code | **PASS** | `JoinSessionForm` → `joinPlayerSessionV2` |
| Play hub / progression | **PASS** | `PlayerPlayHub`, `SessionTestRunner` → player-v2 |
| Digit / Dual engines | **PASS** | `challenge-engines.service.ts` |
| Observation submit | **PASS** | `submit-client.ts` → `/player/exercises/{slug}/complete` |
| Résultats coach | **PASS** via dashboard | `sessionsService.dashboardByCode` |
| Rapports IA UI | **PASS** câblé | `CoachAnalysisPanel`, `CoachGroupReportPanel` → `reportsService` |
| Routes Next `/api/sessions*` | **PARTIAL** orphelines | encore dans `app/api/sessions/` ; plus de `fetch` métier trouvé vers elles |
| Erreurs / loading | **PARTIAL** | états locaux OK ; pas de couche erreur globale unifiée |

---

## 5. Inventaire des 8 exercices

| # | Slug | Nom | Mode | Frontend | Config FE | Backend | Enregistrement |
|---|---|---|---|---|---|---|---|
| 1 | `visual-tracking` | Suivi de numéros | Client-observed | `VisualTracking*` + SaveResultEffect | `lib/tests/visual-tracking/config.ts` | `POST .../visual-tracking/complete` | V2 observation |
| 2 | `visual-memory` | Mémoire visuelle | Client-observed | idem | `visual-memory/config.ts` | observation complete | V2 |
| 3 | `reaction-time` | Temps de réaction | Client-observed | idem | `reaction-time/config.ts` | observation complete | V2 |
| 4 | `peripheral-vision` | Vision périphérique | Client-observed | idem | `peripheral-vision/config.ts` | observation complete | V2 |
| 5 | `football-visual-scanning` | Lecture du jeu | Client-observed | `FootballVisualScanningTest` | (assets/scanning) | observation complete | V2 (`submitClientResult`) |
| 6 | `sequential-visual-search` | Recherche séquentielle | Client-observed | pages tests | (logique locale) | observation complete | V2 |
| 7 | `digit-memory` | Mémoire numérique | **Server challenge** | `DigitMemoryTest.tsx` | `digit-memory/config.ts` (+ niveaux serveur) | `/player/exercises/digit-memory` | V2 challenge |
| 8 | `dual-target-tracking` | Suivi deux cibles | **Server challenge** | `DualTargetTrackingTest.tsx` | `dual-target-tracking/config.ts` | `/player/exercises/dual-target-tracking` | V2 challenge |

**Utilisable en session V2 :** les 8 (sous réserve session `in_progress` + participant enregistré).  
**Non développé :** paramétrage difficulté staff, lecture `configuration` DB, scoring staff historique hors dashboard.

`OBSERVATION_SLUGS` : `cognitive_engines/observation.py` L13–22.

---

## 6. État de la base de données

| Élément | Statut |
|---|---|
| Schéma V2 via Alembic 0001–0006 | **PASS** (fichiers présents ; tests migration Docker : 3 skipped si Docker indisponible) |
| Tables clés | users/roles/permissions, players/credentials/notes, teams/memberships, training_sessions/session_players/session_exercises, cognitive_tests, test_attempts/test_results, ai_reports, refresh tokens, session name counters |
| Seeds catalogue 8 tests | **PASS** code (`seeds.py`) — application en env = **NOT VERIFIED** ici |
| Neon V2 backend | **PASS** usage documenté (secrets non exposés) |
| Neon V1 frontend | **PARTIAL** — encore dans deps / `DATABASE_URL` frontend / Better Auth ; **non requis** par le chemin coach BFF actuel |
| Reset / dump runtime | **NOT VERIFIED** (volontairement non fait) |

---

## 7. Parcours utilisateur end-to-end

| # | Étape | Statut | Endpoint | Frontend | Service | Tests | Blocage |
|---|---|---|---|---|---|---|---|
| 1 | Admin crée comptes staff | **PARTIAL** | `POST /users` | UI absente | `user_service` | auth/users tests | Pas d’UI ; bootstrap env |
| 2 | Admin crée équipes | **PARTIAL** | `POST /teams` | UI absente | `team_service` | `test_teams_api` | Pas d’UI |
| 3 | Affecte entraîneurs | **PARTIAL** | `POST /teams/{id}/staff` | UI absente | membership | teams API | Pas d’UI |
| 4 | Crée/importe joueurs | **PASS** | `/players`, import | PlayerForm, ImportDialog | `player_service` | `test_players_api` | — |
| 5 | Affecte joueurs équipes | **PASS** | teams players | PlayerProfile | membership | teams API | — |
| 6 | Coach crée session | **PASS** | `POST /sessions` | CreateSessionDialog | `session_service` | sessions API | — |
| 7 | Sélection participants | **PASS** | create + add players | CreateSessionDialog | session_service | sessions API | — |
| 8 | Exercices + ordre | **PASS** | create / replace exercises | CreateSessionDialog | session_service | sessions API | — |
| 9 | Lance session | **PASS** | `POST .../start` | Dialog / Dashboard | session_service | sessions API | — |
| 10 | Joueur join dual-code | **PASS** | `POST /player/session/join` | JoinSessionForm | player_access_service | sessions API | — |
| 11 | Réalise exercices | **PASS** | engines + play routes | SessionTestRunner + tests | cognitive_engines | engines tests | — |
| 12 | Tentatives enregistrées | **PASS** | start/complete / engines | SaveResultEffect / engines | player_access + engines | integration | — |
| 13 | Scores calculés | **PARTIAL** | engines grade / client score | configs FE | digit/dual + observation | unit engines | 6 exercices : score client trusté (borné) |
| 14 | Coach consulte résultats | **PASS** | dashboard | CoachSessionDashboard | session_service | sessions | Pas d’historique joueur cross-session |
| 15 | Rapport IA | **PARTIAL** | `/ai/reports` | Analysis/Group panels | report_service | safeguards + e2e skippable | Nécessite flag + OpenAI |

**Premier point de rupture :** onboarding staff (register BFF manquant + UI admin/teams).  
**Premier point de rupture du flux joueur déjà provisionné :** aucun — join → play → save → dashboard est câblé V2.

---

## 8. État des tests

### Backend (exécuté 2026-11-23)

```
ruff check app tests     → FAIL (9 × I001 import sort)
ruff format --check      → FAIL (9 files would be reformatted)
pytest -q                → 67 passed, 3 skipped in ~371s
```

Fichiers tests notables : `test_auth_*`, `test_players_api`, `test_teams_api`, `test_sessions_api`, `test_player_exercises_api`, `test_cognitive_engines_unit`, `test_dual_target_soak`, `test_observation_validation`, `test_ai_safeguards`, `test_ai_report_e2e` (skip sans AI), `test_alembic_migrations` (skip sans Docker).

### Frontend (exécuté 2026-11-23)

```
npm test (vitest) → 90 passed, 1 failed (91 total)
FAIL unit/auth-bff-cookies.test.ts
  expected refresh cookie path '/' to be '/api/bff/auth'
```

Cause : `staffRefreshCookieOptions().path` volontairement `"/"`` (`cookies.ts` L40–47) ; test obsolète.

---

## 9. Audit sécurité

| Sujet | Statut | Notes |
|---|---|---|
| Erreurs HTTP typées | **PASS** | handlers `AppError` dans `main.py` |
| Validation Pydantic | **PASS** | schemas sessions/players/engines |
| Auth JWT staff + player | **PASS** | types de token séparés (`security.py`) |
| RBAC permissions | **PASS** | `require_permissions` |
| Isolation équipe | **PASS** / **PARTIAL** | scope filter sessions/players ; view≈manage scope |
| IDOR sessions | **PASS** (test négatif coach étranger) | sessions API |
| Codes joueur | **PASS** | hash Argon2 ; plaintext one-time ; format court ABC123 |
| Codes session | **PASS** | alphabet non ambigu ; masqués hors draft/in_progress (`_include_code`) |
| Tokens | **PASS** | access court + refresh ; player JWT 4h |
| Rate-limit join | **PARTIAL** | in-memory, clé = session_code, multi-worker faible |
| Abus / concurrent attempts | **PARTIAL** | risques unique constraint → 500 |
| Logging | **PASS** basique | `core/logging.py` |
| Secrets | **PASS** pattern | via env ; **ne pas committer** `.env` |
| Legacy Better Auth / Neon | **PARTIAL** surface résiduelle | `/api/auth/[...all]` encore monté |
| Soft-withdraw / re-add | **FAIL** latent | chemin API incohérent |

---

## 10. Fonctionnalités terminées

- Auth FastAPI JWT + BFF login/refresh/logout/me  
- Players CRUD, import Excel, notes, rotate code ABC123  
- Teams API + assignations  
- Sessions lifecycle draft → in_progress → completed/cancelled  
- Dual-code join + progression séquentielle  
- 8 exercices jouables (2 challenge serveur, 6 observation)  
- Dashboard coach avec résultats  
- AI reports API + UI panels (si AI activé)  
- Seeds rôles/permissions/positions/catalogue  
- Suite pytest majeure verte (67)

---

## 11. Fonctionnalités partielles

- UI teams (pas de CRUD complet)  
- Users management (API only)  
- Register coach (client appelle BFF register inexistant)  
- `configuration` JSONB (schéma DB sans API)  
- Scoring observation (client-trusted + bornes serveur)  
- AI reports runtime (flag / clé)  
- Legacy Neon / Better Auth / routes `/api/sessions*` encore dans le repo  
- Ruff format/import hygiene  
- Soft-withdraw / rate-limit join  
- Module results lecture dédiée / progress cross-session  

---

## 12. Fonctionnalités absentes

- UI administration users / rôles  
- Module `organizations` multi-tenant  
- Module `progress` cross-session  
- Paramétrage difficulté staff par session  
- Exposition API de `configuration`  
- Route BFF `POST /api/bff/auth/register`  
- Router staff `/results` dédié  
- Suppression complète Neon V1 + Better Auth + Drizzle  
- E2E automatisé parcours 8 exercices bout-en-bout (hors unit/intégration partielle)  

---

## 13. Problèmes techniques connus

1. **Ruff FAIL** — 9 imports non triés + 9 fichiers non formatés (ai_analysis, cognitive_engines, session_service, tests associés).  
2. **Vitest FAIL** — cookie path refresh : test vs implémentation désalignés.  
3. **Register coach cassé** — `authBffClient.register` → route manquante.  
4. **Dette Neon/Better Auth** — packages et `lib/auth.ts` encore présents ; `FRONTEND_DATABASE_URL` documenté.  
5. **Routes Next legacy** `/api/sessions*` — code mort potentiel mais encore exécutable.  
6. **Soft-withdraw injoignable** + re-add unique constraint.  
7. **Rate-limit join** faible (DoS soft sur un code connu).  
8. **AI E2E** non exécuté sans `AI_ANALYSIS_ENABLED`.  
9. **FootballVisualScanningTest** appelle aussi `submitClientResult` en parallèle du flux SaveResultEffect — risque double submit (à surveiller).  

---

## 14. Roadmap priorisée

### Phase A — Stabilisation cutover (P0)

| ID | Tâche | Priorité | Objectif | Modules | Dépendances | Acceptation | Difficulté |
|---|---|---|---|---|---|---|---|
| A1 | Corriger / supprimer register BFF ; provisionner staff via admin API ou bootstrap | P0 | Onboarding staff fiable | frontend BFF, identity | — | Login OK ; register documenté ou implémenté | Faible |
| A2 | Retirer Better Auth + Neon V1 + routes `/api/sessions*` orphelines + deps | P0 | Frontend sans `DATABASE_URL` Neon | frontend auth/db | A1 | Build sans Neon ; coach via BFF seul | Moyenne |
| A3 | Fix ruff I001/format + test cookie path | P0 | CI propre | backend + frontend unit | — | ruff clean ; vitest 91/91 | Faible |
| A4 | Smoke E2E manuel/scripté join → 8 exos → dashboard → report | P0 | Preuve parcours | sessions, engines, ai | AI flag optionnel | Checklist signée | Moyenne |

### Phase B — Produit admin & config (P1)

| ID | Tâche | Priorité | Objectif | Modules | Dépendances | Acceptation | Difficulté |
|---|---|---|---|---|---|---|---|
| B1 | UI admin users + rôles | P1 | Étapes 1 parcours | identity + FE | A1 | Admin crée coach | Moyenne |
| B2 | UI création équipes + staff assign | P1 | Étapes 2–3 | teams + FE | B1 | Coach affecté à équipe | Moyenne |
| B3 | Exposer `configuration` en lecture API (sans UI difficulté) | P1 | Préparer params | cognitive_tests, schemas | — | Champ présent dans responses | Faible |

### Phase C — Résultats & analyse (P2)

| ID | Tâche | Priorité | Objectif | Modules | Dépendances | Acceptation | Difficulté |
|---|---|---|---|---|---|---|---|
| C1 | Historique résultats joueur / progress module | P2 | Cross-session | progress, results | sessions data | API + UI lecture | Élevée |
| C2 | Paramétrage difficulté session (après schéma config) | P2 | Staff contrôle | session_exercises + FE engines | B3 | Config draft écrite et lue | Élevée |
| C3 | Durcir join rate-limit + IntegrityError attempts | P2 | Prod hardening | player_access, engines | — | 429/409 propres | Moyenne |

### Phase D — Scale (P3)

| ID | Tâche | Priorité | Objectif | Modules | Dépendances | Acceptation | Difficulté |
|---|---|---|---|---|---|---|---|
| D1 | Organizations multi-tenant | P3 | Isolation clubs | organizations | auth/teams | Org scope | Élevée |
| D2 | Soft-withdraw cohérent post-start | P3 | Historique participants | sessions | design produit | Withdrawn visible | Moyenne |

---

## 15. Recommandation — prochaine tâche

**Implémenter immédiatement : A1 + A2 (cutover auth/legacy Neon) puis A3.**

**Pourquoi :** le backend V2 et le flux joueur sont déjà opérationnels. Le risque principal avant production et avant de « switcher 1→2 » est la **surface legacy** (Better Auth/Neon, routes mortes, register BFF cassé) et la **propreté CI** (ruff/vitest). Sans onboarding staff clair et sans dépendance Neon frontend, le produit ne peut pas être déclaré V2-only.

Ne pas commencer le paramétrage difficulté tant que A2/B3 ne sont pas faits.

---

## 16. Conclusion (réponses obligatoires)

1. **Niveau d’avancement réel :** ~**80–85 %** — API métier et parcours joueur V2 largement complets ; ops/admin UI et nettoyage legacy incomplets.  
2. **Parties réellement terminées :** auth JWT, players, teams API, sessions, dual-code join, 8 exercices (2 challenge + 6 observation), dashboard résultats, AI reports (code), tests backend majeurs verts.  
3. **Principal blocage actuel :** **dette frontend legacy + onboarding staff** (register BFF manquant, Neon/Better Auth résiduels, pas d’UI admin/teams).  
4. **Cinq prochaines tâches prioritaires :** (1) Fix/register staff onboarding, (2) Purge Neon/Better Auth/routes V1, (3) Ruff + vitest cookie, (4) Smoke E2E 8 exercices, (5) UI admin users + teams.  
5. **À développer immédiatement :** **cutover auth frontend 100 % FastAPI/BFF et suppression Neon V1** (A1–A2).  
6. **Risques avant production :** double stack auth, secrets `.env`, rate-limit join faible, AI flag/coûts, soft-withdraw/IntegrityError, confiance scores client-observed, surface `/api/auth` legacy, absence UI admin.

---

*Fin du rapport. Aucune modification de code applicatif n’a été effectuée dans le cadre de cet audit (seul ce document a été créé).*
