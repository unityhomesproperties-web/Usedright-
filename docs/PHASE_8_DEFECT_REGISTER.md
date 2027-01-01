# UrPlug Phase 8 — Defect Register

**Audit Date:** 2027-01-01  
**Scope:** Local Pre-Staging Runtime (`http://127.0.0.1:3000`) + External Staging/Production Probes  
**Policy:** No production files, commercial fee schedules, or secrets were altered. Environment blockers and UX/a11y/perf findings are logged transparently with exact evidence.

---

## Summary Counts

| Severity | Open | Info / Governance | Total |
|---|---:|---:|---:|
| Critical (Staging Blocker) | 1 | 0 | 1 |
| High (Environment / Integrity) | 1 | 0 | 1 |
| Medium (Performance) | 1 | 0 | 1 |
| Low (UX / A11y / Dev Env) | 6 | 0 | 6 |
| Info (Governance / Legacy Data) | 0 | 2 | 2 |
| **Total** | **9** | **2** | **11** |

---

## Detailed Defect Register

| ID | Severity | Area | Summary & Evidence | Root Cause | Recommended Action | Status |
|---|---|---|---|---|---|---|
| `DEF-P8-ENV-01` | **Critical** | Staging Infrastructure | `https://staging.urplug.app` and `https://api-staging.urplug.app` (`/api/health`, `/api/health/ready`) return `HTTP 000` (`SSL_ERROR_SYSCALL`). All external staging integrations (Neon staging, Firebase staging Auth, Cloudflare R2, ClamAV, Bachs sandbox, Termii, Resend) are unavailable in this sandbox. | External accounts/deployments have not been provisioned from this environment. | Provision & deploy staging per `docs/STAGING_OWNER_ACTION_CHECKLIST.md`, then re-run live 3-session Phase 8 acceptance tests. | **OPEN (BLOCKER)** |
| `DEF-P8-ENV-02` | **High** | Source Integrity / VCS | Local workspace has no `.git/` directory (`git status` -> `fatal: not a git repository`). Prior Phase 6/7 source edits and docs survived on disk (`Jan 1 20:09`). | Sandbox container reset wiped `.git/`. | Verify commit history on the external private GitHub repo (`main` and `staging-infrastructure`); never assume local sandbox Git state persists. | **OPEN (ENV)** |
| `DEF-P8-PERF-01` | **Medium** | Performance | Unauthenticated `GET /api/state` returns **`473,154 B` (~473 KB)** uncompressed (`0.1795s` locally on loopback). | Full marketplace state snapshot returned in a single bootstrap payload. | Enable gzip/brotli compression on Render/reverse proxy and evaluate paginating or trimming non-above-the-fold catalog fields for Nigerian mobile 3G/4G networks. | **OPEN** |
| `DEF-P8-A11Y-01` | **Low** | Accessibility / SEO | Homepage renders **`h1Count: 0`** (`h2Count: 8`). Hero copy is baked into carousel imagery rather than semantic HTML `<h1>`. | Carousel slides render `<img>` posters without a semantic `<h1>` heading (visible or `sr-only`). | Add one semantic `<h1>` (visible or screen-reader-only) on the homepage view. | **OPEN** |
| `DEF-P8-A11Y-02` | **Low** | Accessibility | Product Detail Page (`#product_details`) mounts **2** duplicate `<h1>` elements (`["Apple iPhone 15 Pro Max (Unlocked)", "Apple iPhone 15 Pro Max (Unlocked)"]`). | Separate mobile and desktop responsive branches are both mounted in the DOM using `<h1>`. | Render one semantic `<h1>` or change the non-active responsive branch to `<div>`/`<p>` (or render conditionally). | **OPEN** |
| `DEF-P8-UX-01` | **Low** | Mobile UX | On iPhone (`390×844`) and Android (`360×800`), the secondary horizontal sub-nav clips `"Verified Vendors"` at the right edge (`"Verified Ve"` / `"Verif"`) with no fade cue; `166` interactive elements (`button`/`a`) measure `<32px` height (mostly swatches/footer links/chips). | Horizontal overflow container lacks a right-edge scroll-fade hint; compact chips/swatches fall under 32–44px touch guidance. | Add subtle right-edge fade cue on mobile sub-nav and expand hit-area padding on frequent mobile controls where practical. | **OPEN** |
| `DEF-P8-UX-02` | **Low** | Desktop Visual Polish | Desktop (`1440×900`) hero carousel renders portrait `460×613` (`3:4`) assets centered at `433.5×578` with wide pale side gutters; navbar search placeholder `"Search iPhone 13, MacBook Pro, Deals..."` truncates to `"Search iPhone 13, MacBoo"`. | Portrait-oriented marketing posters reused directly in wide desktop carousel slot; narrow navbar input width. | Supply landscape `16:9` desktop hero assets (or multi-card editorial framing) and shorten placeholder copy (e.g., `"Search devices..."`). | **OPEN** |
| `DEF-P8-UX-03` | **Low** | PDP UX Clarity | PDP displays a light purple chip reading `"Not confirmed"` directly beneath the product title above `"Regional version identifies the market variant..."`. | Missing label prefix (`"Region:"` / `"Regional variant:"`). | Prefix chip text as `"Region: Not confirmed"` so buyers do not mistake it for listing/authenticity status. | **OPEN** |
| `DEF-P8-SEC-01` | **Low** | Dev Environment Secret | Local `/api/health` reports `otpHmacStatus: "weak_length"` (secret value intentionally not printed). | Local sandbox dev env secret is short. | Verify strong generated `OTP_HMAC_SECRET` (`generateValue: true` in `render.staging.yaml`) on live staging deployment. | **OPEN (DEV ONLY)** |
| `DEF-P8-GOV-01` | **Info** | Commercial Governance | `preorder-2026.2` remains **`UNVERIFIED`** (no approved Maker-Checker record in `maker_checker_approvals`); mixed-cart `₦1,200` customer cap remains **`INACTIVE`**. | Intentional governance hold pending dual-control approval. | Retain unchanged until formal Maker-Checker approval is executed. | **INTENTIONAL HOLD** |
| `DEF-P8-FIN-01` | **Info** | Legacy Seed Data | `ledger_entries` contains `198` historical rows with `journal_id IS NULL`; all `69` journal-linked groups (`155` rows, `₦20,569,912`) and all `147` `ledger_journals` rows (`₦36,543,312`) balance with **`0`** discrepancies. | Pre-journal legacy seed rows created before `journal_id` backfill enforcement. | Keep read-only historical baseline intact; require `journal_id` on all new staging/production writes. | **INFO** |
