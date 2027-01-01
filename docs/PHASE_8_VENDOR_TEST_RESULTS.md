# UrPlug Phase 8 — Vendor Test Results

**Environment:** Local Pre-Staging (`http://127.0.0.1:3000`, Cloud SQL dev DB)  
**Dev DB Snapshot (read-only):** `9` approved vendors (`seller_approved`), `5` pending vendors (`seller_pending`)  
**Live Staging Status:** `BLOCKED (STAGING UNAVAILABLE)`  
**Local Pre-Staging Status:** `PASS (LOCAL PRE-STAGING)`

---

## 1. Automated Vendor Workflow Coverage

| Vendor Area | Backing Test File(s) | Result | Verified Behavior |
|---|---|---|---|
| Onboarding, CAC-only flow, NIN HMAC, duplicate NIN guard, liveness | `src/server/adminControlCentre.test.ts` (9/9), `src/server/securityAuditIntegration.test.ts` (8/8) | `PASS (LOCAL)` | CAC-only onboarding supported; duplicate NIN rejected (`409`); static selfie endpoint deprecated (`410`); nonce replay blocked; unconfigured identity provider fails closed |
| Social verification (Instagram) & privacy | `src/utils/socialVerification.test.ts` (6/6), `src/server/socialVerificationAndAudit.test.ts` (3/3), `src/server/preorderEcosystem.test.ts` (7/7) | `PASS (LOCAL)` | Public API never leaks private Instagram verification handles or CAC data |
| Listing upload, validation, variants & availability | `src/server/vendorUploadOverhaul.test.ts` (1/1), `src/utils/vendorUploadOverhaul.test.ts` (4/4), `src/utils/vendorAvailabilityEngine.test.ts` (4/4), `src/server/variantInventory.test.ts` (1/1) | `PASS (LOCAL)` | Strict schema validation, variant stock tracking, vendor store hours/offline status, image upload rules |
| Cross-vendor ownership & collision guards | `src/server/phase1Security.test.ts` (7/7), `src/server/securityAuditIntegration.test.ts` (8/8), `src/server/phase21Acceptance.test.ts` (6/6) | `PASS (LOCAL)` | Unapproved listing activation blocked; cross-vendor overwrite/IDOR/agreement tampering blocked |
| Campaigns & vendor-funded vs platform-funded proceeds | `src/server/campaignEngine.test.ts` (3/3), `src/server/preorderEcosystem.test.ts` (7/7), `src/server/securityAuditIntegration.test.ts` (8/8) | `PASS (LOCAL)` | Campaign discount `>85%` rejected; cross-vendor & mixed ready+preorder combos blocked; non-stacking delivery discounts enforced |
| Pre-order sourcing, delays & alternative proposals | `src/server/fulfilmentLifecycle.test.ts` (10/10), `src/utils/fulfilmentEngine.test.ts` (9/9) | `PASS (LOCAL)` | Delay notices, sourcing failures queueing refund review, customer rejection of proposed alternatives escalating to admin |
| File storage & malware scan gating | `src/server/phase22Infra.test.ts` (5/5), `src/server/phase21Acceptance.test.ts` (6/6) | `PASS (LOCAL)` | `clean=200`, `pending=423`, `quarantined/infected/failed=403`; EICAR mock signature quarantined automatically; orphaned ephemeral files return honest `404` |
| Daily settlement & payout math | `src/server/payoutEngine.test.ts` (8/8) | `PASS (LOCAL)` | 0.5% default commission (min `₦500`, max `₦1,800`), 50/50 gateway fee split with zero rounding drift, `₦50` payout fee bearer modes, rolling reserve & negative liability offsets, payout hold gating |

---

## 2. Storefront Vendor Display Check (Live DOM)

Observed on desktop PDP (`Apple iPhone 15 Pro Max (Unlocked)`):
- Store header renders verified badge icon alongside `Prime Mobile Store`, city (`Lagos`), rating (`4.9 (474 sales)`), and dispatch origin (`Dispatch from: Ikorodu, Lagos State`).
- Real-time vendor store-hours widget renders cleanly (`Closed Right Now · Offline · Opens tomorrow at 10:00 AM — Accepting orders— confirmed when store reopens`).

---

## 3. Blocked Live Staging Vendor Tests

Require deployed staging + live external integrations:
- Real Cloudflare R2 persistent upload/signed-URL download across container restarts (currently `local_ephemeral_tmp`).
- Live ClamAV TCP daemon scan of real vendor KYC/device photo uploads (`CLAMAV_HOST` unset).
- Live identity verification provider (Dojah/NIN/liveness) sandbox callbacks and webhook signature validation.
- Real Bachs sandbox sub-account/payout destination onboarding and live batch settlement payout execution.
- Live Termii SMS / Resend email alerts to vendor phone/inbox on new order and dispute events.
