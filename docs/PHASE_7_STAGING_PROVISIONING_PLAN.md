# UrPlug Phase 7 — Consolidated Staging Infrastructure Provisioning Plan

**Company / Product:** UrPlug Tech Ltd. — UrPlug  
**Target Staging URLs:** `https://staging.urplug.app` | `https://api-staging.urplug.app` | `wss://api-staging.urplug.app/ws`  
**Production (Untouched):** `https://urplug.app` / `https://www.urplug.app` (Coming Soon)  
**Active Staging Branch:** `staging-infrastructure` (local commit `b631f5dc3e7a7ebe5131c27c28a79c65c9c12a08`; `main` unchanged at `5fb82cad81c20fff6d83b7016bbdf6e547c02f8f`)  
**Updated:** 2027-01-01  

---

## 1. Final Phase 6 Checkpoint Result

| Checkpoint Item | Status | Evidence |
|---|---|---|
| Active branch is `staging-infrastructure` | **COMPLETE AND VERIFIED** | `git branch --show-current` → `staging-infrastructure` |
| Latest local commit is `b631f5d...` (parent `a14ef6e...`) | **COMPLETE AND VERIFIED** | `HEAD=b631f5dc3e7a7ebe5131c27c28a79c65c9c12a08`, `PARENT=a14ef6e95f116d7f1f4c2106870b5ceb592216c5` |
| Working tree is clean | **COMPLETE AND VERIFIED** | `0` dirty lines (`git status -s`) |
| Phase 6 commit contains the 11 reported files | **COMPLETE AND VERIFIED** | 6 engineering files + 5 docs verified via `git diff-tree` |
| `main` unchanged & unmerged | **COMPLETE AND VERIFIED** | `main=5fb82cad81c20fff6d83b7016bbdf6e547c02f8f` |
| Production Coming Soon, DB, DNS, commercial rules unchanged | **COMPLETE AND VERIFIED** | Zero diffs in `main..HEAD` for `vercel.json`, `vercel.launch.json`, `render.yaml`, `public/coming-soon.html`, `src/utils/marketplace.ts`, `src/utils/preorderEngine.ts`, `src/db/schema.ts`, `drizzle/0001..0004` |
| Commit `b631f5d` present on **private GitHub remote** | **OWNER ACTION REQUIRED** | Local `.git` has no `origin` remote (`git ls-remote origin` failed: exit `128`). **Not claimed verified.** Push via the AI Studio GitHub sync interface. |

**Phase 6 Closure Decision:** Local Phase 6 engineering work is **CLOSED**. Remote GitHub sync of `b631f5d` (and this Phase 7 doc update) requires owner action via the GitHub sync UI.

*(Build/TypeScript/security/regression suites were not unnecessarily re-run — code is identical to verified `b631f5d`.)*

---

## 2. Document-vs-Code Contradictions Reconciled

Reading all five handover docs against actual source code uncovered and resolved **4 contradictions**:

1. **Bachs Webhook URL:** `docs/MASTER_STAGING_EXECUTION_HANDOVER.md:139` listed `/api/webhooks/bachs` ❌. Actual mounted Express route (`server.ts:138,144`, `src/server/maintenanceMode.ts:18`, `src/server/routes/paymentsFinance.ts:1042`) is **`https://api-staging.urplug.app/api/payments/webhook`** ✅. **Fixed** in `MASTER_STAGING_EXECUTION_HANDOVER.md`.
2. **Staging Branch Name:** `MASTER_STAGING_EXECUTION_HANDOVER.md:97,124,144,148` still referenced `staging` ❌. Actual branch in Git, `render.staging.yaml:17`, and `.github/workflows/ci.yml:5,7` is **`staging-infrastructure`** ✅. **Fixed.**
3. **Unused `VITE_API_BASE_URL`:** `MASTER_STAGING_EXECUTION_HANDOVER.md:150` mentioned `VITE_API_BASE_URL`. Verified **0 references** in `server.ts` and `src/` — frontend uses relative `/api/*` rewritten by `vercel.staging.json`. **Removed from handover doc.**
4. **Neon Direct vs Pooled URLs:** Clarified in `STAGING_OWNER_ACTION_CHECKLIST.md` and Section 4 below: use **Direct** (unpooled) for `initStagingSchema.ts` DDL and **Pooled** (`-pooler`) for Render runtime `DATABASE_URL`.

---

## 3. Consolidated Dependency-Ordered Execution Plan & Verified Cost Table

> Pricing verified from official docs/public sources on 2027-01-01 where published. **No paid plan or chargeable resource will be activated without your explicit approval.**

| Order | Service | What Needs Creating | Free Tier Sufficient? | Paid Required? | Verifiable Cost | Dependencies | Env Var Names (NO values) | Verification | Production Isolation Rule | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| **0** | **GitHub (`staging-infrastructure`)** | Push latest branch commit; verify `UrPlug CI` green | Yes | No | $0 | None | None | Confirm commit hash + green CI on GitHub | Never merge into `main`; protect `main` | **OWNER ACTION REQUIRED** |
| **1** | **Neon PostgreSQL (`urplug-staging`)** | Dedicated project, **Frankfurt (`aws-eu-central-1`)**, PG 17, empty DB | **Yes** (100 CU-hrs/mo, 1 GB storage, 5 GB egress, auto-scales to 0 after 5 min idle) | No | **$0/mo** (no card required) | None (can start now) | `DATABASE_URL`, `DB_PROVIDER=neon`, `PGSSLMODE=require` (`PROD_DATABASE_HOST` marker optional) | Empty-DB check → `initStagingSchema.ts` (`ok: true`, 103 tables, 0 rows in `users`/`orders`/`ledger_entries`) | Never copy prod/dev DB; reject `SQL_HOST` | **OWNER ACTION REQUIRED** |
| **2** | **Firebase Staging (`urplug-staging`)** | New Firebase project, Email/Password + Google Auth, Web App, 1 Admin Service Account | **Yes** (Spark: 50k MAU for Email/Password + Google; SMS/Phone auth needs Blaze) | No (do not enable Phone/SMS auth on Spark) | **$0/mo** | Domain `staging.urplug.app` added to Authorized Domains | Vercel: `VITE_FIREBASE_*` (4 core + optional 3). Render: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (`PROD_FIREBASE_PROJECT_ID` marker) | Sign up + verify token accepted by Render API | Never reuse dev `qualified-factor-4kpm1` or prod | **OWNER ACTION REQUIRED** |
| **3** | **Cloudflare R2 (`urplug-staging-uploads`)** | Private bucket (no public access) + bucket-scoped S3 API token (Read/Write) | **Yes** (10 GB-mo, 1M Class A, 10M Class B, $0 egress) | No (card may be required by Cloudflare account) | **$0/mo** within free tier | None | `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `OBJECT_STORAGE_SIGNED_URL_TTL_SECONDS` (`PROD_R2_BUCKET` marker) | Upload/fetch test via `/api/files/:id`; confirm `s3:` key + private 401/403 | Dedicated bucket; never prod bucket | **OWNER ACTION REQUIRED** |
| **4** | **Bachs Sandbox** | Sandbox secret key (`sk_sandbox_*`), webhook secret, optional account ID | Yes (sandbox testing) | No | $0 sandbox | Webhook target URL `https://api-staging.urplug.app/api/payments/webhook` (Step 7) | `BACHS_ENV=sandbox`, `BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET`, `BACHS_ACCOUNT_ID` | Signed sandbox checkout + replay idempotency + forged HMAC → `401` | **`sk_live_*` strictly blocked in staging** | **OWNER ACTION REQUIRED** |
| **5** | **Resend (Email)** | Verify `urplug.app` SPF/DKIM DNS + scoped API key | **Yes** (3,000 emails/mo, 100/day, 1 domain) | No | **$0/mo** | DNS SPF/DKIM records (do NOT change `@`/`www` web records) | `RESEND_API_KEY`, `MAIL_FROM=staging@urplug.app` | Send test email to controlled inbox only | Test recipients only | **OWNER ACTION REQUIRED** |
| **6** | **Termii (SMS/OTP)** | Confirm `UrPlug` sender ID + API key | Pay-as-you-go (no fixed subscription) | Usage top-up only | **Dynamic** (not publicly published; check Termii dashboard) | Account balance for test SMS | `TERMII_API_KEY`, `TERMII_SENDER_ID=UrPlug` | Send 1 test OTP to owner handset | Test handset only; no bulk sends | **OWNER ACTION REQUIRED** |
| **7** | **Render Staging Backend** (`urplug-marketplace-staging`) | Docker web service via `render.staging.yaml` (`branch: staging-infrastructure`, `frankfurt`, `/api/health/ready`, 2 GB disk) | Hobby Workspace `$0/mo` (1 seat). Compute Free sleeps after 15 min & blocks disk. | **Yes** for always-on + disk | **~$7.50/mo** (`$7` Starter `0.5c-512mb` + `$0.50` 2 GB disk @ `$0.25/GB`) on Hobby Workspace (`+$25/mo` only if Pro team workspace) | Steps 0–6 (can deploy after Step 1, finish env vars as ready) | Auto-gen: `OTP_HMAC_SECRET`, `DELIVERY_PIN_ENCRYPTION_SECRET`, `IMEI_ENCRYPTION_SECRET`, `NIN_ENCRYPTION_SECRET`, `NIN_HMAC_SECRET` + Steps 1–6 & origins (`SQL_HOST` unset) | `GET /api/health/ready` → `200`, `scripts/stagingPreflight.ts` + `evaluateStagingReadiness` pass | Never add `https://urplug.app` to `ALLOWED_ORIGINS` / `ALLOWED_WS_ORIGINS` | **OWNER ACTION REQUIRED** *(cost approval needed)* |
| **8** | **ClamAV Private Service** (`urplug-clamav-staging`) | Private Docker service `clamav/clamav:stable` (TCP `3310`, NO public URL, `frankfurt`) | **No** (ClamAV DB needs ~1.2–1.5 GB RAM → **2 GB instance**) | **Yes** | **~$25/mo** (`1c-2g` Render Private Service) | Render Workspace from Step 7 | `CLAMAV_HOST=<internal-hostname>`, `CLAMAV_PORT=3310`, `AV_SCAN_TIMEOUT_MS=10000` | Clean file → `clean`; **EICAR** test → `quarantined` + audit log | Internal private network only; never public | **OWNER ACTION REQUIRED** *(cost approval needed)* |
| **9** | **Vercel Staging Frontend** (`staging.urplug.app`) | **NEW** Vercel project linked to `staging-infrastructure` using `vercel.staging.json` + Deployment Protection | **Hobby ($0/mo)** supports **Vercel Authentication** (All Deployments) & 1 shareable link (personal/non-commercial TOS). Password Protection requires Pro add-on. | **Optional** (Pro `$20/seat/mo`; Password Protection `+$20/mo`) | **$0/mo** (Hobby, if acceptable for internal staging) or **$20–$40/mo** (Pro ± Password Protection) | Step 7 (`api-staging.urplug.app` target ready) | `VITE_WS_URL=wss://api-staging.urplug.app/ws` + staging `VITE_FIREBASE_*` only | Signed-out visit blocked by Vercel Auth; `X-Robots-Tag: noindex` present | **NEVER** use `vercel.json` or `vercel.launch.json`; zero backend secrets | **OWNER ACTION REQUIRED** *(plan choice)* |
| **10** | **Staging DNS** (`staging` & `api-staging`) | Two `CNAME` records only (`staging` → Vercel, `api-staging` → Render) | Yes | No | $0 | Steps 7 & 9 domains attached | None | TLS issued; `staging.urplug.app` protected; `urplug.app` & `www` still Coming Soon | **DO NOT touch `@` or `www` DNS** | **NOT STARTED** |
| **11** | **Live 3-Session E2E + Restart Persistence** | Execute A1–D9 in `docs/STAGING_E2E_TEST_REPORT.md` | N/A | N/A | $0 | Steps 1–10 | N/A | All A1–D9 recorded PASS with evidence | Synthetic test accounts only | **BLOCKED** |

### Billing Summary Requiring Owner Approval Before Creating Paid Resources
- **Free ($0/mo):** GitHub push, Neon Free Tier, Firebase Spark, Cloudflare R2 (within 10 GB), Bachs Sandbox, Resend Free Tier, Vercel Hobby (with Vercel Auth).
- **Paid decisions needed:**
  1. **Render Staging Backend (`urplug-marketplace-staging`):** **~$7.50/mo** (`$7` Starter + `$0.50` 2 GB disk on `$0` Hobby Workspace; optional Pro workspace `+$25/mo` only if team seats needed). *(Note: once R2 + ClamAV are verified end-to-end, the 2 GB disk can be removed to save `$0.50/mo`.)*
  2. **Render ClamAV Private Service (`urplug-clamav-staging`):** **~$25/mo** (`1c-2g` 2 GB RAM — required for live malware scanning because ClamAV signatures exceed 512 MB RAM). *Total baseline Render staging with live ClamAV ≈ **$32.50/mo**.*
  3. **Vercel Plan:** Confirm **$0 Hobby** (Vercel Authentication login) vs **$20/mo Pro** (team/commercial TOS) vs **+$20/mo** Password Protection add-on.
  4. **Termii SMS Wallet:** Small pay-as-you-go top-up for staging OTP verification (check current Naira rate card inside Termii dashboard).

---

## 4. Phase 7 Step 1 — Neon PostgreSQL Staging Setup (`urplug-staging`)

### Local Baseline & Guardrail Inspection (Verified)
- **Schema baseline:** `drizzle/baseline/0000_staging_baseline.sql` (120 KB, v7 `_journal.json`, 443 KB snapshot) — **103 tables, 129 FKs, 33 uniques, 181 explicit indexes, 8 `serial` sequences**, `nin_status`/`rep_nin_status` `DEFAULT 'not_started'`, **0 extensions**, **0 privileged DDL**, **0 DML**. Fully compatible with **PostgreSQL 16 and 17** (`pg ^8.23.1`, `drizzle-orm ^0.45.4`, `drizzle-kit ^0.31.11`, `node >=22.0.0`).
- **Guarded initializer (`scripts/initStagingSchema.ts`):** Refuses to run unless `APP_ENV=staging`, `DB_PROVIDER=neon`, `SQL_HOST` unset, TLS enabled (`PGSSLMODE=require`), and either empty DB or existing `drizzle.__drizzle_migrations`. Runs `migrate(db, { migrationsFolder: 'drizzle/baseline' })` + idempotent `ensureAdminControlCentreSchema()`, verifies `tables === 103`, `unvalidatedConstraints === 0`, and prints row counts (`users`, `orders`, `ledgerEntries`).
- **Runtime pooling & TLS (`src/db/index.ts`, `src/db/connectionConfig.ts`):** `pg.Pool` uses `max: 10`, `idleTimeoutMillis: 20000`, `connectionTimeoutMillis: 30000` (handles Neon Free Tier 5-min scale-to-zero wake-up cleanly), `keepAlive: true`, and enforces `{ rejectUnauthorized: true }` for any `neon.tech` or `sslmode=require` URL.

### Exact Neon Dashboard Steps (Owner Action)
1. Sign in at **https://console.neon.tech** → **New Project**.
2. **Project settings:**
   - **Name:** `urplug-staging`
   - **PostgreSQL version:** **`17`**
   - **Cloud & Region:** **AWS — Europe Central (Frankfurt, `aws-eu-central-1`)** *(matches Render `region: frankfurt` in `render.staging.yaml:16` for lowest API↔DB latency)*.
   - **Plan:** **Free** (`$0/mo`, no card required).
   - **Database name:** `urplug_staging` (or default `neondb`; empty, **no** imported data).
   - **Branch:** default branch (`main` — rename or note it as `staging` if desired; do **not** create a production branch in this project).
3. Copy **both** connection strings directly into your password manager (NEVER paste them in chat or Git):
   - **Direct (unpooled) URL** — used **once** for `scripts/initStagingSchema.ts`:
     `postgresql://<role>:<password>@ep-<endpoint>.eu-central-1.aws.neon.tech/<db>?sslmode=require`
   - **Pooled URL (`-pooler`)** — used for Render runtime `DATABASE_URL`:
     `postgresql://<role>:<password>@ep-<endpoint>-pooler.eu-central-1.aws.neon.tech/<db>?sslmode=require`
4. Record the **hostname only** (`ep-<endpoint>.eu-central-1.aws.neon.tech`) so you can verify it is distinct from any future production DB.

### Empty-Database Verification & Safe Schema Init Procedure (Do NOT Run Until Confirmed Empty)
Run **from your local machine or Render Shell** after confirming the URL points to the brand-new `urplug-staging` DB:

```bash
# 1. Verify database name, PG version, TLS, and that public schema is EMPTY (0 tables)
#    (using psql or Neon SQL Editor)
SELECT current_database(), version();
SELECT count(*) AS public_table_count FROM pg_tables WHERE schemaname = 'public';
-- MUST return public_table_count = 0 before initializing!

# 2. Initialize schema using DIRECT (unpooled) staging URL (explicitly unsetting SQL_*)
env -u SQL_HOST -u SQL_USER -u SQL_PASSWORD -u SQL_DB_NAME \
  APP_ENV=staging DB_PROVIDER=neon PGSSLMODE=require \
  DATABASE_URL="<DIRECT_UNPOOLED_NEON_STAGING_URL_WITH_sslmode=require>" \
  npx tsx scripts/initStagingSchema.ts

# Expected output:
# "ok": true, "tables": 103, "foreignKeys": 129, "unvalidatedConstraints": 0,
# "drizzleMigrationsTablePresent": true,
# "rowCounts": { "users": 0, "orders": 0, "ledgerEntries": 0 }
```

After `initStagingSchema.ts` succeeds, store the **POOLED (`-pooler`)** `?sslmode=require` URL in Render `DATABASE_URL` (never in Vercel or Git).

---

## 5. Honest Protection & Governance Confirmation

- **Production Coming Soon (`urplug.app` / `www.urplug.app`):** Untouched.
- **Production DNS / DB / Render / Vercel:** Untouched.
- **Commercial rules:** `2026.4` active; `preorder-2026.2` remains **`UNVERIFIED`** (requires formal Maker-Checker review before production); mixed-cart `₦1,200` parent cap remains **`INACTIVE`**.
- **Secrets:** Zero secrets committed, printed, or requested in chat.
