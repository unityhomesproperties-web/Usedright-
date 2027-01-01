# UrPlug Security Controls & Incident Response Runbook

## 1. Verified Baseline Security Controls

- **Authentication & Sessions:** Firebase ID tokens verified server-side; session cookies (`urplug_sid`) use `httpOnly: true`, `sameSite: 'lax'`, and `secure: true` in production; session version checks revoke old cookies and WS tickets immediately.
- **Authorization (RBAC):** All private customer, vendor, support, legal-CMS, and finance routes enforce server-side middleware (`requireAuth`, `requireStaffScope`, `requireAdminSection`, `requireSuperAdminOrOwner`) with Maker-Checker thresholds on sensitive finance actions.
- **Webhooks & Payments:** Raw request bodies are mounted before `express.json()` on `/api/payments/webhook` and `/api/webhooks/identity`. Webhook signatures use constant-time comparison (`timingSafeEqual`), fail closed (`503`) when secrets are unset, deduplicate events via `payment_webhook_events`, and strictly validate `NGN` currency and rounded integer amounts before creating orders.
- **File Uploads & Downloads:** Binary magic-byte validation, filename sanitization + path-traversal guards (`path.basename` + root-prefix check), fail-closed ClamAV antivirus scanning (`unscanned` when unconfigured, never falsely marked `clean`), and forced `Content-Disposition: attachment` for non-media downloads. Production uploads fail closed if neither R2 nor `URPLUG_UPLOADS_DIR` is set.
- **WebSockets:** Single-use SHA-256 hashed tickets (`ws_auth_tickets`) or session cookies; legacy `?token=` query authentication is rejected; browser `Origin` header is validated against same-host, `ALLOWED_WS_ORIGINS`, and `APP_URL`.
- **HTTP Headers & Error Hygiene:** `x-powered-by` disabled, CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production/HTTPS, production-only `X-Frame-Options: DENY` + `frame-ancestors 'none'`, explicit `ALLOWED_ORIGINS` CORS allowlist, and global Express error handler returning sanitized JSON without stack traces.
- **HTML & SQL Hygiene:** Single `dangerouslySetInnerHTML` usage (`ArticleDetailView.tsx`) is sanitized with `sanitizeEditorialHtml()`; single `sql.raw` usage (`dbTransaction.ts`) accepts only allowlisted isolation levels.

## 2. Production Launch Security Checklist

- [ ] Set `NODE_ENV=production`, `APP_ENV=production`, `ALLOW_DEMO_MODE=false`, `ALLOW_EPHEMERAL_STORAGE_IN_PROD=false`.
- [ ] Generate unique 32+ byte secrets for `OTP_HMAC_SECRET`, `DELIVERY_PIN_ENCRYPTION_SECRET`, `IMEI_ENCRYPTION_SECRET`, and `NIN_ENCRYPTION_SECRET`.
- [ ] Configure `BACHS_API_KEY` (`sk_live_...`) and `BACHS_WEBHOOK_SECRET` (never use `sk_live_` in dev/staging).
- [ ] Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`.
- [ ] Set `ALLOWED_ORIGINS`, `ALLOWED_WS_ORIGINS`, `APP_URL`, and `TRUST_PROXY_HOPS=1`.
- [ ] Configure Cloudflare R2 and ClamAV TCP daemon before enabling public vendor document uploads.
- [ ] Replace/disable default demo passcodes (`USEDRIGHT_ADMIN_PASSCODE`, `USEDRIGHT_STAFF_DEMO_PASSCODE`).

## 3. Incident Response Steps

1. **Containment:** For suspected credential exposure, revoke affected Firebase user sessions, rotate the compromised secret in the host secret manager (see `docs/STAGING_ACTIVATION_AND_KEY_ROTATION.md`), and restart backend containers.
2. **Payment/Webhook Anomaly:** Inspect `payment_webhook_events` (`signature_valid = false` or `processing_status = 'failed'`). Pause `payout.daily_batch` before releasing any disputed settlement. Never delete webhook or ledger rows.
3. **Malware/Abuse Upload:** Quarantined files stay marked `quarantined` in `file_attachments`; inspect `file_access_logs` and `immutable_audit_logs` before removing objects from R2.
4. **Recovery & Post-Mortem:** Verify `/api/health/ready`, run double-entry ledger reconciliation, capture timeline from `immutable_audit_logs`, and record remediation steps.
