# UrPlug Staging — Consolidated Owner Action Checklist

This is the **single consolidated list** of external actions requiring your account access or approval.  
**Never paste passwords, API keys, private keys, or database connection strings into chat or Git.** Enter them directly into **Render**, **Vercel**, or your password manager.

---

## Phase A — Source Code & CI
- [ ] **1. Push `staging-infrastructure` to your private GitHub repository** (after Phase 6 commit is created locally; do **NOT** merge into `main`).
- [ ] **2. Confirm GitHub Actions (`UrPlug CI`) turns green** on `staging-infrastructure`.

## Phase B — External Staging Providers (Zero Production Reuse)
- [ ] **3. Neon PostgreSQL (`urplug-staging`):** Create a dedicated free-tier project in **Frankfurt (`aws-eu-central-1`)**, **PostgreSQL 17**, empty database. Copy the **Direct (unpooled)** `?sslmode=require` URL for `npx tsx scripts/initStagingSchema.ts`, and the **Pooled (`-pooler`)** `?sslmode=require` URL for Render `DATABASE_URL`. Record hostname only for `PROD_DATABASE_HOST` later if you create prod. (See `docs/PHASE_7_STAGING_PROVISIONING_PLAN.md` Section 4.)
- [ ] **4. Firebase Staging Project:** Create a **new** project (do NOT reuse `qualified-factor-4kpm1`). Enable Email/Password + Google Auth. Add `staging.urplug.app` to Authorized Domains. Create a Web App (`VITE_FIREBASE_*` → Vercel) and one Admin Service Account key (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` → Render). Delete the downloaded JSON file afterward.
- [ ] **5. Cloudflare R2 (`urplug-staging-uploads`):** Create a **private** bucket (no public access). Create an API token scoped strictly to that bucket (Object Read & Write). Save `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` for Render.
- [ ] **6. ClamAV Private Service (Render):** Confirm whether you approve the Render private service cost for `clamav/clamav:stable` (≥ 2 GB RAM, no public URL, Frankfurt region, TCP `3310`). Set its internal hostname as `CLAMAV_HOST` on the staging backend.
- [ ] **7. Bachs Sandbox:** Retrieve **sandbox** secret key (`sk_sandbox_*` — NEVER `sk_live_*`) and set webhook URL to `https://api-staging.urplug.app/api/payments/webhook`. Save `BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET` (and optional `BACHS_ACCOUNT_ID`) for Render.
- [ ] **8. Resend (Email):** Verify domain `urplug.app` SPF/DKIM records only (do NOT touch `@` / `www` web records). Create a scoped API key → `RESEND_API_KEY` (`MAIL_FROM=staging@urplug.app`).
- [ ] **9. Termii (SMS / OTP):** Confirm `UrPlug` sender ID is approved; copy API key → `TERMII_API_KEY`.

## Phase C — Hosting Deployments & Secrets
- [ ] **10. Render Staging Blueprint (`render.staging.yaml`):** Review Starter plan + 2 GB disk cost, then deploy Blueprint from branch **`staging-infrastructure`**. Populate all `sync: false` secrets from Phase B (Render auto-generates `OTP_HMAC_SECRET`, `DELIVERY_PIN_ENCRYPTION_SECRET`, `IMEI_ENCRYPTION_SECRET`, `NIN_ENCRYPTION_SECRET`, `NIN_HMAC_SECRET`). Confirm `SQL_HOST` is **NOT** set.
- [ ] **11. Run Schema Bootstrap & Preflights in Render Shell:**
  - `npx tsx scripts/initStagingSchema.ts` (expect `ok: true`, `tables: 103`, zero rows in `users`/`orders`/`ledger_entries`).
  - `npx tsx scripts/stagingPreflight.ts --mode=staging` (expect `blockerCount: 0`, `passed: true`).
  - `evaluateStagingReadiness` check (command in `docs/STAGING_DEPLOYMENT_RUNBOOK.md` Step 8; expect `readyForStaging: true`).
- [ ] **12. Vercel Staging Project (`staging.urplug.app`):** Create a **NEW** Vercel project linked to branch **`staging-infrastructure`** using **`vercel.staging.json`** (NEVER `vercel.json` or `vercel.launch.json`). Set `VITE_WS_URL=wss://api-staging.urplug.app/ws` + staging `VITE_FIREBASE_*` only. Turn **ON** **Vercel Deployment Protection**.

## Phase D — DNS Approval & Final Verification
- [ ] **13. Approve & add ONLY the 2 staging DNS records** (keep `@` and `www` untouched):
  - `CNAME staging` → exact Vercel target shown for `staging.urplug.app`
  - `CNAME api-staging` → exact Render target shown for `api-staging.urplug.app`
- [ ] **14. Confirm production Coming Soon is untouched:** Load `https://urplug.app` and `https://www.urplug.app`.
- [ ] **15. Execute 3-session E2E & Restart Persistence checklist** in `docs/STAGING_E2E_TEST_REPORT.md` (A1–D9) and record pass/fail evidence.

## Phase E — Separate Pre-Production Governance Decisions (Not Blocking Staging)
- [ ] Formally review and record Maker-Checker approval (or revision) for Preorder fee policy `preorder-2026.2` (currently `UNVERIFIED`).
- [ ] Confirm whether the inactive mixed-cart `₦1,200` parent cap proposal should remain inactive or be recreated & reviewed in a future branch.
