# UrPlug Production Deployment & Operations Guide

## Why Static-Only Hosting Is Not Supported
UrPlug is a full-stack modular monolith running:
- Express REST API (`/api/*`)
- Authenticated WebSocket hub (`/ws`)
- PostgreSQL-backed background job worker (`lifecycle.sweeper`, `wishlist.sweeper`, `birthday.daily_greetings`, `identity.retention_cleanup`, `payout.daily_batch`)
- PostgreSQL database via Drizzle ORM

Static-only `vercel.json` hosting **cannot** run persistent WebSockets, background job ticks, raw-body webhook handlers, or local persistent uploads. Deploy the backend using the included `Dockerfile` or `render.yaml` on a persistent Node 22+ container host (Render, Fly.io, Railway, Cloud Run with WebSockets, or VM/Kubernetes). If Vercel is evaluated later, it should host the static Vite frontend only, connected to a persistent backend container.

## Runtime Requirements
- **Node.js**: `>=22.0.0` (matches `package.json` `engines.node`)
- **Runtime Entrypoint**: Use `npx tsx server.ts` (as configured in `Dockerfile`), because shared utilities include extensionless local TypeScript imports.
- **PostgreSQL**: Managed PostgreSQL 15+ (Neon or Cloud SQL) with automated daily snapshots and point-in-time recovery (PITR). Note: `src/db/index.ts` auto-enables TLS verification when `DATABASE_URL` matches `neon.tech` or `sslmode=require`.
- **Persistent Uploads / Object Storage**:
  - Mount a persistent volume at `URPLUG_UPLOADS_DIR=/var/data/urplug-uploads` for single-instance deployment, **or**
  - Configure **Cloudflare R2** (`R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) via the existing `@aws-sdk/client-s3` adapter before horizontal multi-instance scaling.
  - Note: `/api/health` exposes non-sensitive `storage.provider` and `storage.antivirusConfigured` flags.

## Required Environment Variables (Never Commit Secrets)
1. **Core & Security**
   - `NODE_ENV=production`
   - `APP_ENV=production`
   - `ALLOW_DEMO_MODE=false`
   - `ALLOW_EPHEMERAL_STORAGE_IN_PROD=false`
   - `TRUST_PROXY_HOPS=1`
   - `DATABASE_URL=postgres://...`
   - `APP_URL=https://your-production-domain`
   - `ALLOWED_ORIGINS=https://your-production-domain`
   - `ALLOWED_WS_ORIGINS=https://your-production-domain`
   - `OTP_HMAC_SECRET` (32+ random bytes)
   - `DELIVERY_PIN_ENCRYPTION_SECRET` (32+ random bytes; AES-256-GCM encryption at rest for handover PINs and pending bank account numbers)
   - `IMEI_ENCRYPTION_SECRET` (32+ random bytes)
   - `NIN_ENCRYPTION_SECRET` (32+ random bytes)
2. **External Integrations (Standardized Providers — Must Be Configured Before Live Launch)**
   - **Bachs Payment Gateway** *(currently unconfigured in dev)*: `BACHS_API_KEY` (live `sk_live_...` in production, `sk_sandbox_...` in staging), `BACHS_WEBHOOK_SECRET`, optional `BACHS_ACCOUNT_ID`. Note: `@bachs/sdk` v2.0.0 is integrated for direct collection and daily batch payouts (no Connect `platform_fee` split); NGN bank transfer refunds may require manual bank transfer reconciliation.
   - **Firebase Auth Admin** *(client configured; server service account currently unset in dev)*: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`. Firebase is used for Authentication only (no Firestore, RTDB, or Firebase Storage).
   - **Email Delivery — Resend** *(currently unconfigured in dev)*: `RESEND_API_KEY`, `MAIL_FROM`.
   - **SMS & OTP Delivery — Termii** *(currently unconfigured in dev)*: `TERMII_API_KEY`, `TERMII_SENDER_ID`.
   - **Object Storage — Cloudflare R2** *(currently unconfigured in dev; falls back to `local_ephemeral_tmp`)*: `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, optional `OBJECT_STORAGE_SIGNED_URL_TTL_SECONDS`.
   - **Antivirus Scanning — ClamAV TCP Daemon** *(currently unconfigured in dev; fail-closed)*: `CLAMAV_HOST`, `CLAMAV_PORT` (default `3310`), optional `AV_SCAN_TIMEOUT_MS`. Until configured, uploads record `scanStatus: 'unscanned'` and non-image/video downloads force `Content-Disposition: attachment`.
   - **Identity Verification (NIN / Liveness / Face Match)** *(currently unconfigured in dev)*: `IDENTITY_NIN_*`, `IDENTITY_LIVENESS_*`, `IDENTITY_FACE_MATCH_*`.
   - **Optional AI Helpers**: `GEMINI_API_KEY`, optional `GEMINI_DESCRIPTION_MODEL`.

Retired providers (Twilio, SendGrid, generic SMTP, AWS S3, GCS, and HTTP AV endpoint fallbacks) have been removed from the codebase and are no longer supported.

## Database Backup, Restore & Restart Recovery Checklist
- **Backup** (run from an ops host with PostgreSQL client tools):
  ```bash
  pg_dump --format=custom --no-owner --file=urplug_$(date +%Y%m%d).dump "$DATABASE_URL"
  ```
- **Restore** (verify into a **separate isolated staging database** before any destructive operation):
  ```bash
  pg_restore --clean --if-exists --no-owner --dbname="$ISOLATED_RESTORE_DATABASE_URL" urplug_YYYYMMDD.dump
  ```
- **Zero-Data-Loss Restart**:
  - `server.ts` handles `SIGTERM` and `SIGINT` cleanly: stops the 60s job scheduler, terminates WebSocket connections, drains HTTP requests, and closes the PostgreSQL connection pool.
  - On startup, idempotent DDL sync (`schemaSync.ts`) ensures required tables and columns exist without dropping historical records.
- **Health Checks**:
  - Liveness: `GET /api/health`
  - Readiness: `GET /api/health/ready` (verifies `SELECT 1` against PostgreSQL)

## Commercial & Accounting Baseline Preserved
- Ready for Delivery fee schedule (`2026.4`): Customer `0.3%` (`₦500–₦1,200`), Vendor `0.5%` (`₦500–₦1,800`).
- Pre-order fee schedule (`preorder-2026.2`): Customer `1.5%` (`₦800–₦2,000`), Vendor `0.5%` (`₦1,500` min, absolute max `₦3,000`).
- Hybrid vendors and mixed carts are priced strictly per product/order line fulfilment model. Historical completed orders preserve applied fee snapshots and are never recalculated.
- Return delivery policy: For every approved return within 30 days of verified delivery, the vendor pays `100%` of return delivery and the customer pays `₦0` (tracked separately from the original Nigerian domestic delivery fee).
- Inspection window: `24 hours` strictly from verified physical delivery in Nigeria; return policy: `30 days`; NIN threshold: `₦1,000,000`.
- Double-entry journals apply to all new financial writes; historical single-sided demo ledger rows (`198` rows, `is_demo = true`, `journal_id IS NULL`) are intentionally preserved for audit continuity.
- Historical `dead_letter` job rows (`133` total: `88` `lifecycle.sweeper`, `43` `wishlist.listing_changed`, `2` `payout.daily_batch`) are intentionally preserved and must NOT be blindly deleted or mass-retried without manual ops review.

## Related Operational Documentation
- `docs/VERCEL_RENDER_NEON_INTEGRATION_AUDIT.md` — Full Vercel + Render + Neon routing, blueprint, CORS, WS, DNS, and preview audit.
- `docs/ARCHITECTURE_AND_DEPLOYMENT.md` — System topology, split deployment guide, and rollback steps.
- `docs/API_INTEGRATION_INVENTORY.md` — Complete third-party integration status matrix (zero secrets).
- `docs/DATABASE_MIGRATION_AND_NEON_PLAN.md` — Verified 103-table baseline, Drizzle migration gap, and Neon cutover plan.
- `docs/SECURITY_AND_INCIDENT_RESPONSE.md` — Security controls, pre-launch checklist, and incident response runbook.
- `docs/DATABASE_OPERATIONS_AND_RECOVERY.md` — Backup/restore procedures.
- `docs/STAGING_ACTIVATION_AND_KEY_ROTATION.md` — Staging setup and secret rotation guide.

