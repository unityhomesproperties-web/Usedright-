# UrPlug Tech Ltd. — Final Source Recovery & Backup Report

**Date:** 2027-01-01  
**Company / Product:** UrPlug Tech Ltd. — UrPlug (*Know Exactly What You’re Buying.*)  
**Workspace Root:** `/app/applet`  
**Objective:** Reconstruct a clean, verified local Git repository and durable external handoff backups from surviving Phase 4 working files after a sandbox reset wiped `.git/` and `.recovery/`.

---

## 1. Actual Workspace Inspection

All application source files, staging configurations, Coming Soon protection, commercial fee logic, build/test tooling, and Phase 2–4 documentation survived the sandbox reset intact on disk (dated `Jan 1 07:37` UTC; `bun.lock` refreshed by container tooling at `Jan 1 09:20` UTC and intentionally retained alongside `package-lock.json` per `docs/ARCHITECTURE_AND_DEPLOYMENT.md:36`).

| Area | Verified On-Disk Status |
|---|---|
| Previous `.git/` & `.recovery/` | **Absent** before reconstruction (`No such file or directory`). Old commits `4c6d988`, `52472f1`, and `3f1932c` are **not** recoverable inside this sandbox. |
| Active codebase snapshot | Intact (`379` tracked source/config/doc/asset files, `51` `.test.ts` files). |
| Build & package files | `package.json`, `package-lock.json`, `bun.lock`, `tsconfig.json`, `vite.config.ts`, `Dockerfile`, `.github/workflows/ci.yml`, `.gitignore`, `.env.example`. |
| Coming Soon protection | **Preserved intact:** `public/coming-soon.html`, `public/robots.txt`, `vercel.json` (rewrites non-API/non-static routes to `/coming-soon.html` with `X-Robots-Tag`), `src/server/maintenanceMode.ts`, `src/server/maintenanceMode.test.ts`, `docs/MAINTENANCE_MODE.md`. |
| Staging & infra configs | `vercel.launch.json`, `render.yaml` (`MAINTENANCE_MODE`), `render.staging.yaml` (`api-staging.urplug.app`), `scripts/initStagingSchema.ts` (fail-closed `APP_ENV=staging` + `DB_PROVIDER=neon` + no `SQL_HOST`), `src/db/connectionConfig.ts`, `src/server/stagingPreflight.ts`, `src/utils/realtimeUrl.ts`, `src/lib/firebaseConfig.ts`. |
| Drizzle SQL migrations | `drizzle/0001_phase2_foundation.sql` through `0004_catalogue_and_category_uploads.sql` (no `meta/_journal.json`; documented in Phase 4 report). |
| Documentation (`docs/`) | `API_INTEGRATION_INVENTORY.md`, `ARCHITECTURE_AND_DEPLOYMENT.md`, `DATABASE_MIGRATION_AND_NEON_PLAN.md`, `DATABASE_OPERATIONS_AND_RECOVERY.md`, `MAINTENANCE_MODE.md`, `PHASE_2_1_MIGRATION_AND_PROVISIONING.md`, `PHASE_3_GOVERNANCE_AND_STAGING_REPORT.md`, `PHASE_4_FINAL_COMPLETION_REPORT.md`, `SECURITY_AND_INCIDENT_RESPONSE.md`, `STAGING_ACTIVATION_AND_KEY_ROTATION.md`, `STAGING_READINESS_AND_RUNBOOK.md`, `VERCEL_RENDER_NEON_INTEGRATION_AUDIT.md`, plus `explainer-video/`. |
| Media packs | 4 expected product media packs under `public/explainer-media/*.zip`. |
| Sandbox environment vars (names only) | `APP_DIR`, `APP_URL`, `GEMINI_API_KEY`, `SQL_DB_NAME`, `SQL_HOST`, `SQL_PASSWORD`, `SQL_USER`. No external staging/GitHub credentials present. |
| Available archive/Git tools | `git`, `python3` (`zipfile`), `unzip`, `tar`, `sha256sum`. Missing: `zip`, `gh`. |

### Commercial & Production Behaviour Protection (Verified Read-Only)
- **Ready-to-Dispatch fee schedule (`2026.4`):** Unchanged.
- **Preorder fee schedule (`preorder-2026.2`):** Unchanged (`src/utils/preorderEngine.ts:150-156`); **approval status remains classified as `UNVERIFIED`** (no Maker-Checker approval record; `PROPOSED_PREORDER_FEE_CONFIG` remains `pending_approval`).
- **Mixed-cart fee implementation:** Unchanged (`src/utils/marketplace.ts` sums Ready Stock `₦1,200` + Preorder `₦2,000` = `₦3,200` on hybrid `₦500k` RTD + `₦1.2M` preorder cart, verified in `src/utils/fulfilmentEngine.test.ts:208-235`). Mixed-cart parent cap remains **inactive**.
- **Vendor fees, delivery fees, payout rules, historical financial records, production DNS/DB settings, payment credentials, and public Coming Soon mode:** Untouched.

---

## 2. Reconstructed Local Git Repository

A fresh local Git repository was initialized from the surviving working files. **This repository does NOT reproduce commit `4c6d988` (or earlier commits `52472f1` / `3f1932c`)** — it is a brand-new clean single-snapshot history.

| Item | Value |
|---|---|
| Active branch | `fix/npm-lockfile-sync` |
| Source snapshot commit (Commit 1) | `7c87220` (`7c8722012eb03695da8ede005613c89ac2531490`) — `379` tracked files |
| Report commit (`HEAD`, Commit 2) | Adds `docs/FINAL_SOURCE_RECOVERY_AND_BACKUP_REPORT.md` (`380` tracked files). Exact final commit SHA is recorded in `/app/applet/.recovery/RECOVERY_MANIFEST.txt` (cannot embed a commit's own SHA-1 inside itself). |
| External Git remote (`origin`) | **None configured** (no GitHub URL or credentials available) |
| Exclusions enforced | `.gitignore` + pre-commit staging guard blocked `.env*` (except `.env.example`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*service-account*`, `*serviceAccount*`, `*adminsdk*`, `*.dump`, `*.sql.gz`, `node_modules/`, `dist/`, `build/`, `.recovery/`, `.aistudio/`, `.playwright-cli/`, `.usedright-db.json`, `uploads/`. |

---

## 3. Mixed-Cart Proposal Branch Status (`proposal/mixed-cart-parent-cap-2026.1`)

**NOT recovered — branch was NOT recreated.**

Search across the entire workspace (filenames + content grep) confirmed zero surviving copies of the proposal files after the sandbox reset wiped `.git/` and `.recovery/`:
- **Missing:** `src/utils/mixedCartFeePolicyProposal.ts`
- **Missing:** `src/utils/mixedCartFeePolicyProposal.test.ts`
- **Missing:** `docs/MIXED_CART_FEE_POLICY_PROPOSAL.md`

No code, test, or commit history for `proposal/mixed-cart-parent-cap-2026.1` was invented or fabricated. The active branch remains free of the inactive cap logic.

---

## 4. Secret Scan Results

| Scan Scope | Tool / Pattern Set | Result |
|---|---|---|
| Working tree (excluding `node_modules/`, `dist/`, `.git/`, `.recovery/`, `.aistudio/`, lockfiles) | Stripe/Bachs `sk_live_*`/`sk_sandbox_*`/`pk_live_*`, PEM private keys, AWS `AKIA*`, GitHub `ghp_*`/`github_pat_*`, Slack `xox*`, Resend `re_*`, Google `AIza*` | **Clean** — only 2 non-secret matches (below) |
| `.env.example` | Checks for non-placeholder values on `*SECRET*`/`*KEY*`/`*PASSWORD*`/`*TOKEN*`/`DATABASE_URL` | **Clean** (`0` real values) |
| Production build `dist/` | Provider keys, private keys, `SQL_PASSWORD`, `FIREBASE_PRIVATE_KEY`, `BACHS_WEBHOOK_SECRET`, `R2_SECRET_ACCESS_KEY`, `TERMII_API_KEY`, `RESEND_API_KEY` | **Clean** (`DIST_SECRET_SCAN=CLEAN`) |
| Tracked Git files & full Git history (`git log -p --all`) | Same secret regex suite after final commit | Recorded as verified during final backup step (command output returned in summary). |

**2 Expected Non-Secret Matches:**
1. `firebase-applet-config.json:4` — Public Firebase web client `apiKey` for dev project `qualified-factor-4kpm1` (public browser identifier; staging uses separate `VITE_FIREBASE_*` overrides).
2. `src/server/stagingPreflight.test.ts:25` — Synthetic unit-test placeholder string `'-----BEGIN PRIVATE KEY-----\\ntest\\n-----END PRIVATE KEY-----'`.

---

## 5. Validation & Test Results (Executed Live on Reconstructed Tree)

Matches Phase 4 baseline **100% identically** (`51/51` test files, **`350/350`** passing tests, `0` failures, `0` skipped, `0` cancelled). No application code or commercial policy was modified.

| Check / Suite | Files | Tests | Pass | Fail | Exit Code |
|---|---:|---:|---:|---:|---:|
| `npm run build` (`vite build`) | — | — | Built in `2.02s` | 0 | 0 |
| `npx tsc --noEmit` | — | — | `0` errors | 0 | 0 |
| `npm audit --omit=dev --audit-level=high` | — | — | `0` vulnerabilities | 0 | 0 |
| `dist/` secret scan | — | — | Clean | 0 | 0 |
| Pure unit, config & preflight batch (`connectionConfig`, `firebaseConfig`, `maintenanceMode`, `stagingPreflight`, `phase22Infra`, `phase23Preflight`, `governance`, `consolidationAndImageOpt`, `payoutEngine`, `deliveryPricingEngine`, `deviceCondition`, `deviceSpecs`, `fulfilmentEngine`, `giftAndPaymentRequest`, `homeUiPolicy`, `marketplace`, `orderStatusUi`, `packageContents`, `preorderSourcingDelivery`, `productConfig`, `productUpgrade`, `quickView`, `realtimeUrl`, `scopeAB`, `socialVerification`, `vendorAvailabilityEngine`, `vendorUploadOverhaul`) | 27 | 209 | **209** | 0 | 0 |
| `src/server/phase1Security.test.ts` | 1 | 7 | **7** | 0 | 0 |
| `src/server/adminControlCentre.test.ts` | 1 | 9 | **9** | 0 | 0 |
| `src/server/campaignEngine.test.ts` | 1 | 3 | **3** | 0 | 0 |
| `src/server/fulfilmentLifecycle.test.ts` | 1 | 10 | **10** | 0 | 0 |
| `src/server/variantInventory.test.ts` | 1 | 1 | **1** | 0 | 0 |
| `src/server/vendorUploadOverhaul.test.ts` | 1 | 1 | **1** | 0 | 0 |
| `src/server/wishlistNotifications.test.ts` | 1 | 5 | **5** | 0 | 0 |
| `src/server/phase3LaunchGate.test.ts` | 1 | 7 | **7** | 0 | 0 |
| `src/server/securityAuditIntegration.test.ts` | 1 | 8 | **8** | 0 | 0 |
| `src/server/preorderEcosystem.test.ts` | 1 | 7 | **7** | 0 | 0 |
| `src/server/deliveryMarketplaceE2E.test.ts` | 1 | 9 | **9** | 0 | 0 |
| `src/server/masterUxAndAvailabilityE2E.test.ts` | 1 | 8 | **8** | 0 | 0 |
| `src/server/preorderOnePaymentDelivery.test.ts` | 1 | 1 | **1** | 0 | 0 |
| `src/server/productUpgradeQa.test.ts` | 1 | 1 | **1** | 0 | 0 |
| `src/server/socialVerificationAndAudit.test.ts` | 1 | 3 | **3** | 0 | 0 |
| `src/server/streamAAndB.test.ts` | 1 | 8 | **8** | 0 | 0 |
| `src/server/fullAuditRegression.test.ts` | 1 | 9 | **9** | 0 | 0 |
| `src/server/phase21Acceptance.test.ts` | 1 | 6 | **6** | 0 | 0 |
| `src/server/phase2Completion.test.ts` | 1 | 8 | **8** | 0 | 0 |
| `src/server/phase2Foundation.test.ts` | 1 | 7 | **7** | 0 | 0 |
| `src/server/phase2Remediation.test.ts` | 1 | 5 | **5** | 0 | 0 |
| `src/server/phase3Features.test.ts` | 1 | 8 | **8** | 0 | 0 |
| `src/server/platformUpdateAcceptance.test.ts` | 1 | 5 | **5** | 0 | 0 |
| `src/server/prelaunchAudit.test.ts` | 1 | 5 | **5** | 0 | 0 |
| **TOTAL** | **51 / 51** | **350** | **350** | **0** | **0** |

*Note:* DB-touching suites were run sequentially (1 file at a time) to avoid shared Cloud SQL lock contention.

---

## 6. External Handoff Backups (Paths & Verification)

All backup artefacts are written inside `/app/applet/.recovery/` (excluded from Git via `.gitignore`). **Download them immediately outside this sandbox — sandbox resets permanently wipe `/app/applet/.recovery/` and `/app/applet/.git/`. These backups are NOT permanently secured until copied to external storage.**

| Artefact | Exact Path | Verification Method |
|---|---|---|
| Git Bundle (`fix/npm-lockfile-sync` only; proposal branch not recovered) | `/app/applet/.recovery/urplug-fix-npm-lockfile-sync.bundle` | `git bundle verify` |
| Complete Source ZIP (all 380 tracked files, excluding `.git/`, `.recovery/`, `node_modules/`, `dist/`, secrets) | `/app/applet/.recovery/urplug-source-handoff.zip` | `unzip -t` + file count check |
| Recovery Manifest (final `HEAD` SHA, base SHA, branch status, missing proposal files, checksums) | `/app/applet/.recovery/RECOVERY_MANIFEST.txt` | Readable plain text |
| SHA-256 Checksums File | `/app/applet/.recovery/SHA256SUMS.txt` | `sha256sum -c .recovery/SHA256SUMS.txt` |

Because a file committed inside Git cannot contain the checksum of a bundle/ZIP built after that commit, exact SHA-256 checksums and final `HEAD` commit hash are written into `/app/applet/.recovery/SHA256SUMS.txt` and `/app/applet/.recovery/RECOVERY_MANIFEST.txt` and reported in the final delivery message.

---

## 7. External GitHub Push Commands (Owner Execution)

Once you create a **private** GitHub repository (do **not** make it public) and download `/app/applet/.recovery/urplug-fix-npm-lockfile-sync.bundle` to your local machine:

```bash
# 1. Verify the downloaded bundle checksum & integrity locally
sha256sum -c SHA256SUMS.txt
git bundle verify urplug-fix-npm-lockfile-sync.bundle

# 2. Restore repository locally from the bundle
git clone urplug-fix-npm-lockfile-sync.bundle urplug
cd urplug
git checkout fix/npm-lockfile-sync

# 3. Point origin to your private GitHub repository and push
git remote set-url origin https://github.com/<ORG>/<PRIVATE_REPO>.git
git push -u origin fix/npm-lockfile-sync

# Note: proposal/mixed-cart-parent-cap-2026.1 was NOT recovered in this sandbox.
# Do NOT push or create that branch until/unless the original files are recovered
# from an external copy or freshly re-authored on a separate branch.
```

*(If pushing from inside a persistent clone directly instead of the bundle: replace step 2 with `git remote add origin https://github.com/<ORG>/<PRIVATE_REPO>.git && git push -u origin fix/npm-lockfile-sync`.)*

---

## 8. Outstanding Owner Actions

1. **Download `/app/applet/.recovery/*` immediately** outside this sandbox before another reset occurs, verify `sha256sum -c`, and store off-sandbox.
2. **Create a private GitHub repository**, push `fix/npm-lockfile-sync`, and enable branch protection.
3. **Locate or re-author the missing `proposal/mixed-cart-parent-cap-2026.1` files** externally if still needed (`src/utils/mixedCartFeePolicyProposal.ts`, `.test.ts`, `docs/MIXED_CART_FEE_POLICY_PROPOSAL.md`).
4. **Provision external staging infrastructure** per `docs/PHASE_4_FINAL_COMPLETION_REPORT.md` Section 11 (empty Neon staging DB via `scripts/initStagingSchema.ts`, Render `render.staging.yaml`, Vercel `vercel.launch.json`, DNS, separate staging Firebase project, Bachs sandbox, R2, ClamAV, Termii, Resend).
5. **Formalize `preorder-2026.2` commercial approval** via Maker-Checker (`UNVERIFIED` until approved) and decide on `mixed-cart-parent-cap-2026.1` before production launch.
6. **Keep `https://urplug.app` on Coming Soon maintenance mode** until staging 3-session live validation and owner approvals are complete.
