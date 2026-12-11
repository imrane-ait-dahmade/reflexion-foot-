# Environment variables

Never commit real `.env` files. Template: repository root `.env.example`.  
On EC2 staging the live file is **`/opt/cognitif-connexion/app/.env`** (created once by an operator; deploy only updates `IMAGE_TAG`).

## Database (V2 — Backend Only)

| Variable | Mapped to | Purpose |
|----------|-----------|---------|
| `BACKEND_DATABASE_URL` | backend + migrate `DATABASE_URL` | **PostgreSQL V2** (SQLAlchemy + Alembic) |

The Next.js frontend has **no direct database access**; all persistence goes through FastAPI `/api/v1/*`.

### URL format (placeholder only)

- Backend: `postgresql+asyncpg://USER:PASSWORD@HOST/DB?ssl=require`

## Frontend (staging)

| Variable | Required | Notes |
|----------|----------|-------|
| `APP_URL` | yes | **Public staging origin** for `metadataBase` (e.g. `http://<eip-or-dns>`) — no invented domain |
| `NEXT_PUBLIC_API_URL` | no | Prefer empty for same-origin `/api/v1` via nginx |
| `FASTAPI_PROXY_TARGET` | no | Internal backend URL in Docker (`http://backend:8000`) |

## Backend (staging)

| Variable | Required | Notes |
|----------|----------|-------|
| `BACKEND_DATABASE_URL` | yes | PostgreSQL V2 only |
| `JWT_SECRET` | yes | Random ≥32 chars |
| `JWT_ALGORITHM` | no | `HS256` |
| `JWT_ISSUER` / `JWT_AUDIENCE` | no | Defaults in `.env.example` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no | Default `15` |
| `REFRESH_TOKEN_EXPIRE_DAYS` | no | Default `14` |
| `APP_ENV` | no | `staging` on EC2 |
| `DEBUG` | no | `false` |
| `AI_ANALYSIS_ENABLED` | no | Default `false` |
| `OPENAI_API_KEY` | no | Optional; unused when AI disabled |
| `OPENAI_MODEL` | no | Default `gpt-4.1-mini` |
| `BOOTSTRAP_ADMIN_*` | no | Ops CLI only; never bake into images |

## Compose / deploy

| Variable | Notes |
|----------|--------|
| `HTTP_PORT` | Host → nginx (default `80`) |
| `IMAGE_TAG` | Git SHA; **only** key rewritten by `deploy-on-ec2.sh` |
| `GHCR_OWNER` | GitHub owner for `ghcr.io/...` |

## Operator checklist (EC2 `.env`)

1. Copy `.env.example` → `/opt/cognitif-connexion/app/.env` once.
2. Fill `BACKEND_DATABASE_URL` (PostgreSQL V2).
3. Set `APP_URL` to the real public HTTP URL.
4. Generate a strong `JWT_SECRET` (≥32 chars).
5. Keep `AI_ANALYSIS_ENABLED=false` unless OpenAI is intentionally enabled on the backend.
6. Do not commit or paste real values into docs/PRs.
