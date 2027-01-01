# UrPlug Staging End-to-End Test Report

**Target URLs:** `https://staging.urplug.app` | `https://api-staging.urplug.app` | `wss://api-staging.urplug.app/ws`  
**Overall Live Staging E2E Status:** **`NOT YET EXECUTED (BLOCKED PENDING DEPLOYMENT)`**  

> **Strict Honesty Note:** Local automated tests and builds passing do **not** equal live staging browser E2E verification. No external staging environment is deployed yet, so every live staging check below is honestly marked **`PENDING`**.

---

## 1. Local Automated Baseline (Pre-Deployment — Verified)

These checks **did** run locally against the repository on `staging-infrastructure`:

| Check / Suite | Scope | Status | Exact Result |
|---|---|---|---|
| `npx tsc --noEmit` | Full TypeScript typecheck | **PASS** | Exit `0` |
| `npm run build` | Production Vite build (`dist/`) | **PASS** | 1,783 modules, `1.97s` |
| `dist/` secret scan | Forbidden key/token marker check | **PASS** | `CLEAN` |
| `npm audit --omit=dev --audit-level=high` | Production dependency audit | **PASS** | `0` vulnerabilities |
| `NIN_ENCRYPTION_SECRET` crypto check | AES-256-GCM round-trip + key sensitivity | **PASS** | `NIN_ENCRYPTION_SECRET_ROUNDTRIP=PASS` |
| Staging & Security Unit/Integration Tests (8 files) | `connectionConfig`, `firebaseConfig`, `realtimeUrl`, `stagingPreflight`, `phase22Infra`, `phase23Preflight`, `maintenanceMode`, `governance` | **PASS** | **38/38 passed, 0 failed** |
| `src/server/fullAuditRegression.test.ts` | Full audit security & WS regression suite | **PASS** | **9/9 passed, 0 failed** |
| `scripts/stagingPreflight.ts --mode=staging` | Env readiness gate (sandbox) | **FAIL-CLOSED (Expected)** | Exit `1`, `13` blockers (missing staging creds) |
| `evaluateStagingReadiness(process.env)` | Isolation gate (sandbox) | **FAIL-CLOSED (Expected)** | `readyForStaging: false`, `7` blockers, `4` warnings |
| `src/utils/marketplace.test.ts` | Fee schedule `2026.4`, cart totals, mixed-cart behavior | **PASS** | **49/49 passed, 0 failed** |
| `src/utils/fulfilmentEngine.test.ts` | Fulfilment state transitions & delivery pricing | **PASS** | **9/9 passed, 0 failed** |
| `src/server/preorderEcosystem.test.ts` | Preorder lifecycle (`preorder-2026.2` intact, unapproved) | **PASS** | **7/7 passed, 0 failed** |
| `src/server/securityAuditIntegration.test.ts` | IDOR, RBAC, webhook signature, auth bypass, ledger integrity | **PASS** | **8/8 passed, 0 failed** |
| `src/server/phase3LaunchGate.test.ts` | Launch gates, isolation, failure handling | **PASS** | **7/7 passed, 0 failed** |
| `src/server/phase2Completion.test.ts` | End-to-end backend completion workflows | **PASS** | **8/8 passed, 0 failed** |
| Local browser inspection (`playwright-cli` on `127.0.0.1:3000`) | 1440×900 storefront load, console, DOM | **PASS (local dev only)** | `0` errors, `0` warnings; `staging.urplug.app` still `HTTP 000` |
| Phase 4 Full Baseline *(prior report)* | Complete 51-file API/DB/unit suite | **PASS (Historical)** | `51/51` files, `350/350` tests, balanced ledger (`docs/PHASE_4_FINAL_COMPLETION_REPORT.md`) |

---

## 2. Live Staging Verification Checklist (Execute After Deployment)

Run **3 isolated browser sessions** (e.g., Chrome Profile 1 = Customer, Incognito/Profile 2 = Vendor, Profile 3 = Admin) against `https://staging.urplug.app` with staging Deployment Protection unlocked. Record exact date, tester initials, HTTP statuses, and evidence IDs (no passwords/tokens/PII).

### A. Infrastructure, Health & Protection
| ID | Test Case | Expected Result | Live Status |
|---|---|---|---|
| A1 | `GET https://urplug.app` & `https://www.urplug.app` | Still shows Coming Soon untouched. | PENDING |
| A2 | Visit `https://staging.urplug.app` signed out of Vercel | Blocked by Vercel Deployment Protection; `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` header present. | PENDING |
| A3 | `GET https://api-staging.urplug.app/api/health/ready` | `HTTP 200`, `ready: true`, `database: "connected"`, `environment: "staging"`. | PENDING |
| A4 | `GET https://api-staging.urplug.app/api/health` | `demoModeAllowed: false`, `bachsKeyMode: "sandbox"`, `objectStorageActive: true`, `antivirusConfigured: true`, `serviceAccountConfigured: true`, `email.configured: true`, `sms.configured: true`. | PENDING |
| A5 | Check Neon `urplug-staging` row counts before creating accounts | `users = 0`, `orders = 0`, `ledger_entries = 0`, `drizzle.__drizzle_migrations` present, `103` public tables. | PENDING |
| A6 | Inspect browser console + Network on load | Zero CSP violations, zero calls to `api.urplug.app` or `qualified-factor-4kpm1`, zero JS errors. | PENDING |
| A7 | Check GitHub Actions CI on `staging-infrastructure` | Workflow `UrPlug CI` green. | PENDING |

### B. Session 1 — Customer Journey
| ID | Test Case | Expected Result | Live Status |
|---|---|---|---|
| B1 | Register new Customer via Firebase Email/Password | Account created in staging Firebase project; verification email accepted via Resend (`staging@urplug.app`). | PENDING |
| B2 | Sign in + verify WebSocket connects | Single-use `POST /api/auth/ws-ticket` succeeds; `wss://api-staging.urplug.app/ws?ticket=wst_...` stays open (`101 Switching Protocols`). | PENDING |
| B3 | Browse catalog & add Vendor listing to cart | Totals match active commercial rule `2026.4` (no unexpected fee change). | PENDING |
| B4 | Checkout via **Bachs Sandbox** card/transfer | Redirects to Bachs sandbox checkout; `returnUrl` lands on `https://staging.urplug.app/?payment=bachs_return&ref=...`. | PENDING |
| B5 | Confirm signed Bachs webhook processed | `POST /api/payments/webhook` accepted (`HTTP 200`); duplicate webhook replay is idempotent (no double ledger post). | PENDING |
| B6 | Verify double-entry ledger balance for order | `SUM(credits) === SUM(debits)` on order journals in Neon staging. | PENDING |
| B7 | Receive order notification email (Resend) & SMS (Termii) | Handset/inbox confirms receipt (sandbox/test recipient only). | PENDING |
| B8 | Handover PIN confirmation | Valid PIN completes order; invalid PIN rejected and rate-limited. | PENDING |

### C. Session 2 — Vendor Journey
| ID | Test Case | Expected Result | Live Status |
|---|---|---|---|
| C1 | Register/onboard Vendor account | Stored in Neon staging DB with `nin_status = 'not_started'`. | PENDING |
| C2 | Upload clean JPEG/PNG product & KYC image | Stored in Cloudflare R2 `urplug-staging-uploads` (`s3:...` key); ClamAV returns `clean`. | PENDING |
| C3 | Upload **EICAR** test signature file | ClamAV detects `Eicar-Signature`, persists `scan_status = 'quarantined'`, writes immutable audit log, blocks download. | PENDING |
| C4 | Verify cross-vendor ownership block | Vendor cannot edit/attach another vendor's `fileAttachmentId` (`HTTP 403`). | PENDING |
| C5 | Publish listing → verify real-time push to Customer tab | Customer receives `listing.updated` over `/ws` without manual refresh. | PENDING |
| C6 | Submit Vendor bank payout details | NUBAN lookup via Bachs sandbox; bank digits encrypted with `DELIVERY_PIN_ENCRYPTION_SECRET` and masked in UI. | PENDING |

### D. Session 3 — Admin & Security Controls
| ID | Test Case | Expected Result | Live Status |
|---|---|---|---|
| D1 | Admin login with staging RBAC role | Department permissions enforced; non-admin hits `HTTP 403` on admin routes. | PENDING |
| D2 | Approve vendor KYC & verify audit log | Immutable audit record written with actor ID, timestamp, and reason. | PENDING |
| D3 | Cross-site WebSocket Origin rejection | Upgrade to `wss://api-staging.urplug.app/ws` with `Origin: https://evil.example` returns `HTTP 403`. | PENDING |
| D4 | Forged Bachs webhook signature | `POST /api/payments/webhook` with bad HMAC returns `HTTP 401` and logs `invalid_signature`. | PENDING |
| D5 | Production origin isolation check | Request from `Origin: https://urplug.app` receives no `Access-Control-Allow-Origin` header on `api-staging.urplug.app`. | PENDING |
| D6 | Private file access without auth / wrong user | `/api/files/:id` for KYC/private case doc returns `HTTP 401` / `403`. | PENDING |
| D7 | **Restart Persistence Test** | Manually restart `urplug-marketplace-staging` in Render → confirm created user, listing, order, ledger journal, R2 uploaded file, and audit log all persist intact. | PENDING |
| D8 | Background job worker heartbeat | Confirm 60s PG-backed worker processes `lifecycle.sweeper` / `wishlist.sweeper` cleanly with zero stuck locks. | PENDING |
| D9 | Verify staging DB has **zero** live keys or prod data | Confirm no `sk_live_*`, no prod emails, no demo `@usedright.demo` accounts. | PENDING |

---

## 3. Sign-Off Gate

Staging moves to **`READY FOR STAGING TESTING` / Signed Off** only when:
- All **A1–A7**, **B1–B8**, **C1–C6**, and **D1–D9** record **`PASS`** with evidence.
- Zero `blocker` items remain in `scripts/stagingPreflight.ts --mode=staging` or `evaluateStagingReadiness`.
- Commercial fee approvals (`preorder-2026.2` Maker-Checker record and any mixed-cart cap decision) are tracked separately before any **production** launch decision.
