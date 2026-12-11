# Cognitif Connexion Foot V2 — Stabilization Sprint 01 Report

**Date :** 2026-11-24  
**Périmètre :** `football-vision-test` (Cognitif Connexion Foot V2) uniquement  
**Contraintes respectées :** aucun accès V1 / `dream_care`, aucune modification DB / migration, aucune suppression Better Auth / Neon, aucune modification des règles métier des exercices, aucun déploiement.

---

## 1. Problèmes identifiés

1. **Hygiène Python (Ruff)** : 9 erreurs `I001` (blocs d’imports non triés) et 9 fichiers non conformes au formatage Ruff dans `backend/app` et `backend/tests`.
2. **Test unitaire Vitest en échec** : `frontend/unit/auth-bff-cookies.test.ts` échouait sur `staffRefreshCookieOptions().path` (`expected '/' to be '/api/bff/auth'`).
3. **Risque de double soumission (`submitClientResult`)** : vérification du flux `FootballVisualScanningTest` / `SaveResultEffect` / `submitClientResult`.
4. **Inscription coach (`/coach/register` & `authBffClient.register`)** : le client frontend appelle `POST /api/bff/auth/register`, qui n’existe ni dans le BFF Next.js ni dans le backend FastAPI V2.

---

## 2. Causes racines

### 2.1 Ruff (I001 & format)
Les ajouts récents (`ai_analysis`, `cognitive_engines`, `session_service`, et tests associés) avaient été écrits sans passe finale `ruff check --fix` / `ruff format`.

### 2.2 Cookie refresh BFF (`auth-bff-cookies.test.ts` vs `cookies.ts`)
- Dans `frontend/lib/server/auth/cookies.ts` (L37–48), `staffRefreshCookieOptions()` définit volontairement `path: "/"` avec `httpOnly: true`, `sameSite: "lax"` et `secure: isProd()`.
- **Raison technique et sécurité :** les routes RSC (`requireCoach()` dans `frontend/lib/auth-server.ts`) doivent pouvoir lire le refresh cookie sur `/coach` pour renouveler un access JWT expiré (15 min) sans déconnecter le coach. Un cookie limité à `/api/bff/auth` n’est pas envoyé par le navigateur sur `/coach`. `set-staff-cookies.ts` (L36–41) purge d’ailleurs explicitement l’ancien cookie `/api/bff/auth`.
- **Verdict :** l’implémentation est correcte et intentionnelle ; **le test `unit/auth-bff-cookies.test.ts:17` était obsolète**.

### 2.3 Double soumission (`FootballVisualScanningTest`, `SaveResultEffect`, `submitClientResult`)
- **Constat 1 (pas de double chemin) :** `FootballVisualScanningTest.tsx` n’utilise **pas** `<SaveResultEffect>` (contrairement aux 5 autres exercices d’observation), et `SessionTestRunner.tsx` (L178) ne l’enveloppe pas non plus dans `<SaveResultEffect>`. Le composant utilise son propre `useEffect` protégé par `saved.current` (L44, L107–109). Il n’y a donc **pas** d’exécution simultanée des deux composants.
- **Constat 2 (risque concurrent résiduel) :** `submitClientResult()` dans `frontend/lib/sessions/submit-client.ts` ne dédupliquait pas les appels concurrents en vol pour une même paire `(sessionPlayerId, testSlug)`. En cas de double déclenchement simultané (ex. remontage sur réseau lent), deux requêtes `POST /api/v1/player/exercises/{slug}/complete` pouvaient partir en parallèle.

### 2.4 Inscription coach (`authBffClient.register`, `app/api/bff/auth`, backend)
- **Backend V2 (`backend/app/modules/identity/presentation/router.py`) :** aucun endpoint public `/api/v1/auth/register`. La création de comptes staff/coach passe exclusivement par `POST /api/v1/users` (protégé par la permission `users.manage`) et par le script ops `bootstrap_admin` (`identity/application/bootstrap.py`).
- **BFF (`frontend/app/api/bff/auth/`) :** expose uniquement `login`, `refresh`, `logout`, `me`, `csrf`.
- **Frontend (`CoachAuthForm.tsx`, `app/coach/register/page.tsx`, `auth-bff.client.ts`) :** reliquat du modèle V1 (Better Auth self-signup).
- **Décision architecturale :** la création des comptes coach/staff **doit rester réservée à l’administrateur** (modèle RBAC club/académie V2 — ne pas exposer d’auto-inscription publique qui permettrait à n’importe qui de créer un compte coach). Aucune route publique `register` n’a donc été ajoutée pendant ce sprint.

---

## 3. Fichiers modifiés

### Backend (Ruff I001 + format uniquement, zéro changement fonctionnel)
- `backend/app/modules/ai_analysis/application/context_builder.py`
- `backend/app/modules/ai_analysis/application/openai_provider.py`
- `backend/app/modules/ai_analysis/application/report_service.py`
- `backend/app/modules/ai_analysis/application/safeguards.py`
- `backend/app/modules/ai_analysis/application/schemas.py`
- `backend/app/modules/ai_analysis/presentation/router.py`
- `backend/app/modules/cognitive_engines/application/challenge_service.py`
- `backend/app/modules/cognitive_engines/challenge_token.py`
- `backend/app/modules/cognitive_engines/digit_memory.py`
- `backend/app/modules/cognitive_engines/presentation/router.py`
- `backend/app/modules/test_sessions/application/session_service.py`
- `backend/tests/test_ai_report_e2e.py`
- `backend/tests/test_alembic_migrations.py`
- `backend/tests/test_cognitive_engines_unit.py`
- `backend/tests/test_dual_target_soak.py`
- `backend/tests/test_player_exercises_api.py`

### Frontend
- `frontend/unit/auth-bff-cookies.test.ts` — alignement de l’assertion `staffRefreshCookieOptions().path` sur `"/"`.
- `frontend/lib/sessions/submit-client.ts` — ajout d’une déduplication en vol (`inFlightSubmissions` par `${sessionPlayerId}:${testSlug}`) pour empêcher deux POST simultanés sur une même tentative.

### Documentation
- `docs/project-status/STABILIZATION_SPRINT_01_REPORT.md` (ce rapport).

---

## 4. Corrections effectuées

1. **Ruff :** exécution de `ruff check --fix app tests` et `ruff format app tests` dans `backend/`. Les 9 erreurs `I001` et les 9 fichiers de formatage sont résolus.
2. **Test cookie Vitest :** mise à jour de `frontend/unit/auth-bff-cookies.test.ts:17` (`"/"` au lieu de `"/api/bff/auth"`), préservant `httpOnly: true`, `sameSite: "lax"`, `secure` en production et la rotation RSC.
3. **Protection double submit :** garde en vol `inFlightSubmissions` dans `frontend/lib/sessions/submit-client.ts` avec nettoyage en `finally`, sans modifier aucune règle métier des exercices.
4. **Inscription coach :** analyse documentée ; décision maintenue sur la création admin-only (`POST /api/v1/users` + `bootstrap_admin`), sans introduire d’auto-inscription publique.

---

## 5. Résultats des tests (avant / après)

| Commande | Répertoire | Avant | Après |
|---|---|---|---|
| `.\.venv\Scripts\ruff.exe check app tests` | `backend/` | **FAIL** — 9 erreurs `I001` | **PASS** — `All checks passed!` |
| `.\.venv\Scripts\ruff.exe format --check app tests` | `backend/` | **FAIL** — 9 files would be reformatted, 131 formatted | **PASS** — `140 files already formatted` |
| `.\.venv\Scripts\python.exe -m pytest -q --tb=line` | `backend/` | **PASS** — `67 passed, 3 skipped` | **PASS** — `67 passed, 3 skipped in 328.26s` |
| `npm test` (`vitest run`) | `frontend/` | **FAIL** — `14 passed, 1 failed` (`90 passed, 1 failed` / 91) | **PASS** — `15 passed (15)`, `91 passed (91)` |

*(Les 3 tests `skipped` backend correspondent aux tests isolés Alembic/Docker et E2E OpenAI conditionnés aux variables d’environnement.)*

---

## 6. Problèmes encore ouverts

1. **UI `/coach/register` & `authBffClient.register` :** le lien « S’inscrire » sur `/coach/login` et la page `/coach/register` pointent encore vers une route BFF absente (à retirer / remplacer par un message « Compte créé par votre administrateur »).
2. **UI Admin Users & Teams :** pas encore d’interface frontend pour `POST /api/v1/users` ni pour la création d’équipes / affectation du staff.
3. **Dette legacy frontend (hors périmètre de ce sprint) :** Better Auth, `@neondatabase/serverless`, Drizzle et les routes Next `/api/sessions/*` orphelines restent présents dans `frontend/`.
4. **Retry sur erreur réseau dans `FootballVisualScanningTest` :** si `submitClientResult` échoue pour cause réseau, `saved.current` reste à `true` et aucun bouton « Réessayer » n’est proposé (contrairement à `SaveResultEffect`).
5. **Durcissement backend (latents) :** rate-limit join en mémoire par `session_code`, absence de verrou de ligne sur concurrence `start_exercise` / `complete_exercise`, soft-withdraw injoignable.

---

## 7. Recommandation pour le sprint suivant

**Sprint suivant recommandé : Nettoyage onboarding staff + cutover frontend V2-only.**

1. Retirer `/coach/register`, `authBffClient.register` et le lien d’auto-inscription sur `/coach/login` (en affichant une notice « Contactez votre administrateur »), conformément au modèle RBAC V2.
2. Ajouter l’UI minimale d’administration (`users` + création d’équipes / affectation coach) branchée sur `/api/v1/users` et `/api/v1/teams`, ou exécuter en parallèle la purge de Better Auth / Neon V1 / routes Next orphelines une fois validé.
3. Optionnellement aligner `FootballVisualScanningTest` sur `SaveResultEffect` pour unifier l’UX de retry et la redirection automatique vers l’exercice suivant.
