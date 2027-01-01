# UrPlug Architecture & Deployment Topology

## 1. Current Modular Monolith Architecture

UrPlug (`Urplug.app`, `Support@urplug.app`) runs as a single Node.js 22+ TypeScript modular monolith serving:

- **Frontend:** React 19 + Vite 8 + Tailwind CSS 4 + TypeScript 7 (SPA with SSR SEO/JSON-LD route handling for `/resources*`).
- **Backend API:** Express 4 REST API under `/api/*` (`server.ts` + domain routers in `src/server/routes/`).
- **Real-time Hub:** Authenticated WebSocket server mounted at `/ws` (`src/server/realtimeHub.ts`) using single-use SHA-256 hashed DB tickets (`ws_auth_tickets`) or session cookies (`urplug_sid`), forbidding legacy `?token=` query parameters.
- **Background Worker:** PostgreSQL-backed idempotent job queue (`src/server/jobQueue.ts`) ticking every 60 seconds (`lifecycle.sweeper`, `wishlist.sweeper`, `wishlist.listing_changed`, `birthday.daily_greetings`, `identity.retention_cleanup`, `payout.daily_batch`).
- **Primary Database:** PostgreSQL via Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`). Target production host is **Neon PostgreSQL**.
- **Authentication:** Firebase Authentication for identity + backend session cookies/Firebase Admin ID token verification. Firebase is used for Auth **only** (no Firestore, RTDB, or Firebase Storage).
- **File Storage:** `src/server/fileStorage.ts` supporting Cloudflare R2 (`@aws-sdk/client-s3`) with short-lived pre-signed download URLs, falling back to `URPLUG_UPLOADS_DIR` or fail-closed in production if neither is configured.

## 2. Approved Production Topology (Vercel Frontend + Render Backend + Neon Database)

Vercel serverless functions cannot keep persistent `/ws` WebSocket connections, run the 60-second PostgreSQL background scheduler, or hold local persistent volumes. UrPlug therefore uses the approved split topology:

1. **Vercel (approved React/Vite frontend host):** Serves static `dist/` build from `npm run build` on `https://urplug.app` (`www.urplug.app` redirect). `vercel.json` proxies `/api/*` and `/resources*` to Render (`https://api.urplug.app`), preserving same-origin `SameSite=Lax` `httpOnly` session cookies and SSR SEO, and sets compatible security headers/CSP.
2. **Render (approved persistent Node.js/Express backend host):** Runs `Dockerfile` (`node:22-alpine`, non-root `USER node`, `npm ci --omit=dev` + `tsx`, `CMD ["npx", "tsx", "server.ts"]`) on `https://api.urplug.app` hosting `/api/*`, raw-body webhooks, `/ws` WebSockets, and the 60s PostgreSQL job worker. `render.yaml` now uses external Neon `DATABASE_URL` (`sync: false`) with no Render-managed Postgres database, while keeping the 5 GB upload disk until R2 is verified.
3. **Neon PostgreSQL (target primary database):** Replaces Cloud SQL dev after verified `pg_dump` / `pg_restore` migration (TLS enforced, PITR enabled, daily backups).
4. **Cloudflare R2:** Private/public object storage (`private/<visibility>/`, `public-catalog/`).
5. **Firebase Authentication:** Identity only (no Firestore/RTDB/Storage).
6. **Bachs:** Payments & daily batch payouts (`@bachs/sdk` v2.0.0).
7. **Termii:** Nigerian SMS & OTP delivery.
8. **Resend:** Transactional email delivery.
9. **ClamAV:** Fail-closed TCP antivirus scanning (`CLAMAV_HOST`, `CLAMAV_PORT=3310`).
10. **Gemini API:** Optional AI listing-description helper.

See `docs/VERCEL_RENDER_NEON_INTEGRATION_AUDIT.md` for the full routing, CORS, WebSocket, cookie, DNS, HTTPS, and preview-deployment audit.

## 3. Runtime Notes & Known Drift

- **Entrypoint drift:** `package.json` has `"start": "node server.ts"` (for platform compatibility), while `Dockerfile` uses `npx tsx server.ts` because shared utilities in `src/utils/` contain extensionless local TypeScript imports. Production deployments must use `npx tsx server.ts`.
- **Legacy internal naming:** `/api/health` returns `service: "usedright-marketplace-api"` and env fallbacks `USEDRIGHT_ADMIN_PASSCODE` / `USEDRIGHT_STAFF_DEMO_PASSCODE` remain for backward compatibility. `metadata.json` is retained unchanged per workspace rules.
- **Package managers:** Keep both `package-lock.json` (used by `npm ci`, CI, and `Dockerfile`) and `bun.lock` (used by container tooling). `drizzle-kit` is placed in `devDependencies` so production `--omit=dev` installs stay lean and advisory-free.
- **Node engine warning:** `firebase@13.5.1` pulls 17 subpackages declaring `engines.node >= 24.12.0` (`EBADENGINE` warning on Node `22.24.0`); `firebase-admin@14.7.0` supports Node `>=22`. Evaluate upgrading container Node runtime to Node 24 LTS after Firebase compatibility testing.

## 4. Health Checks, Graceful Shutdown & Rollback

- **Liveness:** `GET /api/health` (returns non-sensitive configuration flags; never exposes secrets).
- **Readiness:** `GET /api/health/ready` (runs `SELECT 1` against PostgreSQL; used by `Dockerfile` `HEALTHCHECK`).
- **Graceful shutdown:** `SIGTERM` / `SIGINT` stops the 60s job scheduler, closes active WebSocket clients, drains HTTP connections, and closes the PostgreSQL pool with a 10s force-exit failsafe.
- **Rollback:** Keep the previous container image tag and database snapshot available; redeploy the prior image tag immediately on failed `/api/health/ready` or elevated 5xx rates. Never run destructive migrations on startup.
