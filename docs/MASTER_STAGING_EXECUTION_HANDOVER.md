# UrPlug Master Execution — Consolidated Staging Infrastructure, Deployment & Validation Handover

**Date:** 2027-01-01  
**Company / Product:** UrPlug Tech Ltd. — UrPlug  
**Domains:** `https://urplug.app` / `https://www.urplug.app` (Public Coming Soon — **untouched**), `https://staging.urplug.app` (Target Staging Frontend), `https://api-staging.urplug.app` (Target Staging API), `wss://api-staging.urplug.app/ws` (Target Staging WebSocket)  
**Architecture (Preserved):** React 19, Vite 8, TypeScript, Tailwind CSS v4, Express 4 modular monolith, Node.js 22+, PostgreSQL + Drizzle ORM, Firebase Auth, Neon PostgreSQL, Render, Vercel, Cloudflare R2, ClamAV, Bachs sandbox, Termii, Resend, PG-backed background jobs, optional Gemini API.

---

## 1. Verified Source-Control State

| Item | Status | Evidence |
|---|---|---|
| Local Git repository & branch | **COMPLETED LOCALLY** | Branch `main`, base commit `5fb82cad81c20fff6d83b7016bbdf6e547c02f8f` (`5fb82ca`). Old commit `d22f15eb6b27a08f5c2fc82267cc43348bdd9c33` and wiped proposal branch `proposal/mixed-cart-parent-cap-2026.1` are **not** present and were **not** fabricated. |
| Pending uncommitted local staging fixes | **COMPLETED LOCALLY** | Modified: `scripts/initStagingSchema.ts`, `render.staging.yaml`. Added: `drizzle/baseline/` (`0000_staging_baseline.sql`, `meta/_journal.json`, `meta/0000_snapshot.json`), `vercel.staging.json`, `docs/PHASE_5_1_NEON_STAGING_REPORT.md`, `docs/MASTER_STAGING_EXECUTION_HANDOVER.md`. **No external push performed.** |
| Private GitHub remote verification | **WAITING FOR MY ACTION** | Local `.git` has no `origin` remote and no `gh` CLI / GitHub credentials in sandbox. Owner stated source was pushed externally; review and commit/push the Phase 5.1 + `vercel.staging.json` + `render.staging.yaml` updates to your private repo (`main` + `staging` branch). |
| External ZIP backup | **WAITING FOR MY ACTION** | Owner reported ZIP downloaded outside sandbox; not independently inspectable from inside this container. |
| Secret hygiene (`dist/` & env) | **VERIFIED COMPLETE** | `dist/` secret scan: `CLEAN`. `.env.example` clean. Zero private keys/tokens committed. |

---

## 2. Infrastructure Inventory & Status

Status vocabulary: `VERIFIED COMPLETE` | `COMPLETED LOCALLY` | `WAITING FOR MY ACTION` | `BLOCKED` | `NOT STARTED`.

| Service / Layer | Status | Local Evidence | External Provisioning Evidence |
|---|---|---|---|
| Public Coming Soon (`urplug.app`, `www.urplug.app`) | **VERIFIED COMPLETE** (local config untouched) | `vercel.json`, `public/coming-soon.html`, `public/robots.txt`, `src/server/maintenanceMode.ts` | Untouched; owner must keep active on prod. |
| Source Baseline & Guardrails | **VERIFIED COMPLETE** | `npm run build` (`1.87s`), `npx tsc --noEmit` (`0`), `npm audit --omit=dev --audit-level=high` (`0`), 8/8 infra tests (`38/38`), prior Phase 4 baseline (`51/51` files, `350/350` tests) | Ready to deploy once providers exist. |
| Neon PostgreSQL (`urplug-staging`) | **WAITING FOR MY ACTION** / **BLOCKED** | `drizzle/baseline/` (`103` tables, `129` FKs, `33` uniques, `181` explicit indexes, `8` sequences, `nin_status`/`rep_nin_status` `'not_started'`), `scripts/initStagingSchema.ts` (5/5 guardrails pass) | `neonctl`/`psql`/`DATABASE_URL`/`NEON*` absent in sandbox. |
| Firebase Staging Project | **WAITING FOR MY ACTION** / **BLOCKED** | `src/lib/firebaseConfig.ts` (`VITE_FIREBASE_*` overrides, fails closed on partial config) | Only dev project `qualified-factor-4kpm1` exists locally; no staging service account keys. |
| Cloudflare R2 Staging Bucket | **WAITING FOR MY ACTION** / **BLOCKED** | `src/server/fileStorage.ts` + `render.staging.yaml` `R2_*` | `wrangler` & `R2_*` absent. |
| ClamAV Malware Scanner | **WAITING FOR MY ACTION** / **BLOCKED** | `src/server/antivirusScanner.ts` (fail-closed `unscanned` / `423` pending / `403` infected) | `clamd` & `CLAMAV_HOST` absent. |
| Bachs Payment Sandbox | **WAITING FOR MY ACTION** / **BLOCKED** | `src/server/bachsClient.ts` (`sk_sandbox_*` enforced; `sk_live_*` blocked) | `BACHS_*` absent. |
| Termii SMS / OTP | **WAITING FOR MY ACTION** / **BLOCKED** | `src/server/notifications/emailSmsProvider.ts` | `TERMII_*` absent. |
| Resend Transactional Email | **WAITING FOR MY ACTION** / **BLOCKED** | `src/server/notifications/emailSmsProvider.ts` | `RESEND_*` absent. |
| Render Staging Backend (`urplug-marketplace-staging`) | **WAITING FOR MY ACTION** / **BLOCKED** | `render.staging.yaml` (updated with `NIN_HMAC_SECRET` + `PROD_*` isolation markers; no Render DB) | `render` CLI & `RENDER*` absent. |
| Vercel Staging Frontend (`staging.urplug.app`) | **WAITING FOR MY ACTION** / **BLOCKED** | **NEW `vercel.staging.json`** (routes strictly to `api-staging.urplug.app` + `wss://api-staging.urplug.app` + `X-Robots-Tag: noindex`) | `vercel` CLI & `VERCEL*` absent. |
| Staging DNS (`staging.urplug.app`, `api-staging.urplug.app`) | **NOT STARTED** | Ready after Render + Vercel provisioning | Do not modify prod apex/`www` DNS. |
| Live 3-Session Staging Browser E2E | **BLOCKED** | Prior local API/HTTP suites passed (`51/51`, `350/350`) | Cannot run real browser tests on `staging.urplug.app` until deployed. |

**Available CLIs in sandbox:** `git`, `firebase`, `playwright-cli`.  
**Missing CLIs:** `gh`, `vercel`, `render`, `neonctl`, `wrangler`, `gcloud`, `psql`, `pg_dump`, `clamd`.  
**Live `evaluateStagingReadiness(process.env)` result in sandbox:** `readyForStaging: false`, **`blockerCount: 7`**, **`warningCount: 4`** (`app_env_staging`, `database_isolation`, `origin_isolation`, `bachs_sandbox_only`, `r2_storage_isolation`, `firebase_admin_service_account`, `crypto_secrets_strong` blockers; `allow_demo_mode_disabled`, `clamav_configured`, `resend_configured`, `termii_configured` warnings; `gemini_optional` info ok).

---

## 3. Defects Fixed During Master Execution

1. **Critical — `vercel.staging.json` created (prevented staging-to-production misrouting):**
   - Previously, docs instructed connecting Vercel staging using `vercel.launch.json`, which **hardcoded `https://api.urplug.app` and `wss://api.urplug.app`** (production!) and lacked `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`.
   - Fixed by creating **`vercel.staging.json`** targeting **`https://api-staging.urplug.app`** and **`wss://api-staging.urplug.app`** exclusively, with strict `noindex` headers. Production `vercel.json` (Coming Soon) and `vercel.launch.json` remain untouched.
2. **Critical — `drizzle/baseline/` + `scripts/initStagingSchema.ts` (Phase 5.1):**
   - Previously, `ensureAdminControlCentreSchema()` only created `51/103` tables and would crash on an empty Neon DB. Fixed with genuine `drizzle-kit v0.31.11` baseline (`103` tables, `129` FKs, `33` uniques, `181` explicit indexes, `8` `serial` sequences, `nin_status`/`rep_nin_status` `DEFAULT 'not_started'`, genuine v7 `_journal.json`). `scripts/initStagingSchema.ts` runs `migrate()` first and fails closed on non-empty unmanaged DBs or bad env configs (`5/5` guardrails pass).
3. **Security Hardening — `render.staging.yaml`:**
   - Added independent **`NIN_HMAC_SECRET`** (`generateValue: true`, preventing fallback reuse of `OTP_HMAC_SECRET`).
   - Added optional non-secret production-isolation markers (`PROD_DATABASE_HOST`, `PROD_FIREBASE_PROJECT_ID`, `PROD_R2_BUCKET`, `sync: false`) so `evaluateStagingReadiness()` can hard-block accidental prod reuse.
4. **Docs Bug Caught:**
   - Earlier Phase 4 snippet referenced nonexistent `runStagingPreflight`; the real exported function in `src/server/stagingPreflight.ts` is **`evaluateStagingReadiness`**.

---

## 4. Exact Staging URLs

- **Public production Coming Soon (keep active):** `https://urplug.app`, `https://www.urplug.app`
- **Target staging frontend (not yet deployed):** `https://staging.urplug.app`
- **Target staging API (not yet deployed):** `https://api-staging.urplug.app` (health check: `/api/health/ready`)
- **Target staging WebSocket (not yet deployed):** `wss://api-staging.urplug.app/ws`

---

## 5. Reports by Subsystem

### 5. Database Baseline & Migration Report — **COMPLETED LOCALLY** / Live DB **WAITING FOR MY ACTION**
- Baseline: `drizzle/baseline/0000_staging_baseline.sql` + `meta/_journal.json` + `meta/0000_snapshot.json` (`103` tables, `129` FKs, `33` uniques, `181` explicit indexes / `317` total with PK+unique, `8` sequences, `0` privileged DDL).
- Legacy conflict (`0002` `'unverified'` vs `0003`/`schema.ts` `'not_started'`) resolved cleanly to **`'not_started'`**. Legacy `drizzle/0001..0004` kept untouched for history.
- Recreating any fresh staging DB is repeatable via `scripts/initStagingSchema.ts` (Section 18).
- **Zero dev/demo rows migrated. Zero production DB migrations performed.**

### 6. Authentication Integration (Firebase Staging) — **WAITING FOR MY ACTION**
- Frontend override module (`src/lib/firebaseConfig.ts`) tested; fails closed on partial `VITE_FIREBASE_*` config.
- Backend Admin SDK requires separate `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (never dev `qualified-factor-4kpm1` or prod).

### 7. Payment Integration (Bachs Sandbox) — **WAITING FOR MY ACTION**
- Code enforces `sk_sandbox_*` (`sk_live_*` hard-blocked by `evaluateStagingReadiness`).
- Local HMAC signature, duplicate webhook, underpayment, and double-entry ledger reconciliation tests passed (`350/350` in Phase 4). Live Bachs sandbox webhook round-trip awaits sandbox keys.

### 8. SMS & Email Integrations (Termii & Resend) — **WAITING FOR MY ACTION**
- Local OTP 60s cooldown, 5-attempt atomic lock, and single-use consumption verified.
- Live SMS delivery and Resend domain verification (`staging@urplug.app` or verified staging domain) await external keys. Send **only** to controlled synthetic test accounts.

### 9. File Storage & Malware Scanning (Cloudflare R2 & ClamAV) — **WAITING FOR MY ACTION**
- Private R2 bucket credentials (`R2_*`) required. `render.staging.yaml` keeps a 2 GB isolated staging disk fallback only until R2 + ClamAV E2E pass.
- ClamAV fails closed (`pending` returns `423`, `infected` returns `403`, `unscanned` serves `x-urplug-scan-status: unscanned` + `Content-Disposition: attachment`). Live EICAR clean/infected/downtime test awaits deployed ClamAV TCP daemon (`CLAMAV_HOST:3310`).

### 10. Backend Deployment (Render) — **WAITING FOR MY ACTION**
- Use `render.staging.yaml` (`urplug-marketplace-staging`, Frankfurt, Starter persistent Docker service, `/api/health/ready`, `branch: staging-infrastructure`, `DB_PROVIDER=neon`, no Render Postgres, `MAINTENANCE_MODE=false`, `ALLOW_DEMO_MODE=false`, `BACHS_ENV=sandbox`).

### 11. Frontend Deployment (Vercel) — **WAITING FOR MY ACTION**
- Use **`vercel.staging.json`** for the separate staging Vercel project (`staging.urplug.app`) with **Vercel Deployment Protection** enabled and `VITE_WS_URL=wss://api-staging.urplug.app/ws` + staging `VITE_FIREBASE_*`.
- **Keep production Vercel project (`urplug.app`, `www.urplug.app`) on `vercel.json` (Coming Soon).**

### 12. Security Findings & Resolutions — **VERIFIED COMPLETE** (local) / Live checks **BLOCKED**
- `npm audit --omit=dev --audit-level=high`: `0` vulnerabilities.
- `dist/` secret scan: `CLEAN`.
- Infra/security test batch (`connectionConfig`, `firebaseConfig`, `maintenanceMode`, `stagingPreflight`, `phase22Infra`, `phase23Preflight`, `governance`, `realtimeUrl`): **`38/38` passed**.
- Commercial guardrails untouched: `2026.4` active, `preorder-2026.2` **`UNVERIFIED`**, mixed-cart `₦1,200` parent cap **INACTIVE**.
- Live IDOR, CORS, cookie `Secure`/`SameSite`, trusted-proxy, webhook replay, and ClamAV EICAR verification must run against deployed staging.

### 13–15. Three-Session End-to-End Test Results (Customer / Vendor / Admin) — **BLOCKED**
- **Customer session (live staging browser):** `BLOCKED` (staging not deployed yet).
- **Vendor session (live staging browser):** `BLOCKED` (staging not deployed yet).
- **Administrator session (live staging browser):** `BLOCKED` (staging not deployed yet).
- *(Prior local API/multi-instance automated baseline passed: `51/51` files, `350/350` tests — NOT a substitute for real 3-browser staging tests.)*

---

## 16. ONE Consolidated Owner Action Checklist (Batched — Complete In Order)

Never paste private keys, passwords, or connection strings into chat or commit them to Git.

1. **GitHub (Private Repo — `https://github.com/<ORG>/<PRIVATE_REPO>`):**
   - Review & push the local changes from this session (`drizzle/baseline/`, `scripts/initStagingSchema.ts`, `render.staging.yaml`, `vercel.staging.json`, docs) to `main`.
   - Create/push branch **`staging-infrastructure`** (required by `render.staging.yaml:17`), and protect `main` (require PR review + CI). Do **NOT** merge into `main`.
2. **Neon (`https://console.neon.tech` → New Project):**
   - Create **`urplug-staging`**, region **`eu-west-2`** (London) or **`eu-central-1`** (Frankfurt — matches Render Frankfurt!), **PostgreSQL 17**, free tier, empty `neondb`.
   - Copy **direct** URL (no `-pooler`, `?sslmode=require`) for init, and **pooled** URL (`-pooler`, `?sslmode=require`) for Render.
3. **Firebase (`https://console.firebase.google.com` → Add Project):**
   - Create separate project **`urplug-staging`** (do NOT reuse `qualified-factor-4kpm1` or prod).
   - Enable Email/Password (+ Google if used). Add `staging.urplug.app` to **Authentication → Settings → Authorized domains**.
   - Create **Web App** → copy `VITE_FIREBASE_*` values for **Vercel staging**.
   - Create **Service Account key** → store `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` in **Render staging**.
4. **Cloudflare R2 (`https://dash.cloudflare.com` → R2):**
   - Create bucket **`urplug-staging-uploads`** (private, no public dev URL).
   - Create scoped API token with **Object Read & Write** strictly on `urplug-staging-uploads` → save `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` in **Render staging**.
5. **ClamAV (Private TCP Daemon):**
   - Deploy isolated private `clamav/clamav` container on Render private network (or dedicated host) exposing port `3310` internally only → set `CLAMAV_HOST` and `CLAMAV_PORT=3310` in **Render staging**.
6. **Bachs Sandbox (`https://dashboard.bachs.io` / Sandbox mode):**
   - Copy **`sk_sandbox_*`** API key, webhook secret, and account ID. Configure sandbox webhook URL → `https://api-staging.urplug.app/api/payments/webhook` (verified route in `server.ts:138` & `src/server/routes/paymentsFinance.ts:1042`). **Never use `sk_live_*`.**
7. **Termii & Resend:**
   - **Termii:** Copy staging API key + sender ID (`UrPlug`) → **Render staging**.
   - **Resend:** Verify staging sender domain/address (`staging@urplug.app`), copy API key → **Render staging** (test recipients only).
8. **Render (`https://dashboard.render.com` → Blueprints):**
   - Connect private GitHub repo, deploy **`render.staging.yaml`** (`urplug-marketplace-staging`, branch `staging-infrastructure`).
   - Populate all `sync: false` secrets above (including optional `PROD_DATABASE_HOST`, `PROD_FIREBASE_PROJECT_ID`, `PROD_R2_BUCKET` non-secret guard markers). Ensure **`SQL_HOST` is NOT set**.
   - Attach custom domain **`api-staging.urplug.app`**.
9. **Vercel (`https://vercel.com` → Separate Staging Project):**
   - Create a **separate** Vercel project linked to branch `staging-infrastructure` using **`vercel.staging.json`** (do NOT overwrite prod `vercel.json`!).
   - Enable **Vercel Deployment Protection** (Vercel Authentication on Hobby or Pro; Password Protection is a paid Pro add-on).
   - Set env vars: `VITE_WS_URL=wss://api-staging.urplug.app/ws` and staging `VITE_FIREBASE_*` only (**zero** prod creds on previews! `VITE_API_BASE_URL` is not used in code; `/api/*` is rewritten by `vercel.staging.json`).
   - Attach custom domain **`staging.urplug.app`**.
10. **DNS (Your Registrar / Cloudflare DNS):**
    - Add **only** the CNAME/A records Vercel gives for `staging.urplug.app` and Render gives for `api-staging.urplug.app`. **Do NOT touch `urplug.app` or `www.urplug.app`.**

---

## 17. Outstanding Blockers

- **Critical:** All external staging accounts/credentials above are absent in this sandbox (Neon, Firebase staging, R2, ClamAV, Bachs sandbox, Termii, Resend, Render, Vercel, DNS).
- **High:** Live 3-session browser E2E testing on `staging.urplug.app` cannot execute until deployed.
- **High (Commercial Governance):** `preorder-2026.2` remains **`UNVERIFIED`** (no Maker-Checker approval record); `mixed-cart-parent-cap-2026.1` (`₦1,200`) remains **INACTIVE**.

---

## 18. Staging Deployment, Init & Recovery Runbook

```bash
# 1. Initialize EMPTY Neon staging database (direct unpooled URL; unsets SQL_HOST)
env -u SQL_HOST -u SQL_USER -u SQL_PASSWORD -u SQL_DB_NAME \
  APP_ENV=staging DB_PROVIDER=neon PGSSLMODE=require \
  DATABASE_URL="<DIRECT_NEON_STAGING_URL_WITH_sslmode=require>" \
  npx tsx scripts/initStagingSchema.ts

# 2. Verify zero-secret staging isolation preflight (run with your staging env loaded)
npx tsx -e "
  import { evaluateStagingReadiness } from './src/server/stagingPreflight.ts';
  const r = evaluateStagingReadiness(process.env);
  console.log(JSON.stringify(r, null, 2));
  if (!r.readyForStaging) process.exit(1);
"

# 3. Verify Render health endpoint after deploy
curl -fsS https://api-staging.urplug.app/api/health/ready

# 4. Verify production Coming Soon remains intact
curl -sI https://urplug.app | grep -iE 'HTTP/|x-robots-tag|content-security-policy'
```

*(To recreate a wiped staging DB cleanly: provision a fresh empty Neon branch, repeat step 1 — `drizzle/baseline/0000_staging_baseline.sql` creates all `103` tables identically with `0` demo rows.)*

---

## 19. Production Readiness Recommendation

**Recommendation: NO-GO for production launch — READY for owner-provisioned staging deployment.**

- **Codebase & local build readiness:** Solid (`npm run build`: `1.87s`, `tsc --noEmit`: `0` errors, `npm audit`: `0` high/critical, `dist/` clean, `38/38` infra tests pass, prior Phase 4 `51/51` files / `350/350` tests pass, clean `103`-table Drizzle baseline + safe initializer).
- **Keep `https://urplug.app` and `https://www.urplug.app` on Coming Soon** until all external staging services are live, 3-session browser E2E + EICAR/ClamAV + Bachs sandbox reconciliation pass on staging, and `preorder-2026.2` commercial approval is formally recorded via Maker-Checker.
