# Cognitif Connexion Foot V2 — Stabilization Sprint 02 Report

**Date :** 2026-11-29  
**Périmètre :** `football-vision-test` (Cognitif Connexion Foot V2 — Frontend Cleanup & Authentication Completion)  
**Contraintes respectées :** V2 uniquement, aucune modification sur V1 ou `dream_care`, aucune migration ni modification de base de données, aucun déploiement, aucun changement des règles métier des huit exercices, aucun refactoring général, aucune inscription publique ajoutée.

---

## 1. Architecture avant / après

### Avant (hybride V1/V2 avec dette résiduelle)

```
Navigateur
  ├── /coach/* (SSR) ──► requireCoach() (BFF FastAPI cookies)
  ├── /coach/register ──► CoachAuthForm(mode="register") ──► authBffClient.register() ──► /api/bff/auth/register (404 cassé)
  ├── /api/auth/[...all] ──► lib/auth.ts (Better Auth + Pool Neon V1 + Drizzle) [orphelin]
  ├── /api/sessions/* & /api/players/[id]/progress ──► lib/sessions/service.ts (Drizzle + Neon V1) [orphelins]
  └── Client hooks & services ──► /api/v1/* (rewrite Next → FastAPI) ──► PostgreSQL V2
```

- Dépendances et configuration encore présentes pour un double schéma DB (`FRONTEND_DATABASE_URL` / Neon V1 + `BACKEND_DATABASE_URL` / PostgreSQL V2), Better Auth (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`), Drizzle ORM/Kit, `ws` et OpenAI côté frontend (`lib/ai-analysis/openai-client.ts`).
- `frontend/app/layout.tsx` et `frontend/lib/tests/challenge-token.ts` lisaient encore `BETTER_AUTH_URL` / `BETTER_AUTH_SECRET`.

### Après (V2 autonome, zéro accès DB depuis le frontend)

```
Navigateur
  ├── /coach/login ──► CoachAuthForm (login uniquement + notice admin-only)
  │                      └── POST /api/bff/auth/login (CSRF) ──► FastAPI /api/v1/auth/login
  │                            └── cookies httpOnly (ccf_staff_access, ccf_staff_refresh) + tokenStore
  ├── /coach/* (proxy.ts + requireCoach()) ──► vérification cookies via FastAPI /api/v1/auth/me
  ├── /join, /play/[code], /play/[code]/[slug] ──► dual-code join + player JWT ──► FastAPI /api/v1/player/*
  └── Hooks & services (players, teams, sessions, exercises, results, ai/reports)
        └── same-origin /api/v1/* rewrite ──► FastAPI V2 ──► PostgreSQL V2 (backend uniquement)
```

- Le frontend Next.js 16 / React 19 n’a plus **aucun driver SQL**, **aucun ORM**, **aucune dépendance Better Auth** et **aucune route API V1**.
- La création de comptes staff/coach reste exclusivement administrateur via FastAPI (`POST /api/v1/users`, permission `users.manage`, ou CLI ops `bootstrap_admin`).

---

## 2. Audit d'authentification (Phase 1)

| Élément examiné | État / Rôle | Références Better Auth | Action effectuée |
|---|---|---|---|
| `frontend/lib/auth.ts` | Serveur Better Auth + `Pool` `@neondatabase/serverless` + `ws` + `drizzle-orm` + `BETTER_AUTH_URL` | Imports directs (`better-auth`, `better-auth/next-js`) | **Supprimé** (0 appelant après retrait de `/api/auth/[...all]`) |
| `frontend/lib/auth-client.ts` | Client React Better Auth (`createAuthClient()`) | Import direct `better-auth/react` | **Supprimé** (0 appelant) |
| `frontend/app/api/auth/[...all]/route.ts` | Catch-all Better Auth (`toNextJsHandler`) | Import `better-auth/next-js` et `@/lib/auth` | **Supprimé** (0 référence active) |
| `frontend/lib/auth-server.ts` | Garde RSC `requireCoach()` via cookies BFF + FastAPI `/api/v1/auth/me` & `/refresh` | Commentaires/JSDoc uniquement + `@deprecated getAuthSession()` (0 appelant) | **Conservé** ; `getAuthSession()` retiré, commentaires nettoyés |
| `frontend/app/api/bff/auth/{login,refresh,logout,me,csrf}/route.ts` | Proxy BFF Next.js vers FastAPI `/api/v1/auth/*` + gestion cookies `httpOnly` + double-submit CSRF | Aucune | **Conservé et vérifié** |
| `frontend/lib/api/auth-bff.client.ts` | Client navigateur BFF (`login`, `refresh`, `logout`, `me`, `ensureCsrf`) | Méthode `register()` pointant vers `/api/bff/auth/register` inexistant | **`register()` supprimée** ; méthodes actives conservées et testées (`unit/auth-bff-client.test.ts`) |
| `frontend/hooks/useStaffApiSession.ts` | Hydratation session API (`tokenStore` + fallback `authBffClient.refresh()` + `authService.me()`, `login`, `logout`) | Aucune | **Conservé** |
| `frontend/app/coach/register/page.tsx` | Page d’auto-inscription coach cassée | Reliquat V1 | **Supprimée** |
| `frontend/components/sessions/CoachAuthForm.tsx` | Formulaire auth coach | Mode `register`, appel `authBffClient.register`, lien `/coach/register` | **Nettoyé** : login uniquement + notice « Accès réservé au staff. Les comptes entraîneur sont créés par un administrateur. » |
| `frontend/app/coach/login/page.tsx` & `frontend/proxy.ts` | Garde et redirection login coach | Garde/matcher `/coach/register` | **Nettoyés** (`pathname === "/coach/login"`) |
| `frontend/components/coach/players/StaffApiGate.tsx` | Re-auth API si token local absent | Texte UI mentionnant « distinct de la session entraîneur Better Auth » | **Mis à jour** (texte V2 uniquement) |
| `frontend/app/layout.tsx` & `frontend/lib/tests/challenge-token.ts` | `metadataBase` & utilitaire HMAC | `BETTER_AUTH_URL` (`layout.tsx`) & `challengeSecret()` lisant `BETTER_AUTH_SECRET` (0 appelant) | `layout.tsx` basculé sur `APP_URL` / `NEXT_PUBLIC_APP_URL` ; `challengeSecret()` inutilisée supprimée |

### Vérification du flux `login`, `refresh`, `logout`, `me`
- **`login` (`POST /api/bff/auth/login`) :** vérifie le header/cookie CSRF, appelle FastAPI `/api/v1/auth/login`, pose `ccf_staff_access` (`httpOnly`, `SameSite=Lax`, `path=/`, `maxAge=expires_in`), `ccf_staff_refresh` (`httpOnly`, `SameSite=Lax`, `path=/`, 14j), tourne `ccf_csrf`, et renvoie la session pour hydrater `tokenStore`.
- **`me` (`GET /api/bff/auth/me` et `requireCoach()`) :** vérifie le token via FastAPI `/api/v1/auth/me` ; sur `401` avec refresh cookie présent, tente un refresh via `/api/v1/auth/refresh` (note sur contrainte RSC en section 8).
- **`refresh` (`POST /api/bff/auth/refresh`) :** vérifie CSRF, lit `ccf_staff_refresh`, appelle FastAPI `/api/v1/auth/refresh`, renouvelle les cookies et `tokenStore` (également appelé automatiquement par `useStaffApiSession` après un rechargement dur sans `localStorage`).
- **`logout` (`POST /api/bff/auth/logout`) :** vérifie CSRF, révoque le refresh token côté FastAPI `/api/v1/auth/logout`, supprime les cookies `ccf_staff_access` et `ccf_staff_refresh` (y compris l’ancien path `/api/bff/auth`), et vide `tokenStore`.

---

## 3. Dépendances legacy (Phase 2)

| Dépendance / Variable | Usage réel identifié avant nettoyage | Dépendances indirectes / impact | Décision |
|---|---|---|---|
| `better-auth` (`^1.7.15`) | `lib/auth.ts`, `lib/auth-client.ts`, `app/api/auth/[...all]/route.ts` | `@better-auth/*` + adaptateurs Drizzle/Kysely/Prisma/Mongo | **Supprimée** (0 usage restant) |
| `@neondatabase/serverless` (`^1.2.0`) | `lib/auth.ts`, `lib/db/client.ts` | Driver HTTP/WS Neon | **Supprimée** (0 usage restant) |
| `drizzle-orm` (`^0.45.4`) | `lib/auth.ts`, `lib/db/client.ts`, `lib/db/drizzle-schema.ts`, `lib/sessions/service.ts`, `lib/tests/challenge-access.ts`, `lib/ai-analysis/analysis-repository.ts` | Aucune (tous modules retirés) | **Supprimée** (0 usage restant) |
| `drizzle-kit` (`^0.31.11`) + script `db:studio` | `drizzle.config.ts` uniquement | `@drizzle-team/brocli` | **Supprimée** (0 usage restant) |
| `ws` (`^8.22.1`) + `@types/ws` (`^8.18.2`) | `lib/auth.ts` uniquement (`neonConfig.webSocketConstructor`) | Aucune | **Supprimée** (0 usage restant) |
| `dotenv` (`^18.0.9`) | `drizzle.config.ts` uniquement | Aucune | **Supprimée** (0 usage restant) |
| `openai` (`^7.49.0`) | `lib/ai-analysis/openai-client.ts` (importé uniquement par `run-analysis.ts`, 0 appelant ; l’IA V2 passe par FastAPI `/api/v1/ai/reports`) | Aucune | **Supprimée** (0 usage restant) |
| `zod` (`^4.6.7`) | `lib/ai-analysis/schemas.ts` (utilisé et testé par `unit/ai-analysis.test.ts`) | Validation schémas de rapports IA | **Conservée** |
| `lib/db/types.ts`, `lib/db/schema.sql`, `lib/db/migrations/*.sql` | `types.ts` utilisé dans l’UI/services ; `.sql` lus par `unit/exercises.test.ts` | Tests unitaires du catalogue des 8 exercices | **Conservés** (aucune connexion DB runtime) |
| `FRONTEND_DATABASE_URL`, `DATABASE_URL` (frontend), `BETTER_AUTH_*` | `.env.example`, `frontend/.env.example`, `frontend/Dockerfile`, `docker-compose*.yml`, `deploy/scripts/build_demo_env.py`, docs | Config Docker / déploiement / docs | **Retirés / remplacés par `APP_URL`** |

---

## 4. Routes legacy (Phase 3)

Inventaire complet de `frontend/app/api/` avant nettoyage :

| Route API Next.js | Références UI / hooks / tests | Classification | Action |
|---|---|---|---|
| `/api/bff/auth/login` | `authBffClient.login`, `auth_bff_integration.mjs` | **Active** | **Conservée** |
| `/api/bff/auth/refresh` | `authBffClient.refresh`, `useStaffApiSession`, `auth_bff_integration.mjs` | **Active** | **Conservée** |
| `/api/bff/auth/logout` | `authBffClient.logout`, `CoachSignOutButton`, `auth_bff_integration.mjs` | **Active** | **Conservée** |
| `/api/bff/auth/me` | `authBffClient.me`, `auth_bff_integration.mjs` | **Active** | **Conservée** |
| `/api/bff/auth/csrf` | `authBffClient.ensureCsrf`, `auth_bff_integration.mjs` | **Active** | **Conservée** |
| `/api/auth/[...all]` | 0 référence runtime (historique docs uniquement) | **Inutilisée et supprimable** (remplacée par `/api/bff/auth/*` + `/api/v1/auth/*`) | **Supprimée** |
| `/api/sessions` | 0 référence runtime (`sessionsService` → `/api/v1/sessions`) | **Inutilisée et supprimable** (remplacée par API V2) | **Supprimée** |
| `/api/sessions/join` | 0 référence runtime (`sessionsService.playerJoin` → `/api/v1/player/session/join`) | **Inutilisée et supprimable** (remplacée par API V2) | **Supprimée** |
| `/api/sessions/[code]` | 0 référence runtime (`sessionsService.getByCode` / `cancel`) | **Inutilisée et supprimable** (remplacée par API V2) | **Supprimée** |
| `/api/sessions/[code]/dashboard` | 0 référence runtime (`sessionsService.getDashboardByCode`) | **Inutilisée et supprimable** (remplacée par API V2) | **Supprimée** |
| `/api/sessions/[code]/close` | 0 référence runtime (`sessionsService.complete`) | **Inutilisée et supprimable** (remplacée par API V2) | **Supprimée** |
| `/api/players/[sessionPlayerId]/progress` | 0 référence runtime (`sessionsService.playerProgress`) | **Inutilisée et supprimable** (remplacée par API V2) | **Supprimée** |

*(Note : les routes `/api/results`, `/api/exercises/*` et `/api/sessions/*/reports` avaient déjà été retirées lors des migrations précédentes.)*

---

## 5. Fichiers modifiés, ajoutés et supprimés

### Fichiers supprimés (20 fichiers)
- **Pages & routes API legacy :**
  - `frontend/app/coach/register/page.tsx`
  - `frontend/app/api/auth/[...all]/route.ts`
  - `frontend/app/api/sessions/route.ts`
  - `frontend/app/api/sessions/join/route.ts`
  - `frontend/app/api/sessions/[code]/route.ts`
  - `frontend/app/api/sessions/[code]/dashboard/route.ts`
  - `frontend/app/api/sessions/[code]/close/route.ts`
  - `frontend/app/api/players/[sessionPlayerId]/progress/route.ts`
- **Auth / DB / services serveur V1 orphelins :**
  - `frontend/lib/auth.ts`
  - `frontend/lib/auth-client.ts`
  - `frontend/lib/sessions/service.ts`
  - `frontend/lib/api/http.ts`
  - `frontend/lib/tests/challenge-access.ts`
  - `frontend/lib/db/client.ts`
  - `frontend/lib/db/drizzle-schema.ts`
  - `frontend/drizzle.config.ts`
  - `frontend/lib/ai-analysis/analysis-repository.ts`
  - `frontend/lib/ai-analysis/run-analysis.ts`
  - `frontend/lib/ai-analysis/openai-client.ts`
  - `frontend/lib/ai-analysis/config.ts`

### Fichiers modifiés
- **Frontend — Auth, UI & configuration :**
  - `frontend/lib/api/auth-bff.client.ts` (suppression de `register()`)
  - `frontend/components/sessions/CoachAuthForm.tsx` (login uniquement, suppression lien `/coach/register`, notice admin-only)
  - `frontend/app/coach/login/page.tsx` (alignement props `CoachAuthForm`, retrait check `/coach/register`)
  - `frontend/proxy.ts` (retrait `/coach/register` de `isPublicCoachAuth` et `matcher`)
  - `frontend/lib/auth-server.ts` (suppression `getAuthSession()` dépréciée, nettoyage commentaires)
  - `frontend/components/coach/players/StaffApiGate.tsx` (mise à jour du libellé Better Auth → V2)
  - `frontend/lib/api/auth.service.ts` & `frontend/lib/api/token-store.ts` (nettoyage commentaires V1)
  - `frontend/app/layout.tsx` (`BETTER_AUTH_URL` → `APP_URL` / `NEXT_PUBLIC_APP_URL`)
  - `frontend/lib/tests/challenge-token.ts` (retrait `challengeSecret()` inutilisée lisant `BETTER_AUTH_SECRET`)
  - `frontend/package.json` & `frontend/package-lock.json` (retrait script `db:studio` et des 8 paquets legacy)
- **Env, Docker, Deploy & Documentation :**
  - `.env.example`, `frontend/.env.example`
  - `frontend/Dockerfile`, `docker-compose.yml`, `docker-compose.prod.yml`
  - `deploy/scripts/build_demo_env.py`, `deploy/scripts/backup-db.sh`, `deploy/nginx/nginx.conf`
  - `README.md`, `docs/ENVIRONMENT.md`, `docs/DOCKER.md`, `docs/AWS_SETUP.md`, `docs/AWS_STAGING_READINESS.md`, `frontend/docs/FRONTEND_API_INTEGRATION.md`

### Fichiers ajoutés
- `frontend/unit/auth-bff-client.test.ts` (5 tests unitaires couvrant `login`, `refresh`, `logout`, `me` et l’absence de `register`)
- `docs/project-status/STABILIZATION_SPRINT_02_REPORT.md` (ce rapport)

---

## 6. Dépendances retirées

Exécution dans `frontend/` :
`npm uninstall @neondatabase/serverless better-auth drizzle-orm ws openai drizzle-kit @types/ws dotenv` → **37 paquets retirés** (`package.json`, `package-lock.json` et `node_modules` synchronisés pour `npm ci`).

| Paquet retiré | Section | Version précédente |
|---|---|---|
| `@neondatabase/serverless` | `dependencies` | `^1.2.0` |
| `better-auth` | `dependencies` | `^1.7.15` |
| `drizzle-orm` | `dependencies` | `^0.45.4` |
| `openai` | `dependencies` | `^7.49.0` |
| `ws` | `dependencies` | `^8.22.1` |
| `@types/ws` | `devDependencies` | `^8.18.2` |
| `dotenv` | `devDependencies` | `^18.0.9` |
| `drizzle-kit` | `devDependencies` | `^0.31.11` |

---

## 7. Résultats des tests (Phase 5)

### Frontend (`frontend/`)

| Commande | Résultat | Détails |
|---|---|---|
| `npm test` (`vitest run`) | **PASS** | `16 passed (16)` fichiers, `96 passed (96)` tests (dont `auth-bff-client.test.ts`, `auth-bff-cookies.test.ts`, `api-client.test.ts`, `api-services.test.ts`, `player-v2.test.ts`, `session-v2-status.test.ts`, `exercises.test.ts`, `new-exercises.test.ts`, `sequential-search.test.ts`, `scanning.test.ts`, `scoring.test.ts`, `result-presentation.test.ts`, `ai-analysis.test.ts`, `sessions.test.ts`, `player-utils.test.ts`, `cn.test.ts`) |
| `npm run lint` (`eslint`) | **PASS** | `0 errors`, 6 warnings préexistants (`HomeDemoVideo.tsx`, `CoachSignOutButton.tsx`, `DigitMemoryTest.tsx`, `DualTargetTrackingTest.tsx`, `auth_bff_integration.mjs`) |
| `npm run build` (`next build`) | **PASS** (au retry) | Compilation Turbopack, TypeScript et génération statique (`26/26` routes ; routes `/coach/register`, `/api/auth/[...all]`, `/api/sessions/*` et `/api/players/*/progress` disparues) — `EXIT_BUILD=0` au retry après le nudge `SecurityFatalError` intégré à Next.js `16.4.0` (voir section 8) |

### Backend (`backend/`)

*(Aucun fichier backend modifié pendant le Sprint 02.)*

| Commande | Résultat | Détails |
|---|---|---|
| `.\.venv\Scripts\ruff.exe check app tests` | **PASS** | `All checks passed!` |
| `.\.venv\Scripts\ruff.exe format --check app tests` | **PASS** | `140 files already formatted` |
| `.\.venv\Scripts\python.exe -m pytest -q --tb=line` | **1 transient Neon error** / **PASS en ré-exécution ciblée** | Suite complète : `66 passed, 3 skipped, 1 failed` (`test_auth_api.py::test_login_me_refresh_logout_flow` : `asyncpg.exceptions.ConnectionDoesNotExistError` sur connexion distante Neon après ~12 min). Ré-exécutions isolées : `tests/test_auth_api.py` → `3 passed in 42.11s` ; `tests/test_players_api.py` → `5 passed in 55.15s`. *(3 skipped = tests Docker Alembic et OpenAI E2E conditionnés à l’environnement.)* |

### Couverture fonctionnelle préservée (vérification statique + tests unitaires/API)
- **Login coach, refresh, logout & protection `/coach/*` :** `CoachAuthForm`, `CoachSignOutButton`, `proxy.ts`, `requireCoach()`, `app/api/bff/auth/*`, `useStaffApiSession`, `unit/auth-bff-cookies.test.ts`, `unit/auth-bff-client.test.ts`, `backend/tests/test_auth_api.py`.
- **Gestion joueurs & équipes :** `PlayersPage`, `PlayerForm`, `PlayerImportDialog`, `PlayerProfile`, `playersService`, `teamsService`, `unit/api-services.test.ts`, `backend/tests/test_players_api.py`.
- **Création/gestion sessions, dual-code join, 8 exercices, résultats, dashboard coach & rapports IA :** `CoachDashboard`, `CreateSessionDialog`, `CoachSessionDashboard`, `app/join`, `app/play/[code]/[slug]`, `submit-client.ts`, `challenge-engines.service.ts`, `reportsService`, `unit/exercises.test.ts`, `unit/new-exercises.test.ts`, `unit/scanning.test.ts`, `unit/sequential-search.test.ts`, `unit/scoring.test.ts`, `unit/player-v2.test.ts`, `unit/ai-analysis.test.ts`.

---

## 8. Risques restants

1. **Alerte de sécurité Next.js `16.4.0` (`SecurityFatalError`) :** `next build` s’interrompt lors d’une première exécution pour recommander la mise à jour de Next.js face à un avis de sécurité connu (`next upgrade --agent=security`), puis réussit au retry. La version `16.4.0` reste inchangée dans ce sprint par respect du périmètre.
2. **Expiration du cookie `ccf_staff_access` (15 min) vs RSC `requireCoach()` :**
   - `proxy.ts` vérifie uniquement la présence de `ccf_staff_access` (cookie à `maxAge = 900s`). Après 15 min d’inactivité, le navigateur supprime ce cookie même si `ccf_staff_refresh` (14 jours) est toujours présent, ce qui redirige vers `/coach/login` (au lieu de tenter un refresh silencieux).
   - De plus, `requireCoach()` appelle `setStaffAuthCookies()` sur erreur 401 lors du rendu Server Component ; or Next.js interdit la mutation de cookies pendant le rendu RSC (l’erreur est attrapée silencieusement et renvoie `null`). Un refresh côté Route Handler ou `proxy.ts` reste à durcir si l’on veut une persistance transparente au-delà de 15 min.
3. **Absence d’UI dédiée à l’administration des comptes staff / équipes :** `POST /api/v1/users` et les endpoints `/api/v1/teams` existent côté FastAPI et dans `authService` / `teamsService`, mais aucune page admin `/coach/admin/users` ou `/coach/teams` dédiée n’est encore exposée dans l’interface (l’onboarding staff reste via CLI `bootstrap_admin` ou appel API admin).
4. **Déconnexions transitoires Neon (`ConnectionDoesNotExistError`) dans `pytest` :** la suite d’intégration backend longue (~10–12 min contre Neon distant) a rencontré ponctuellement `asyncpg.exceptions.ConnectionDoesNotExistError` (sur un test à chaque passe longue, résolu immédiatement en ré-exécution ciblée). Vérifier `pool_pre_ping` / gestion de pool dans la config SQLAlchemy ou exécuter les tests d’intégration sur Postgres local en CI.
5. **Documentation historique conservée telle quelle :** les archives sous `frontend/docs/migration-v1-v2/` (et `docs/players-management-v2/`, `docs/coach-dashboard-v2/`) reflètent l’état historique de la migration et n’ont pas été réécrites.

---

## 9. Recommandations pour la suite

1. **Décider de la mise à niveau de sécurité Next.js** (`16.4.0` → version patchée recommandée par `next upgrade --agent=security`) lors d’une passe dédiée avec validation `npm test`, `npm run lint` et `npm run build`.
2. **Valider en conditions réelles (E2E navigateur)** contre FastAPI V2 local (`uvicorn` + `next start`) :
   - flux complet coach login → dashboard → joueurs → création session → join joueur dual-code → 8 exercices → résultats → rapport IA → logout ;
   - vérification que `/coach/register` retourne bien `404` et que `/api/sessions*` et `/api/auth/*` ne répondent plus.
3. **Sprint suivant (Stabilisation 03 / Admin & Session UX) :**
   - durcir le renouvellement silencieux de session quand `ccf_staff_access` expire avant `ccf_staff_refresh` ;
   - ajouter une interface minimale d’administration pour la création/gestion des comptes staff (`authService.createUser` / `users`) et la gestion UI complète des équipes (`teamsService`) ;
   - unifier le retry réseau de `FootballVisualScanningTest.tsx` avec `SaveResultEffect.tsx` (point ouvert du Sprint 01) ;
   - vérifier l’ajout de `pool_pre_ping=True` (ou recyclage de connexions) côté backend si les timeouts Neon se reproduisent.

---

*Fin du Stabilization Sprint 02 — en attente de validation avant toute nouvelle modification.*
