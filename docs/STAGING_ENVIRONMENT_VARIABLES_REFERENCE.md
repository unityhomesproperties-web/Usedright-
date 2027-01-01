# UrPlug Staging Environment Variables Reference

Verified directly against `server.ts`, `src/`, `scripts/`, `render.staging.yaml`, `vercel.staging.json`, and `.env.example` on branch `staging-infrastructure`.  
**Security Rule:** Never paste real values, API keys, private keys, or database passwords into Git, docs, chat, or any `VITE_*` frontend variable.

---

## 1. Vercel Staging Project (`https://staging.urplug.app`)

Use config file **`vercel.staging.json`** (NEVER `vercel.json` or `vercel.launch.json`). Enable **Vercel Deployment Protection**.

| Variable Name | Required? | Staging Value Pattern / Example | Purpose | Fail-Closed Behavior |
|---|---|---|---|---|
| `VITE_WS_URL` | **Required** | `wss://api-staging.urplug.app/ws` | Direct WebSocket endpoint to Render staging backend (`src/hooks/useRealtimeEvents.ts:39`, `src/utils/realtimeUrl.ts`). | If unset, falls back to same-host `/ws` (breaks on Vercel static host). |
| `VITE_FIREBASE_PROJECT_ID` | **Required** | `<your-staging-firebase-project-id>` | Isolated staging Firebase Web SDK project ID (`src/lib/firebaseConfig.ts`). | Setting any subset of the 4 core vars **throws at startup** (prevents mixed-project auth). |
| `VITE_FIREBASE_API_KEY` | **Required** | `<staging-web-api-key>` | Public Firebase Web API key for the staging project. | Fails closed if partial config supplied. |
| `VITE_FIREBASE_AUTH_DOMAIN` | **Required** | `<staging-project-id>.firebaseapp.com` | Firebase Auth handler domain. | Fails closed if partial config supplied. |
| `VITE_FIREBASE_APP_ID` | **Required** | `1:<num>:web:<hex>` | Firebase Web App ID. | Fails closed if partial config supplied. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Optional | `<staging-project-id>.firebasestorage.app` | Optional Firebase Web metadata field. | Omitted cleanly if blank. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Optional | `<sender-number>` | Optional Firebase Web metadata field. | Omitted cleanly if blank. |
| `VITE_FIREBASE_MEASUREMENT_ID` | Optional | `G-XXXXXXXXXX` | Optional Analytics ID (usually blank on staging). | Omitted cleanly if blank. |

> **Never set on Vercel:** `DATABASE_URL`, `SQL_*`, `BACHS_*`, `R2_*`, `FIREBASE_PRIVATE_KEY`, `OTP_HMAC_SECRET`, `*_ENCRYPTION_SECRET`, `RESEND_API_KEY`, `TERMII_API_KEY`, `GEMINI_API_KEY`, or `MAINTENANCE_BYPASS_SECRET`.

---

## 2. Render Staging Backend (`https://api-staging.urplug.app`)

Defined in **`render.staging.yaml`** (`branch: staging-infrastructure`, `runtime: docker`, `healthCheckPath: /api/health/ready`, `region: frankfurt`).

### Runtime, Isolation & Origins

| Variable Name | Required? | Staging Value / Source | Purpose | Fail-Closed Behavior |
|---|---|---|---|---|
| `NODE_ENV` | **Required** | `production` | Enables strict production crypto/storage guards and React/Express optimizations. | `pinCrypto`, `imeiCrypto`, and `fileStorage` enforce strict guards when `production`. |
| `APP_ENV` | **Required** | `staging` | Authoritative environment identifier (`src/server/environment.ts:11`). Takes precedence over `NODE_ENV`. | `evaluateStagingReadiness` & `initStagingSchema.ts` refuse unless exactly `staging`. |
| `PORT` | **Required** | `3000` | HTTP + WebSocket listen port (`server.ts:71`). | Defaults to `3000`. |
| `TRUST_PROXY_HOPS` | **Required** | `1` | Trust Render reverse proxy for `req.secure`, HSTS, and rate-limit IP extraction. | Defaults to `0` when `APP_ENV=staging` if unset — **must be `"1"`**. |
| `ALLOW_DEMO_MODE` | **Required** | `false` | Disables demo accounts, demo resets, and demo seed rows (`seedProductionBaselineOnly()`). | Prevents staging contamination and allows clean sandbox tests. |
| `ALLOW_EPHEMERAL_STORAGE_IN_PROD` | **Required** | `false` | Blocks falling back to `/tmp` for uploads. | Uploads fail closed when neither R2 nor persistent dir is configured. |
| `MAINTENANCE_MODE` | **Required** | `false` | Keeps staging API open behind Vercel Deployment Protection. | If `true`, testers see Coming Soon. |
| `URPLUG_UPLOADS_DIR` | Required until R2 verified | `/var/data/urplug-uploads-staging` | Mount path for temporary 2 GB staging Render disk (`render.staging.yaml:23`). | Used only when R2 is not configured. |
| `APP_URL` | **Required** | `https://staging.urplug.app` | Base URL for Bachs checkout return/cancel URLs, password/verification links, WS fallback. | Preflight blocks HTTP or `https://urplug.app`. |
| `ALLOWED_ORIGINS` | **Required** | `https://staging.urplug.app` | Exact CORS allowlist (`server.ts:86`). **No wildcards, no prod apex.** | Preflight blocks `*` or `https://urplug.app`. |
| `ALLOWED_WS_ORIGINS` | **Required** | `https://staging.urplug.app` | Exact WebSocket `Origin` allowlist (`src/server/realtimeHub.ts:175`). | Rejects mismatched origins with `HTTP 403`. |

### Database (Neon PostgreSQL Staging)

| Variable Name | Required? | Staging Value / Source | Purpose | Fail-Closed Behavior |
|---|---|---|---|---|
| `DB_PROVIDER` | **Required** | `neon` | Enforces `DATABASE_URL` mode; rejects Cloud SQL overrides. | `initStagingSchema.ts` aborts unless `neon`. |
| `DATABASE_URL` | **Required** | `postgresql://<user>:<pass>@<neon-staging-host>/<db>?sslmode=require` (dashboard secret) | Isolated Neon `urplug-staging` branch connection string. | Rejects localhost, missing TLS, or match to `PROD_DATABASE_HOST`. |
| `PGSSLMODE` | **Required** | `require` | Enforces TLS at DB layer (`src/db/connectionConfig.ts:22`). | `PGSSLMODE=disable` throws immediately. |
| `SQL_HOST` | **MUST BE UNSET** | *(do not define)* | Local Cloud SQL dev variable only. | Preflight & `initStagingSchema.ts` fail closed if set alongside `DATABASE_URL`. |

### Cryptographic Secrets (Auto-Generated by Render Blueprint)

All must be independent from production, **≥ 32 chars** (recommend 64 hex chars: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).

| Variable Name | Required? | Blueprint Setting | Purpose | Fail-Closed Behavior |
|---|---|---|---|---|
| `OTP_HMAC_SECRET` | **Required** | `generateValue: true` | HMAC-SHA256 for delivery handover PIN hashes and OTP fallback. | Preflight rejects missing, `<32` chars, or demo fallback. |
| `DELIVERY_PIN_ENCRYPTION_SECRET` | **Required** | `generateValue: true` | AES-256-GCM encryption for handover PINs & vendor bank numbers (`src/server/pinCrypto.ts`). | Throws when `NODE_ENV=production` if unset. |
| `IMEI_ENCRYPTION_SECRET` | **Required** | `generateValue: true` | AES-256-GCM + HMAC for device IMEI/serial numbers (`src/server/imeiCrypto.ts`). | Throws when `NODE_ENV=production` if unset. |
| `NIN_ENCRYPTION_SECRET` | **Required** | `generateValue: true` | AES-256-GCM encryption for NIN values (`src/server/identityVerification.ts:84` — **fixed in Phase 6**). | Preflight checks length ≥32; also falls back if `NIN_ENCRYPTION_KEY` unset. |
| `NIN_HMAC_SECRET` | **Required** | `generateValue: true` | Dedicated HMAC key for NIN blind-index lookup hashes (`src/server/identityVerification.ts:80`). | Falls back to `OTP_HMAC_SECRET` if unset (always set independently in staging/prod). |

### Optional Production-Isolation Guard Markers (Non-Secret)

| Variable Name | Required? | Example Value | Purpose |
|---|---|---|---|
| `PROD_DATABASE_HOST` | Recommended | `<prod-neon-hostname-only>` (not full URL) | `evaluateStagingReadiness` blocks boot check if staging `DATABASE_URL` matches prod host. |
| `PROD_FIREBASE_PROJECT_ID` | Recommended | `<prod-firebase-project-id>` | Blocks staging if `FIREBASE_PROJECT_ID` matches prod. |
| `PROD_R2_BUCKET` | Recommended | `<prod-r2-bucket-name>` | Blocks staging if `R2_BUCKET` matches prod. |

### Payments (Bachs Sandbox ONLY)

| Variable Name | Required? | Staging Value / Source | Purpose | Fail-Closed Behavior |
|---|---|---|---|---|
| `BACHS_ENV` | **Required** | `sandbox` | Explicit blueprint documentation marker. | Runtime derives mode from key prefix (`sk_sandbox_*` vs `sk_live_*`). |
| `BACHS_API_KEY` | **Required** | `sk_sandbox_<secret>` (dashboard secret) | Server-side Bachs SDK & REST refund auth. | **`sk_live_*` and `pk_*` are strictly blocked in staging.** |
| `BACHS_WEBHOOK_SECRET` | **Required** | `<sandbox-webhook-signing-secret>` | HMAC signature check for `POST /api/payments/webhook`. | Returns `HTTP 503` if unset; `HTTP 401` on invalid signature. |
| `BACHS_ACCOUNT_ID` | Optional | `<sandbox-account-id>` | Optional `X-Account-Id` header for REST refund calls. | Omitted if blank. |
| `BACHS_API_BASE_URL` | Optional | *(leave unset → `https://sandbox-api.bachs.io`)* | Override only if Bachs instructs. | Auto-selects `https://sandbox-api.bachs.io` for `sk_sandbox_*`. |
| `BACHS_PAYOUT_FEE_NGN` | Optional | `50` (default) | Vendor payout fee parameter. | Defaults to `50`. |
| `BACHS_PAYOUT_FEE_BEARER` | Optional | `vendor` (default) | `vendor` \| `platform` \| `shared`. | Defaults to `vendor`. |

### Object Storage (Cloudflare R2 Staging) & Antivirus (ClamAV)

| Variable Name | Required? | Staging Value / Source | Purpose | Fail-Closed Behavior |
|---|---|---|---|---|
| `R2_BUCKET` | **Required** | `urplug-staging-uploads` | Dedicated staging R2 bucket (never prod bucket). | Partial config sets `object_storage_misconfigured` & blocks uploads. |
| `R2_ENDPOINT` | **Required** | `https://<account-id>.r2.cloudflarestorage.com` | S3-compatible R2 endpoint. | Missing marks storage misconfigured. |
| `R2_ACCESS_KEY_ID` | **Required** | `<staging-r2-token-key-id>` | Scoped strictly to staging bucket (Object Read & Write). | Missing marks storage misconfigured. |
| `R2_SECRET_ACCESS_KEY` | **Required** | `<staging-r2-token-secret>` | Scoped strictly to staging bucket. | Missing marks storage misconfigured. |
| `OBJECT_STORAGE_SIGNED_URL_TTL_SECONDS` | Optional | `300` | Signed GET URL TTL (clamped `30..3600` seconds). | Defaults to `300`. |
| `CLAMAV_HOST` | **Required for full sign-off** | `<private-clamav-service-host>` | Private TCP host running `clamd` (`zINSTREAM\0`). | If unset, files remain `unscanned` (fail-closed; never marked `clean`). |
| `CLAMAV_PORT` | Optional | `3310` | `clamd` TCP port. | Defaults to `3310`. |
| `AV_SCAN_TIMEOUT_MS` | Optional | `10000` | Per-file scan timeout (clamped `100..60000` ms). | Defaults to `10000`; timeouts persist `failed` (fail-closed). |

### Firebase Admin SDK (Dedicated Staging Project)

| Variable Name | Required? | Staging Value / Source | Purpose | Fail-Closed Behavior |
|---|---|---|---|---|
| `FIREBASE_PROJECT_ID` | **Required** | `<staging-firebase-project-id>` | Must match Vercel `VITE_FIREBASE_PROJECT_ID`. | Warning: if all 3 Admin vars are unset, falls back to dev `firebase-applet-config.json`. |
| `FIREBASE_CLIENT_EMAIL` | **Required** | `firebase-adminsdk-...@<staging>.iam.gserviceaccount.com` | Service account email. | Set all 3 together. |
| `FIREBASE_PRIVATE_KEY` | **Required** | `"-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"` | Service account private key (`\n` escapes handled by `firebase-admin.ts:50`). | Never commit JSON key to Git. |

### Notifications (Resend + Termii) & Optional Features

| Variable Name | Required? | Staging Value / Source | Purpose | Fail-Closed Behavior |
|---|---|---|---|---|
| `RESEND_API_KEY` | **Required for E2E email** | `re_<staging-or-restricted-key>` | Transactional email API key (`https://api.resend.com/emails`). | If unset, reports `unconfigured`. |
| `MAIL_FROM` | Optional | `staging@urplug.app` | Sender address (must be on verified Resend domain). | Defaults to `Support@urplug.app`. |
| `TERMII_API_KEY` | **Required for E2E SMS** | `<termii-api-key>` | Nigerian SMS/OTP API (`https://api.ng.termii.com/api/sms/send`). | If unset, reports `unconfigured`. No retry on timeout (prevents duplicate SMS). |
| `TERMII_SENDER_ID` | Optional | `UrPlug` | Approved Termii sender ID. | Defaults to `UrPlug`. |
| `GEMINI_API_KEY` | Optional | `<staging-gemini-key>` | Optional product description helper. | Safe to omit on staging. |
| `GEMINI_DESCRIPTION_MODEL` | Optional | `gemini-4-hydrogen` | Optional Gemini model override. | Defaults to `gemini-4-hydrogen`. |

### Additional Optional / Identity Verification Adapter Vars (Not Yet Active on Staging)

- `IDENTITY_NIN_PROVIDER`, `IDENTITY_NIN_API_KEY`, `IDENTITY_NIN_APP_ID`, `IDENTITY_NIN_BASE_URL`, `IDENTITY_NIN_WEBHOOK_SECRET`, `NIN_RETENTION_DAYS` (default `30`)
- `IDENTITY_LIVENESS_PROVIDER`, `IDENTITY_LIVENESS_API_KEY`, `IDENTITY_LIVENESS_APP_ID`, `IDENTITY_LIVENESS_BASE_URL`, `IDENTITY_LIVENESS_WEBHOOK_SECRET`
- `IDENTITY_FACE_MATCH_ENABLED` (default `false`), `IDENTITY_FACE_MATCH_PROVIDER`, `IDENTITY_FACE_MATCH_API_KEY`, `IDENTITY_FACE_MATCH_BASE_URL`, `IDENTITY_RETENTION_DAYS` (default `90`)
- `IDENTITY_VERIFICATION_*` (legacy alias fallback for `IDENTITY_NIN_*`)
- `NIN_ENCRYPTION_KEY` (legacy alias checked before `NIN_ENCRYPTION_SECRET`)
- `AUTH_SECRET` (legacy fallback in `pinCrypto.ts` / `imeiCrypto.ts` — keep unset when dedicated secrets are set)
- `MAINTENANCE_BYPASS_SECRET` (only needed when `MAINTENANCE_MODE=true`; unused on staging)
- `BIRTHDAY_FROM_EMAIL` (optional sender override for birthday greetings)
- `USEDRIGHT_ADMIN_PASSCODE`, `USEDRIGHT_STAFF_DEMO_PASSCODE`, `URPLUG_FULL_DEMO_PASSWORD` (dev/demo only — **DO NOT set on staging**)
- `DISABLE_HMR` (AI Studio dev container only)
