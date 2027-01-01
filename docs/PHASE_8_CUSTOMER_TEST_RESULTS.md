# UrPlug Phase 8 — Customer Test Results

**Environment:** Local Pre-Staging (`http://127.0.0.1:3000`, Cloud SQL dev DB) + External Staging Reachability Probe  
**Live Staging Status:** `BLOCKED (STAGING UNAVAILABLE)`  
**Local Pre-Staging Status:** `PASS (LOCAL PRE-STAGING)` (with minor UX/a11y/perf observations logged in `PHASE_8_DEFECT_REGISTER.md`)

---

## 1. Automated Customer Flow Coverage (Exact Verified Results)

| Area | Backing Test File(s) | Result | Key Assertions Verified |
|---|---|---|---:|
| Marketplace pricing, variants, disclosures, Naira formatting | `src/utils/marketplace.test.ts` (49/49), `src/utils/deviceCondition.test.ts` (21/21), `src/utils/deviceSpecs.test.ts` (4/4), `src/utils/packageContents.test.ts` (6/6), `src/utils/productConfig.test.ts` (8/8) | `PASS (LOCAL)` | Condition grading, battery/repair disclosures, package contents, variant pricing, catalog rules |
| Quick View & Home UI policy | `src/utils/quickView.test.ts` (7/7), `src/utils/homeUiPolicy.test.ts` (5/5), `src/utils/orderStatusUi.test.ts` (3/3) | `PASS (LOCAL)` | Quick view interactions, homepage curation rules, clear order-status presentation |
| Delivery pricing & interstate zones | `src/utils/deliveryPricingEngine.test.ts` (8/8), `src/server/deliveryMarketplaceE2E.test.ts` (9/9) | `PASS (LOCAL)` | Same-state vs interstate delivery quoting across 36 states + FCT |
| Ready-to-Dispatch & Pre-order separation | `src/server/preorderEcosystem.test.ts` (7/7), `src/utils/preorderSourcingDelivery.test.ts` (3/3), `src/server/preorderOnePaymentDelivery.test.ts` (1/1) | `PASS (LOCAL)` | Separate availability lanes, one-payment delivery, mixed-cart separation, sourcing disclosures |
| Variant inventory & product upgrades | `src/server/variantInventory.test.ts` (1/1), `src/server/productUpgradeQa.test.ts` (1/1), `src/utils/productUpgrade.test.ts` (8/8) | `PASS (LOCAL)` | Variant stock accuracy, out-of-stock guards, upgrade options |
| Gifting & Pay-for-Me removal | `src/utils/giftAndPaymentRequest.test.ts` (5/5), `src/server/phase1Security.test.ts` (7/7), `src/server/phase21Acceptance.test.ts` (6/6) | `PASS (LOCAL)` | Legacy Pay-for-Me routes return `404`; Gift Recipient Portal uses `rtok` hash matching, strips financials, hides PIN from purchaser |
| Wishlist & notifications | `src/server/wishlistNotifications.test.ts` (5/5) | `PASS (LOCAL)` | Wishlist persistence and notification triggers (provider send mocked locally; live Termii/Resend blocked) |
| Fulfilment & 24h inspection window | `src/utils/fulfilmentEngine.test.ts` (9/9), `src/server/fulfilmentLifecycle.test.ts` (10/10) | `PASS (LOCAL)` | Delivery confirmation starts 24h inspection; dispute pauses payout; alternative proposal reject escalates to admin |
| Availability & UX E2E | `src/server/masterUxAndAvailabilityE2E.test.ts` (8/8), `src/server/streamAAndB.test.ts` (8/8), `src/server/consolidationAndImageOpt.test.ts` (5/5) | `PASS (LOCAL)` | Store hours, offline vendor ordering banner, consolidation and image optimization helpers |

---

## 2. Live Browser Verification (`playwright-cli`, Headless Chromium)

### Desktop (1440×900) — Storefront Homepage
- **Console:** `0` errors, `0` warnings (`1` React DevTools info message).
- **Layout:** `overflowX: false`, `prodCards: 37`, `h1Count: 0`, `h2Count: 8`, `btnCount: 302`.
- **Mentions:** `preorderMentions: 7`, `verifiedMentions: 6`.
- **Local asset health:** Initial DOM check flagged 17 images not yet decoded because they are `loading="lazy"` below the fold. All 8 checked local `/assets/...` URLs (`IMG_2200_187e1578.jpeg`, `IMG_2199_e785383f.jpeg`, `IMG_2195_95a91caa.jpeg`, `usbc_charger_20w_studio_1794644013084.jpg`, and 4 guide SVGs under `/assets/guides/`) returned **`HTTP 200`**.
- **Visual observations:**
  - **Hero carousel (`DEF-P8-UX-02`):** All 3 carousel slides are portrait `460×613` (`3:4`) assets rendered centered at `433.5×578` inside the `1440px` desktop container with wide pale side margins.
  - **Semantic heading (`DEF-P8-A11Y-01`):** Homepage renders `0` `<h1>` elements (all section titles are `<h2>`).
  - **Top search placeholder:** Placeholder `"Search iPhone 13, MacBook Pro, Deals..."` visually truncates to `"Search iPhone 13, MacBoo"` on desktop navbar width.

### Desktop (1440×900) — Product Detail Page (`#product_details`)
Opened first product card: **`Apple iPhone 15 Pro Max (Unlocked)`** (`Prime Mobile Store`, Verified badge, `4.9 (474 sales)`).
- **Console:** `0` errors, `0` warnings.
- **Eager images:** `brokenImgsOnPdp: []` (`0` broken eager images).
- **Key disclosures verified visible:**
  - `Representative Model Photo` pill + disclosure caption underneath gallery.
  - `READY FOR DELIVERY` badge + `3 ready for dispatch` inventory pill.
  - Price: `₦850,000` with Delivery & Shipping card (`Dispatch from: Ikorodu, Lagos State`, `Delivery Fee: ₦4,000 SAME STATE`, `Est. Total Delivered Price (before platform service fee) ₦854,000`).
  - Store availability banner: `Closed Right Now · Offline · Opens tomorrow at 10:00 AM — Accepting orders— confirmed when store reopens`.
  - Battery, origin/region, 24-hour inspection, and fault/repair disclosure flags all present (`true` in DOM text checks).
  - Sticky bottom action bar: `Chat with Vendor`, `Add to Cart — ₦850,000`, `Buy Now`.
- **Observations on PDP:**
  - **Duplicate `<h1>` (`DEF-P8-A11Y-02`):** `document.querySelectorAll('h1')` returns `2` nodes (`["Apple iPhone 15 Pro Max (Unlocked)", "Apple iPhone 15 Pro Max (Unlocked)"]`), indicating responsive mobile/desktop headings are both mounted in the DOM.
  - **Ambiguous chip (`DEF-P8-UX-03`):** Chip under the title displays `"Not confirmed"` above regional-version disclaimer text. Adding the `"Region:"` prefix prevents buyers from misreading it as an unconfirmed listing/vendor.

### Mobile Viewports — iPhone (`390×844`) & Android (`360×800`)
- **`overflowX: false`** on both viewports.
- **Visual observations (`DEF-P8-UX-01`):**
  - Secondary horizontal sub-nav clips `"Verified Vendors"` at the right edge (`"Verified Ve"` on 390px, `"Verif"` on 360px) without a visible scroll-fade cue.
  - `166` interactive elements (`button`/`a`) measured `<32px` height (primarily compact color swatches, chips, and footer links — touch-target polish opportunity).

---

## 3. API Latency & Payload Spot-Checks (`http://127.0.0.1:3000`)

| Endpoint | HTTP | Time | Payload | Note |
|---|---:|---:|---:|---|
| `GET /api/health/ready` | 200 | 0.0257s | 115 B | Fast readiness check |
| `GET /api/health` | 200 | 0.0024s | 876 B | Fast status check |
| `GET /api/maintenance/status` | 200 | 0.0017s | 60 B | Fast maintenance flag |
| `GET /api/state` | 200 | 0.1795s | **473,154 B** (~473 KB) | **`DEF-P8-PERF-01`:** Large uncompressed bootstrap payload for 3G/4G mobile users |

---

## 4. Blocked Live Staging Customer Tests

The following require deployed staging (`https://staging.urplug.app` + live external integrations):
- Real Firebase staging email/OTP sign-up & cross-device session persistence.
- Live Bachs sandbox checkout redirect, 3DS/card test flow, and callback return to order tracker.
- Live SMS (Termii) and email (Resend) delivery confirmation, Delivery Verification Code, and 24h inspection notifications.
- Real mobile-network (3G/4G) TTFB and gzip/brotli compression measurements through Vercel edge + Render backend.
