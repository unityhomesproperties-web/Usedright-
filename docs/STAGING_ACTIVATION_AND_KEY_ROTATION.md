# UrPlug Phase 2.3 — Controlled Staging Activation, Key Rotation & Recovery Runbook

## 1. Source-Control Baseline & Rollback Procedure
- **Authoritative workspace directory:** `/app/applet`
- **Phase 2.2 baseline artifacts preserved in `/tmp`:**
  - Manifest: `/tmp/urplug-phase21-baseline.sha256` (`184` files)
  - Rollback archive: `/tmp/urplug-phase21-baseline.tar.gz` (`2.9M`, excludes `node_modules`, `dist`, `.aistudio`, `.playwright-cli`, `.env`)
- **Rollback steps (if required):**
  1. Confirm target archive integrity: `sha256sum -c /tmp/urplug-phase21-baseline.sha256`
  2. Extract into a clean directory (`tar -xzf /tmp/urplug-phase21-baseline.tar.gz -C /tmp/urplug-rollback-verify`) before replacing any live files.
  3. Never delete `.git` or overwrite verified baseline archives.
  4. Never push to a remote repository without explicit founder/engineering authorisation.

## 2. Cryptographic Secret Generation & Zero-Downtime Key Rotation
Generate every secret inside the deployment platform's approved secret manager (Render Secret Files / GCP Secret Manager / Vault) — never commit or paste values into chat or tickets.

```bash
# Example generation commands (run locally in a private terminal; store in secret manager):
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Rotation Procedures (Preserving Existing Encrypted Records)
1. **`OTP_HMAC_SECRET`**:
   - Short-lived OTPs expire in 10 minutes; rotating invalidates only active pending OTP challenges.
   - Replace with a 64+ hex char random secret (`configured_strong` status on `/api/health`).
   - Communicate maintenance window if rotating during active checkout traffic.
2. **`DELIVERY_PIN_ENCRYPTION_SECRET`** (encrypts `pinv1:` handover PINs and `bankv1:` pending bank numbers using AES-256-GCM):
   - Before rotating in production with active undelivered orders: add dual-key decrypt fallback (`DELIVERY_PIN_ENCRYPTION_SECRET_PREVIOUS`), deploy, re-encrypt active `pinv1:`/`bankv1:` rows inside a transaction, verify decrypt count matches 100%, then remove the previous key.
   - Note: `src/server/pinCrypto.ts` currently supports a single active key (falling back to `IMEI_ENCRYPTION_SECRET`, `NIN_ENCRYPTION_SECRET`, `AUTH_SECRET` if unset). Configure dedicated `DELIVERY_PIN_ENCRYPTION_SECRET` from Day 1 before real orders are accepted.
3. **`IMEI_ENCRYPTION_SECRET`** (encrypts `v1:` device IMEI/serial payloads and HMAC hashes):
   - Use dual-key read + transactional backfill before retiring an old key so warranty/stolen-device lookups remain intact.
4. **`BACHS_WEBHOOK_SECRET`**:
   - Coordinate rotation in Bachs dashboard: update staging/production secret manager, redeploy immediately, and verify a signed test webhook returns HTTP `200` (and stale/invalid signatures return HTTP `401`).
5. **`FIREBASE_PRIVATE_KEY`**, **`RESEND_API_KEY`**, **`TERMII_API_KEY`**, **`R2_SECRET_ACCESS_KEY`**:
   - Create new key/token in provider console, deploy new secret, verify live health/canary call, then revoke old key.

## 3. Orphaned Catalogue Attachment Recovery Brief (No Fabrication / No Deletion)
Four historical `public_catalog` metadata rows remain preserved in `file_attachments` for active listing **`dev-1796995967208-540`** (`Apple iPhone 14 Pro Max`, `vendor-1`, `owner_uid: 'vendor-prime-uid'`), whose binaries were lost from ephemeral `/tmp/urplug-uploads`:
- `fil-1796995758608-037cbeab` (`image/png`, `742,874` bytes, `2026-12-11T13:29:18Z`)
- `fil-1796995764233-3409e7be` (`image/png`, `329,831` bytes, `2026-12-11T13:29:24Z`)
- `fil-1796995770003-d75296b0` (`image/jpeg`, `74,172` bytes, `2026-12-11T13:29:30Z`)
- `fil-1796995776223-51918277` (`image/jpeg`, `14,004` bytes, `2026-12-11T13:29:36Z`)

**Coordination action (Operations + `vendor-1`):**
1. Do **not** fabricate replacement stock images or silently delete these 4 DB rows.
2. Once Cloudflare R2/S3 is active in staging/production, request original device photos from `vendor-1` via the Vendor Portal.
3. Re-upload through the live R2 + ClamAV pipeline and confirm HTTP `200` + `scan_status: 'clean'` + persistence across restart/redeploy.

## 4. Database Backup & Recovery Requirements (Staging Sign-Off Gate)
The container lacks `pg_dump`, `pg_restore`, and `psql`, and role `ai_studio_app_user` has `rolsuper=false`, `rolcreatedb=false`, `rolcreaterole=false`, `rolreplication=false`.
Before staging sign-off, the DBA/Cloud Ops owner must:
1. Enable automated daily snapshots + PITR on the managed PostgreSQL 15+ instance (note: current dev server runs PostgreSQL 18.7).
2. Run `pg_dump --format=custom --no-owner --file=urplug_staging.dump "$DATABASE_URL"` and record file size, duration, and SHA-256 checksum.
3. Restore with `pg_restore --no-owner --dbname="$ISOLATED_RESTORE_DATABASE_URL" urplug_staging.dump` into a **separate isolated staging database** (never production).
4. Verify all `91` tables, `281` indexes, `1,258` constraints, `8` sequences, role grants, ledger totals (`210` demo / `0` live in current snapshot), `133` historical `dead_letter` jobs, orders, listings (`85` total / `83` active / `2` archived), vendors (`9`), legal CMS (`10` draft docs), and file metadata (`4` rows).

## 5. Bachs Processing Split Commercial Approval Record (NOT APPROVED)
- **Live fee schedule (`2026.4`, unchanged):**
  - Customer service fee: `0.3%` (`min ₦500`, `max ₦1,200`) once per parent order
  - Vendor platform fee: `0.5%` (`min ₦500`, `max ₦1,800`) per vendor sub-order
  - Delivery cap: `₦3,500`
- **Proposed Bachs processing fee split (pending commercial approval):**
  - `processingFeeSplit`: `three_party_configurable`
  - Configured placeholder percentages: `50%` UrPlug / `50%` Vendor / `0%` Customer
  - `processingSplitApproved`: **`false`** (do not activate for live checkout without signed Finance & Legal sign-off)
- **Proposed preorder fee policy (`preorder-proposed-2026.1`):**
  - `active`: **`false`** (`approvalStatus: "pending_approval"`)
  - Proposed rates: Customer `1.5%` (`min ₦800`, `max ₦2,000`), Vendor `0.5%` (`min ₦1,000`, `max ₦3,000`), delivery excluded
  - Required owner: Founder + Finance Lead + Nigerian Legal Counsel
