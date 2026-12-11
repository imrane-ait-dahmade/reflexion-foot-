# Frontend ↔ FastAPI Integration (V2)

Cognitif Connexion Foot V2 runs purely on FastAPI + PostgreSQL V2. Better Auth, Drizzle ORM, Neon frontend DB access, and legacy Next.js `/api/sessions*` / `/api/auth/*` handlers have been retired.

## Architecture

```
React UI / Next.js 16 App Router
        │
        ├── Server guards (`requireCoach` / `proxy.ts`)
        │     └── httpOnly BFF cookies → `/api/bff/auth/*` → FastAPI `/api/v1/auth/*`
        │
        └── Client hooks (`useStaffApiSession`, `usePlayers`, `useSessions`, `useTeams`)
              └── domain services (`lib/api/*.service.ts`)
                    └── `apiClient` (`Authorization: Bearer <JWT>`)
                          └── same-origin `/api/v1/*` rewrite → FastAPI
```

## Environment (`frontend/.env.local`)

| Variable | Scope | Purpose |
|----------|--------|---------|
| `NEXT_PUBLIC_API_URL` | Public | FastAPI origin, e.g. `http://127.0.0.1:8000` (optional when using same-origin rewrite) |
| `FASTAPI_PROXY_TARGET` | Server-only | Target for `/api/v1/*` rewrite and BFF calls (defaults to `NEXT_PUBLIC_API_URL`) |
| `APP_URL` | Server-only | Public origin for Next.js `metadataBase` |

Never put `JWT_SECRET` or database credentials in the frontend.

## Authentication (FastAPI JWT + Next.js BFF Cookies)

### Staff / Coach

1. `POST /api/bff/auth/login` (CSRF-protected) proxies to FastAPI `POST /api/v1/auth/login`, sets `httpOnly` cookies (`ccf_staff_access`, `ccf_staff_refresh`, plus readable `ccf_csrf`), and returns session tokens to hydrate `tokenStore` for client `apiClient` requests.
2. `requireCoach()` verifies `ccf_staff_access` via FastAPI `GET /api/v1/auth/me` (and refreshes via `ccf_staff_refresh` on 401 when invoked in a mutable context).
3. `POST /api/bff/auth/refresh` rotates refresh/access tokens.
4. `POST /api/bff/auth/logout` revokes refresh token on FastAPI and clears cookies + `tokenStore`.
5. Staff account creation is **admin-only** via FastAPI (`POST /api/v1/users`). Public `/coach/register` is disabled.

### Player session

1. `POST /api/v1/player/session/join` with `{ personal_code, session_code }` (dual-code join).
2. Returns a **player** JWT (`type: player_session` on backend).
3. Subsequent player routes use `Authorization: Bearer <player access_token>` stored in `tokenStore` (`ccf_v2_player_access`).

## Service organization

| File | Responsibility |
|------|----------------|
| `auth-bff.client.ts` | Browser BFF auth (`login`, `refresh`, `logout`, `me`, `ensureCsrf`) |
| `auth.service.ts` | Staff auth (`me`, `changePassword`) + admin user management (`/api/v1/users`) |
| `players.service.ts` | Players, positions, CSV import, notes, access code rotation |
| `teams.service.ts` | Teams + staff/player membership |
| `sessions.service.ts` | Staff sessions + player join/progress/complete |
| `exercises.service.ts` | Cognitive tests catalogue |
| `challenge-engines.service.ts` | Server-backed challenge engines (`digit-memory`, `dual-target-tracking`) |
| `results.service.ts` | Thin wrapper → player complete exercise |
| `reports.service.ts` | AI reports (`/api/v1/ai/reports`) |

## Error handling

`ApiError` with codes: `validation_error`, `authentication_error`, `authorization_error`, `not_found`, `conflict`, `server_error`, `network_error`, `timeout`.
