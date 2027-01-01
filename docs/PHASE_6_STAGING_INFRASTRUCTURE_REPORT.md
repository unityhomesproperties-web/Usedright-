# UrPlug Phase 6 — Staging Infrastructure Execution Report

**Company:** UrPlug Tech Ltd.  
**Product:** UrPlug  
**Production Domain (Coming Soon — Untouched):** `https://urplug.app` / `https://www.urplug.app`  
**Target Staging Frontend:** `https://staging.urplug.app` (Vercel, Deployment Protection ON, `noindex`)  
**Target Staging API:** `https://api-staging.urplug.app` (Render Docker web service, `/api/health/ready`)  
**Target Staging WebSocket:** `wss://api-staging.urplug.app/ws` (authenticated single-use `wst_*` tickets)  
**Support Contact:** `Support@urplug.app`  
**Report Date:** 2027-01-01  

---

## Overall Phase 6 Status

# **`PARTIALLY READY: OWNER ACTION REQUIRED`**

All safely executable local engineering audits, defect fixes, container/blueprint alignments, security scans, builds, and automated tests are **complete and passing** on branch `staging-infrastructure`. External cloud provisioning, dashboard credentials, DNS publication, live deployment, and live 3-session browser E2E testing on `https://staging.urplug.app` cannot run inside this sandbox because no external provider CLIs/credentials (`gh`, `vercel`, `render`, `neonctl`, `wrangler`, `gcloud`, `psql`, `docker`, `clamd`) or staging secrets are available here.

No production asset, Coming Soon protection, database, DNS record, `main` branch commit, or commercial fee configuration was modified.

---

## 1. Git & Branch Verification

| Item | Verified Value |
|---|---|
| Active branch | `staging-infrastructure` |
| Starting commit (pre-Phase 6 fixes) | `a14ef6e95f116d7f1f4c2106870b5ceb592216c5` (`a14ef6e`) |
| `main` branch baseline (untouched, unmerged) | `5fb82cad81c20fff6d83b7016bbdf6e547c02f8f` (`5fb82ca`) |
| Local `origin` remote in sandbox | Not configured (`git ls-remote origin` fails; `gh` CLI absent). Owner confirmed external push of `a14ef6e` via GitHub UI. |
| Production files modified | **None** (`vercel.json`, `vercel.launch.json`, `render.yaml`, `public/coming-soon.html` untouched) |
| Commercial rules modified | **None** (Ready-to-Dispatch `2026.4` active; Preorder `preorder-2026.2` = `UNVERIFIED`; mixed-cart `₦1,200` cap = `INACTIVE`) |

---

## 2. Phase 6 Defects Found & Fixed Locally

Inspecting the actual staging configs, Dockerfile, CI workflow, and server adapters uncovered **6 genuine local defects/gaps**, all fixed cleanly on `staging-infrastructure`:

| # | File | Defect Found | Fix Applied | Verification |
|---|---|---|---|---|
| 1 | `render.staging.yaml:17` | Specified `branch: staging`, which does not exist; the pushed staging branch is `staging-infrastructure`. Blueprint deploy would fail to find the branch. | Updated to `branch: staging-infrastructure`. | Inspected file; `has_staging_infra=True`. |
| 2 | `.github/workflows/ci.yml:5,7` | Triggered only on `[main, staging]`; pushes/PRs to `staging-infrastructure` skipped CI. | Updated to `[main, staging, staging-infrastructure]`. | Inspected file; `has_staging_infra=True`. |
| 3 | `Dockerfile:23-29` | `runner` stage omitted `drizzle/` and `scripts/`, so running `npx tsx scripts/initStagingSchema.ts` or `npx tsx scripts/stagingPreflight.ts --mode=staging` inside the Render container shell would fail with missing files. Also only created `/var/data/urplug-uploads`, while `render.staging.yaml` mounts `/var/data/urplug-uploads-staging`. | Copied `drizzle/` and `scripts/` into `runner` and created `/var/data/urplug-uploads-staging` owned by non-root `node` user. | Inspected `Dockerfile` diff. |
| 4 | `vercel.staging.json:50` | CSP `connect-src` listed only production `https://api.bachs.io`, omitting Bachs sandbox `https://sandbox-api.bachs.io` used by `src/server/bachsClient.ts:430`. | Added `https://sandbox-api.bachs.io` to `connect-src` in `vercel.staging.json` only. | `JSON_OK: vercel.staging.json`. |
| 5 | `src/server/identityVerification.ts:84` | `getNinAesKey()` read `process.env.NIN_ENCRYPTION_KEY` only, silently ignoring `NIN_ENCRYPTION_SECRET` (which is what `render.staging.yaml`, `render.yaml`, and both preflight checks configure) and falling back to `NIN_HMAC_SECRET` / `OTP_HMAC_SECRET`. | Updated to check `NIN_ENCRYPTION_KEY \|\| NIN_ENCRYPTION_SECRET` before falling back to `getNinSecretKey()`. | Direct round-trip proof passed (`NIN_ENCRYPTION_SECRET_ROUNDTRIP=PASS`; rotating `NIN_ENCRYPTION_SECRET` invalidates decryption). |
| 6 | `.env.example` | Comment on line 12 incorrectly told operators to set `ALLOW_DEMO_MODE="true"` in staging (conflicts with `render.staging.yaml` `"false"`), and omitted `DB_PROVIDER`, `NIN_HMAC_SECRET`, `PROD_DATABASE_HOST`, `PROD_FIREBASE_PROJECT_ID`, and `PROD_R2_BUCKET`. | Updated comment and added missing staging isolation variable names (empty placeholders only). | Inspected diff; zero secret values. |

### Non-Blocking Findings Documented (No Speculative Refactor Made)

- **`server.ts:106` & `server.ts:207`:** Uses `isProductionEnvironment()` (returns `false` when `APP_ENV=staging`, `NODE_ENV=production`). As a result, direct `api-staging.urplug.app` responses omit `X-Frame-Options: DENY` and `frame-ancestors 'none'` (both **are** emitted on `staging.urplug.app` by `vercel.staging.json`), and the maintenance bypass cookie uses `secure: false` (unused on staging because `MAINTENANCE_MODE=false`). Safe to leave for now; consider tightening to `isProductionEnvironment() || resolveAppEnvironment() === 'staging'` post-staging validation.
- **`src/lib/firebase-admin.ts:59`:** Falls back to dev `firebase-applet-config.json` (`qualified-factor-4kpm1`) if `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` are unset. Prevented by `render.staging.yaml` and `evaluateStagingReadiness` blocker check — owner MUST populate all three staging service account vars on Render.
- **Two preflight tools exist:** `scripts/stagingPreflight.ts` (`runStagingPreflight`, 18 checks including `dist/` secret scan; treats `NIN_ENCRYPTION_SECRET` as `requiredFor: 'production'` and does not check `NIN_HMAC_SECRET` or `PROD_*` markers) and `src/server/stagingPreflight.ts` (`evaluateStagingReadiness`, pure isolation validator covering `PROD_*` markers, `SQL_HOST` conflict, `sk_live_`, and `https://urplug.app` mixing). Run **both** before signing off staging.
- **`ensureDatabaseSeeded()` on `/api/health` (`src/db/seed.ts:96-99`):** Verified safe for staging — when `ALLOW_DEMO_MODE=false`, it calls `seedProductionBaselineOnly()` (categories + 2 platform ledger accounts with `.onConflictDoNothing()` only; **zero** demo users, listings, or orders seeded).
- **Local Docker image build:** `docker` CLI is absent in this sandbox, so the edited `Dockerfile` could not be container-built locally; Render's Docker build on `staging-infrastructure` will be the first real container build verification.

---

## 3. Component Readiness Matrix (Strict Evidence Separation)

| Component | Implemented locally | Configured in provider dashboard | Deployed | Connected successfully | End-to-end tested | Current Blocker |
|---|:---:|:---:|:---:|:---:|:---:|---|
| React 19 / Vite 8 frontend (`staging.urplug.app`) | Yes | No | No | No | No | Vercel staging project + env vars + DNS |
| Express 4 modular monolith + `/ws` + 60s PG worker | Yes | No | No | No | No | Render staging Blueprint deploy + env vars |
| Neon PostgreSQL staging (`drizzle/baseline/` 103 tables) | Yes | No | No | No | No | Neon `urplug-staging` project + `initStagingSchema.ts` |
| Firebase Auth (isolated staging project) | Yes | Dev only (`qualified-factor-4kpm1`) | No | No | No | New staging Firebase project + Web & Admin creds |
| Bachs Sandbox (`sk_sandbox_*` + webhook) | Yes | No | No | No | No | Sandbox API key, webhook secret, callback URL |
| Cloudflare R2 staging bucket | Yes | No | No | No | No | Dedicated staging bucket + S3 API token |
| ClamAV private TCP daemon (`clamd:3310`) | Yes | No | No | No | No | Private Render service / daemon host + EICAR test |
| Resend transactional email (`staging@urplug.app`) | Yes | No | No | No | No | Resend API key + verified sender domain |
| Termii SMS / OTP (`UrPlug`) | Yes | No | No | No | No | Termii API key + approved sender ID |
| Gemini optional description helper | Yes | Dev key present locally | No | No | No | Optional on staging |
| Production Coming Soon (`urplug.app` / `www`) | Yes (untouched) | N/A | N/A | N/A | N/A | Must stay untouched |

---

## 4. Verification Results (Executed Live in Phase 6)

| Check | Result | Exact Evidence |
|---|---|---|
| TypeScript check (`npx tsc --noEmit`) | **PASS** | `TSC_EXIT=0` |
| Production frontend build (`npm run build`) | **PASS** | `vite v8.3.8`, 1,783 modules, built in `1.97s` |
| `dist/` secret scan | **PASS** | `DIST_SECRET_SCAN=CLEAN` |
| JSON syntax validation (`vercel*.json`, `package.json`) | **PASS** | All 4 files `JSON_OK` |
| Production dependency audit (`npm audit --omit=dev --audit-level=high`) | **PASS** | `found 0 vulnerabilities` (`AUDIT_EXIT=0`) |
| `NIN_ENCRYPTION_SECRET` runtime crypto test | **PASS** | `NIN_ENCRYPTION_SECRET_ROUNDTRIP=PASS` |
| Targeted unit & integration tests (9 files) | **PASS** | `connectionConfig`, `firebaseConfig`, `realtimeUrl`, `stagingPreflight`, `phase22Infra`, `phase23Preflight`, `maintenanceMode`, `governance`: **38/38 passed, 0 failed, 0 skipped** |
| Full audit regression suite (`fullAuditRegression.test.ts`, sequential) | **PASS** | **9/9 passed, 0 failed** |
| CLI preflight (`scripts/stagingPreflight.ts --mode=staging`) | **FAIL-CLOSED (Expected)** | `CLI_PREFLIGHT_EXIT=1`, `blockerCount: 13`, `passed: false` (absent external staging credentials) |
| Isolation preflight (`evaluateStagingReadiness(process.env)`) | **FAIL-CLOSED (Expected)** | `readyForStaging: false`, `blockerCount: 7`, `warningCount: 4` (absent external staging credentials & sandbox `SQL_HOST`) |
| Live 3-session staging browser E2E (`staging.urplug.app`) | **NOT EXECUTED** | Blocked pending external provisioning & deployment |

*(Historical local baseline from Phase 4 remains recorded in `docs/PHASE_4_FINAL_COMPLETION_REPORT.md`: 51/51 test files, 350/350 tests passed, balanced ledger. Phase 6 did not re-run the entire 51-file DB suite because only staging configs, docs, and the 1-line `NIN_ENCRYPTION_SECRET` fallback changed.)*

---

## 5. Exact Sandbox Environment Limitations

- **Available CLIs:** `git`, `firebase`, `playwright-cli`, `node` (v22.24.0), `python3`.
- **Missing CLIs:** `gh`, `vercel`, `render`, `neonctl`, `wrangler`, `gcloud`, `psql`, `pg_dump`, `clamd`, `docker`.
- **Present sandbox env var names (values never printed):** `APP_DIR`, `APP_URL`, `GEMINI_API_KEY`, `SQL_DB_NAME`, `SQL_HOST`, `SQL_PASSWORD`, `SQL_USER`.
- **Absent staging credentials:** `DATABASE_URL`, `BACHS_*`, `R2_*`, `CLAMAV_HOST`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `VITE_FIREBASE_*`, `VITE_WS_URL`, `RESEND_API_KEY`, `TERMII_API_KEY`, `OTP_HMAC_SECRET`, `DELIVERY_PIN_ENCRYPTION_SECRET`, `IMEI_ENCRYPTION_SECRET`, `NIN_ENCRYPTION_SECRET`, `NIN_HMAC_SECRET`.

---

## 6. Deliverables Index

1. `docs/PHASE_6_STAGING_INFRASTRUCTURE_REPORT.md` — This report.
2. `docs/STAGING_ENVIRONMENT_VARIABLES_REFERENCE.md` — Complete verified variable reference (zero secrets).
3. `docs/STAGING_DEPLOYMENT_RUNBOOK.md` — Dependency-ordered provisioning, bootstrap, DNS proposal, verification, and rollback runbook.
4. `docs/STAGING_E2E_TEST_REPORT.md` — Honest live-test status + complete ready-to-run 3-session Customer/Vendor/Admin/Security/Restart test script.
5. `docs/STAGING_OWNER_ACTION_CHECKLIST.md` — Single consolidated checklist of every action requiring the owner.
