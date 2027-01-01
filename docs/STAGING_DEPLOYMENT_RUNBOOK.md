# UrPlug Staging Deployment Runbook

**Architecture:** React 19 / Vite 8 on **Vercel** (`https://staging.urplug.app`) → Express 4 modular monolith + `/ws` + 60s PG job worker on **Render** (`https://api-staging.urplug.app`) → **Neon PostgreSQL** (`urplug-staging`) + **Cloudflare R2** + **ClamAV** (private TCP) + **Firebase Auth** (staging) + **Bachs Sandbox** + **Resend** + **Termii**.  
**Branch:** `staging-infrastructure` (do **NOT** merge into `main`; do **NOT** touch `urplug.app` / `www.urplug.app` Coming Soon).

---

## Step 1 — Push Verified Phase 6 Changes to GitHub

1. Commit Phase 6 local fixes and docs on `staging-infrastructure` (never commit directly to `main`).
2. Push `staging-infrastructure` to the private GitHub repository via your approved GitHub sync / `git push origin staging-infrastructure`.
3. Confirm GitHub Actions workflow **UrPlug CI** (`.github/workflows/ci.yml`) now triggers automatically on `staging-infrastructure` and passes all steps (`tsc`, `vite build`, `dist/` secret scan, unit tests, `npm audit`).

---

## Step 2 — Provision Neon PostgreSQL Staging (`urplug-staging`)

1. In Neon Console, create a **dedicated free-tier project** named `urplug-staging` in **EU Central (Frankfurt, `aws-eu-central-1`)**, **PostgreSQL 17**, to match Render Frankfurt (`region: frankfurt`).
2. Use a brand-new **empty** database (`urplug_staging` or `neondb`). Do **NOT** copy any production or Cloud SQL dev data.
3. Save **both** connection strings ending in `?sslmode=require` into your password manager (never commit or paste in chat):
   - **Direct (unpooled)** URL → for `npx tsx scripts/initStagingSchema.ts` (Step 8).
   - **Pooled (`-pooler`)** URL → for Render runtime `DATABASE_URL` (Step 7).
4. Record the hostname only (e.g. `ep-xxxx.eu-central-1.aws.neon.tech`) so you can verify it differs from any future production host.

---

## Step 3 — Provision Dedicated Staging Firebase Project

1. In Firebase Console, create a **separate** project (e.g., `urplug-staging` — do NOT reuse dev `qualified-factor-4kpm1` or any future prod project).
2. Enable **Authentication** providers: **Email/Password** and **Google**.
3. Under **Authentication → Settings → Authorized domains**, add `staging.urplug.app` (keep `localhost` only if needed for local testing).
4. Register a **Web App** and save the public config for **Vercel staging** (`VITE_FIREBASE_*`).
5. Under **Project settings → Service accounts**, generate one private key for **Render staging** (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` with `\n` line breaks). Delete the downloaded JSON file from your device after pasting into Render.

---

## Step 4 — Provision Cloudflare R2 Staging Bucket

1. In Cloudflare Dashboard → **R2**, create a private bucket named `urplug-staging-uploads` (zero public access, no `r2.dev` public URL).
2. Create an **R2 API Token** scoped **strictly** to `urplug-staging-uploads` with **Object Read & Write** permissions only.
3. Save `R2_BUCKET`, `R2_ENDPOINT` (`https://<account-id>.r2.cloudflarestorage.com`), `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` for Render staging.
4. *(Optional CORS)* Because downloads use server-proxied `/api/files/:id` or short-lived signed GET URLs, wide browser CORS is not required. If direct browser media reads from signed URLs are tested, allow only `GET`/`HEAD` from origin `https://staging.urplug.app`.

---

## Step 5 — Provision Private ClamAV Service (Render Private Network)

1. In the **same Render project/region (`frankfurt`)**, create a **Private Service** (Docker image `clamav/clamav:stable` or pinned digest) named `urplug-clamav-staging` (**NO public URL**).
2. Ensure memory ≥ 2 GB (ClamAV signature DB requires ~1.2–1.5 GB RAM; note this may require a paid Render Starter/Standard tier — verify cost before creating).
3. Wait for `clamd` health on TCP port `3310`.
4. Copy the Render **internal hostname** (e.g., `urplug-clamav-staging`) into `CLAMAV_HOST` and `3310` into `CLAMAV_PORT` on the backend service.
5. **Security note:** Until `CLAMAV_HOST` is live and reachable, UrPlug remains fail-closed (`unscanned` — files are never falsely marked `clean`).

---

## Step 6 — Configure Bachs Sandbox, Resend & Termii

1. **Bachs Sandbox:**
   - Copy **sandbox** secret key (`sk_sandbox_...` — NEVER `sk_live_...`) → `BACHS_API_KEY`.
   - Create a **sandbox webhook** pointing to `https://api-staging.urplug.app/api/payments/webhook`.
   - Copy the webhook signing secret → `BACHS_WEBHOOK_SECRET`.
   - Optionally copy sandbox account ID → `BACHS_ACCOUNT_ID`.
2. **Resend:**
   - Verify sending domain `urplug.app` (SPF/DKIM DNS records only — do NOT change apex/www website records).
   - Create a scoped API key → `RESEND_API_KEY`; set `MAIL_FROM=staging@urplug.app`.
3. **Termii:**
   - Copy API key → `TERMII_API_KEY`; set `TERMII_SENDER_ID=UrPlug` (confirm sender ID approval in Termii dashboard).

---

## Step 7 — Deploy Render Staging Backend (`api-staging.urplug.app`)

1. In Render Dashboard → **New → Blueprint**, connect the private repo and select branch **`staging-infrastructure`** and file **`render.staging.yaml`**.
   *(Verify cost before confirming: `urplug-marketplace-staging` uses `plan: starter` + 2 GB disk.)*
2. Populate all `sync: false` secrets from Steps 2–6 (see `docs/STAGING_ENVIRONMENT_VARIABLES_REFERENCE.md`). Render auto-generates `OTP_HMAC_SECRET`, `DELIVERY_PIN_ENCRYPTION_SECRET`, `IMEI_ENCRYPTION_SECRET`, `NIN_ENCRYPTION_SECRET`, and `NIN_HMAC_SECRET`.
3. Double-check `SQL_HOST` is **NOT set**, `APP_ENV=staging`, `NODE_ENV=production`, `ALLOW_DEMO_MODE=false`, `MAINTENANCE_MODE=false`, `DB_PROVIDER=neon`, `PGSSLMODE=require`.
4. Deploy and wait for Docker build to finish. *(First deployment `/api/health/ready` may wait until schema is initialized in Step 8.)*

---

## Step 8 — Bootstrap Empty Neon Staging Database & Run Preflights

Open **Render Dashboard → `urplug-marketplace-staging` → Shell** (now includes `drizzle/` and `scripts/` thanks to Phase 6 `Dockerfile` fix) and run:

```bash
# 1. Initialize 103-table baseline schema (TLS enforced, refuses non-empty unmanaged DBs)
npx tsx scripts/initStagingSchema.ts

# Expected output:
# "ok": true, "tables": 103, "primaryKeys": ..., "foreignKeys": 129,
# "unvalidatedConstraints": 0, "drizzleMigrationsTablePresent": true,
# "rowCounts": { "users": 0, "orders": 0, "ledgerEntries": 0 }

# 2. Run CLI preflight (expects blockerCount: 0, passed: true)
npx tsx scripts/stagingPreflight.ts --mode=staging

# 3. Run staging isolation preflight (expects readyForStaging: true, blockerCount: 0)
npx tsx -e "import { evaluateStagingReadiness } from './src/server/stagingPreflight.ts'; const r = evaluateStagingReadiness(process.env); console.log(JSON.stringify(r, null, 2)); if (!r.readyForStaging) process.exit(1);"
```

4. Restart or let Render complete health check on `/api/health/ready`, then verify:
   - `curl -sS https://api-staging.urplug.app/api/health/ready` → `{"ready":true,"database":"connected","environment":"staging",...}`
   - `curl -sS https://api-staging.urplug.app/api/health` → confirms `demoModeAllowed: false`, `bachsKeyMode: "sandbox"`, `objectStorageActive: true`, `antivirusConfigured: true`, `firebaseAdmin.serviceAccountConfigured: true`, `email.configured: true`, `sms.configured: true`.
   - Confirm zero demo users/orders/listings exist in Neon staging (only categories + 2 platform ledger accounts from `seedProductionBaselineOnly()`).

---

## Step 9 — Deploy Vercel Staging Frontend (`staging.urplug.app`)

1. In Vercel Dashboard → **Add New Project**, import the same private repo as a **NEW project** (separate from production `urplug.app`).
2. Set **Production Branch** to `staging-infrastructure`.
3. Confirm Vercel reads **`vercel.staging.json`** (or copy its contents into Vercel project config override — **DO NOT** use `vercel.json` or `vercel.launch.json`, because `vercel.json` serves Coming Soon and `vercel.launch.json` targets production `api.urplug.app`).
4. Set environment variables (`VITE_WS_URL` + staging `VITE_FIREBASE_*` only; zero backend secrets).
5. Enable **Vercel Deployment Protection** (Standard / Password / Trusted Team Members) so staging is never publicly accessible or indexed (`X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` is already in `vercel.staging.json`).
6. Deploy and confirm build succeeds.

---

## Step 10 — Proposed Staging DNS Records (WAIT for Owner Approval)

Do **NOT** alter `@` (`urplug.app`) or `www` (`www.urplug.app`). Add only these two **staging** subdomains at your DNS provider after reviewing values shown by Vercel and Render:

| Type | Host / Name | Value / Target | Proxy / TTL | Purpose |
|---|---|---|---|---|
| `CNAME` | `staging` | *(Exact target shown in Vercel Domains for `staging.urplug.app`)* | DNS Only (Auto) | Staging frontend |
| `CNAME` | `api-staging` | `urplug-marketplace-staging.onrender.com` *(confirm exact target in Render Domains)* | DNS Only (Auto) | Staging API + `/ws` |

After TLS certificates issue (both Vercel & Render), confirm:
- `https://urplug.app` and `https://www.urplug.app` **still display Coming Soon**.
- `https://staging.urplug.app` prompts for Vercel Deployment Protection when signed out.
- `https://api-staging.urplug.app/api/health/ready` returns `HTTP 200` with `ready: true`.

---

## Step 11 — Execute Live E2E & Restart Persistence Tests

Follow **`docs/STAGING_E2E_TEST_REPORT.md`** to execute Customer, Vendor, Admin, Security, EICAR, Bachs Sandbox, notification, and **Render restart persistence** tests.

---

## Rollback & Clean Recreate Procedure

- **Disable Staging Publicly Immediately:** Pause Vercel Deployment / enable Vercel Deployment Protection Password, or suspend `urplug-marketplace-staging` in Render.
- **Rollback Backend Code:** In Render → Deploys, redeploy the previous known-good deploy from `staging-infrastructure` (do not touch `main`).
- **Rollback Frontend Code:** In Vercel → Deployments, promote the previous deployment.
- **Clean Database Recreate (Staging Only):** Because staging contains zero real customer data, create a fresh Neon branch from an empty state (or reset the staging branch), re-run `npx tsx scripts/initStagingSchema.ts`, and restart Render. **Never** run destructive SQL against production.
- **Secret Rotation:** Rotate compromised staging key in the provider dashboard + Render/Vercel, then redeploy. Never rotate encryption keys in place once real data exists without a migration plan.
