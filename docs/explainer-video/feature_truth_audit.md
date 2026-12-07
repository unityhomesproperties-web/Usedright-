# UrPlug Feature Truth Audit (Source-Verified)

This audit documents the real, implemented capabilities of the **UrPlug** Nigerian pre-owned tech marketplace codebase so the explainer video demonstrates only truthful, working functionality.

## 1. Marketplace Browsing & Discovery (`BuyerHome.tsx`, `ExploreView.tsx`)
- **Implemented:**
  - Hero carousel (`HeroCarousel.tsx`) showcasing UrPlug’s promise (`Know Exactly What You’re Buying.`).
  - Category browsing: Phones (iPhones, Android), Laptops, Tablets, Smartwatches, Audio, Gaming, Cameras, Laptop Accessories, Latest Deals, and Starter Packs.
  - Explore filters (`ExploreView.tsx`, `CatalogFilterBar.tsx`): Vendor **State Location** (e.g., Lagos State), **Price Range (₦)**, **Brand**, **Storage**, **Condition** (`Excellent`, `Very Good`, `Good`), **SIM Status**, **Battery Health**, and **Value Deals / Disclosed Limitations**.
  - Sorting by Lowest/Highest Price (`₦`) and Rating across approved vendors.
- **Not Implemented (Excluded from Video):**
  - No multi-item side-by-side comparison drawer/table widget; shoppers compare devices via filtered/sorted Explore cards and live storage/condition configuration switches on Product Detail pages.

## 2. Product Detail & Condition Transparency (`ProductDetailsView.tsx`)
- **Implemented:**
  - Customer-facing condition tiers displayed strictly as **`Excellent`**, **`Very Good`**, and **`Good`** (internal grading codes stay hidden from buyer UI).
  - Live switching of **Color** swatches (dynamically updating gallery photos), **Storage** capacities, and **Condition** tiers with real-time Naira (`₦`) price updates.
  - **Condition & Key Facts** card showing Battery Health `%`, SIM & Network status, Screen originality, and Repair history.
  - Expandable **Vendor-Reported Device Checks** (`11 Items`) explicitly labeled as *vendor-reported — not physically inspected by UrPlug*.
  - High-visibility red **Important Disclosures: Repairs & Limitations** callout whenever a variant has a replaced part or fault (e.g., Face ID not working).
  - **30-Day Eligible Returns**, **Vendor Hardware Warranty** summary, **Product Specifications** table, and **Verified Buyer Reviews** placed cleanly toward the bottom.
- **Truth Rule:** UrPlug does **not** run a physical inspection warehouse or lab; condition disclosures are vendor-declared and surfaced transparently upfront.

## 3. Cart & Full-Screen Checkout (`CartDrawer.tsx`, `CheckoutModal.tsx`)
- **Implemented:**
  - **Protected Cart** drawer (`CartDrawer.tsx`) showing itemized Naira totals: Product Subtotal, Service Fee (`0.5%`), and Delivery Fee.
  - **Full-Screen Checkout** (`CheckoutModal.tsx`) with Back button, **Vendor-Managed Delivery (capped at ₦5,000)** vs **In-Store Pickup (`₦0`)**, and **Send as a Gift** privacy option (hides price/receipts on package and routes Delivery PIN to the recipient via `GiftRecipientPortalView.tsx`).
  - Transparent fee breakdown before payment confirmation.

## 4. Order Protection, Delivery PIN, 24h Inspection, Returns & Warranty (`OrderDetailView.tsx`, `CustomerProfileView.tsx`, `UnifiedTransactionChat.tsx`)
- **Implemented:**
  - **Confidential 6-Digit Delivery PIN** issued once dispatched/ready, with `Copy PIN`, `Refresh PIN`, and `Authorise Alternative Recipient` controls (kept separate from public order reference).
  - **8-Stage Order Tracker** leading up to `Delivered_In_Inspection` (`Stage 7 of 8`).
  - **24-Hour Post-Delivery Inspection Window** that starts **only after** physical delivery/pickup is confirmed (via buyer `I've Received My Order` confirmation or vendor entering the customer's 6-digit PIN), showing a live countdown (`Receipt / Inspection Started`, `Inspection Deadline`, `Remaining Inspection Time`).
  - **`Accept Order & Release Payment`** button for happy buyers, or **`Report a Problem`** + **Unified Transaction Chat** to pause settlement while UrPlug Support mediates.
  - **Mandatory 30-Day Eligible Return** request flow and **Vendor Hardware Warranty** (`Submit Warranty Claim`).

## 5. Vendor Operations & Platform Governance (`SellerDashboard.tsx`, `VendorBulkListingWizard.tsx`, `AdminDashboard.tsx`, `AdminControlCentrePanels.tsx`)
- **Implemented:**
  - Approved Vendor Overview KPIs: Active Products, Open Orders, Expected Payout, Amount Held vs Settled Payouts (`₦`), and Store Rating.
  - **Grouped Model & Bulk Upload Wizard** (`VendorBulkListingWizard.tsx`) with automatic category specification population and colour-to-photo gallery mapping across storage/condition variants.
  - Vendor **Orders Action Centre**: accept orders, arrange dispatchers, and verify customer handover using the buyer's 6-digit Delivery PIN (vendors cannot unilaterally mark orders Delivered).
  - **Admin Command Centre** (`AdminDashboard.tsx`, `AdminControlCentrePanels.tsx`): manual CAC registry checks, social/identity verification queue, and independent listing **Origin Verification** tracking.
