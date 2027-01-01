# UrPlug Phase 8 — Admin & Governance Test Results

**Environment:** Local Pre-Staging (`http://127.0.0.1:3000`, Cloud SQL dev DB)  
**Dev DB Snapshot (read-only):** `13` admin accounts (`admin`), `51` orders, `103` public tables  
**Live Staging Status:** `BLOCKED (STAGING UNAVAILABLE)`  
**Local Pre-Staging Status:** `PASS (LOCAL PRE-STAGING)`

---

## 1. Automated Admin Control Centre & Governance Coverage

| Admin Area | Backing Test File(s) | Result | Verified Behavior |
|---|---|---|---|
| 7 RBAC roles & separation of duties | `src/server/adminControlCentre.test.ts` (9/9), `src/server/securityAuditIntegration.test.ts` (8/8) | `PASS (LOCAL)` | Support role blocked from Birthday Rewards/Broadcast/Settlement; Auditor blocked from mutations; unauthenticated admin endpoints return `401` |
| Super Admin fee governance & Maker-Checker | `src/server/governance.test.ts` (6/6), `src/server/phase1Security.test.ts` (7/7), `src/server/phase21Acceptance.test.ts` (6/6) | `PASS (LOCAL)` | Maker cannot approve own change; second approver enforced server-side; non-Super-Admin blocked |
| Pre-order oversight & DB metrics | `src/server/preorderEcosystem.test.ts` (7/7), `src/server/phase2Completion.test.ts` (8/8) | `PASS (LOCAL)` | Real DB metrics returned to authenticated admins; unauthenticated oversight blocked |
| Maintenance mode & safe bypasses | `src/server/maintenanceMode.test.ts` (4/4) | `PASS (LOCAL)` | Maintenance toggle keeps health checks, webhooks (`/api/payments/webhook`, `/api/webhooks/identity`), and Coming Soon assets accessible |
| Disputes, refunds & sourcing-failure escalation | `src/server/fulfilmentLifecycle.test.ts` (10/10), `src/server/phase2Remediation.test.ts` (5/5) | `PASS (LOCAL)` | Rejected alternatives & sourcing failures queue `refund_requests` retaining Maker-Checker finance approval before payout |
| Birthday engine (`Africa/Lagos`) | `src/server/adminControlCentre.test.ts` (9/9) | `PASS (LOCAL)` | `Africa/Lagos` date matching and Feb 29 non-leap year handling verified |
| Launch gate, staging preflight & archived listings | `src/server/phase3Features.test.ts` (8/8), `src/server/phase3LaunchGate.test.ts` (7/7), `src/server/prelaunchAudit.test.ts` (5/5), `src/server/stagingPreflight.test.ts` (5/5), `src/server/phase23Preflight.test.ts` (4/4), `src/server/phase22Infra.test.ts` (5/5) | `PASS (LOCAL)` | Archived test listings hidden from customers but preserved for owner/admin; staging preflight fails closed on live keys or missing secrets |

---

## 2. Live Database Governance Snapshot (Read-Only)

Queried directly from `maker_checker_approvals`:

| `action_type` | `status` | `target_id` | Count |
|---|---|---|---:|
| `fee_config_change` | `pending` | `fee_config` | 1 |
| `settlement_release` | `pending` | `hold-128` | 1 |
| `settlement_release` | `pending` | `hold-1796744547097-0` | 1 |
| `settlement_release` | `pending` | `hold-1797583317827-0` | 2 |

- **Confirmed:** Zero approved Maker-Checker record exists for `preorder-2026.2`; **`preorder-2026.2` remains `UNVERIFIED`**.
- **Unauthenticated Admin Route Probes (Local Server):**
  - `GET /api/admin/overview` -> `HTTP 401` (fail-closed)
  - `GET /api/admin/vendors` -> `HTTP 401` (fail-closed)

---

## 3. Blocked Live Staging Admin Tests

Require deployed staging (`https://staging.urplug.app` + live external integrations):
- Independent live browser session login as Admin with Firebase staging custom claims / service account.
- Live WebSocket admin notification fan-out across Render TLS (`wss://api-staging.urplug.app/ws`).
- Live Maker-Checker dual-account approval workflow triggering real Bachs sandbox settlement release.
