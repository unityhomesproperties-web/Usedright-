# UrPlug Phase 8 — Security Test Report

**Environment:** Local Pre-Staging (`http://127.0.0.1:3000`, Cloud SQL dev DB) + External Host Probes  
**Live Staging Status:** `BLOCKED (STAGING UNAVAILABLE)`  
**Local Security Verification:** `PASS (LOCAL PRE-STAGING)` (with 1 low dev-only secret-length finding + unprovisioned external ClamAV/staging note)

---

## 1. Automated Security Verification Summary

| Security Domain | Backing Test File(s) | Result | Key Controls Verified |
|---|---|---|---|
| Production Demo Isolation | `src/server/phase1Security.test.ts` (7/7), `src/server/securityAuditIntegration.test.ts` (8/8) | `PASS (LOCAL)` | `demo-login`, demo checkout, and state reset unconditionally disabled in production mode |
| Auth, Registration & Session Revocation | `src/server/securityAuditIntegration.test.ts` (8/8) | `PASS (LOCAL)` | Reserved demo/owner email registration blocked; revoked sessions return `401` |
| RBAC & Maker-Checker Governance | `src/server/phase1Security.test.ts` (7/7), `src/server/adminControlCentre.test.ts` (9/9), `src/server/securityAuditIntegration.test.ts` (8/8) | `PASS (LOCAL)` | Super Admin-only fee governance, second-approver check, Support & Auditor boundaries |
| IDOR & Cross-Vendor Ownership | `src/server/phase21Acceptance.test.ts` (6/6), `src/server/phase1Security.test.ts` (7/7), `src/server/securityAuditIntegration.test.ts` (8/8) | `PASS (LOCAL)` | Cross-customer, customer->vendor, cross-vendor listing edit/overwrite, and unauth admin oversight blocked |
| Payment Tampering & Webhook Integrity | `src/server/phase1Security.test.ts` (7/7), `src/server/securityAuditIntegration.test.ts` (8/8), `src/server/payoutEngine.test.ts` (8/8) | `PASS (LOCAL)` | Client price tampering & underpayment blocked; invalid Bachs (`401`/`503`) and identity (`401`) webhook signatures rejected |
| Identity & IMEI Cryptography | `src/server/adminControlCentre.test.ts` (9/9), `src/server/securityAuditIntegration.test.ts` (8/8), `src/server/payoutEngine.test.ts` (8/8) | `PASS (LOCAL)` | AES-256-GCM IMEI encryption + deterministic normalized hash; NIN HMAC; duplicate NIN `409`; nonce replay blocked; unconfigured identity provider fails closed |
| Gift Recipient Privacy | `src/server/phase21Acceptance.test.ts` (6/6) | `PASS (LOCAL)` | `rtok` hash matching, financials stripped, timeline leaks redacted, delivery PIN hidden from purchaser |
| WebSocket Security & Isolation | `src/server/phase21Acceptance.test.ts` (6/6), `src/server/preorderEcosystem.test.ts` (7/7) | `PASS (LOCAL)` | Rejects unauth, `?token=`, forged `Origin`, and ticket replay; isolates 2 customers & 2 vendors; allows reconnect |
| File Upload & Malware Scan Gating | `src/server/phase22Infra.test.ts` (5/5), `src/server/phase21Acceptance.test.ts` (6/6) | `PASS (LOCAL)` | EICAR mock signature -> `quarantined` (`403`); `pending` -> `423`; `clean` -> `200`; oversized/malformed/timeout/unavailable fail closed |
| Staging Preflight Guardrails | `src/server/stagingPreflight.test.ts` (5/5), `src/server/phase23Preflight.test.ts` (4/4) | `PASS (LOCAL)` | Blocks `sk_live_` keys, missing `BACHS_WEBHOOK_SECRET`, and unset `CLAMAV_HOST` |
| Public API Data Minimization | `src/server/preorderEcosystem.test.ts` (7/7) | `PASS (LOCAL)` | Private Instagram verification handles and CAC documents excluded from public endpoints |

---

## 2. Live HTTP Security Probes (`http://127.0.0.1:3000` & `urplug.app`)

| Probe | Target | Observed Result | Assessment |
|---|---|---|---|
| Unauth Admin Overview | `GET /api/admin/overview` | `HTTP 401` | `PASS` (fail-closed) |
| Unauth Admin Vendors | `GET /api/admin/vendors` | `HTTP 401` | `PASS` (fail-closed) |
| Forged Bachs Webhook | `POST /api/payments/webhook` (invalid signature) | `HTTP 503` | `PASS` (fail-closed because `BACHS_WEBHOOK_SECRET` unset in sandbox) |
| Cross-Site CORS Check | `GET /api/state` (`Origin: https://evil.example`) | No `Access-Control-Allow-Origin` header emitted | `PASS` |
| Response Security Headers | `GET /api/state` | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, CSP header present | `PASS` |
| Production Coming Soon Headers | `https://www.urplug.app/` | `x-frame-options: DENY`, `x-robots-tag: noindex, nofollow, noarchive, nosnippet` | `PASS` |
| Local OTP HMAC Strength | `GET /api/health` | `otpHmacStatus: "weak_length"` (dev env only; secret value not printed) | `DEF-P8-SEC-01 (LOW, DEV ONLY)` |

---

## 3. Blocked Live Staging Security Tests

Require deployed staging + live services:
- Live ClamAV daemon EICAR TCP scan (`CLAMAV_HOST` unset; mock scanner tested locally only).
- Real Dojah/NIN webhook replay & TLS certificate pinning against `api-staging.urplug.app`.
- Real Bachs sandbox `X-Bachs-Signature-V2` signed webhook delivery and replay test.
- Live Vercel staging `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` and CSP verification on `https://staging.urplug.app`.
- External DAST / rate-limit stress test against staging reverse proxy (do NOT run against production `urplug.app`).
