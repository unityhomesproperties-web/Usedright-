# UrPlug Phase 3 — Governance Report, Recovery Reality & Staging Execution Status

## 1. Preorder Fee Governance Investigation (`preorder-2026.2` vs `preorder-proposed-2026.1`)

**Finding: `Approval status: UNVERIFIED`.**
Neither schedule was modified, activated, or deactivated.

### Direct Evidence Inspected
| Source | Record Found | Status / Approval Metadata |
| --- | --- | --- |
| `src/utils/preorderEngine.ts:153` | `APPROVED_PREORDER_FEE_CONFIG` (`preorder-2026.2`) | `active: true`, `approvalStatus: 'approved'`, customer `1.5%` (`₦800–₦2,000`), vendor `0.5%` (`₦1,500–₦3,000`). **No `approvedByUid`, no `approvedAt`.** |
| `src/utils/preorderEngine.ts:168` | `PROPOSED_PREORDER_FEE_CONFIG` (`preorder-proposed-2026.1`) | `active: false`, `approvalStatus: 'pending_approval'`, customer `1.5%` (`₦800–₦2,000`), vendor `0.5%` (`₦1,500–₦3,000` in TS code vs `₦1,000–₦3,000` in DB!). |
| Live DB `platform_settings.preorder_fee_config` | `preorder-proposed-2026.1` (`updated_by: "system"`, `2026-12-26T02:15:22.632Z`) | `active: false`, `approvalStatus: "pending_approval"`, `vendorFeeMinNaira: 1000`, note: *"Live orders strictly use active normal fee schedule 2026.4."* |
| Live DB `maker_checker_approvals` (`5` rows) | `4` pending `settlement_release`, `1` pending `fee_config_change` (Q4 promo `0.4%/0.9%`) | **ZERO** preorder fee approvals. |
| Live DB `platform_settings.fee_audit_log` | `1` entry (`faud-seed-1`, `2026-11-16`, `0.5%` max cap) | **ZERO** preorder fee approvals. |
| Live DB `immutable_audit_logs` | `fee_config_change_submitted/queued` & `preorder_milestone_recorded` | **ZERO** approved preorder fee schedule changes. |
| Git history | Unavailable inside container (`.git/` lost after container reset) | Cannot verify original commit author/PR approval locally until external GitHub remote exists. |

**Conclusion:** Because `active: true` in code does **not** prove owner or finance approval, and every database governance table shows `preorder-proposed-2026.1` as `pending_approval` with **zero** approvals for `preorder-2026.2`, `preorder-2026.2` is formally classified as **`Approval status: UNVERIFIED`**. Business owner sign-off is required before staging launch or production use.

---

## 2. Database & Financial Integrity Snapshot (Read-Only Cloud SQL Dev)
- `tables`: `103`, `PKs`: `103`, `FKs`: `129`, `unique`: `33`, `indexes`: `317`, `sequences`: `8`.
- `UNVALIDATED_CONSTRAINTS`: **`[]` (0 unvalidated)** — all constraints valid.
- `UNBALANCED_JOURNALS`: **`[]` (0 unbalanced)** — every journal-linked entry balances debit === credit.
- `LEGACY_UNLINKED_LEDGER_ENTRIES`: **`198`** (`journal_id IS NULL`; older pre-journal demo entries explaining total credit `₦51,989,990` / `236` rows vs debit `₦12,367,156` / `33` rows). Preserved untouched.
- Preserved historical records (untouched):
  - `payment_webhook_events`: `36` (`32` invalid HMAC, `4` unsupported envelope, `0` valid)
  - `background_jobs` (`dead_letter`): `133` (`88` `lifecycle.sweeper`, `43` `wishlist.listing_changed`, `2` `payout.daily_batch`)
  - `file_attachments` (`unscanned`): `4` (demo vendor `full-demo-usr-pre-vnd`, `2026-12-29`)
- All `38` `orders`, `22` `parent_orders`, and `269` `ledger_entries` are `is_demo=true`, `environment='development'`.

---

## 3. Container Reset & External Backup Priority
- A container reset occurred between turns and wiped `.git/` and `.recovery/` — **all** active Phase 2 / 2.1 source files survived intact on disk (`coming-soon.html`, `robots.txt`, `vercel.json`, `vercel.launch.json`, `render.yaml`, `render.staging.yaml`, `maintenanceMode.*`, `firebaseConfig.*`, `stagingPreflight.*`, `connectionConfig.*`, docs).
- The unmerged separate proposal branch (`proposal/mixed-cart-parent-cap-2026.1`) was re-created cleanly off the re-initialized local `fix/npm-lockfile-sync` baseline (keeping the proposal strictly **inactive** and **unmerged**).
- **External backup commands (run after creating a private empty GitHub repository):**
  ```bash
  git remote add origin git@github.com:<org>/urplug-marketplace.git
  git remote -v
  git push -u origin fix/npm-lockfile-sync
  git push -u origin proposal/mixed-cart-parent-cap-2026.1
  git checkout -b staging
  git push -u origin staging
  ```
  Verify remote URL, pushed branch SHAs, branch protection rules, CI green, and secret scanning immediately after pushing.
