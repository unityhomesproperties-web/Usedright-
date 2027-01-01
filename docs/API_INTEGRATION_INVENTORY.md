# UrPlug Third-Party API & Integration Inventory

Status reflects verified workspace inspection only. No secret values are included.

| Integration | Purpose | Package / Module | Code Integrated | Env Configured (Dev) | Sandbox Tested | Live Verified | Required Env Vars |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Vercel** | React/Vite static frontend hosting, CDN, TLS, preview deployments, `/api/*` & `/resources*` rewrite proxy to Render | `vercel.json`, `vite.config.ts`, `src/utils/realtimeUrl.ts`, `dist/` | Yes (rewrites, headers, CSP, `VITE_WS_URL` implemented) | Not connected externally | No | No | `VITE_WS_URL` (`wss://api.urplug.app/ws` in prod) |
| **Render** | Persistent Node.js/Express backend hosting, `/ws` WebSockets, 60s PostgreSQL job worker, raw-body webhooks | `render.yaml`, `Dockerfile`, `server.ts` | Yes (`urplug-postgres` removed; external Neon `DATABASE_URL` `sync: false`; disk kept until R2 verified) | Not connected externally | No | No | `DATABASE_URL` (Neon `sslmode=require`), `PGSSLMODE=require`, `APP_URL`, `ALLOWED_ORIGINS`, `ALLOWED_WS_ORIGINS`, all backend secrets |
| **PostgreSQL (Cloud SQL dev / Neon target)** | Sole primary business database (following verified Cloud SQL → Neon migration) | `pg`, `drizzle-orm`, `src/db/` | Yes | Yes (Cloud SQL dev) | N/A | Dev DB live (`103` tables) | `DATABASE_URL` (preferred for Neon) or `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` |
| **Firebase Authentication (Client + Admin)** | Identity & account auth only (no Firestore/Storage) | `firebase`, `firebase-admin`, `src/lib/firebase-admin.ts` | Yes | Client yes; Admin uses `application_default` (no service account JSON/vars) | Partial | No | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` |
| **Bachs Payments** | Direct NGN checkout collection, webhooks, refunds, daily batch payouts | `@bachs/sdk` v2.0.0, `src/server/bachsClient.ts` | Yes | No (`bachsConfigured: false`) | No (missing keys) | No | `BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET`, optional `BACHS_ACCOUNT_ID` |
| **Termii** | Primary Nigerian SMS & OTP delivery | `src/server/notifications/emailSmsProvider.ts` (`api.ng.termii.com`) | Yes | No (`activeProvider: "none"`) | No | No | `TERMII_API_KEY`, `TERMII_SENDER_ID` |
| **Resend** | Transactional email delivery | `src/server/notifications/emailSmsProvider.ts` (`api.resend.com`) | Yes | No (`activeProvider: "none"`) | No | No | `RESEND_API_KEY`, `MAIL_FROM` |
| **Cloudflare R2** | Persistent object storage & pre-signed download URLs | `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `src/server/fileStorage.ts` | Yes | No (falls back to `local_ephemeral_tmp` in dev; fails closed in prod) | No | No | `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, optional `OBJECT_STORAGE_SIGNED_URL_TTL_SECONDS` |
| **ClamAV (`clamd` TCP)** | Fail-closed upload malware scanning | `src/server/antivirusScanner.ts` | Yes | No (`antivirusConfigured: false`) | No | No | `CLAMAV_HOST`, `CLAMAV_PORT` (default `3310`), optional `AV_SCAN_TIMEOUT_MS` |
| **Identity Verification (Dojah / Prembly / Youverify / SmileID)** | Optional NIN / liveness / face-match verification adapters | `src/server/identityVerification.ts`, `src/server/livenessAdapter.ts` | Yes | No | No | No | `IDENTITY_NIN_*`, `IDENTITY_LIVENESS_*`, `IDENTITY_FACE_MATCH_*` |
| **CAC Public Search / Nominatim** | Optional public CAC lookup & geocoding references | `src/server/` | Adapter references | Public endpoints (no key) | No | No | None |
| **Gemini API** | Optional listing description helper | `@google/genai` | Yes | Optional | No | No | `GEMINI_API_KEY`, optional `GEMINI_DESCRIPTION_MODEL` |

## Retired / Removed Integrations
The following duplicate or unused providers have been removed from deployment documentation and active configuration:
- Twilio (consolidated to Termii)
- SendGrid & generic SMTP (consolidated to Resend)
- AWS S3 & GCS direct adapters (consolidated to Cloudflare R2 via S3-compatible client)
- HTTP antivirus webhook fallback (consolidated to ClamAV TCP `zINSTREAM` fail-closed scanner)

## Payment Adapter Constraints (Bachs `@bachs/sdk` v2.0.0)
- Uses direct collection + daily batch payouts (no Connect `platform_fee` split).
- NGN bank transfers return `is_refundable: false`; those refunds require manual bank transfer reconciliation and audit sign-off before completion.
