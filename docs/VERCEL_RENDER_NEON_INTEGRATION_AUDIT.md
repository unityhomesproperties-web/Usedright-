# UrPlug — Vercel, Render & Neon Integration & Deployment Guide

> Status: Local configuration files (`render.yaml`, `vercel.json`, `src/hooks/useRealtimeEvents.ts`, `src/utils/realtimeUrl.ts`, `.env.example`) are implemented and locally verified. External account setup, DNS changes, Neon migration, and live deployments remain pending owner execution/approval.

## 1. Approved Architecture
| Layer | Service | Public Origin / Role |
| --- | --- | --- |
| **Frontend** | **Vercel** | `https://urplug.app` (`www` redirects to apex) — static `dist/`, CDN, TLS, `/api/*` & `/resources*` proxy rewrites |
| **Backend** | **Render** | `https://api.urplug.app` — persistent Docker Node.js 22+ Express API, `/ws` WebSockets, 60s PostgreSQL job worker, raw-body webhooks |
| **Database** | **Neon PostgreSQL** | External managed PostgreSQL (`DATABASE_URL` with `sslmode=require`) after verified Cloud SQL migration |
| **Object Storage** | **Cloudflare R2** | Private & public object buckets (Render 5 GB upload disk kept until R2 is verified) |
| **Authentication** | **Firebase Authentication** | Identity only (no Firestore/RTDB/Storage) |
| **Payments & Payouts** | **Bachs** | Direct NGN checkout collection, webhooks, refunds, daily batch payouts (`@bachs/sdk` v2.0.0) |
| **SMS & OTP** | **Termii** | Primary Nigerian SMS/OTP provider |
| **Transactional Email** | **Resend** | Transactional email delivery |
| **Malware Scanning** | **ClamAV** | Fail-closed TCP daemon (`CLAMAV_HOST`, `CLAMAV_PORT=3310`) |
| **Optional AI** | **Gemini API** | Optional listing-description helper |

## 2. Implemented Configuration Changes
1. **`render.yaml`:**
   - Removed the Render-managed `databases:` block (`urplug-postgres`) and `fromDatabase:` binding to prevent provisioning a duplicate PostgreSQL database alongside Neon.
   - Configured `DATABASE_URL` as `sync: false` with `PGSSLMODE=require` (enforced TLS via `src/db/index.ts`).
   - Removed unused `DEMO_MODE_ENABLED` key.
   - Preserved persistent Docker backend (`healthCheckPath: /api/health/ready`) and the 5 GB `urplug-uploads` disk until Cloudflare R2 upload/retrieval/ACL verification completes.
   - Added genuinely referenced env vars: `BACHS_ACCOUNT_ID`, `OBJECT_STORAGE_SIGNED_URL_TTL_SECONDS`, `AV_SCAN_TIMEOUT_MS`, `MAIL_FROM`, `TERMII_SENDER_ID`, `GEMINI_API_KEY`, `GEMINI_DESCRIPTION_MODEL`.
2. **`vercel.json`:**
   - Proxies `/api/:path*` → `https://api.urplug.app/api/:path*` (keeping all 31 direct `fetch('/api/...')` calls and `apiClient.ts` same-origin so `httpOnly` + `SameSite=Lax` `urplug_sid` cookies work without third-party cookie blocking).
   - Proxies `/resources` and `/resources/:path*` → `https://api.urplug.app/resources*` so Express SSR (`renderEditorialSsrHtml()` in `server.ts`) serves dynamic SEO meta tags, OpenGraph, JSON-LD, and real `404` status codes.
   - Preserves SPA fallback `/((?!api/|assets/).*)` → `/index.html`.
   - Adds security headers aligned with `server.ts` and `index.html`: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Frame-Options: DENY`, and compatible `Content-Security-Policy` (allowing Google Fonts, Firebase Auth popups/APIs, Bachs API, and `wss://api.urplug.app`).
3. **`src/utils/realtimeUrl.ts` & `src/hooks/useRealtimeEvents.ts`:**
   - Supports optional `VITE_WS_URL` (set to `wss://api.urplug.app/ws` in Vercel production).
   - Retains same-host `/ws` fallback when unset (local dev & AI Studio preview).
   - Preserves single-use `POST /api/auth/ws-ticket` flow and strictly permits only `wst_*` tickets in query parameters (strips any stray query/hash params from configured URLs).
   - Unit-tested in `src/utils/realtimeUrl.test.ts`.
4. **`.env.example`:** Added `VITE_WS_URL=""`.

## 3. Request, Cookie & WebSocket Flows
- **Standard API:** Browser → `https://urplug.app/api/...` → Vercel rewrite → `https://api.urplug.app/api/...` → Render Express. Same-origin `Set-Cookie: urplug_sid=...; HttpOnly; Secure; SameSite=Lax; Path=/` stays scoped to `urplug.app`.
  - *External check required after deploy:* verify Vercel rewrite preserves `Set-Cookie`, `Authorization`, and `POST` bodies cleanly on live traffic.
- **WebSockets:** Browser calls `POST /api/auth/ws-ticket` (same-origin via Vercel proxy) → receives single-use `wst_*` ticket → opens direct `wss://api.urplug.app/ws?ticket=wst_...` to Render (because Vercel rewrites cannot proxy WebSockets). Render validates `Origin` against `ALLOWED_WS_ORIGINS` / `APP_URL`, consumes ticket once, and binds session version.
- **Payment & Identity Webhooks (Bypass Vercel):**
  - Bachs: `https://api.urplug.app/api/payments/webhook`
  - Identity: `https://api.urplug.app/api/webhooks/identity`
  Direct routing guarantees raw-body signature verification and replay protection without proxy body alteration.

## 4. Staging vs Production Isolation Matrix
| Setting | Production | Staging / Vercel Previews |
| --- | --- | --- |
| **Frontend Domain** | `https://urplug.app` (`www` → apex) | `https://staging.urplug.app` (stable alias; avoid wildcard `*.vercel.app`) |
| **Backend Service** | Render production (`https://api.urplug.app`) | Render staging (separate service, e.g. `https://api-staging.urplug.app`) |
| **Database** | Neon production branch (`sslmode=require`) | Neon staging/isolated branch |
| **Vercel `VITE_WS_URL`** | `wss://api.urplug.app/ws` | `wss://api-staging.urplug.app/ws` |
| **Render `APP_ENV` / `NODE_ENV`** | `production` / `production` | `staging` / `production` |
| **Render `ALLOW_DEMO_MODE`** | `false` | `true` (only on staging!) |
| **Render `APP_URL`** | `https://urplug.app` | `https://staging.urplug.app` |
| **Render `ALLOWED_ORIGINS`** | `https://urplug.app` | `https://staging.urplug.app` |
| **Render `ALLOWED_WS_ORIGINS`** | `https://urplug.app` | `https://staging.urplug.app` |
| **Bachs Key** | `sk_live_...` | `sk_sandbox_...` (`sk_live_` is blocked outside production) |
| **Cloudflare R2** | Production bucket | Separate staging bucket |

## 5. DNS, HTTPS & External Allowlists
| Record | Host | Target | Notes |
| --- | --- | --- | --- |
| `A` / `ALIAS` | `@` (`urplug.app`) | Vercel apex target (from Vercel dashboard) | HTTPS auto-managed |
| `CNAME` | `www` | `cname.vercel-dns.com` | Configure redirect to `https://urplug.app` |
| `CNAME` | `api` | `<render-prod-service>.onrender.com` | HTTPS auto-managed by Render |
| `CNAME` *(optional)* | `media` | Cloudflare R2 public custom domain | For public catalog assets |

**DNS verification commands (run after registrar updates):**
```bash
dig +short urplug.app A
dig +short www.urplug.app CNAME
dig +short api.urplug.app CNAME
curl -sI https://urplug.app | head -n 10
curl -s https://api.urplug.app/api/health/ready
```

**Firebase Console → Authentication → Settings → Authorized domains:**
Add `urplug.app`, `www.urplug.app`, and `staging.urplug.app`. (Client config currently loads `firebase-applet-config.json` for project `qualified-factor-4kpm1`.)

## 6. Environment Variable Classification (Names Only — Never Commit Values)
- **Required for startup (Render):** `NODE_ENV`, `APP_ENV`, `PORT`, `TRUST_PROXY_HOPS`, `DATABASE_URL` (Neon `sslmode=require`), `PGSSLMODE=require`, `APP_URL`, `ALLOWED_ORIGINS`, `ALLOWED_WS_ORIGINS`, `ALLOW_DEMO_MODE=false`, `ALLOW_EPHEMERAL_STORAGE_IN_PROD=false`.
- **Required for security (Render):** `OTP_HMAC_SECRET`, `DELIVERY_PIN_ENCRYPTION_SECRET`, `IMEI_ENCRYPTION_SECRET`, `NIN_ENCRYPTION_SECRET` (32+ random bytes each).
- **Required for authentication (Render):** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`.
- **Required for payments (Render):** `BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET` (optional `BACHS_ACCOUNT_ID`).
- **Required for messaging (Render):** `RESEND_API_KEY`, `MAIL_FROM`, `TERMII_API_KEY`, `TERMII_SENDER_ID`.
- **Required for file storage & scanning (Render):** `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `OBJECT_STORAGE_SIGNED_URL_TTL_SECONDS`, `CLAMAV_HOST`, `CLAMAV_PORT`, `AV_SCAN_TIMEOUT_MS` (plus `URPLUG_UPLOADS_DIR=/var/data/urplug-uploads` transitionally until R2 is verified).
- **Required for frontend (Vercel):** `VITE_WS_URL` (`wss://api.urplug.app/ws` for prod; staging URL for staging).
- **Optional (Render):** `GEMINI_API_KEY`, `GEMINI_DESCRIPTION_MODEL`, `IDENTITY_*` adapters.
- **Development-only:** `DISABLE_HMR`, `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `ALLOW_DEMO_MODE=true`.

## 7. Known Commercial & Engineering Notes (No Silent Changes)
- **Pre-order fee discrepancy:** `src/utils/preorderEngine.ts` defines `APPROVED_PREORDER_FEE_CONFIG` (`preorder-2026.2`: customer `1.5%`, `₦800–₦2,000`; vendor `0.5%`, `₦1,500–₦3,000`) with `active: true`, while `PROPOSED_PREORDER_FEE_CONFIG` (`preorder-proposed-2026.1`) stays `active: false`. `src/utils/fulfilmentEngine.test.ts:227` expects `<= ₦1,200` (Ready-for-Delivery cap) on a mixed cart containing a preorder item and remains **blocked pending owner confirmation**. No commercial rates or tests were silently altered.
- **Background jobs:** `src/server/jobQueue.ts` uses PostgreSQL transactions + `FOR UPDATE SKIP LOCKED` + lease expiration (`lock_expires_at`) + `ON CONFLICT DO NOTHING` on `idempotency_key` + exponential backoff + `dead_letter`. Safe across concurrent Render instances; do NOT introduce Redis and do NOT retry/delete the 133 historical `dead_letter` rows without owner review.
- **Vercel Preview routing caveat:** If Vercel Previews are connected to a separate staging Render service, override `/api/*` rewrite destinations via a staging branch/build or environment-scoped routing so preview builds never proxy to `https://api.urplug.app`.
