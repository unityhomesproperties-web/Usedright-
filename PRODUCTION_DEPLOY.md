# UrPlug Production Deployment & Operations Guide

## Why Static-Only Hosting Is Not Supported
UrPlug is a full-stack modular monolith running:
- Express REST API (`/api/*`)
- Authenticated WebSocket hub (`/ws`)
- PostgreSQL-backed background job worker (`lifecycle.sweeper`, `wishlist.sweeper`, `birthday.daily_greetings`, `identity.retention_cleanup`, `payout.daily_batch`)
- PostgreSQL database via Drizzle ORM

Static-only `vercel.json` hosting **cannot** run WebSockets, background job ticks, raw-body webhook handlers, or persistent uploads. Deploy using the included `Dockerfile` or `render.yaml` on a persistent Node 22+ container host (Render, Fly.io, Railway, Cloud Run with WebSockets, or VM/Kubernetes).

## Runtime Requirements
- **Node.js**: `>=22.0.0` (matches `package.json` `engines.node`)
- **PostgreSQL**: Managed PostgreSQL 15+ with automated daily snapshots and point-in-time recovery (PITR)
- **Persistent Uploads / Object Storage**:
  - Mount a persistent volume at `URPLUG_UPLOADS_DIR=/var/data/urplug-uploads` for single-instance deployment, **or**
  - Wire an S3/R2/GCS adapter before horizontal multi-instance scaling.
  - Note: `/api/health` exposes non-sensitive `storage.provider` and `storage.antivirusConfigured` flags.

## Required Environment Variables (Never Commit Secrets)
1. **Core & Security**
   - `NODE_ENV=production`
   - `APP_ENV=production`
   - `DEMO_MODE_ENABLED=false`
   - `TRUST_PROXY_HOPS=1`
   - `DATABASE_URL=postgres://...`
   - `APP_URL=https://your-production-domain`
   - `ALLOWED_ORIGINS=https://your-production-domain`
   - `OTP_HMAC_SECRET` (32+ random bytes)
   - `DELIVERY_PIN_ENCRYPTION_SECRET` (32+ random bytes; AES-256-GCM encryption at rest for handover PINs and pending bank account numbers)
2. **External Integrations Required Before Live Launch**
   - **Bachs Payment Gateway**: `BACHS_API_KEY` (live `sk_live_...` with `refunds:write` scope for eligible rails), `BACHS_WEBHOOK_SECRET`
   - **Firebase Auth Admin**: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`
   - **Email Delivery (for password reset & OTP)**: `RESEND_API_KEY` or `SMTP_HOST` / SMTP credentials
   - **SMS Delivery (for phone OTP)**: `TERMII_API_KEY` or Twilio credentials
   - **Antivirus Scanning**: `CLAMAV_HOST` or `AV_SCAN_ENDPOINT` (until wired, uploads honestly record `scanStatus: 'unscanned'` and non-image/video downloads force `Content-Disposition: attachment`)
   - **Object Storage (for multi-instance deploys)**: `S3_BUCKET` / `R2_BUCKET` / `GCS_BUCKET` + credentials and signed URL adapter

## Database Backup, Restore & Restart Recovery Checklist
- **Backup**:
  ```bash
  pg_dump --format=custom --no-owner --file=urplug_$(date +%Y%m%d).dump "$DATABASE_URL"
  ```
- **Restore**:
  ```bash
  pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" urplug_YYYYMMDD.dump
  ```
- **Zero-Data-Loss Restart**:
  - `server.ts` handles `SIGTERM` and `SIGINT` cleanly: stops the 60s job scheduler, terminates WebSocket connections, drains HTTP requests, and closes the PostgreSQL connection pool.
  - On startup, idempotent DDL sync (`schemaSync.ts`) ensures required tables and columns exist without dropping historical records.
- **Health Checks**:
  - Liveness: `GET /api/health`
  - Readiness: `GET /api/health/ready` (verifies `SELECT 1` against PostgreSQL)

## Commercial & Accounting Baseline Preserved
- Fee schedule version: `2026.4`
- Customer service fee: `0.3%` (min `₦500`, max `₦1,200`) once per parent checkout
- Vendor platform fee: `0.5%` (min `₦500`, max `₦1,800`) per vendor sub-order
- Delivery cap: `₦3,500` per parent checkout
- Inspection window: `24 hours`, return policy: `30 days`, NIN threshold: `₦1,000,000`
- Double-entry journals apply to all new financial writes; the 198 historical single-sided demo ledger rows (`is_demo = true`, `journal_id IS NULL`) are intentionally preserved for audit continuity.
- Historical `dead_letter` job rows (133 total: 88 `lifecycle.sweeper`, 43 `wishlist.listing_changed`, 2 `payout.daily_batch`) are intentionally preserved and must NOT be blindly deleted or mass-retried without manual ops review.
