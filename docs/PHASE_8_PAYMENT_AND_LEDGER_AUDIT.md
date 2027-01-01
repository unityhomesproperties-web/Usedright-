# UrPlug Phase 8 — Payment & Double-Entry Ledger Audit

**Environment:** Local Pre-Staging (`http://127.0.0.1:3000`, Cloud SQL dev DB)  
**Live Staging / Bachs Sandbox Status:** `BLOCKED (STAGING UNAVAILABLE)`  
**Local Math, Idempotency & Double-Entry Reconciliation:** `PASS (LOCAL PRE-STAGING)`

---

## 1. Commercial Fee Governance Status (Verified Unchanged)

Verified directly in source (`src/utils/marketplace.ts`, `src/utils/preorderEngine.ts`, `src/server/governance.ts`, `src/server/legalDocuments.ts`) and `maker_checker_approvals` table:

| Schedule / Policy | Version | Customer Fee | Vendor Fee | Governance Status |
|---|---|---|---|---|
| Ready for Delivery (Active) | `2026.4` | `0.3%`, min `₦500`, max `₦1,200` | `0.5%`, min `₦500`, max `₦1,800` | **ACTIVE (Preserved)** |
| Pre-order (Proposed / Isolated) | `preorder-2026.2` | `1.5%`, min `₦800`, max `₦2,000` | `0.5%`, min `₦1,500`, absolute max `₦3,000` | **`UNVERIFIED`** (no approved Maker-Checker record) |
| Mixed-Cart `₦1,200` Customer Cap | N/A | `₦1,200` cross-lane cap | N/A | **`INACTIVE`** (preserved disabled) |

No commercial fee rule, clamp, or governance policy was modified during Phase 8.

---

## 2. Live Double-Entry Ledger Reconciliation (Post-Test Snapshot)

Queried read-only after executing all **51 / 51** test suites:

| Reconciliation Check | Rows / Count | Total Debits | Total Credits | Unbalanced | Status |
|---|---:|---:|---:|---:|---|
| `ledger_entries` (journal-linked, `journal_id IS NOT NULL`) | 155 entries across 69 journals | `₦20,569,912` | `₦20,569,912` | **0** | **`PASS (EXACT BALANCE)`** |
| `ledger_journals` table | 147 journals | `₦36,543,312` | `₦36,543,312` | **0** | **`PASS (EXACT BALANCE)`** |
| Delta vs pre-test baseline (`134` linked rows, `₦18,617,860`) | +21 linked entries | `+₦1,952,052` | `+₦1,952,052` | **0** | **`PASS (TEST WRITES BALANCED)`** |
| `ledger_entries` unlinked legacy rows (`journal_id IS NULL`) | 198 rows | N/A (unlinked legacy) | N/A | N/A | `INFO (DEF-P8-FIN-01)` |

- Total `orders` rows: `51` (pre-test: `50`).
- Zero unbalanced journals detected across all linked entries and `ledger_journals`.

---

## 3. Payment Engine & Bachs Scenario Status

Because `BACHS_API_KEY` and `BACHS_WEBHOOK_SECRET` are **not configured** in this sandbox (`bachsConfigured: false`), every live Bachs sandbox scenario is honestly marked `BLOCKED (STAGING UNAVAILABLE)` while local unit/HTTP-mocked guardrails are separated clearly:

| # | Payment / Bachs Scenario | Local Pre-Staging | Live Bachs Sandbox | Evidence |
|---|---|---|---|---|
| 1 | Authoritative server quote & price-tampering block | `PASS (LOCAL)` | `BLOCKED` | `phase1Security.test.ts`, `securityAuditIntegration.test.ts` |
| 2 | Underpayment guard at checkout verification | `PASS (LOCAL)` | `BLOCKED` | `securityAuditIntegration.test.ts` (`amount: 1000` rejected) |
| 3 | Payment initialize idempotency & verify ownership | `PASS (LOCAL)` | `BLOCKED` | `phase1Security.test.ts` |
| 4 | Webhook HMAC verification (`X-Bachs-Signature-V2`) | `PASS (LOCAL)` | `BLOCKED` | `payoutEngine.test.ts` + live forged `POST /api/payments/webhook` -> **`HTTP 503` (fail-closed)** |
| 5 | Forged webhook signature rejection (`401` when secret set) | `PASS (LOCAL)` | `BLOCKED` | `securityAuditIntegration.test.ts` |
| 6 | Gateway processing fee 50/50 split (odd/even zero drift) | `PASS (LOCAL)` | `BLOCKED` | `payoutEngine.test.ts` |
| 7 | `₦50` payout fee bearer (`vendor`, `platform`, `shared`) | `PASS (LOCAL)` | `BLOCKED` | `payoutEngine.test.ts` |
| 8 | Vendor commission clamps (`0.5%`, `₦500`–`₦1,800`) | `PASS (LOCAL)` | `BLOCKED` | `payoutEngine.test.ts`, `phase21Acceptance.test.ts` |
| 9 | Preorder fee isolation (`preorder-2026.2` kept separate) | `PASS (LOCAL)` | `BLOCKED` | `preorderEcosystem.test.ts` |
| 10 | Mixed-cart ready vs preorder separation | `PASS (LOCAL)` | `BLOCKED` | `phase21Acceptance.test.ts`, `fulfilmentLifecycle.test.ts` |
| 11 | Payout hold eligibility (delivery + 24h + 0 disputes) | `PASS (LOCAL)` | `BLOCKED` | `payoutEngine.test.ts` |
| 12 | Rolling reserve & negative liability batch offset | `PASS (LOCAL)` | `BLOCKED` | `payoutEngine.test.ts` |
| 13 | Sourcing failure -> queued `refund_requests` + Maker-Checker | `PASS (LOCAL)` | `BLOCKED` | `fulfilmentLifecycle.test.ts` |
| 14 | Vendor-funded vs platform-funded discount proceeds | `PASS (LOCAL)` | `BLOCKED` | `preorderEcosystem.test.ts` |
| 15 | Live Bachs card / bank-transfer / webhook replay | `NOT RUN LOCALLY` | `BLOCKED` | Requires `sk_sandbox_*` + `BACHS_WEBHOOK_SECRET` |
| 16 | Live Bachs refund / reversal & payout settlement transfer | `NOT RUN LOCALLY` | `BLOCKED` | Requires Bachs sandbox account |
