# UrPlug Phase 8 — Master Marketplace Acceptance Report

**Company:** UrPlug Tech Ltd  
**Product:** UrPlug Marketplace (`urplug.app`)  
**Support:** `Support@urplug.app`  
**Phase:** Phase 8 — Complete Marketplace Acceptance Testing  
**Audit Date:** 2027-01-01  
**Environment Audited:** Local Pre-Staging Runtime (`http://127.0.0.1:3000`, Cloud SQL dev DB) + External Staging/Production Reachability Probes  

---

## Final Acceptance Decision

**`BLOCKED: REQUIRED STAGING INTEGRATION UNAVAILABLE.`**

> **Plain-Language Distinction:**  
> - **Local Pre-Staging Acceptance (`PASS (LOCAL PRE-STAGING)`):** All **51 / 51** automated test suites (**350 / 350** tests, **0** failed, **0** skipped) passed cleanly against the local Express + Vite + PostgreSQL runtime; double-entry accounting balanced to the exact Naira (`0` unbalanced journals across `69` journal-linked entry groups and `147` `ledger_journals` rows); interactive desktop/mobile browser checks ran with `0` console errors and `0` warnings.  
> - **Live Staging Acceptance (`BLOCKED (STAGING UNAVAILABLE)`):** External staging hosts (`https://staging.urplug.app`, `https://api-staging.urplug.app`) returned **`HTTP 000` (`SSL_ERROR_SYSCALL`)**, and all required external staging integrations (Neon PostgreSQL staging, Firebase staging Auth, Cloudflare R2, ClamAV daemon, Bachs sandbox, Termii SMS, Resend email) are unprovisioned/unavailable in this environment. Production (`urplug.app` / `www.urplug.app`) was verified read-only to remain untouched on the Coming Soon page.

---

## 1. Environment Readiness Verification

| Target / Integration | Probe / Check Performed | Observed Result | Status |
|---|---|---|---|
| Staging Frontend (`https://staging.urplug.app`) | HTTPS reachability probe | `HTTP 000` (`OpenSSL SSL_connect: SSL_ERROR_SYSCALL`) | `BLOCKED (STAGING UNAVAILABLE)` |
| Staging Backend (`https://api-staging.urplug.app/api/health/ready`, `/api/health`) | HTTPS reachability probe | `HTTP 000` (`OpenSSL SSL_connect: SSL_ERROR_SYSCALL`) | `BLOCKED (STAGING UNAVAILABLE)` |
| Production Coming Soon (`https://urplug.app` -> `https://www.urplug.app/`) | Read-only HTTP probe | `308` -> `200`, `x-frame-options: DENY`, `x-robots-tag: noindex, nofollow, noarchive, nosnippet`, `<title>UrPlug — Know Exactly What You’re Buying.</title>` | `PASS (PROTECTED / UNTOUCHED)` |
| Local Server Readiness (`http://127.0.0.1:3000/api/health/ready`) | HTTP GET | `200`, `ready: true`, `database: "connected"`, `environment: "development"`, `bachsConfigured: false`, `otpHmacConfigured: false` | `PASS (LOCAL PRE-STAGING)` |
| Local Server Health (`http://127.0.0.1:3000/api/health`) | HTTP GET | `200`, `demoModeAllowed: true`, `otpHmacStatus: "weak_length"`, `firebaseAdmin.credentialMode: "application_default"`, `serviceAccountConfigured: false`, `email.configured: false`, `sms.configured: false`, `storage.provider: "local_ephemeral_tmp"`, `objectStorageActive: false`, `antivirusConfigured: false` | `PASS (LOCAL DEV ONLY)` |
| Neon PostgreSQL Staging | Env/provisioning check | No staging `DATABASE_URL` present in sandbox | `BLOCKED (STAGING UNAVAILABLE)` |
| Firebase Staging Auth | Env + `firebase login:list` | No authorized accounts; no staging service account | `BLOCKED (STAGING UNAVAILABLE)` |
| Cloudflare R2 Object Storage | Health report | `objectStorageActive: false` (`local_ephemeral_tmp`) | `BLOCKED (STAGING UNAVAILABLE)` |
| ClamAV Antivirus Daemon | Health report | `antivirusConfigured: false` (`CLAMAV_HOST` unset; fail-closed) | `BLOCKED (STAGING UNAVAILABLE)` |
| Bachs Sandbox Payments | Health report + forged webhook probe | `bachsConfigured: false`; `POST /api/payments/webhook` fails closed (`503`) | `BLOCKED (STAGING UNAVAILABLE)` |
| Termii SMS / Resend Email | Health report | `sms.configured: false`, `email.configured: false` | `BLOCKED (STAGING UNAVAILABLE)` |
| Git Repository State | `git status` | `fatal: not a git repository (or any of the parent directories): .git` (sandbox reset wiped `.git/`; surviving source and docs intact on disk) | `DEF-P8-ENV-02 (OPEN)` |

---

## 2. Aggregate Automated Test Summary

All **51** `.test.ts` files in the repository were executed sequentially (pure unit tests plus 6 isolated sequential database/HTTP integration batches to avoid cross-suite DB contention):

| Batch | Scope | Files | Tests | Passed | Failed | Skipped | Duration |
|---|---|---:|---:|---:|---:|---:|---:|
| `pure` | Pure engines, pricing, disclosures, config, preflight | 23 | 187 | 187 | 0 | 0 | 42.25s |
| `int1a` | Admin Control Centre, campaigns, consolidation/images, delivery E2E, fulfilment lifecycle | 5 | 36 | 36 | 0 | 0 | 102.69s |
| `int1b` | Audit regression, maintenance mode, UX/availability E2E, payout engine, Phase 1 security | 5 | 36 | 36 | 0 | 0 | 114.89s |
| `int1c` | Phase 2.1 acceptance, Phase 2.2 infra, Phase 2 completion, Phase 2 foundation | 4 | 26 | 26 | 0 | 0 | 132.70s |
| `int2a` | Phase 2 remediation, Phase 3 features, Phase 3 launch gate, platform update, prelaunch audit | 5 | 30 | 30 | 0 | 0 | 172.52s |
| `int2b` | Preorder ecosystem, one-payment delivery, product upgrade QA, security audit HTTP, social verification | 5 | 20 | 20 | 0 | 0 | 211.54s |
| `int2c` | Stream A & B, variant inventory, vendor upload overhaul, wishlist notifications | 4 | 15 | 15 | 0 | 0 | 135.60s |
| **TOTAL** | **All Repository Test Suites** | **51** | **350** | **350** | **0** | **0** | **912.19s** |

### Complete Per-File Results

| Batch | Test File | Result | Duration |
|---|---|---|---:|
| `pure` | `src/db/connectionConfig.test.ts` | 7/7 PASS (0 fail, 0 skip) | 1.51s |
| `pure` | `src/lib/firebaseConfig.test.ts` | 3/3 PASS (0 fail, 0 skip) | 1.51s |
| `pure` | `src/server/governance.test.ts` | 6/6 PASS (0 fail, 0 skip) | 1.76s |
| `pure` | `src/server/phase23Preflight.test.ts` | 4/4 PASS (0 fail, 0 skip) | 3.50s |
| `pure` | `src/server/stagingPreflight.test.ts` | 5/5 PASS (0 fail, 0 skip) | 1.66s |
| `pure` | `src/utils/deliveryPricingEngine.test.ts` | 8/8 PASS (0 fail, 0 skip) | 1.82s |
| `pure` | `src/utils/deviceCondition.test.ts` | 21/21 PASS (0 fail, 0 skip) | 1.78s |
| `pure` | `src/utils/deviceSpecs.test.ts` | 4/4 PASS (0 fail, 0 skip) | 1.57s |
| `pure` | `src/utils/fulfilmentEngine.test.ts` | 9/9 PASS (0 fail, 0 skip) | 1.73s |
| `pure` | `src/utils/giftAndPaymentRequest.test.ts` | 5/5 PASS (0 fail, 0 skip) | 1.87s |
| `pure` | `src/utils/homeUiPolicy.test.ts` | 5/5 PASS (0 fail, 0 skip) | 1.75s |
| `pure` | `src/utils/marketplace.test.ts` | 49/49 PASS (0 fail, 0 skip) | 3.00s |
| `pure` | `src/utils/orderStatusUi.test.ts` | 3/3 PASS (0 fail, 0 skip) | 1.63s |
| `pure` | `src/utils/packageContents.test.ts` | 6/6 PASS (0 fail, 0 skip) | 1.56s |
| `pure` | `src/utils/preorderSourcingDelivery.test.ts` | 3/3 PASS (0 fail, 0 skip) | 1.56s |
| `pure` | `src/utils/productConfig.test.ts` | 8/8 PASS (0 fail, 0 skip) | 1.65s |
| `pure` | `src/utils/productUpgrade.test.ts` | 8/8 PASS (0 fail, 0 skip) | 1.65s |
| `pure` | `src/utils/quickView.test.ts` | 7/7 PASS (0 fail, 0 skip) | 2.00s |
| `pure` | `src/utils/realtimeUrl.test.ts` | 4/4 PASS (0 fail, 0 skip) | 1.73s |
| `pure` | `src/utils/scopeAB.test.ts` | 8/8 PASS (0 fail, 0 skip) | 1.95s |
| `pure` | `src/utils/socialVerification.test.ts` | 6/6 PASS (0 fail, 0 skip) | 1.68s |
| `pure` | `src/utils/vendorAvailabilityEngine.test.ts` | 4/4 PASS (0 fail, 0 skip) | 1.63s |
| `pure` | `src/utils/vendorUploadOverhaul.test.ts` | 4/4 PASS (0 fail, 0 skip) | 1.75s |
| `int1a` | `src/server/adminControlCentre.test.ts` | 9/9 PASS (0 fail, 0 skip) | 41.98s |
| `int1a` | `src/server/campaignEngine.test.ts` | 3/3 PASS (0 fail, 0 skip) | 2.97s |
| `int1a` | `src/server/consolidationAndImageOpt.test.ts` | 5/5 PASS (0 fail, 0 skip) | 3.14s |
| `int1a` | `src/server/deliveryMarketplaceE2E.test.ts` | 9/9 PASS (0 fail, 0 skip) | 6.45s |
| `int1a` | `src/server/fulfilmentLifecycle.test.ts` | 10/10 PASS (0 fail, 0 skip) | 48.15s |
| `int1b` | `src/server/fullAuditRegression.test.ts` | 9/9 PASS (0 fail, 0 skip) | 32.57s |
| `int1b` | `src/server/maintenanceMode.test.ts` | 4/4 PASS (0 fail, 0 skip) | 28.90s |
| `int1b` | `src/server/masterUxAndAvailabilityE2E.test.ts` | 8/8 PASS (0 fail, 0 skip) | 4.74s |
| `int1b` | `src/server/payoutEngine.test.ts` | 8/8 PASS (0 fail, 0 skip) | 3.26s |
| `int1b` | `src/server/phase1Security.test.ts` | 7/7 PASS (0 fail, 0 skip) | 45.42s |
| `int1c` | `src/server/phase21Acceptance.test.ts` | 6/6 PASS (0 fail, 0 skip) | 27.60s |
| `int1c` | `src/server/phase22Infra.test.ts` | 5/5 PASS (0 fail, 0 skip) | 25.23s |
| `int1c` | `src/server/phase2Completion.test.ts` | 8/8 PASS (0 fail, 0 skip) | 56.87s |
| `int1c` | `src/server/phase2Foundation.test.ts` | 7/7 PASS (0 fail, 0 skip) | 23.00s |
| `int2a` | `src/server/phase2Remediation.test.ts` | 5/5 PASS (0 fail, 0 skip) | 37.57s |
| `int2a` | `src/server/phase3Features.test.ts` | 8/8 PASS (0 fail, 0 skip) | 58.44s |
| `int2a` | `src/server/phase3LaunchGate.test.ts` | 7/7 PASS (0 fail, 0 skip) | 37.35s |
| `int2a` | `src/server/platformUpdateAcceptance.test.ts` | 5/5 PASS (0 fail, 0 skip) | 3.30s |
| `int2a` | `src/server/prelaunchAudit.test.ts` | 5/5 PASS (0 fail, 0 skip) | 35.86s |
| `int2b` | `src/server/preorderEcosystem.test.ts` | 7/7 PASS (0 fail, 0 skip) | 44.62s |
| `int2b` | `src/server/preorderOnePaymentDelivery.test.ts` | 1/1 PASS (0 fail, 0 skip) | 28.88s |
| `int2b` | `src/server/productUpgradeQa.test.ts` | 1/1 PASS (0 fail, 0 skip) | 27.20s |
| `int2b` | `src/server/securityAuditIntegration.test.ts` | 8/8 PASS (0 fail, 0 skip) | 75.22s |
| `int2b` | `src/server/socialVerificationAndAudit.test.ts` | 3/3 PASS (0 fail, 0 skip) | 35.62s |
| `int2c` | `src/server/streamAAndB.test.ts` | 8/8 PASS (0 fail, 0 skip) | 41.73s |
| `int2c` | `src/server/variantInventory.test.ts` | 1/1 PASS (0 fail, 0 skip) | 34.10s |
| `int2c` | `src/server/vendorUploadOverhaul.test.ts` | 1/1 PASS (0 fail, 0 skip) | 31.76s |
| `int2c` | `src/server/wishlistNotifications.test.ts` | 5/5 PASS (0 fail, 0 skip) | 28.01s |

---

## 3. Domain Report Index

1. `docs/PHASE_8_CUSTOMER_TEST_RESULTS.md` — Storefront, search, PDP disclosures, cart, gifting, responsive mobile/desktop UX, performance.
2. `docs/PHASE_8_VENDOR_TEST_RESULTS.md` — Onboarding, CAC/NIN/liveness, listing creation/variants, availability, fulfilment, payouts.
3. `docs/PHASE_8_ADMIN_TEST_RESULTS.md` — 7 RBAC roles, Maker-Checker governance, verification oversight, disputes, maintenance mode, birthday engine.
4. `docs/PHASE_8_PAYMENT_AND_LEDGER_AUDIT.md` — Bachs scenarios, webhook fail-closed behavior, commercial schedules (`2026.4`, `preorder-2026.2` = `UNVERIFIED`, mixed-cart `₦1,200` cap = `INACTIVE`), live double-entry reconciliation.
5. `docs/PHASE_8_SECURITY_TEST_REPORT.md` — Auth/RBAC/IDOR, WebSocket isolation, upload/ClamAV fail-closed & EICAR mock quarantine, headers/CORS, env findings.
6. `docs/PHASE_8_DEFECT_REGISTER.md` — Full prioritized defect register (`DEF-P8-*`) with root cause, evidence, severity, and status.

---

## 4. Production & Commercial Governance Safety Confirmation

- **Production files untouched:** `vercel.json`, `vercel.launch.json`, `render.yaml`, `public/coming-soon.html` preserved unmodified (`Jan 1 20:09`).
- **Staging isolation configs intact:** `vercel.staging.json`, `render.staging.yaml` preserved unmodified (`Jan 1 20:09`).
- **Commercial fee governance unchanged:**
  - Ready for Delivery live schedule: **`2026.4`** (Customer `0.3%`, min `₦500`, max `₦1,200`; Vendor `0.5%`, min `₦500`, max `₦1,800`).
  - Pre-order schedule: **`preorder-2026.2`** (`UNVERIFIED` — no approved Maker-Checker record in DB; Vendor `0.5%`, min `₦1,500`, max `₦3,000`; Customer `1.5%`, min `₦800`, max `₦2,000`).
  - Mixed-cart `₦1,200` customer fee cap: **`INACTIVE`**.
- **No external push, no merge into `main`, no secrets exposed.**

---

## 5. Exit Criteria to Clear `BLOCKED`

To move from `BLOCKED: REQUIRED STAGING INTEGRATION UNAVAILABLE.` to live multi-session staging acceptance sign-off:
1. Restore/verify GitHub repository synchronization outside this sandbox (`DEF-P8-ENV-02`).
2. Provision and deploy external staging services (`staging.urplug.app`, `api-staging.urplug.app`, Neon staging DB, Firebase staging Auth, Cloudflare R2, ClamAV, Bachs sandbox + webhook secret, Termii, Resend) per `docs/STAGING_OWNER_ACTION_CHECKLIST.md` (`DEF-P8-ENV-01`).
3. Re-run live 3-session Customer/Vendor/Admin acceptance smoke tests, real Bachs sandbox charge/refund/webhook tests, real ClamAV EICAR upload test, and real Termii/Resend delivery checks against `https://staging.urplug.app` and `https://api-staging.urplug.app`.
