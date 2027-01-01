# UrPlug Phase 2 — Staging Environment, Neon Migration & Validation Runbook

This runbook covers the concrete execution steps required to stand up UrPlug's **isolated staging environment** (`staging.urplug.app` + `api-staging.urplug.app`), back up source control externally, migrate Cloud SQL → Neon safely, and execute the three-session E2E acceptance suite.

**Safety boundary:** Nothing in this runbook modifies production `urplug.app` (Coming Soon stays active), production DNS, production `DATABASE_URL`, live payment credentials, or historical financial/dead-letter records.

---

## 1. Private GitHub Remote Backup (Owner Approval Required)

Current repository has **zero configured Git remotes** and is backed up locally via `.recovery/urplug-fix-npm-lockfile-sync.bundle`.

After creating a **private** empty repository (e.g., `github.com/urplug-tech/urplug-marketplace`):

```bash
# 1. Verify local recovery bundle first
git bundle verify .recovery/urplug-fix-npm-lockfile-sync.bundle
sha256sum -c .recovery/SHA256SUMS.txt

# 2. Attach private GitHub remote (replace URL with your private repo)
git remote add origin git@github.com:<org>/urplug-marketplace.git
git remote -v

# 3. Push verified branch + create staging branch (only after owner approval)
git push -u origin fix/npm-lockfile-sync
git checkout -b staging
git push -u origin staging

# 4. Protect main & staging on GitHub:
#    - Require PR reviews + UrPlug CI (.github/workflows/ci.yml) passing
#    - Block force-pushes and branch deletion
#    - Enable secret scanning + push protection
```

Never push `.env`, service account JSON keys, or `.recovery/` bundles to public repositories.

---

## 2. Isolated Staging Infrastructure Blueprint

| Component | Staging Resource | Production Resource (Do Not Share) |
| --- | --- | --- |
| **Frontend (Vercel)** | Dedicated staging project/branch `staging` → `https://staging.urplug.app`, **Vercel Deployment Protection ON**, config copied from `vercel.launch.json` (no Coming Soon rewrite) | Production project `main` → `https://urplug.app` with `vercel.json` Coming Soon rewrite active |
| **Backend (Render)** | `render.staging.yaml` → `urplug-marketplace-staging` (`https://api-staging.urplug.app`), `APP_ENV=staging`, `MAINTENANCE_MODE=false`, `ALLOW_DEMO_MODE=false` | `render.yaml` → `urplug-marketplace` (`https://api.urplug.app`), `APP_ENV=production`, `MAINTENANCE_MODE=true` |
| **Database (Neon)** | Dedicated Neon **staging branch** (`DATABASE_URL` with `?sslmode=require`, `SQL_HOST` unset) | Separate Neon production branch |
| **Object Storage (R2)** | Dedicated bucket `urplug-uploads-staging` + scoped token | Separate production bucket |
| **Malware Scan (ClamAV)** | Private `clamd` TCP service (`CLAMAV_HOST`, port `3310`) | Dedicated production `clamd` service |
| **Firebase Auth** | Dedicated staging Firebase project (`VITE_FIREBASE_*` + `FIREBASE_*` Admin service account) | Separate production Firebase project |
| **Payments (Bachs)** | **Sandbox only** (`sk_sandbox_*` + sandbox `BACHS_WEBHOOK_SECRET`) | Live key (`sk_live_*`) — strictly blocked in staging |
| **Email (Resend)** | Staging sender `staging@urplug.app` + verified test recipient allowlist | Verified production domain `Support@urplug.app` |
| **SMS/OTP (Termii)** | Staging/test key + test phone numbers only | Live Nigerian DND sender ID |

### Staging Preflight Check (Run Before Opening to Testers)
```bash
npx tsx -e '
import { evaluateStagingReadiness } from "./src/server/stagingPreflight.ts";
console.log(JSON.stringify(evaluateStagingReadiness(process.env), null, 2));
'
```
Zero secret values are printed. Fix every `severity: "blocker"` item before inviting testers.

---

## 3. Cloud SQL → Neon PostgreSQL Safe Migration Plan

### Observed Source Baseline (Read-Only Snapshot)
- Engine: **PostgreSQL 18.7** (`cloud_sql_development_database`)
- Role in container: `ai_studio_app_user` (`rolsuper=false`, `rolcreatedb=false`, `rolcreaterole=false`, `rolreplication=false`)
- Tooling gap: `pg_dump`, `pg_restore`, and `psql` are **not installed** in the AI Studio container — run steps 1–4 from an authorised DBA workstation or CI runner with PostgreSQL 18 client tools.
- Schema objects: **`103` tables**, **`103` PKs**, **`129` FKs**, **`33` unique constraints**, **`317` indexes**, **`8` sequences**
- Migration journal: **`drizzle.__drizzle_migrations` does NOT exist (`null`)** — schema evolved via runtime `src/db/schemaSync.ts` plus 4 SQL files in `drizzle/` without `drizzle/meta/_journal.json`.
- Critical record counts (all currently demo/dev):
  - `orders`: `38` (100% `is_demo = true`, `0` live)
  - `parent_orders`: `22`
  - `payment_sessions`: `28`, `payment_holds`: `22`
  - `payment_webhook_events`: `36` (`32` failed signature mismatch, `4` unsupported envelope — **0 valid**)
  - `ledger_accounts`: `9`, `ledger_journals`: `75`, `ledger_entries`: `269` (100% `is_demo = true`, `0` live)
  - `payout_batches`: `16`, `vendor_payout_items`: `0`, `vendor_reserves`: `11`
  - `disputes`: `1`, `refund_requests`: `0`
  - `background_jobs`: `11,959` (`11,826` `completed`, **`133` `dead_letter`**: `88` `lifecycle.sweeper`, `43` `wishlist.listing_changed`, `2` `payout.daily_batch`)
  - `file_attachments`: `8` (`4` `clean`, `4` `unscanned`)
  - `listings`: `110`, `vendors`: `16`, `users`: `29`, `legal_documents`: `14`

### Safe Execution Sequence (Never Mutates Source DB)
1. **Full Backup (Read-Only):**
   ```bash
   pg_dump --format=custom --no-owner --no-privileges \
     --file="urplug_cloudsql_$(date -u +%Y%m%dT%H%M%SZ).dump" "$SOURCE_CLOUDSQL_URL"
   sha256sum urplug_cloudsql_*.dump > urplug_cloudsql.sha256
   ```
2. **Isolated Restore Test (Mandatory Before Cutover):**
   Restore into a **fresh isolated Neon staging/rehearsal branch** (never production):
   ```bash
   pg_restore --no-owner --no-privileges --exit-on-error \
     --dbname="$NEON_REHEARSAL_DATABASE_URL" urplug_cloudsql_*.dump
   ```
3. **Establish Drizzle Migration Baseline:**
   - Do **not** blindly run `drizzle-kit migrate` against a restored database missing `drizzle.__drizzle_migrations`.
   - Generate a verified baseline migration snapshot with `drizzle-kit introspect` / `generate` into a fresh branch, compare SQL diff against the restored schema, and record the baseline hash in `drizzle.__drizzle_migrations` only after verifying zero destructive `DROP`/`ALTER` statements.
4. **Integrity Reconciliation Queries (Compare Source vs Neon):**
   - Exact row counts for all `103` tables
   - `103` PKs, `129` FKs, `33` unique constraints, `317` indexes, `8` sequences (advance sequences with `setval` if needed)
   - `ledger_entries` debit/credit balance check per `journal_id` and `is_demo` flag
   - All `36` `payment_webhook_events` preserved intact (**do NOT delete or replay**)
   - All `133` `background_jobs` `dead_letter` rows preserved intact (**do NOT retry or purge** without explicit Finance/Ops approval)
   - Foreign key integrity check (`SELECT conname FROM pg_constraint WHERE NOT convalidated`)
5. **Application Compatibility Smoke Test:**
   - Start staging Render backend pointed strictly at Neon staging branch (`DATABASE_URL` with `?sslmode=require`, `SQL_HOST` unset).
   - Verify `GET /api/health/ready` returns `{ ready: true, database: "connected" }`.
   - Verify `POST /api/health` confirms expected `firebaseAdmin`, `bachsConfigured`, `storage`, and `notifications` flags.
6. **Production Cutover Gate:** Only schedule production `DATABASE_URL` switch after staging rehearsal passes 100%, a verified rollback dump exists, and owner approves the maintenance window.

---

## 4. Three-Session End-to-End Staging Validation Matrix

Use **three independent browser profiles/sessions** authenticated with dedicated staging accounts (never `@usedright.demo` when testing real sandbox integrations):
1. **Session A — Customer** (verified email + Nigerian test phone)
2. **Session B — Vendor** (approved store, payout bank resolved in Bachs sandbox, 1 Ready-to-Dispatch SKU + 1 Preorder SKU)
3. **Session C — Administrator** (Super Admin / Ops RBAC role)

| Area | Scenario | Expected Result |
| --- | --- | --- |
| **Auth & RBAC** | Sign up/login/password reset/email verification on all 3 sessions; Customer tries `/api/admin/*` and another vendor's endpoints | Firebase ID tokens verified server-side; unauthorized cross-role calls return `401`/`403` |
| **Ready-to-Dispatch E2E** | Customer buys RTD item via Bachs sandbox → webhook confirms → Vendor dispatches → Handover PIN verified → Payout queued | Order transitions cleanly; balanced ledger journal; encrypted PIN (`pinv1:`) never exposed in logs/APIs |
| **Preorder E2E** | Customer accepts preorder policy → pays via Bachs sandbox → Vendor posts sourcing evidence → milestone updates → delay cap check (max 2) → delivery | Separate preorder shipment; evidence required; vendor cannot skip QC or mark delivered directly |
| **Payments & Idempotency** | Replay same Bachs webhook twice; submit invalid HMAC signature; trigger duplicate checkout submit | Duplicate webhook returns idempotent `200` with zero double-credit; invalid HMAC returns `401` and logs `signature_valid: false` |
| **Refunds & Disputes** | Customer opens dispute → payout hold applied → Admin resolves partial/full refund | NGN bank transfer refund flagged `is_refundable: false` / manual reconciliation path; immutable audit log written |
| **Uploads & Malware** | Upload clean JPG/PNG + EICAR test string (never real malware) | Clean file persisted to R2 staging bucket (`scan_status: 'clean'`), survives server restart; EICAR blocked/quarantined |
| **Notifications** | Trigger OTP, order confirmation, dispute notice | Resend returns `provider_accepted` to test inbox; Termii sends to test number only; demo users blocked from external sends |
| **Concurrency** | Two simultaneous checkouts for final unit of stock | Exactly 1 succeeds; 1 fails cleanly with insufficient inventory (no oversell) |
| **Database Recovery** | Take Neon branch snapshot → restore to temp branch → compare row counts & ledger balance | 100% match across tables, constraints, sequences, orders, webhooks, and ledger journals |
| **Coming Soon Guard** | Request `https://urplug.app` and `/products`, `/checkout`, `/admin` | Remains Coming Soon + `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` |

---

## 5. Preorder Fee Test Discrepancy (Pending Commercial Owner Decision)

- **Failing test:** `src/utils/fulfilmentEngine.test.ts:227` (`assert.ok(quote.customer_platform_service_fee <= MAX_CUSTOMER_FEE_NAIRA)`)
- **Observed values:** Mixed cart (Ready-to-Dispatch `₦500,000` + Preorder `₦1,200,000`) produces:
  - Ready-stock (`2026.4`): `₦1,200` (`MAX_CUSTOMER_FEE_NAIRA`)
  - Preorder (`preorder-2026.2`, `active: true`): `₦2,000` (`PREORDER_CUSTOMER_FEE_MAX_NAIRA`)
  - Total `customer_platform_service_fee`: **`₦3,200`**
- **Action taken:** **NONE.** Neither `fulfilmentEngine.test.ts` nor `APPROVED_PREORDER_FEE_CONFIG` / `MAX_CUSTOMER_FEE_NAIRA` was changed.
- **Decision required from owner:** Confirm whether mixed Ready-to-Dispatch + Preorder checkouts should (a) sum both group fees (`₦3,200` max), OR (b) enforce a single combined cap per parent checkout (`₦1,200` or `₦2,000`).
