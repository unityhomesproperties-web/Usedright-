# UrPlug Public Website Maintenance Mode

This document describes the reversible, dual-layer maintenance mode implemented for **UrPlug Tech Ltd.** so the public domain (`https://urplug.app`) presents an official Coming Soon page while the complete marketplace application remains intact for private development and staging.

## 1. Dual-Layer Architecture

Maintenance mode is intentionally enforced at **both** the edge/hosting layer and the Express backend layer (never React-only hiding):

1. **Vercel Hosting Layer (`vercel.json`)**
   - Redirects `https://www.urplug.app/*` → `https://urplug.app/*` (`308` permanent redirect).
   - Serves the standalone static page `/coming-soon.html` (zero JavaScript, zero backend dependency) for every non-asset, non-API route.
   - Allows only `/coming-soon.html`, `/robots.txt`, `/favicon.ico`, and official logo/icon PNGs under `/assets/`.
   - Proxies `/api/:path*` to `https://api.urplug.app/api/:path*` so health checks, webhooks, and authenticated private endpoints continue functioning.
   - Sets `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`, `Cache-Control: no-store, max-age=0`, `X-Frame-Options: DENY`, and a locked-down CSP (`script-src 'none'; connect-src 'none'`).
   - Preserves the full production Vercel configuration untouched in `vercel.launch.json` for single-step restoration.

2. **Render / Express Backend Layer (`src/server/maintenanceMode.ts`, `server.ts`)**
   - Activated strictly when `MAINTENANCE_MODE=true` (`1`, `yes`, `on` also accepted). Unset or `false` leaves local development and staging unaffected.
   - Returns HTTP `503` with `Retry-After: 86400`, `Cache-Control: no-store, max-age=0`, and `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` along with `/coming-soon.html` for any direct HTML route hit on Render.
   - Blocks unauthenticated public marketplace discovery APIs with `503 JSON` (`{ ok: false, maintenance: true, error: ... }`).
   - Suppresses `/robots.txt` (`Disallow: /`) and serves an empty `/sitemap.xml` (`<urlset>` with zero `<url>` entries).

## 2. Protected vs Always-Allowed Routes

### Protected Routes (Coming Soon / 503)
- **All customer-facing and staff HTML routes**, including:
  `/`, `/products`, `/product/:slug`, `/categories`, `/vendors`, `/vendor/:slug`, `/cart`, `/checkout`, `/login`, `/register`, `/account`, `/orders`, `/admin`, `/resources`, `/resources/:slug`, and query variants such as `/?admin=true`.
- **Unauthenticated public marketplace discovery APIs**:
  - `/api/state`
  - `/api/vendors/search`
  - `/api/catalogue/*`
  - `/api/resources*`
  - `/api/preorder/fee-policy`
  - `/api/payments/banks`
  - `/api/legal/documents*`
  - `/api/explainer-media/*`

### Always-Allowed Endpoints & Rationale
| Path | Rationale |
| --- | --- |
| `/api/health`, `/api/health/ready` | Render uptime/readiness probes and deployment health monitoring |
| `/api/payments/webhook` | Bachs payment settlement webhook (HMAC signature verified) |
| `/api/webhooks/identity` | Identity verification provider webhook (HMAC signature verified) |
| `/api/auth/*` | Allows authorized staff/developers to authenticate on private backends |
| `/api/maintenance/status` | Non-sensitive boolean maintenance status check (zero secrets exposed) |
| `/api/maintenance/bypass`, `/api/maintenance/logout` | Rate-limited signed bypass cookie issuance and revocation |
| `/coming-soon.html`, `/robots.txt`, `/favicon.ico`, `/assets/urplug-logo.png`, `/assets/urplug-icon.png`, `/assets/urplug-icon-192.png` | Official static assets required to render the Coming Soon page cleanly |

Protected authenticated endpoints (e.g., `/api/admin/*`, `/api/orders/*`, `/api/vendor/*`) remain guarded by their existing server-side authentication and RBAC middleware.

## 3. Private Access & Staging Environment

- **Staging (`https://staging.urplug.app`):** Set `MAINTENANCE_MODE=false` on the staging Render service and protect the staging frontend with **Vercel Deployment Protection** (or Cloudflare Access) so external visitors cannot access staging while authorised team members test the full marketplace.
- **Temporary Production Bypass (Optional):**
  - Configure `MAINTENANCE_BYPASS_SECRET` (minimum 24 random characters, e.g., `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) on Render.
  - Obtain a signed cookie via `POST /api/maintenance/bypass` with JSON body `{ "secret": "<secret>" }`.
  - The endpoint is rate-limited (`10` attempts / `15` minutes per IP), uses `crypto.timingSafeEqual`, and fails closed (`503`) if `MAINTENANCE_BYPASS_SECRET` is unset.
  - On success it sets the `urplug_maint_bypass` cookie with `HttpOnly`, `SameSite=Lax`, `Secure` (in production), and a `12-hour` expiration.
  - Revoke anytime via `POST /api/maintenance/logout`.
  - Spoofed `urplug_sid` cookies, fake `Authorization: Bearer ...` headers, and query parameters like `?admin=true` **cannot** bypass maintenance mode.

## 4. Environment Variables

| Variable | Location | Value During Maintenance | Value At Launch |
| --- | --- | --- | --- |
| `MAINTENANCE_MODE` | Render (prod) | `true` | `false` |
| `MAINTENANCE_MODE` | Render (staging) | `false` | `false` |
| `MAINTENANCE_BYPASS_SECRET` | Render (prod, secret) | 32+ byte random hex | Optional / rotate or remove |

Never store `MAINTENANCE_BYPASS_SECRET` in frontend `VITE_*` variables, HTML, or source control.

## 5. SEO Suppression During Maintenance

- `public/coming-soon.html`: `<meta name="robots" content="noindex, nofollow, noarchive, nosnippet" />` and matching `googlebot` tag.
- `vercel.json`: `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` on all responses.
- `public/robots.txt`: `User-agent: *` + `Disallow: /` with sitemap link removed.
- `server.ts`: Emits `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` on all responses, serves `Disallow: /` at `/robots.txt`, and serves an empty `<urlset>` at `/sitemap.xml` when `MAINTENANCE_MODE=true`.

## 6. How to Restore the Full Marketplace at Launch (1-Step Switch)

When ready for public launch (after owner approval):

1. Replace `vercel.json` with the preserved full-marketplace config:
   ```bash
   cp vercel.launch.json vercel.json
   ```
2. Restore `public/robots.txt` to permit crawling and reference your production sitemap:
   ```text
   User-agent: *
   Allow: /
   Sitemap: https://urplug.app/sitemap.xml
   ```
3. On Render (production service), set `MAINTENANCE_MODE=false` (and remove or rotate `MAINTENANCE_BYPASS_SECRET` if no longer needed).
4. Commit, deploy Vercel + Render, and verify `/`, `/products`, `/robots.txt`, `/sitemap.xml`, `/api/state`, and `/api/health/ready` return normal responses with no `X-Robots-Tag: noindex` header.

### Emergency Re-Activation (Rollback)

To return to Coming Soon mode immediately:
1. Revert `vercel.json` to the maintenance config and restore `public/robots.txt` to `Disallow: /`.
2. Set `MAINTENANCE_MODE=true` on Render production.
