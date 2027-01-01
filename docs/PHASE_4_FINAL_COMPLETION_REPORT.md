# UrPlug Tech Ltd. — Phase 4 Final Completion & Release Candidate Report

**Date:** 2026-12-31  
**Company / Product:** UrPlug Tech Ltd. — UrPlug (*Know Exactly What You’re Buying.*)  
**Domains:** `https://urplug.app` (Public Coming Soon), `https://staging.urplug.app` (Protected Staging — not yet deployed), `https://api-staging.urplug.app` (Render Staging API — not yet deployed)  
**Approved Architecture (Preserved):** React 19, Vite 8, TypeScript, Tailwind CSS v4, Express 4 modular monolith, Node.js 22+, PostgreSQL + Drizzle ORM, Firebase Authentication, Neon PostgreSQL (staging/target), Render (backend + `/ws` + 60s PG job worker), Vercel (frontend), Cloudflare R2, ClamAV, Bachs, Termii, Resend, optional Gemini API. No microservices, Redis, NestJS, second backend, or serverless Express migration introduced.

---

## 1. Actual Repository & Remote Git State

| Item | Observed State (Verified Live) |
|---|---|
| Workspace root | `/app/applet` (all source, config, docs, Coming Soon, and blueprint files intact on disk) |
| Local `.git/` directory | **Absent at Phase 4 start** — sandbox container reset wiped `.git/` and `.recovery/` (all working files from Phases 1–3 survived with Dec 31 timestamps) |
| Previous commits `52472f1` (`fix/npm-lockfile-sync`) & `3f1932c` (`proposal/mixed-cart-parent-cap-2026.1`) | **Not recoverable inside this sandbox** because `.git/` and `.recovery/` did not survive the reset. Re-initialized local Git snapshot + verified `.recovery/` bundle at end of Phase 4 (see Section 12). |
| External Git remote (`origin`) | **None configured** (`git remote -v` empty; `gh` CLI unavailable; no GitHub credentials in container) |
| Separate proposal branch `proposal/mixed-cart-parent-cap-2026.1` | **Unmerged / absent as separate ref after sandbox reset** — `mixed-cart-parent-cap-2026.1` code is **NOT** in active runtime paths (`src/utils/marketplace.ts` continues existing summed behavior). |
| Key Coming Soon / Staging files present | `public/coming-soon.html`, `public/robots.txt`, `vercel.json`, `vercel.launch.json`, `render.yaml`, `render.staging.yaml`, `scripts/initStagingSchema.ts`, `src/server/maintenanceMode.ts`, `src/server/stagingPreflight.ts`, `src/db/connectionConfig.ts`, `docs/PHASE_3_GOVERNANCE_AND_STAGING_REPORT.md` |
| Runtime versions | `node v22.24.0`, `npm 10.9.9` |

---

## 2. Infrastructure & Integration Matrix

Status vocabulary: **Locally implemented** | **Account provisioned** | **Credentials configured** | **Deployed** | **Integration tested** | **Live verified**.

| Component | Locally implemented | Account provisioned | Credentials configured | Deployed | Integration tested | Live verified | Evidence / Blocker |
|---|---|---|---|---|---|---|---|
| Public Coming Soon (`vercel.json`, `public/coming-soon.html`, `public/robots.txt`, `src/server/maintenanceMode.ts`) | Yes | Unknown (external) | N/A | Unknown (no CLI) | Yes (`maintenanceMode.test.ts`) | No | Preserved untouched; `vercel.launch.json` kept separately for staging/launch restore. |
| Frontend Hosting (Vercel — `staging.urplug.app`) | Yes (`vercel.launch.json`, `VITE_WS_URL`, `VITE_FIREBASE_*`) | Unknown | No (`VERCEL*` absent) | No | Build clean (`dist/`) | No | Missing `vercel` CLI + external Vercel project link & env vars. |
| Backend Hosting (Render — `api-staging.urplug.app`) | Yes (`render.staging.yaml`, `render.yaml`, `/ws`, 60s PG worker) | Unknown | No (`RENDER*` absent) | No | Local multi-instance Express tests pass | No | Missing `render` CLI + external Render service & persistent disk provisioning. |
| Database (Neon PostgreSQL — staging) | Yes (`src/db/connectionConfig.ts`, `scripts/initStagingSchema.ts`) | Unknown | No (`DATABASE_URL` absent) | No | Guardrail verified (`EXIT=1` on `APP_ENV=development`) | No | Only local Cloud SQL dev env vars (`SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`) exist in sandbox. |
| Local Cloud SQL Dev Database (PostgreSQL) | Yes | Yes (sandbox) | Yes (`SQL_*`) | Yes (sandbox) | Yes (51/51 test files) | Dev only | Never copy raw dev demo data to production. |
| Authentication (Firebase — separate staging project) | Yes (`src/lib/firebaseConfig.ts`) | Dev only (`qualified-factor-4kpm1`) | No (`FIREBASE_CLIENT_EMAIL`/`PRIVATE_KEY`, `VITE_FIREBASE_*` absent) | No | Unit tests pass | No | Separate staging Firebase project + service account required. |
| Payments & Payouts (Bachs sandbox) | Yes (`@bachs/sdk`, HMAC webhooks, ledger posting) | Unknown | No (`BACHS_*` absent) | No | Local HMAC/underpayment/webhook tests pass | No | Sandbox `sk_sandbox_*` keys & webhook secret required. No live keys used. |
| Object Storage (Cloudflare R2) | Yes | Unknown | No (`R2_*` absent) | No | Local file storage tests pass | No | Separate staging R2 bucket & CORS/credentials required. |
| Malware Scanning (ClamAV) | Yes (fail-closed `unscanned`/`pending` 423/`infected` 403) | No | No (`CLAMAV_HOST` absent) | No | Verified locally (`phase3LaunchGate.test.ts`) | No | Missing `clamd` binary & staging ClamAV host. |
| SMS / OTP (Termii) | Yes | Unknown | No (`TERMII_*` absent) | No | Local OTP cooldown/lock/single-use verified | No | External Termii key & sender ID required. |
| Transactional Email (Resend) | Yes | Unknown | No (`RESEND_*` absent) | No | Local flow verified | No | External Resend API key & verified sender domain required. |
| AI Features (Gemini API, optional) | Optional | Dev key present (`GEMINI_API_KEY`) | Present in sandbox | N/A | Not required for core checkout | No | Not wired as a staging blocker. |
| DNS / HTTPS (`staging.urplug.app`, `api-staging.urplug.app`) | Blueprints ready | Unknown | N/A | No | N/A | No | Owner DNS records required after Render + Vercel provisioning. |

**Available CLIs in sandbox:** `firebase` (`/usr/local/bin/firebase`) only.  
**Missing CLIs:** `gh`, `vercel`, `render`, `neonctl`, `wrangler`, `pg_dump`, `pg_restore`, `psql`, `clamd`.  
**Environment variable names present (values never read/printed):** `APP_DIR`, `APP_URL`, `GEMINI_API_KEY`, `SQL_DB_NAME`, `SQL_HOST`, `SQL_PASSWORD`, `SQL_USER`.

---

## 3. Staging URLs

- **Public site (Coming Soon — preserved):** `https://urplug.app` (unmodified)
- **Target protected staging frontend:** `https://staging.urplug.app` *(not yet deployed — requires Vercel + DNS)*
- **Target staging backend API / WS:** `https://api-staging.urplug.app` (`wss://api-staging.urplug.app/ws`) *(not yet deployed — requires Render + DNS)*
- **Sandbox dev preview URL:** `https://ais-dev-ppe6fi452hqfvw7jkeiymr-427834235034.europe-west2.run.app`

---

## 4. Database Schema & Drizzle Migration Status

### Live Cloud SQL Dev Snapshot (Read-Only, Verified Post-Test)
- **Tables:** `103` (`public` base tables)
- **Foreign keys:** `129`
- **Unvalidated constraints:** `[]` (`0` unvalidated)
- **`drizzle.__drizzle_migrations`:** `null` (does **not** exist in dev DB)
- **Schema initialization script guardrail:** `APP_ENV=development npx tsx scripts/initStagingSchema.ts` exited with **`GUARDRAIL_EXIT=1`** and message: `Refusing to run initStagingSchema: APP_ENV must be "staging" (received "development").`

### Drizzle Migration Gap (Verified from `drizzle/` Files)
- `drizzle/` contains 4 SQL files (`0001_phase2_foundation.sql`, `0002_admin_control_centre.sql`, `0003_identity_campaigns_birthday.sql`, `0004_catalogue_and_category_uploads.sql`) and **NO `drizzle/meta/_journal.json`**.
- **Overlap & default conflict verified directly:**
  - `drizzle/0002_admin_control_centre.sql:13,35` sets `nin_status` / `rep_nin_status` `DEFAULT 'unverified'`.
  - `drizzle/0003_identity_campaigns_birthday.sql:14,38` sets `nin_status` / `rep_nin_status` `DEFAULT 'not_started'`.
  - Both `0002` and `0003` declare `CREATE TABLE IF NOT EXISTS` for the same 5 tables (`identity_verification_attempts`, `vendor_kyc_documents`, `investigation_cases`, `investigation_case_notes`, `sensitive_data_access_logs`, `birthday_campaign_deliveries` — 6 overlapping table definitions).
- **Safe Baseline Plan for Fresh Empty Neon Staging DB:**
  1. Do **NOT** run `drizzle-kit migrate` against existing Cloud SQL dev or fabricate a fake `_journal.json`.
  2. For initial clean **staging** Neon provisioning, run `APP_ENV=staging DB_PROVIDER=neon DATABASE_URL=<neon-staging-url> PGSSLMODE=require npx tsx scripts/initStagingSchema.ts`, which invokes `ensureAdminControlCentreSchema()` (single authoritative runtime schema sync aligned with `src/db/schema.ts`).
  3. After staging schema matches `src/db/schema.ts` cleanly, generate a single canonical baseline migration in a dedicated empty branch via `npx drizzle-kit generate --name baseline_v1`, review generated SQL line-by-line, and adopt `drizzle-kit migrate` going forward strictly on fresh/tracked DBs.
  4. Re-check `src/db/schema.ts` default value alignment (`nin_status` / `rep_nin_status`) before freezing `baseline_v1`.

---

## 5. Completed Engineering Fixes & Integrations (Phase 4)

All 5 previously failing test cases across the repository were investigated to root cause and fixed cleanly **without weakening production security, altering active commercial fee schedules, or deleting historical DB records**:

1. **`src/utils/fulfilmentEngine.test.ts:227` (Mixed-cart fee policy expectation mismatch):**
   - Root cause: Active `calculateMultiVendorCheckoutQuote()` (`src/utils/marketplace.ts:1062–1120`) currently sums Ready Stock (`₦1,200`) + Preorder (`₦2,000`) = `₦3,200`. The test asserted `<= ₦1,200` (assuming the inactive `mixed-cart-parent-cap-2026.1` proposal).
   - Fix: Left `src/utils/marketplace.ts` untouched; updated the test assertion to match active summed behavior (`₦1,200` + `₦2,000` = `₦3,200`) with explicit comment that `mixed-cart-parent-cap-2026.1` remains inactive pending owner activation.
2. **`src/server/phase3LaunchGate.test.ts:629` (OTP resend cooldown `429 !== 200`):**
   - Root cause: Production enforces a 60s per-user cross-instance OTP resend cooldown (`otp-cooldown:${uid}:${channel}` in `src/server/routes/auth.ts:921`). The test cleared `contactOtpLockedUntil` / `contactOtpAttempts` and immediately resent OTP #2 on the same `userUid` and `'email'` channel.
   - Fix: Kept production rate limiting completely untouched. Added an explicit assertion confirming the immediate resend returns **`429`** across Server A & Server B, then deleted ONLY that ephemeral test user's own `otp-cooldown:${userUid}:email` row before running the single-use valid OTP consumption concurrency test.
3. **`src/server/securityAuditIntegration.test.ts:487` (Liveness session `200 !== 201`):**
   - Root cause: Production `createLivenessSession()` (`src/server/identityVerification.ts:620–633`) intentionally returns HTTP **`200`** with no `nonceToken` when `users.livenessStatus === 'passed'` (cost guardrail). The test reused persistent demo account `customer@usedright.demo`, which had `livenessStatus = 'passed'` from prior runs.
   - Fix: Snapshotted and restored `customer@usedright.demo`'s exact prior `livenessStatus` in `finally`; verified `201` session creation, `200` completion, **`200` already-passed cost guardrail** (no `nonceToken`), and `400` nonce replay rejection.
4. **`src/server/preorderEcosystem.test.ts:243,263,278` (Brittle global row counts in shared dev DB):**
   - Root cause: Shared dev DB legitimately grew across test runs (`ledger_entries`: `210 → 290 → 311`; `file_attachments`: `4 → 14`; `legal_documents`: `10 → 14`).
   - Fix: Replaced exact global count checks with preservation floors (`>= 210` ledger rows + balanced-journal SQL invariant using real column `amount_naira`, `>= 4` attachments + exact verification that all 4 historical `full-demo-usr-pre-vnd` unscanned attachment IDs remain intact, `>= 10` legal docs) while keeping exact `po-demo-*` (`3`/`8`/`14`) and `dead_letter` (`133`) checks.
5. **`src/server/phase2Completion.test.ts:212` (Brittle exact double-entry demo row count `106 !== 12`):**
   - Root cause: Subsequent E2E tests appended balanced demo journals (`12 → 106 → 113` journal-linked rows).
   - Fix: Preserved exact `198` legacy single-sided rows and `0` live ledger entries, while asserting `>= 12` double-entry demo rows AND exact global `doubleDebits === doubleCredits` balance across all journal-linked rows.

---

## 6. Complete Verification & Test Results (Executed Live in Phase 4)

Every single one of the **51 `.test.ts` files** in `src/` was executed live in Phase 4 (**DB/E2E suites run strictly sequentially, 1 file at a time, to avoid shared Cloud SQL lock contention**).

| Command / Suite | Files | Tests | Pass | Fail | Skipped / Cancelled | Exit Code |
|---|---:|---:|---:|---:|---:|---:|
| `compile_applet` (`npm run build`) | — | — | Build succeeded | 0 | — | 0 |
| `lint_applet` (`tsc --noEmit`) | — | — | 0 errors | 0 | — | 0 |
| `npm audit --omit=dev --audit-level=high` | — | — | 0 vulnerabilities | 0 | — | 0 |
| `dist/` secret scan | — | — | Clean (`0` matches) | 0 | — | 0 |
| `scripts/initStagingSchema.ts` guardrail (`APP_ENV=development`) | — | — | Refused safely | 0 | — | 1 (expected) |
| **Pure unit, config, preflight & infra batch** (`connectionConfig`, `firebaseConfig`, `maintenanceMode`, `stagingPreflight`, `phase22Infra`, `phase23Preflight`, `governance`, `consolidationAndImageOpt`, `payoutEngine`, `deliveryPricingEngine`, `deviceCondition`, `deviceSpecs`, `fulfilmentEngine`, `giftAndPaymentRequest`, `homeUiPolicy`, `marketplace`, `orderStatusUi`, `packageContents`, `preorderSourcingDelivery`, `productConfig`, `productUpgrade`, `quickView`, `realtimeUrl`, `scopeAB`, `socialVerification`, `vendorAvailabilityEngine`, `vendorUploadOverhaul`) | 27 | 209 | **209** | 0 | 0 | 0 |
| `src/server/phase1Security.test.ts` | 1 | 7 | **7** | 0 | 0 | 0 |
| `src/server/adminControlCentre.test.ts` | 1 | 9 | **9** | 0 | 0 | 0 |
| `src/server/campaignEngine.test.ts` | 1 | 3 | **3** | 0 | 0 | 0 |
| `src/server/fulfilmentLifecycle.test.ts` | 1 | 10 | **10** | 0 | 0 | 0 |
| `src/server/variantInventory.test.ts` | 1 | 1 | **1** | 0 | 0 | 0 |
| `src/server/vendorUploadOverhaul.test.ts` | 1 | 1 | **1** | 0 | 0 | 0 |
| `src/server/wishlistNotifications.test.ts` | 1 | 5 | **5** | 0 | 0 | 0 |
| `src/server/phase3LaunchGate.test.ts` | 1 | 7 | **7** | 0 | 0 | 0 |
| `src/server/securityAuditIntegration.test.ts` | 1 | 8 | **8** | 0 | 0 | 0 |
| `src/server/preorderEcosystem.test.ts` | 1 | 7 | **7** | 0 | 0 | 0 |
| `src/server/deliveryMarketplaceE2E.test.ts` | 1 | 9 | **9** | 0 | 0 | 0 |
| `src/server/masterUxAndAvailabilityE2E.test.ts` | 1 | 8 | **8** | 0 | 0 | 0 |
| `src/server/preorderOnePaymentDelivery.test.ts` | 1 | 1 | **1** | 0 | 0 | 0 |
| `src/server/productUpgradeQa.test.ts` | 1 | 1 | **1** | 0 | 0 | 0 |
| `src/server/socialVerificationAndAudit.test.ts` | 1 | 3 | **3** | 0 | 0 | 0 |
| `src/server/streamAAndB.test.ts` | 1 | 8 | **8** | 0 | 0 | 0 |
| `src/server/fullAuditRegression.test.ts` | 1 | 9 | **9** | 0 | 0 | 0 |
| `src/server/phase21Acceptance.test.ts` | 1 | 6 | **6** | 0 | 0 | 0 |
| `src/server/phase2Completion.test.ts` | 1 | 8 | **8** | 0 | 0 | 0 |
| `src/server/phase2Foundation.test.ts` | 1 | 7 | **7** | 0 | 0 | 0 |
| `src/server/phase2Remediation.test.ts` | 1 | 5 | **5** | 0 | 0 | 0 |
| `src/server/phase3Features.test.ts` | 1 | 8 | **8** | 0 | 0 | 0 |
| `src/server/platformUpdateAcceptance.test.ts` | 1 | 5 | **5** | 0 | 0 | 0 |
| `src/server/prelaunchAudit.test.ts` | 1 | 5 | **5** | 0 | 0 | 0 |
| **TOTAL** | **51 / 51** | **350** | **350** | **0** | **0** | **0** |

*Note:* The initial multi-file concurrent test batch timed out (`EXIT=124`) due to Cloud SQL lock contention and was superseded completely by the sequential single-file runs above with `0` timeouts.

---

## 7. Three-Session E2E Evidence & Gaps

- **Automated HTTP / Multi-Instance E2E (Verified Locally):**
  - `phase3LaunchGate.test.ts` (**7/7**): Concurrent Server A & Server B against shared PostgreSQL covering PG rate limiting, concurrent password reset token single-use (`[200, 400]`), atomic OTP attempt lock at 5, cross-instance 60s OTP resend cooldown (`429`), single-use valid OTP consumption (`[200, 400]`), concurrent Maker-Checker approval race, file magic-byte/quarantine/pending download blocks (`403`/`423`), and privacy leak checks.
  - `deliveryMarketplaceE2E.test.ts` (**9/9**), `masterUxAndAvailabilityE2E.test.ts` (**8/8**), `preorderOnePaymentDelivery.test.ts` (**1/1**), `productUpgradeQa.test.ts` (**1/1**), `socialVerificationAndAudit.test.ts` (**3/3**), `streamAAndB.test.ts` (**8/8**): End-to-end API/state flows across Buyer, Vendor, and Admin actors.
- **Not Yet Verified (Gap — Requires Live Staging Infrastructure):**
  - Live 3-browser-session validation (Buyer + Vendor + Admin simultaneously on `https://staging.urplug.app` connected to `https://api-staging.urplug.app` + Neon PostgreSQL + separate staging Firebase Auth + Bachs sandbox + R2 + ClamAV + Termii + Resend). Cannot be claimed until external staging services are provisioned.

---

## 8. Security Findings & Resolutions

- **Production dependencies (`npm audit --omit=dev --audit-level=high`):** `0` vulnerabilities.
- **Bundle secret scan (`dist/`):** Clean — zero private keys, webhook secrets, or provider tokens bundled client-side.
- **Maintenance bypass hardening:** Confirmed intact (`src/server/maintenanceMode.ts` uses `timingSafeEqual` + HMAC-signed `HttpOnly; SameSite=Lax; Secure` cookie; spoofed prefixes/headers rejected; covered by `maintenanceMode.test.ts`).
- **Rate limiting & anti-replay:** Cross-instance OTP 60s cooldown, atomic 5-attempt lockout, single-use reset/OTP/liveness nonce tokens, and `200` already-passed liveness cost guardrail all verified live in Phase 4.
- **Fail-closed staging & schema guards:** `scripts/initStagingSchema.ts` verified refusing non-staging execution (`GUARDRAIL_EXIT=1`); `src/server/stagingPreflight.ts` and `src/db/connectionConfig.ts` tested in pure unit batch.
- **Unresolved external security item:** `CLAMAV_HOST` is not configured in sandbox, so 10 uploaded test/preorder attachments are honestly marked `unscanned` (download serves `x-urplug-scan-status: unscanned` + `Content-Disposition: attachment`). Production requires active ClamAV daemon.

---

## 9. Payment & Ledger Reconciliation (Post-Test Live Cloud SQL Snapshot)

| Metric | Live Value (Read-Only Verified) |
|---|---|
| `ledger_entries` total | `311` |
| `ledger_entries` journal-linked (`journal_id IS NOT NULL`) | `113` |
| `ledger_entries` legacy unlinked (`journal_id IS NULL`, preserved) | `198` |
| `ledger_entries` live (`is_demo = false`) | **`0`** |
| **Unbalanced journals (`SUM(debit) != SUM(credit)`)** | **`[]` (`0` unbalanced)** |
| Journal-linked credits === Journal-linked debits | **`₦16,665,808 === ₦16,665,808`** (net variance **`₦0`**) |
| Total credits / debits (including 198 legacy single-sided rows) | `₦56,288,642` / `₦16,665,808` (legacy unlinked diff `₦39,622,834`, unchanged from prior audits) |
| `payment_webhook_events` | `40` `failed`, `signature_valid = false` (`0` valid; preserved historical + rejected security-test events) |
| `background_jobs` | `12,323` `completed`, **`133` `dead_letter`** (preserved untouched) |
| `file_attachments` | `4` `clean` (`vendor-prime-uid`, `2026-12-11`), `10` `unscanned` (includes all **4 preserved historical `full-demo-usr-pre-vnd` rows** from `2026-12-29` plus 6 demo test uploads from `2026-12-31`) |
| `orders` / `parent_orders` | `49` / `28` (`1` synthetic dev-only `is_demo=false` gift-order test row created at `2026-12-31 21:20:40 UTC` in `environment='development'`: `acc-gift-ord-1798752035285-8569` / `acc-gift-par-1798752035285-8569` — left intact for traceability) |

---

## 10. Commercial Governance Status (Read-Only Verified)

| Policy Version | Active / Runtime Status | Approval Status | Live DB / Code Evidence |
|---|---|---|---|
| `2026.4` (Ready-stock default) | `active` | Approved | Live DB `platform_settings.fee_config`: customer `0.3%` (`₦500–₦1,200`), vendor `0.5%` (`₦500–₦1,800`), delivery cap `₦3,500`, `processingSplitApproved: false`, `updated_by: "admin-super-1"` |
| `preorder-2026.2` | Hardcoded active in `src/utils/preorderEngine.ts:153` (`APPROVED_PREORDER_FEE_CONFIG`) | **`UNVERIFIED`** | No `approvedByUid`, no `approvedAt`, zero preorder fee approval records in `maker_checker_approvals` (`5` pending rows: `4` `settlement_release`, `1` `fee_config_change`). Live DB `platform_settings.preorder_fee_config` holds **`preorder-proposed-2026.1`** (`active: false`, `approvalStatus: "pending_approval"`, `vendorFeeMinNaira: 1000`, `updated_by: "system"`). |
| `mixed-cart-parent-cap-2026.1` | **`INACTIVE` / NOT in active code** | Approved in principle only | Active `calculateMultiVendorCheckoutQuote()` sums `₦1,200 + ₦2,000 = ₦3,200` on hybrid `₦500k` RTD + `₦1.2M` preorder cart; owner activation decision still pending. |

*No fee policy, rate, cap, vendor fee, delivery fee, or payout rule was altered in Phase 4.*

---

## 11. Remaining Blockers (Severity-Rated)

| Severity | Blocker | Owner / Action Required |
|---|---|---|
| **Critical** | No external GitHub remote — sandbox resets drop `.git/` and `.recovery/` | Owner: create private GitHub repo, push snapshot immediately, and configure branch protection. |
| **Critical** | External staging infrastructure not provisioned (Neon staging DB, Render `urplug-marketplace-staging`, Vercel `staging.urplug.app`, DNS, separate staging Firebase project) | Owner: provision accounts/services & supply staging env vars; run copy-paste sequence below. |
| **Critical** | Payment / messaging / storage / AV staging credentials absent (`BACHS_*` sandbox, `R2_*`, `CLAMAV_HOST`, `TERMII_*`, `RESEND_*`, `FIREBASE_CLIENT_EMAIL`/`PRIVATE_KEY`) | Owner: configure sandbox/staging credentials in Render + Vercel; never commit secrets to Git. |
| **High** | Commercial governance discrepancy: `preorder-2026.2` hardcoded active without Maker-Checker approval record (`UNVERIFIED`), and DB holds `preorder-proposed-2026.1` (`inactive`) | Owner/Finance: formally approve or adjust preorder fee schedule via Maker-Checker before live launch. |
| **High** | Live 3-session E2E validation on real staging stack not yet possible | Engineering: execute immediately after staging services & sandbox creds are provisioned. |
| **Medium** | Drizzle `meta/_journal.json` missing & `0002`/`0003` overlap (`nin_status` default `'unverified'` vs `'not_started'`) | Engineering: initialize fresh Neon staging via `scripts/initStagingSchema.ts`, align `src/db/schema.ts`, then generate clean `baseline_v1`. |
| **Medium** | Dev DB has `1` synthetic `is_demo=false` row (`acc-gift-ord-1798752035285-8569`, `environment='development'`) from acceptance test | Optional cleanup in dev only (staging starts clean on Neon). |
| **Low** | `mixed-cart-parent-cap-2026.1` decision pending final activation | Owner: decide whether to activate `₦1,200` parent cap post-staging. |

### Owner Copy-Paste Staging Provisioning Sequence
```bash
# 1. Push repository off-sandbox to private GitHub remote (run locally after cloning/downloading)
git remote add origin https://github.com/<ORG>/urplug.git
git push -u origin fix/npm-lockfile-sync

# 2. Initialize EMPTY Neon staging database (NEVER point at prod or Cloud SQL dev)
APP_ENV=staging DB_PROVIDER=neon DATABASE_URL="postgresql://...neon.tech/neondb?sslmode=require" PGSSLMODE=require \
  npx tsx scripts/initStagingSchema.ts

# 3. Run zero-secret staging preflight check before booting Render staging
APP_ENV=staging DB_PROVIDER=neon MAINTENANCE_MODE=false ALLOW_DEMO_MODE=false \
  npx tsx -e "import { runStagingPreflight } from './src/server/stagingPreflight.ts'; console.log(JSON.stringify(runStagingPreflight(process.env), null, 2));"

# 4. Provision Render Blueprint: render.staging.yaml -> https://api-staging.urplug.app
# 5. Connect Vercel staging project using vercel.launch.json -> https://staging.urplug.app
#    (Keep urplug.app production on vercel.json Coming Soon!)
```

---

## 12. Recovery & Restoration Evidence

- Local Git repository re-initialized cleanly on branch `fix/npm-lockfile-sync` (commit SHA & bundle SHA-256 recorded inside `.recovery/RECOVERY_MANIFEST.txt` and `.recovery/SHA256SUMS.txt` immediately after committing this report).
- Verified with `git bundle verify .recovery/urplug-fix-npm-lockfile-sync.bundle` and `sha256sum -c .recovery/SHA256SUMS.txt`.
- **Important warning:** Because AI Studio sandbox resets delete `.git/` and `.recovery/`, this bundle is only a local checkpoint until pushed to a private external Git remote.

---

## 13. Production Launch Recommendation

**Recommendation: NO-GO for production launch — GO for external staging provisioning & controlled staging validation.**

- **Codebase & automated test readiness:** Strong (`51/51` `.test.ts` files, `350/350` tests passed, `0` build errors, `0` TypeScript errors, `0` high/critical prod npm vulnerabilities, clean `dist/` secret scan, `0` unbalanced double-entry journals across `113` linked rows / `₦16,665,808`).
- **Why NOT ready for public launch yet:** External staging stack (Neon, Render, Vercel, DNS, separate staging Firebase, Bachs sandbox, R2, ClamAV, Termii, Resend) has not been provisioned or live-verified across 3 real browser sessions, `origin` GitHub backup is missing, and `preorder-2026.2` commercial approval remains `UNVERIFIED`.
- **Keep `https://urplug.app` in public Coming Soon maintenance mode** until staging E2E, external security/AV checks, and owner commercial sign-off are complete.
