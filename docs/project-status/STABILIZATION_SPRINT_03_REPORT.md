# Cognitif Connexion Foot V2 — Stabilization Sprint 03 Report

**Date :** 2026-12-01  
**Périmètre :** `football-vision-test` (Security Upgrade, Authentication Reliability & E2E Validation)  
**Contraintes respectées :** V2 uniquement ; pas d’UI admin ; pas de paramétrage d’exercices ; aucune migration DB ; aucun déploiement ; pas de changement des règles métier des exercices.

---

## 1. Architecture avant / après (auth refresh)

### Flux actuel (Sprint 02 — cassé après 15 min)

```mermaid
sequenceDiagram
  participant Browser
  participant Proxy as proxy.ts
  participant RSC as requireCoach (RSC)
  participant FastAPI

  Browser->>Proxy: GET /coach (access cookie expired, refresh still present)
  Note over Proxy: Vérifie seulement ccf_staff_access
  Proxy-->>Browser: 307 /coach/login?next=/coach
  Note over Browser,RSC: Refresh cookie encore valide mais utilisateur forcé de se reconnecter

  Browser->>Proxy: GET /coach (access présent mais JWT expiré côté serveur)
  Proxy->>RSC: next()
  RSC->>FastAPI: /auth/me → 401
  RSC->>RSC: setStaffAuthCookies() interdit en RSC
  RSC-->>Browser: redirect login (null)
```

### Flux corrigé (Sprint 03)

```mermaid
sequenceDiagram
  participant Browser
  participant Proxy as proxy.ts
  participant FastAPI
  participant RSC as requireCoach (RSC)
  participant Client as apiClient / authBffClient

  Browser->>Proxy: GET /coach (no access cookie, refresh present)
  Proxy->>FastAPI: POST /api/v1/auth/refresh (refresh httpOnly)
  FastAPI-->>Proxy: access + refresh rotés
  Proxy-->>Proxy: Set-Cookie + Cookie header injecté pour cette requête
  Proxy->>RSC: next() avec access frais
  RSC->>FastAPI: GET /auth/me
  FastAPI-->>RSC: user OK
  RSC-->>Browser: page coach

  Note over Client: Sur 401 API, refresh via /api/bff/auth/refresh (cookie), pas via refresh localStorage
  Client->>FastAPI: Bearer access
  FastAPI-->>Client: 401
  Client->>Proxy: POST /api/bff/auth/refresh (+ CSRF)
  Proxy->>FastAPI: refresh cookie
  FastAPI-->>Client: nouveaux tokens → tokenStore
```

**Décisions clés :**
1. Mutation des cookies **uniquement** dans `proxy.ts` et Route Handlers BFF — jamais dans `requireCoach()` / RSC.
2. Déduplication des refresh concurrents (`refreshStaffTokensViaFastApi` + `apiClient.refreshInFlight`) pour éviter la révocation de famille FastAPI.
3. Le client API refresh via BFF cookies (pas le refresh token localStorage) pour éviter la détection de réutilisation après un refresh proxy.

---

## 2. Phase A — Security Upgrade Next.js

| Élément | Détail |
|---|---|
| Version avant | `next@16.4.0` + `eslint-config-next@16.4.0` |
| Alertes | GHSA-673q-mjm6-r5xr (RCE `use cache`), GHSA-2464-fhr4-w9xw / CVE-2026-96889 (Image Optimization SVG), GHSA-p3m5-59mp-jv5r (DoS Server Actions) — affectent `<=16.4.0` |
| Source officielle | Blog Next.js « Security Update » 14 Oct 2026 + advisories GitHub ; ligne patchée à partir de **16.4.1** |
| Version installée | **`next@16.4.6`** + **`eslint-config-next@16.4.6`** (dernier patch de la ligne 16.4.x sur npm au moment du sprint) |
| Choix | Pas de saut majeur arbitraire ; upgrade ciblé sur la ligne LTS Active déjà utilisée |
| Breaking changes observés | Aucun sur Proxy / RSC / Route Handlers pour ce dépôt |
| Build | `npm run build` **PASS dès le premier essai** (plus de `SecurityFatalError` bloquant) |

---

## 3. Phase B — Authentication Refresh Reliability

### Fichiers touchés
- `frontend/proxy.ts` — silent refresh si `ccf_staff_access` absent et `ccf_staff_refresh` présent ; clear + redirect login si refresh invalide.
- `frontend/lib/auth-server.ts` — `requireCoach()` en lecture seule (plus de `setStaffAuthCookies` / `clearStaffAuthCookies`).
- `frontend/lib/server/auth/refresh-tokens.ts` — **nouveau** : refresh FastAPI Edge-safe + dédup in-flight.
- `frontend/lib/server/auth/response-cookies.ts` — **nouveau** : Set-Cookie / clear / merge Cookie header pour proxy.
- `frontend/lib/api/client.ts` — refresh staff via `authBffClient.refresh()` (cookies BFF + CSRF), plus via body `refresh_token` localStorage.
- `frontend/lib/server/auth/cookies.ts` — commentaire aligné sur le nouveau flux proxy.

### Comportements garantis
| Scénario | Comportement |
|---|---|
| Access valide | Proxy laisse passer ; `requireCoach` appelle `/me` |
| Access absent, refresh valide | Proxy refresh silencieux + Set-Cookie + continue |
| Access + refresh absents / refresh révoqué | Redirect `/coach/login` + clear cookies |
| Refresh concurrent | Une seule requête FastAPI pour le même refresh token |
| RSC | Aucune mutation cookie |
| CSRF | Conservé sur POST BFF (`login` / `refresh` / `logout`) ; le silent refresh proxy est server-side (cookie httpOnly → FastAPI) |

---

## 4. Phase C — Tests de sécurité / authentification

Nouveaux / renforcés :
- `frontend/unit/auth-proxy-refresh.test.ts` (9) — redirect non auth, access OK, silent refresh, refresh révoqué, `/tests` → `/join`, helpers cookies.
- `frontend/unit/auth-bff-security.test.ts` (2) — CSRF / logout header.
- `frontend/unit/api-client.test.ts` — refresh via BFF + dédup concurrente sur 401 parallèles.
- Conservés : `auth-bff-client.test.ts`, `auth-bff-cookies.test.ts`.

Couverture des 10 scénarios demandés :

| # | Scénario | Couverture |
|---|---|---|
| 1 | Login normal | `auth-bff-client` + E2E smoke (si env) |
| 2 | Page coach access valide | `auth-proxy-refresh` |
| 3 | Access expiré / refresh valide | `auth-proxy-refresh` + proxy implementation |
| 4 | Access + refresh expirés | `auth-proxy-refresh` (refresh 401 → login) |
| 5 | Refresh révoqué | `auth-proxy-refresh` (« reuse detected ») |
| 6 | Refresh concurrent | `refresh-tokens` + `api-client` |
| 7 | Logout + clear cookies | `auth-bff-client` / `auth-bff-security` + Route Handler logout |
| 8 | Accès sans auth | `auth-proxy-refresh` redirect |
| 9 | CSRF invalide | `auth-bff-security` + `csrfTokensMatch` |
| 10 | Réutilisation ancien refresh | Backend `test_auth_api` (rotation) + proxy clear on 401 |

---

## 5. Phase D — E2E navigateur

- Ajout de **Playwright** (`@playwright/test`) + Chromium.
- Config : `frontend/playwright.config.ts`
- Smoke : `frontend/e2e/coach-auth-smoke.spec.ts`
  - redirect non authentifié
  - `/coach/register` → 404
  - login → dashboard → players → logout
  - ouverture UI création de session (si bouton présent)
- Checklist étendue documentée : `frontend/e2e/FULL_JOURNEY_CHECKLIST.ts` (8 exercices + AI report volontairement hors smoke automatique).
- Script : `npm run test:e2e`
- Prérequis : FastAPI healthy + `E2E_COACH_EMAIL` / `E2E_COACH_PASSWORD` + frontend joignable (`PLAYWRIGHT_BASE_URL`).

**Exécution dans ce sprint :** Chromium installé. Les specs skippent proprement si backend down / credentials absents (pas de faux verts). À rejouer localement avec stack démarrée pour validation navigateur réelle.

---

## 6. Phase E — Stabilité PostgreSQL distante

| Constat | Action |
|---|---|
| `pool_pre_ping=True` **déjà présent** dans `backend/app/shared/infrastructure/database/session.py` | Confirmé |
| Coupures Neon sur suites longues (~10–12 min) au Sprint 02 | Ajout **`pool_recycle=280`** (recyclage avant les idle cutoffs typiques Neon/proxy) |
| Vérification | `pytest -q` → **`67 passed, 3 skipped`** sans échec transitoire sur cette passe |

---

## 7. Fichiers modifiés / ajoutés / dépendances

### Ajoutés
- `frontend/lib/server/auth/refresh-tokens.ts`
- `frontend/lib/server/auth/response-cookies.ts`
- `frontend/unit/auth-proxy-refresh.test.ts`
- `frontend/unit/auth-bff-security.test.ts`
- `frontend/playwright.config.ts`
- `frontend/e2e/coach-auth-smoke.spec.ts`
- `frontend/e2e/FULL_JOURNEY_CHECKLIST.ts`
- `docs/project-status/STABILIZATION_SPRINT_03_REPORT.md`

### Modifiés (principaux)
- `frontend/package.json` / `package-lock.json` (`next@16.4.6`, `eslint-config-next@16.4.6`, `@playwright/test`, script `test:e2e`)
- `frontend/proxy.ts`
- `frontend/lib/auth-server.ts`
- `frontend/lib/api/client.ts`
- `frontend/lib/server/auth/cookies.ts`
- `frontend/unit/api-client.test.ts`
- `backend/app/shared/infrastructure/database/session.py`

---

## 8. Résultats des tests

### Frontend
| Commande | Résultat |
|---|---|
| `npm test` | **PASS** — `18` fichiers, **`108` tests** |
| `npm run lint` | **PASS** — 0 erreur (6 warnings préexistants) |
| `npm run build` | **PASS** — Next.js **16.4.6**, premier essai, `EXIT_BUILD=0` |
| `npm run test:e2e` | **4 skipped** (EXIT 0) — FastAPI local non joignable et/ou `E2E_COACH_EMAIL` / `E2E_COACH_PASSWORD` absents ; specs prêtes, skip contrôlé |

### Backend
| Commande | Résultat |
|---|---|
| `ruff check app tests` | **PASS** |
| `ruff format --check app tests` | **PASS** (`140` files) |
| `pytest -q` | **PASS** — **`67 passed, 3 skipped`** |

---

## 9. Risques restants

1. **E2E journey complet (8 exercices + AI)** non automatisé bout-en-bout dans ce sprint — smoke auth/coach seulement ; checklist fournie.
2. **Refresh token encore renvoyé dans le JSON BFF** (`login`/`refresh`) pour hydrater `tokenStore` — le chemin critique de rotation API utilise désormais le cookie httpOnly via BFF, mais le refresh reste techniquement lisible en JS après login. Une réduction (access-only dans le body JSON) peut être un sprint de hardening suivant.
3. **Silent refresh proxy → FastAPI** ajoute une latence réseau sur la première navigation après expiration access (déduplée).
4. **Credentials E2E** non commités — opérateurs doivent exporter `E2E_COACH_*` localement.
5. UI admin staff/équipes toujours absente (hors périmètre, reportée volontairement).

---

## 10. Recommandations pour la suite

1. Exécuter `npm run test:e2e` avec FastAPI + `next start` + comptes coach de test.
2. Étendre Playwright au dual-code join + un exercice représentatif, puis aux huit.
3. Hardening optionnel : ne plus renvoyer `refresh_token` dans le JSON BFF (cookie only).
4. Sprint produit suivant : UI admin users/teams (après validation de ce sprint).

---

*Fin du Stabilization Sprint 03 — en attente de validation.*
