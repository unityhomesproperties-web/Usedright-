# UrPlug Phase 7 — Final Staging Readiness & Master Execution Report

**Company / Product:** UrPlug Tech Ltd. — UrPlug  
**Target Staging URLs:** `https://staging.urplug.app` | `https://api-staging.urplug.app` | `wss://api-staging.urplug.app/ws`  
**Production URLs (Coming Soon — Verified Live & Untouched):** `https://urplug.app` (`HTTP/2 308` → `https://www.urplug.app/`, `HTTP/2 200`, `x-robots-tag: noindex, nofollow, noarchive, nosnippet`, `x-frame-options: DENY`)  
**Support:** `Support@urplug.app`  
**Date:** 2027-01-01  

---

# Final Staging Status

## **`PARTIALLY COMPLETE: OWNER ACTION REQUIRED`**

Every technical task executable inside this sandbox has been completed and verified with live command output. External provisioning, credentials, billing approvals, DNS publication, and live deployed 3-session browser E2E testing on `https://staging.urplug.app` cannot be executed here because no external provider CLIs or staging credentials exist in the sandbox (`gh`, `vercel`, `render`, `neonctl`, `wrangler`, `gcloud`, `psql`, `pg_dump`, `clamd`, `docker` are absent; `firebase login:list` shows **No authorized accounts**).

Zero production files, production DNS records, production databases, `main` commits, or commercial rules were modified.

---

## 1. Phase A — Repository & Live Network Checkpoint

| Item | Status | Verified Evidence |
|---|---|---|
| Local branch | **COMPLETE** | `staging-infrastructure` |
| Local `HEAD` at campaign start | **COMPLETE** | `90231e44c773663465cc0dddd0eb1431d74837b0` (built on `b631f5dc3e7a7ebe5131c27c28a79c65c9c12a08` → `a14ef6e95f116d7f1f4c2106870b5ceb592216c5`) |
| `main` baseline (untouched, unmerged) | **COMPLETE** | `5fb82cad81c20fff6d83b7016bbdf6e547c02f8f` |
| Private GitHub remote (`origin`) | **OWNER ACTION REQUIRED** | Local `.git` has no `origin` remote (`git ls-remote origin` exit `128`). Owner confirmed external push of `b631f5d`; push latest doc commit via GitHub UI when approved. |
| Staging config isolation scan (`render.staging.yaml`, `vercel.staging.json`) | **COMPLETE** | `STAGING_ISOLATION_SCAN=CLEAN` (zero `api.urplug.app`, `urplug.app`, `www.urplug.app`, or `sk_live_` in active config lines) |
| Live `https://urplug.app` / `https://www.urplug.app` | **COMPLETE (UNTOUCHED)** | `308` → `200`, `x-frame-options: DENY`, `x-robots-tag: noindex, nofollow, noarchive, nosnippet`, `<title>UrPlug — Know Exactly What You’re Buying.</title>` |
| Live `https://staging.urplug.app` | **NOT DEPLOYED** | `HTTP 000` (`SSL_ERROR_SYSCALL` — not provisioned yet) |
| Live `https://api-staging.urplug.app/api/health/ready` | **NOT DEPLOYED** | `HTTP 000` (`SSL_ERROR_SYSCALL` — not provisioned yet) |

---

## 2. Phase-by-Phase Execution Summary (A–I)

| Phase | Scope | Local Readiness | External / Live Status | Exact Blocker / Evidence |
|---|---|---|---|---|
| **A** | Repository & config checkpoint | **VERIFIED** | **OWNER ACTION** (remote check) | `STAGING_ISOLATION_SCAN=CLEAN`; no `origin` remote in sandbox. |
| **B** | Neon PostgreSQL (`urplug-staging`) | **VERIFIED** (`103` tables, `129` FKs, `33` inline uniques, `181` indexes, `nin_status`/`rep_nin_status` `'not_started'`; **5/5** `initStagingSchema.ts` guardrails fail closed) | **NOT PROVISIONED** | `neonctl`/`psql`/`DATABASE_URL` absent. Use **Direct** URL for init, **Pooled** (`-pooler`) for Render. |
| **C** | Firebase Staging Auth | **VERIFIED** (`src/lib/firebaseConfig.ts` fails closed on partial config; Admin SDK uses 3 env vars) | **NOT PROVISIONED** | `firebase login:list`: no authorized accounts; dev project `qualified-factor-4kpm1` only. |
| **D** | Cloudflare R2 & Private ClamAV | **VERIFIED** (S3/R2 adapter, private ACLs, fail-closed `unscanned`/`423`/`403`, EICAR test passed locally via mock TCP daemon) | **NOT PROVISIONED** | `wrangler`/`clamd`/`R2_*`/`CLAMAV_HOST` absent. 2 GB Render disk fallback retained in `render.staging.yaml`. |
| **E** | Bachs Sandbox, Termii, Resend | **VERIFIED** (`sk_sandbox_*` enforced, `sk_live_*` blocked, webhook `/api/payments/webhook` HMAC verified, Termii no-retry on timeout, Resend idempotency key) | **NOT PROVISIONED** | `BACHS_*`, `TERMII_*`, `RESEND_API_KEY` absent. |
| **F** | Render Staging Backend (`render.staging.yaml`) | **VERIFIED** (`branch: staging-infrastructure`, `Dockerfile` copies `drizzle/` & `scripts/`, `NIN_ENCRYPTION_SECRET` wired, `ALLOW_DEMO_MODE=false`) | **NOT DEPLOYED** | `render`/`docker` absent + **cost approval needed (~$7.50/mo backend; ~$25/mo ClamAV)**. |
| **G** | Vercel Staging Frontend (`vercel.staging.json`) | **VERIFIED** (routes strictly to `api-staging.urplug.app` / `wss://api-staging.urplug.app`, CSP allows `sandbox-api.bachs.io`, `X-Robots-Tag: noindex`) | **NOT DEPLOYED** | `vercel` CLI absent + **plan choice ($0 Hobby Auth vs $20+/mo Pro)**. |
| **H** | Staging DNS (`staging`, `api-staging`) | **PREPARED** | **NOT STARTED** | Awaits Render + Vercel custom domain CNAME targets (never touch `@` / `www`). |
| **I** | Complete 3-session E2E & Security Testing | **LOCAL PRE-STAGING PASSED** (see Section 3) | **BLOCKED** (live staging) | Live `staging.urplug.app` not yet deployed; A1–D9 script ready in `docs/STAGING_E2E_TEST_REPORT.md`. |

---

## 3. Fresh Verification Evidence Executed in Phase 7

### A. Local `initStagingSchema.ts` Fail-Closed Guardrails (**5/5 PASS**)
| Guardrail Case | Result |
|---|---|
| `APP_ENV=development` | `EXIT=1` — refused |
| `DB_PROVIDER=cloudsql` | `EXIT=1` — refused |
| `SQL_HOST` set alongside `DATABASE_URL` | `EXIT=1` — refused |
| `PGSSLMODE=disable` | `EXIT=1` — refused |
| Missing `DATABASE_URL` | `EXIT=1` — refused |

### B. Baseline Schema Integrity (`drizzle/baseline/0000_staging_baseline.sql`)
- `CREATE TABLE`: **103**
- `FOREIGN KEY`: **129**
- Inline `UNIQUE` constraints: **33**
- Explicit `INDEX`: **181**
- `DEFAULT 'not_started'` occurrences: **5** (including `nin_status` and `rep_nin_status`)
- Extensions / privileged DDL / DML: **0** (compatible with PostgreSQL 16 & 17)

### C. Local Pre-Staging Browser Inspection (`playwright-cli` on `http://127.0.0.1:3000`, 1440×900)
- **Page title:** `UrPlug — Know Exactly What You’re Buying.`
- **Console errors / warnings:** **0 errors, 0 warnings** (1 info message: React DevTools).
- **Rendered sections verified:** Header, search bar, navigation, hero carousel, Shop by Category cards, Popular Devices, Latest Deals, Why UrPlug, Buyer Protection, footer, `Demo Simulator` (dev-only; disabled when `ALLOW_DEMO_MODE=false` on staging).
- *(Note: Local `http://127.0.0.1:3000` preview uses the local dev Cloud SQL DB with `demoModeAllowed: true`; it is **not** a substitute for live deployed 3-session testing on `https://staging.urplug.app`.)*

### D. Fresh Sequential Core E2E, Security & Commercial Test Suites (**88/88 PASS**)
*(Run sequentially, 1 file at a time — zero skipped, zero failed)*
| Test File | Scope | Result |
|---|---|---|
| `src/utils/marketplace.test.ts` | Fee schedule `2026.4`, cart totals, mixed-cart behavior | **49/49 PASS** |
| `src/utils/fulfilmentEngine.test.ts` | Fulfilment state transitions & delivery pricing | **9/9 PASS** |
| `src/server/preorderEcosystem.test.ts` | Preorder lifecycle (`preorder-2026.2` intact, unapproved) | **7/7 PASS** |
| `src/server/securityAuditIntegration.test.ts` | IDOR, RBAC, webhook signature, auth bypass, ledger integrity | **8/8 PASS** |
| `src/server/phase3LaunchGate.test.ts` | Launch gates, isolation, failure handling | **7/7 PASS** |
| `src/server/phase2Completion.test.ts` | End-to-end backend completion workflows | **8/8 PASS** |

*(Combined with prior Phase 6 unchanged-code checks: `vite build` `1.97s`, `tsc --noEmit` `0`, `npm audit --omit=dev --audit-level=high` `0`, `dist/` secret scan `CLEAN`, `38/38` infra tests, `9/9` `fullAuditRegression.test.ts`, `NIN_ENCRYPTION_SECRET_ROUNDTRIP=PASS`.)*

### E. Defects Found in Phase 7
- **Code defects discovered:** **None** (all 6 real defects caught in Phase 6 — `render.staging.yaml` branch, `Dockerfile` `drizzle/`+`scripts/`, `ci.yml` branch, `vercel.staging.json` sandbox CSP, `identityVerification.ts` `NIN_ENCRYPTION_SECRET`, `.env.example` — remain clean and verified).
- **Documentation discrepancies resolved in `90231e4`:** Fixed stale `/api/webhooks/bachs` → `/api/payments/webhook`, stale branch `staging` → `staging-infrastructure`, removed unused `VITE_API_BASE_URL`, clarified Neon Direct vs Pooled URLs.

---

## 4. Consolidated Owner Action Checklist & Cost Summary

The single complete, dependency-ordered owner checklist lives in **`docs/STAGING_OWNER_ACTION_CHECKLIST.md`** with full per-service detail and verified pricing in **`docs/PHASE_7_STAGING_PROVISIONING_PLAN.md`**:

1. **Free ($0/mo) — No Billing Approval Needed:**
   - **GitHub:** Push latest `staging-infrastructure` commit via GitHub UI; confirm `UrPlug CI` green.
   - **Neon (`urplug-staging`):** Free tier ($0, Frankfurt `aws-eu-central-1`, PG 17, empty DB). Save **Direct** URL (init) + **Pooled** (`-pooler`) URL (Render).
   - **Firebase Staging:** Spark Free ($0, Email/Password + Google only; no Phone/SMS auth).
   - **Cloudflare R2 (`urplug-staging-uploads`):** Free tier ($0 within 10 GB-mo), private bucket + scoped token.
   - **Bachs Sandbox:** Sandbox key (`sk_sandbox_*`), webhook `https://api-staging.urplug.app/api/payments/webhook`.
   - **Resend:** Free tier ($0, 3,000 emails/mo), verify `urplug.app` SPF/DKIM only.
   - **Vercel Staging:** Hobby ($0 with Vercel Authentication) — *unless team/commercial Pro features needed*.
2. **Paid Decisions Requiring Explicit Owner Approval:**
   - **Render Backend (`render.staging.yaml`):** **~$7.50/mo** (`$7` Starter `0.5c-512mb` + `$0.50` 2 GB disk on `$0` Hobby workspace; `+$25/mo` only if Pro team workspace).
   - **Render ClamAV Private Service:** **~$25/mo** (`1c-2g` 2 GB RAM — required for real malware scanning; total Render staging ≈ **$32.50/mo**).
   - **Vercel Pro / Password Protection (optional):** `$20/seat/mo` Pro; `+$20/mo` Password Protection add-on (only if external testers lack Vercel accounts).
   - **Termii SMS Wallet:** Dynamic pay-as-you-go top-up (check rate card inside Termii dashboard).

**Never paste passwords, API keys, private keys, or database URLs into chat or Git.** Enter secrets directly into Render and Vercel dashboards.

---

## 5. Final Acceptance Criteria Status (15/15)

| # | Criterion | Status |
|---|---|---|
| 1 | Frontend deployed and protected | **PENDING** (Vercel staging not created) |
| 2 | Backend deployed and healthy | **PENDING** (Render staging not created) |
| 3 | Neon DB connected and schema verified | **PENDING** (Neon staging not created; local baseline + 5/5 guardrails verified) |
| 4 | Firebase staging auth works | **PENDING** (staging project not created) |
| 5 | R2 uploads & retrieval work | **PENDING** (bucket not created) |
| 6 | ClamAV scans files successfully | **PENDING** (daemon not provisioned; local fail-closed mock tests passed) |
| 7 | Bachs sandbox payments work | **PENDING** (sandbox creds not set) |
| 8 | Termii OTP works | **PENDING** (API key not set) |
| 9 | Resend transactional email works | **PENDING** (API key + domain verify pending) |
| 10 | Background jobs work | **PENDING live staging** (local tests pass) |
| 11 | WebSockets work | **PENDING live staging** (local auth/origin tests pass) |
| 12 | Customer/Vendor/Admin journeys pass | **PENDING live staging** (local 88/88 tests + 0-error homepage check pass) |
| 13 | Critical security tests pass | **PENDING live staging** (local `securityAuditIntegration` 8/8 + `fullAuditRegression` 9/9 pass) |
| 14 | No production config changed | **PASS** (live Coming Soon `308`/`200` confirmed; `main` untouched) |
| 15 | Commercial rules untouched | **PASS** (`2026.4` active; `preorder-2026.2` = `UNVERIFIED`; mixed-cart `₦1,200` cap = `INACTIVE`) |

---

## 6. Documentation Index (All Zero-Secret)
- `docs/PHASE_6_STAGING_INFRASTRUCTURE_REPORT.md`
- `docs/STAGING_ENVIRONMENT_VARIABLES_REFERENCE.md`
- `docs/STAGING_DEPLOYMENT_RUNBOOK.md`
- `docs/STAGING_E2E_TEST_REPORT.md`
- `docs/STAGING_OWNER_ACTION_CHECKLIST.md`
- `docs/PHASE_7_STAGING_PROVISIONING_PLAN.md`
- `docs/PHASE_7_FINAL_STAGING_READINESS_REPORT.md` *(this report)*
