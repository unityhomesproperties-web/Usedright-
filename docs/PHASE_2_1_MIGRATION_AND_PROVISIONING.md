# UrPlug Phase 2.1 — Database Strategy, Preorder Fee Analysis & External Provisioning Sequence

## 1. Database Connection Safety (`SQL_HOST` vs `DATABASE_URL`)
- Resolved via `src/db/connectionConfig.ts` (shared by `src/db/index.ts` and `src/db/drizzle.config.ts`).
- `render.staging.yaml` explicitly declares `DB_PROVIDER=neon`.
- **Fail-closed rules:**
  - `DB_PROVIDER=neon` or `url` rejects any stray `SQL_HOST` and requires `DATABASE_URL`.
  - Setting **both** `DATABASE_URL` and `SQL_HOST` throws an explicit configuration conflict error instead of silently connecting to `SQL_HOST`.
  - `PGSSLMODE=disable` is forbidden in `staging` and `production`.
  - Staging/production reject bare `SQL_HOST` unless `DB_PROVIDER=cloudsql` is intentionally declared.
  - Local AI Studio Cloud SQL development (`SQL_HOST`/`SQL_USER`/`SQL_PASSWORD`/`SQL_DB_NAME`, no `DATABASE_URL`) remains 100% compatible.

---

## 2. Two Separate Database Plans (Do Not Treat Dev Cloud SQL as Production!)

### Observed Cloud SQL Dev Evidence (Read-Only)
- PostgreSQL `18.7`, `103` tables, `103` PKs, `129` FKs, `33` unique constraints, `317` indexes, `8` sequences.
- `orders`: `38` (`100% is_demo=true`, `environment='development'`).
- `parent_orders`: `22` (`100% is_demo=true`, `environment='development'`).
- `ledger_entries`: `269` (`100% is_demo=true`, `environment='development'`).
- `users`: `29` (`19` `@usedright.demo`), `vendors`: `16` (`15` `is_demo=true`).
- `payment_webhook_events`: `36` (`32` failed signature mismatch, `4` failed unsupported envelope — `0` valid).
- `background_jobs`: `11,959` (`11,826` `completed`, `133` `dead_letter`: `88` `lifecycle.sweeper`, `43` `wishlist.listing_changed`, `2` `payout.daily_batch`).
- `drizzle.__drizzle_migrations`: **`null`** (absent). Furthermore, `drizzle/0002_admin_control_centre.sql` and `drizzle/0003_identity_campaigns_birthday.sql` contain **overlapping columns** with differing defaults (`nin_status`: `'unverified'` in `0002` vs `'not_started'` in `0003`). Do **not** fabricate a fake `_journal.json` or run `drizzle-kit migrate` blindly.
- **4 `unscanned` `file_attachments` rows (investigated, preserved untouched):**
  - `fil-1798538499884-c1454681` (`image/jpeg`, `1,802,088` bytes, `2026-12-29T10:01:39Z`)
  - `fil-1798538515951-39e42b68` (`image/jpeg`, `1,826,860` bytes, `2026-12-29T10:01:55Z`)
  - `fil-1798538528767-46e23951` (`image/jpeg`, `1,841,560` bytes, `2026-12-29T10:02:08Z`)
  - `fil-1798538550968-59c389d1` (`image/png`, `1,549,193` bytes, `2026-12-29T10:02:30Z`)
  - All 4 belong to demo preorder vendor `full-demo-usr-pre-vnd` (`visibility: 'public_catalog'`). They were marked `unscanned` honestly because `CLAMAV_HOST` was unset during upload (fail-closed behavior). The 4 earlier `clean` rows belong to `vendor-prime-uid` (`2026-12-11`). No rows were deleted or altered.

### Plan A — Clean Staging Database (Recommended for Staging Launch)
1. Provision a **fresh, empty Neon staging branch** (`urplug-staging`, `?sslmode=require`).
2. Start the staging Render backend (`DB_PROVIDER=neon`, `ALLOW_DEMO_MODE=false`, `SQL_HOST` unset) or run `src/db/schemaSync.ts` against the empty branch to create all `103` tables, PKs, FKs, unique constraints, indexes, and sequences cleanly.
3. Verify schema via `drizzle-kit introspect` (compare against `src/db/schema.ts`) — do **not** copy dev demo `orders`, `ledger_entries`, `payment_webhook_events`, `dead_letter` jobs, or `unscanned` dev attachments into staging!
4. Seed **only** synthetic staging accounts & catalog records via controlled staging scripts (1 Customer, 1 Vendor with Bachs sandbox bank, 1 Super Admin, 1 Ready-to-Dispatch SKU, 1 Preorder SKU, approved legal CMS documents).
5. Snapshot the clean baseline Neon branch so E2E tests can reset cleanly anytime.

### Plan B — Eventual Production Data Migration (Only When Real Production Data Exists)
1. Confirm zero confusion between dev Cloud SQL (`100% is_demo=true`) and any future live DB.
2. From an authorised DBA workstation with PostgreSQL 18 client tools (`pg_dump`, `pg_restore`, `psql`):
   - Take full custom-format dump + SHA-256 checksum.
   - Restore to an isolated Neon **rehearsal branch** (`--no-owner --no-privileges --exit-on-error`).
   - Validate all row counts, PKs/FKs/uniques/indexes/sequences (`setval`), `convalidated = true` on all FKs, balanced `ledger_entries` per `journal_id`, and exact preservation of historical `payment_webhook_events` and `background_jobs` (`dead_letter` untouched).
3. Establish an **audited Drizzle migration baseline** by diffing `src/db/schema.ts` against the verified production schema on a throwaway branch before writing `drizzle/meta/_journal.json`.
4. Cut over `DATABASE_URL` only during an owner-approved maintenance window with a verified rollback dump.

---

## 3. Preorder Fee Governance Discrepancy (No Config Changed!)
- **Active code today:**
  - Ready-to-Dispatch (`2026.4`): Customer `0.3%` (min `₦500`, max `₦1,200`); Vendor `0.5%` (min `₦500`, max `₦1,800`).
  - Preorder (`src/utils/preorderEngine.ts:153`, `APPROVED_PREORDER_FEE_CONFIG`, version **`preorder-2026.2`**): **`active: true`**, **`approvalStatus: 'approved'`**, Customer `1.5%` (min `₦800`, max `₦2,000`); Vendor `0.5%` (min `₦1,500`, max `₦3,000`).
  - Legacy draft right below it (`PROPOSED_PREORDER_FEE_CONFIG`, version **`preorder-proposed-2026.1`**): `active: false`, `approvalStatus: 'pending_approval'` (still referenced in `docs/STAGING_ACTIVATION_AND_KEY_ROTATION.md:66` as unapproved — **governance/documentation mismatch**).
- **Failing mixed-cart test (`src/utils/fulfilmentEngine.test.ts:227`):**
  - Ready `₦500,000` (`₦1,200` fee) + Preorder `₦1,200,000` (`₦2,000` fee) = **`₦3,200`** vs test expectation `<= ₦1,200`.
- **Two policy options for owner decision:**
  1. **Summed component caps (current code):** Mixed checkout charges up to `₦3,200` (`₦1,200` + `₦2,000`). Higher revenue per mixed order; requires updating test assertion and checkout disclosures.
  2. **Single parent-order cap of `₦1,200` (separate proposal branch `proposal/mixed-cart-parent-cap-2026.1`):** Formula `min(sum(componentCustomerFees), 1200)`. Pure Ready-to-Dispatch and Pure Preorder orders stay unchanged. Reduces mixed-cart max customer fee by up to `₦2,000` per order. **Remains INACTIVE pending owner approval.**

---

## 4. Exact 10-Step External Staging Provisioning Sequence

Execute in this exact order. Store every secret **only** in the provider's encrypted secret manager (never commit `.env`, never paste secrets in chat/tickets).

| # | Service | Required Configuration | Where Entered | Verification Check | Secret Hygiene |
| --- | --- | --- | --- | --- | --- |
| 1 | **Private GitHub Repo** | Create private repo; attach `origin`; push `fix/npm-lockfile-sync` + `staging`; enable branch protection + CI + secret scanning | GitHub Repo Settings | `UrPlug CI` green; bundle SHA-256 matches `.recovery/SHA256SUMS.txt` | Never push `.env`, service account JSON, or public repo |
| 2 | **Neon Staging Branch** | Create dedicated `staging` branch (`urplug-staging`); copy pooled/direct TLS URI with `?sslmode=require` | Render staging → `DATABASE_URL` | `psql "$NEON_STAGING_URL" -c "SELECT 1"` succeeds over TLS | Separate branch/password from prod |
| 3 | **Firebase Staging Project** | Create dedicated `urplug-staging` project; enable Email/Password + Google Auth; add `staging.urplug.app` to Authorized Domains; create Admin service account | Client vars → Vercel staging (`VITE_FIREBASE_*`); Admin vars → Render staging (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) | Test sign-up, verification email, login, token verify | Never reuse prod Firebase project or commit JSON key |
| 4 | **Cloudflare R2 Staging Bucket** | Create `urplug-uploads-staging`; create R2 API token scoped **only** to that bucket | Render staging (`R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) | Upload + signed-URL fetch + survive restart | Bucket-scoped token only; no prod bucket access |
| 5 | **ClamAV Staging Service** | Private `clamd` TCP container (Render private service or isolated VPC host, port `3310`) | Render staging (`CLAMAV_HOST`, `CLAMAV_PORT=3310`) | Clean image → `clean`; EICAR string → `infected`/blocked | Keep port `3310` private (never public internet) |
| 6 | **Bachs Sandbox** | Enable sandbox mode; copy `sk_sandbox_*` key + sandbox webhook secret; point webhook URL to `https://api-staging.urplug.app/api/payments/webhook` | Render staging (`BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET`, `BACHS_ENV=sandbox`, `BACHS_ACCOUNT_ID`) | `verifyBachsCredentialsSafely()` passes + signed sandbox webhook HTTP `200` | Code strictly blocks `sk_live_*` in staging |
| 7 | **Termii Staging** | Create/use sandbox or test-restricted API key; sender ID `UrPlug` | Render staging (`TERMII_API_KEY`, `TERMII_SENDER_ID=UrPlug`) | Send 1 OTP to owner test phone only | Restrict testers to allowlisted numbers |
| 8 | **Resend Staging** | Verify sender domain (or staging subdomain `staging@urplug.app`); create send-only API key | Render staging (`RESEND_API_KEY`, `MAIL_FROM=staging@urplug.app`) | Send 1 test order email to owner test inbox (`provider_accepted`) | Send-only scoped key; test inbox only |
| 9 | **Render Staging Service** | Deploy `render.staging.yaml` (branch `staging`, `DB_PROVIDER=neon`, `APP_ENV=staging`, `MAINTENANCE_MODE=false`, `ALLOW_DEMO_MODE=false`, `SQL_HOST` unset); attach `api-staging.urplug.app` | Render Dashboard | `GET /api/health/ready` → `200 { ready: true, database: "connected" }`; `evaluateStagingReadiness` → `0` blockers | Separate `generateValue: true` secrets from prod |
| 10 | **Vercel Staging Project** | Connect `staging` branch using `vercel.launch.json` (no Coming Soon rewrite); assign `staging.urplug.app`; **enable Vercel Deployment Protection**; set `VITE_WS_URL=wss://api-staging.urplug.app/ws` + staging `VITE_FIREBASE_*` | Vercel Project Settings | Authorised tester loads marketplace + `/ws` connects; unauthenticated visitor blocked by Vercel Deployment Protection; `https://urplug.app` stays Coming Soon | Zero backend secrets in `VITE_*` |
