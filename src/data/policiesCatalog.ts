import { PolicyDocument, PolicySection } from '../types/marketplace';

export const LEGAL_REVIEW_NOTICE =
  'Policy Draft & Legal Review Notice: These marketplace policies are structured operational documents for UrPlug and require formal review and approval by a qualified Nigerian legal practitioner prior to commercial production publication.';

export const PLATFORM_FEE_REVENUE_DISCLOSURE =
  'UrPlug’s Platform Service Fees contribute to the operation and continuous improvement of the marketplace. Revenue generated from these fees may be used at UrPlug’s reasonable business discretion to cover legitimate operating expenses, including employee salaries and operational personnel wages, customer and vendor support, marketplace moderation, software engineering, hosting, infrastructure and security, payment integration operations, vendor and origin verification quality control, fraud prevention, marketing, legal and accounting services, and general administration. These fees are marketplace service revenue and are not funds held in trust for customers or vendors.';

export const VENDOR_REGISTRATION_DECLARATIONS: string[] = [
  'I understand that UrPlug is a marketplace for foreign-used devices and that I must not misrepresent locally used devices as foreign-used.',
  'I will provide accurate product information and genuine photographs of the actual device or clearly identify any representative image.',
  'I will disclose all known defects, limitations, repairs, replacements and missing features.',
  'I will not substitute a different device without the customer’s explicit approval.',
  'I will honour the listed price and the confirmed order details.',
  'I will follow UrPlug’s delivery and fulfilment rules.',
  'I understand that delivery is my responsibility when I choose to arrange my own dispatcher.',
  'I will provide valid delivery and tracking information where available.',
  'I will cooperate with customer complaints and dispute investigations.',
  'I will follow UrPlug’s returns, refunds, replacement and warranty policies, including paying 100% of return delivery costs on every approved return.',
  'I understand the Vendor Platform Service Fee: 0.5% (min ₦500, capped at ₦1,800) for Ready for Delivery sub-orders, and 0.5% (min ₦1,500, capped at ₦3,000) for Pre-order sub-orders. Hybrid vendors are billed per product fulfilment model.',
  'I understand that UrPlug may use platform fee revenue to cover legitimate operating expenses, including necessary staff salaries, technology, support, administration and marketplace maintenance.',
  'I will not manipulate reviews, submit fake orders, engage in fraud or mislead customers.',
  'I will protect my account and keep my login credentials secure.',
  'I understand that policy updates may require renewed acceptance where appropriate.',
];

export const VENDOR_FINAL_CONSENT_LABEL =
  'I have read and agree to the UrPlug Vendor Agreement and applicable marketplace policies.';

const EFFECTIVE_DATE = '2026-11-16';
const LAST_UPDATED = '2026-11-16';
const DEFAULT_VERSION = '1.0.0';

function makeDoc(params: {
  number: number;
  slug: string;
  title: string;
  category: PolicyDocument['category'];
  summary: string;
  relatedSlugs: string[];
  requiresVendorReacceptance?: boolean;
  sections: PolicySection[];
}): PolicyDocument {
  return {
    id: `pol-${params.number}-${params.slug}`,
    slug: params.slug,
    number: params.number,
    title: params.title,
    category: params.category,
    summary: params.summary,
    currentVersion: DEFAULT_VERSION,
    effectiveDate: EFFECTIVE_DATE,
    lastUpdated: LAST_UPDATED,
    status: 'Published',
    requiresVendorReacceptance: Boolean(params.requiresVendorReacceptance),
    relatedSlugs: params.relatedSlugs,
    sections: params.sections,
    versions: [
      {
        version: DEFAULT_VERSION,
        status: 'Published',
        effectiveDate: EFFECTIVE_DATE,
        publishedAt: EFFECTIVE_DATE,
        updatedBy: 'Adaobi Nwosu (UrPlug Policy Admin)',
        changeSummary: 'Commercial baseline aligned with vendor-managed delivery, ₦3,500 checkout delivery cap, transparent customer Service fee, and 0.5% (min ₦500, max ₦1,800) vendor fee.',
        requiresVendorReacceptance: Boolean(params.requiresVendorReacceptance),
        sections: params.sections,
      },
    ],
  };
}

export const INITIAL_POLICIES: PolicyDocument[] = [
  makeDoc({
    number: 1,
    slug: 'about-urplug',
    title: 'About UrPlug',
    category: 'Core Terms',
    summary: 'Who UrPlug is, our brand promise ("Know Exactly What You’re Buying."), and how our Nigerian pre-owned technology marketplace operates.',
    relatedSlugs: ['customer-terms-and-conditions', 'vendor-agreement', 'foreign-used-device-policy'],
    sections: [
      {
        heading: '1. Marketplace Mission & Brand Promise',
        paragraphs: [
          'UrPlug is a Nigerian pre-owned technology marketplace built to bring clarity, verifiable device histories, and honest pricing to pre-owned smartphones, laptops, tablets, audio gear, cameras, and accessories.',
          'Our core brand promise is "Know Exactly What You’re Buying." Every device listing must state exact specifications, cosmetic grade, functional status, known defects, battery condition, and foreign-origin provenance before checkout.',
        ],
      },
      {
        heading: '2. Marketplace Role',
        paragraphs: [
          'UrPlug acts as an online marketplace platform connecting Nigerian buyers with identity-verified electronics merchants. UrPlug facilitates product discovery, transparent disclosures, order management, payment collection and reconciliation, Delivery Verification Code confirmation, and dispute review.',
          'UrPlug does not operate its own delivery fleet at this stage; independent vendors arrange dispatch through their own riders or third-party logistics partners.',
        ],
      },
      {
        heading: '3. Legal Review Notice',
        paragraphs: [LEGAL_REVIEW_NOTICE],
      },
    ],
  }),
  makeDoc({
    number: 2,
    slug: 'customer-terms-and-conditions',
    title: 'Customer Terms and Conditions',
    category: 'Core Terms',
    summary: 'Clear rules governing browsing, ordering, multi-vendor checkout, pricing, delivery verification, and post-purchase rights on UrPlug.',
    relatedSlugs: ['customer-platform-service-fee-policy', 'delivery-and-dispatch-policy', 'returns-and-refunds-policy'],
    sections: [
      {
        heading: '1. Eligibility & Account Accuracy',
        paragraphs: [
          'By placing an order on UrPlug, you confirm that you are legally permitted to enter transactions in Nigeria and that your full name, valid Nigerian phone number, email address, and delivery or pickup details are accurate.',
        ],
      },
      {
        heading: '2. Orders, Pricing & Multi-Vendor Fulfilment',
        paragraphs: [
          'When you purchase from multiple merchants in one cart, you make one consolidated payment covering a Parent Order and separate Vendor Sub-Orders. Each vendor fulfils their own items independently.',
          'All monetary prices are stated in Nigerian Naira (₦). Before payment, UrPlug shows the product subtotal, a single transparent Service fee calculated on eligible merchandise (excluding delivery), delivery fee (capped at ₦3,500 per checkout), and the exact payable total.',
        ],
      },
      {
        heading: '3. Delivery Verification & Inspection',
        paragraphs: [
          'For dispatched or pickup orders, you will receive a confidential one-time Delivery Verification Code. Never disclose this code to any dispatcher, courier, or vendor before physically receiving your package.',
          'Confirming delivery receipt initiates the 24-hour inspection period to inspect the item against listing disclosures without waiving your statutory rights under Nigerian law.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 3,
    slug: 'vendor-agreement',
    title: 'Vendor Agreement',
    category: 'Core Terms',
    summary: 'Commercial, listing, fulfilment, delivery, warranty, fee, and compliance obligations accepted by every UrPlug vendor.',
    relatedSlugs: ['vendor-platform-service-fee-policy', 'foreign-used-device-policy', 'vendor-rights-and-responsibilities'],
    requiresVendorReacceptance: true,
    sections: [
      {
        heading: '1. Mandatory Onboarding & Honest Representation',
        paragraphs: [
          'Before listing devices or selling on UrPlug, vendors must explicitly accept all 15 onboarding declarations and this Vendor Agreement, and remain distinct from administrative identity approval.',
          'Vendors must never list locally used (Nigeria-used) electronics as foreign-used, must not alter serials or IMEIs, and must disclose every known limitation, replacement part, SIM lock, or Wi-Fi-only status.',
        ],
      },
      {
        heading: '2. Vendor-Managed Fulfilment & Fixed Delivery Rules',
        paragraphs: [
          'Because UrPlug does not currently operate an internal logistics fleet, vendors are responsible for arranging safe dispatch through personal dispatchers or vetted third-party couriers after payment confirmation.',
          'Vendors cannot mark an order as Delivered directly; delivery is confirmed through verification of the customer’s one-time Delivery Verification Code or documented UrPlug Admin intervention.',
        ],
      },
      {
        heading: '3. Vendor Platform Service Fee & Revenue Allocation',
        paragraphs: [
          'Successful sales are subject to the applicable Vendor Platform Service Fee (delivery charges excluded): Ready for Delivery sub-orders at 0.5% (min ₦500, max ₦1,800); Pre-order sub-orders at 0.5% (min ₦1,500, absolute max ₦3,000). Hybrid vendors are assessed strictly per order line fulfilment model.',
          'For every approved return (including mismatch, defect, or goodwill approvals), the vendor pays 100% of the return delivery cost and the customer pays ₦0.',
          PLATFORM_FEE_REVENUE_DISCLOSURE,
        ],
      },
    ],
  }),
  makeDoc({
    number: 4,
    slug: 'foreign-used-device-policy',
    title: 'Foreign-Used Device Policy',
    category: 'Devices & Warranty',
    summary: 'Strict eligibility standards requiring genuine foreign-used origin, airway bill / manifest traceability, and clear distinction of verification types.',
    relatedSlugs: ['product-listing-and-disclosure-policy', 'device-condition-and-verification-policy', 'prohibited-activities-policy'],
    sections: [
      {
        heading: '1. Origin Standards',
        paragraphs: [
          'UrPlug focuses on verified foreign-used smartphones, laptops, tablets, audio devices, gaming hardware, cameras, and accessories sourced outside Nigeria (such as US, UK, EU, Canada, or Japan off-lease and carrier consignments).',
          'Nigeria-used or privately traded local devices must never be disguised or submitted under foreign-used batches.',
        ],
      },
      {
        heading: '2. Distinct Verification Processes',
        paragraphs: [
          'UrPlug separates verification layers so customers are never misled:',
        ],
        bullets: [
          'Vendor identity verification (KYC/CAC business registration checks).',
          'Foreign-use import declaration and airway bill / consignment manifest review.',
          'Vendor-declared device condition report submitted per unit or grade.',
          'IMEI, iCloud/Activation Lock, MDM, or SIM network-status checks declared by the vendor.',
          'Repair and replacement-part history disclosures.',
        ],
      },
      {
        heading: '3. Honest Verification & No Platform Physical Inspection',
        paragraphs: [
          'An identity-verified vendor badge indicates merchant KYC verification only. UrPlug does not physically inspect, test, or certify devices; all condition grades and hardware disclosures are provided by vendors while customers inspect their device during the 24-hour post-delivery assessment window.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 5,
    slug: 'product-listing-and-disclosure-policy',
    title: 'Product Listing and Disclosure Policy',
    category: 'Devices & Warranty',
    summary: 'Mandatory specification fields, defect visibility, simple condition labels, actual-unit photos, and strict no-unapproved-substitution rules.',
    relatedSlugs: ['foreign-used-device-policy', 'device-condition-and-verification-policy', 'returns-and-refunds-policy'],
    sections: [
      {
        heading: '1. Mandatory Listing Fields & Prominent Defect Alerts',
        paragraphs: [
          'Every listing must state accurate model, storage/RAM, colour, cosmetic grade (Excellent / Grade A, Very Good / Grade B, or Good / Grade C), battery health percentage or explicit unavailability, screen/battery replacement history, Face ID/biometric state, SIM lock/carrier country, and included accessories.',
          'Critical limitations (e.g., SIM Locked, Wi-Fi Only, Non-Working Face ID, Battery Below 80%) must appear prominently in clear plain language—never buried inside prose.',
        ],
      },
      {
        heading: '2. Visual Evidence Distinction',
        paragraphs: [
          'Each image in a product gallery is clearly labelled as either an Actual Unit Photo taken of the specific item or a Representative Model Photo used for general reference.',
        ],
      },
      {
        heading: '3. Zero Unapproved Substitutions',
        paragraphs: [
          'Dispatching a different model, capacity, colour, or lower cosmetic grade without prior explicit written customer approval in Transaction Chat is an unapproved substitution and qualifies for cancellation/refund.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 6,
    slug: 'device-condition-and-verification-policy',
    title: 'Device Condition and Verification Policy',
    category: 'Devices & Warranty',
    summary: 'Definitions of Excellent (Grade A), Very Good (Grade B), and Good (Grade C) cosmetic grades, kept strictly separate from functionality status ("Working", "Not working", "Not tested").',
    relatedSlugs: ['product-listing-and-disclosure-policy', 'warranty-policy'],
    sections: [
      {
        heading: '1. Cosmetic Grading Standards (Appearance Only)',
        paragraphs: [
          'UrPlug classifies physical appearance separately from functional testing across all listings, carts, checkouts, and order history snapshots:',
        ],
        bullets: [
          'Excellent (Grade A): Nearly flawless appearance with very little visible cosmetic wear.',
          'Very Good (Grade B): Minor scratches or cosmetic marks while maintaining a clean overall appearance.',
          'Good (Grade C): Visible scratches, dents or signs of use while still passing required functionality checks (any limitation is disclosed separately).',
        ],
      },
      {
        heading: '2. Immutable Order Condition Snapshots',
        paragraphs: [
          'At checkout, UrPlug records an immutable snapshot of the selected variant, price, and condition disclosures on the order record so later vendor listing edits never overwrite what you bought.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 7,
    slug: 'returns-and-refunds-policy',
    title: 'Returns and Refunds Policy',
    category: 'Devices & Warranty',
    summary: 'How wrong items, undisclosed defects, vendor cancellations, change-of-mind requests, return delivery responsibility, and prorated fee refunds work.',
    relatedSlugs: ['replacement-policy', 'complaints-and-dispute-resolution-policy', 'customer-platform-service-fee-policy'],
    sections: [
      {
        heading: '1. Qualifying Issues & Return Delivery Responsibility',
        paragraphs: [
          'Customers may submit evidence-backed return or refund claims within 30 days of verified delivery for: wrong product, spec mismatch, incorrect size/dimensions, wrong model or configuration, inaccurate condition, missing accessories/items, defective or damaged items, unapproved substitutions, or delayed/unfulfilled preorders.',
          'For every approved return, the vendor pays 100% of the return delivery fee and the customer pays ₦0. Return delivery charges are tracked separately from the original Nigerian domestic delivery fee.',
          'Limitations clearly disclosed in writing prior to checkout do not automatically qualify as undisclosed defects unless statutory consumer protections apply.',
        ],
      },
      {
        heading: '2. Refund Accounting & Fee Proration',
        paragraphs: [
          'Cancelled or unfulfilled orders do not attract retained completed-sale platform fees. Full refunds adjust applicable Service Fees and Vendor Platform Service Fees proportionally; partial refunds adjust platform fees pro rata. Third-party payment processing fees imposed by Bachs are recorded separately and may not be returned on refunds.',
          'Refunds are only recorded as Completed once confirmed by the payment processor or settlement reconciliation workflow, and high-value refunds follow Maker-Checker approval.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 8,
    slug: 'replacement-policy',
    title: 'Replacement Policy',
    category: 'Devices & Warranty',
    summary: 'Conditions under which a vendor may offer an equal-or-better inspected unit swap instead of a refund.',
    relatedSlugs: ['returns-and-refunds-policy', 'warranty-policy'],
    sections: [
      {
        heading: '1. Consent-Based Replacement',
        paragraphs: [
          'If a confirmed issue occurs during the inspection period or active warranty window and the customer prefers a swap, the vendor may propose an exact matching replacement unit verified by serial/IMEI and photos before shipping.',
          'Customers are never forced to accept a lower grade, different colour, or substitute model when a full refund is requested for a verified vendor breach.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 9,
    slug: 'warranty-policy',
    title: 'Warranty Policy',
    category: 'Devices & Warranty',
    summary: 'Default vendor warranty terms, coverage scope, exclusions, claim steps, and protection of statutory consumer rights.',
    relatedSlugs: ['device-condition-and-verification-policy', 'returns-and-refunds-policy'],
    sections: [
      {
        heading: '1. Standard Vendor Warranty Terms',
        paragraphs: [
          'Eligible devices carry the vendor’s stated hardware warranty duration (proposed default minimum benchmark: 90 days / 3 months for eligible core hardware categories subject to legal review and listing configuration), beginning on the confirmed delivery date.',
        ],
      },
      {
        heading: '2. Coverage & Statutory Rights',
        paragraphs: [
          'Warranty covers unforeseen motherboard, logic board, or factory component faults outside customer-caused physical impact, liquid submergence, or unauthorized third-party tampering.',
          'No vendor warranty may reduce or waive a customer’s mandatory consumer protection rights under Nigerian law.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 10,
    slug: 'delivery-and-dispatch-policy',
    title: 'Delivery and Dispatch Policy',
    category: 'Delivery & Inspection',
    summary: 'Vendor-managed dispatch model, fixed delivery fees per distinct vendor, In-Store Pickup rules, and delivery verification safeguards.',
    relatedSlugs: ['inspection-and-delivery-verification-policy', 'payments-and-settlement-policy'],
    requiresVendorReacceptance: true,
    sections: [
      {
        heading: '1. Vendor-Managed Logistics Model',
        paragraphs: [
          'UrPlug does not operate its own delivery fleet at this stage. Vendors arrange delivery through their own dispatch riders or trusted external couriers and must provide the dispatcher/courier name, tracking reference, dispatch date, expected delivery window, and packaging notes.',
          'In multi-vendor carts, each vendor sub-order ships independently on its own schedule.',
        ],
      },
      {
        heading: '2. One-Payment Nigerian Delivery & Pre-order Sourcing',
        paragraphs: [
          'Customers pay one complete total at checkout covering product subtotal, applicable service fee, and Nigerian domestic delivery fee calculated from the vendor’s configured Nigerian dispatch location and destination rules. Checkout is blocked if no valid domestic quote is available.',
          'For Pre-order items, the listed Sourcing Country indicates international sourcing origin only—not domestic dispatch origin. There is no surprise second domestic delivery fee when a preorder reaches Nigeria. Delivery charges are always excluded from Service Fee and Vendor Platform Service Fee calculations.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 11,
    slug: 'payments-and-settlement-policy',
    title: 'Payments and Settlement Policy',
    category: 'Fees & Payments',
    summary: 'Consolidated multi-vendor payment collection via Bachs, webhook verification, configurable gateway fee sharing, platform settlement holding, and daily batch vendor payouts.',
    relatedSlugs: ['customer-platform-service-fee-policy', 'vendor-platform-service-fee-policy', 'inspection-and-delivery-verification-policy'],
    sections: [
      {
        heading: '1. Consolidated Payment & Independent Vendor Allocation',
        paragraphs: [
          'Customers pay once per checkout via Bachs (or Demo Mode simulator during testing), creating one Parent Order and separate Vendor Sub-Orders with immutable pricing and fee snapshots.',
          'Failed, pending, or abandoned payments never create confirmed paid orders. Webhook and verify endpoints enforce cryptographic signature checks and idempotency keys so duplicate payment notifications cannot double-charge or duplicate orders.',
        ],
      },
      {
        heading: '2. Payment Gateway Charges, Settlement Hold & Daily Batch Payouts',
        paragraphs: [
          'Customer funds are collected via UrPlug’s Bachs payment flow and held for settlement until verified physical delivery confirmation plus the 24-hour post-delivery inspection window concludes without an open dispute.',
          'Third-party gateway processing charges reported by Bachs are allocated transparently using the approved 3-party split (Customer, Vendor, and UrPlug Tech Ltd. summing to 100%), separate from UrPlug’s Service Fees. Eligible cleared funds are settled to verified vendors via daily batch payouts (subject to applicable NGN payout fees and any active reserve or dispute holds).',
        ],
      },
    ],
  }),
  makeDoc({
    number: 12,
    slug: 'customer-platform-service-fee-policy',
    title: 'Service Fee Policy',
    category: 'Fees & Payments',
    summary: 'Plain-English explanation of the Service fee shown at checkout (applied once per checkout order, delivery excluded).',
    relatedSlugs: ['vendor-platform-service-fee-policy', 'payments-and-settlement-policy', 'complaints-and-dispute-resolution-policy'],
    sections: [
      {
        heading: '1. Purpose & Plain-English Explanation',
        paragraphs: [
          'The Service fee is a small charge for the marketplace services provided by UrPlug to support your purchase.',
          'It contributes to secure transaction processing, order coordination, customer and dispute support, platform security and reliability, and marketplace operations and continuous improvements.',
          'The fee is calculated once per checkout order on the eligible post-discount product subtotal (excluding delivery charges and separately disclosed gateway charges).',
        ],
      },
      {
        heading: '2. Transparency & Protection Rules',
        paragraphs: [
          'The exact Service fee in Naira is displayed transparently on your cart and checkout summary before you authorize payment: Ready for Delivery items apply 0.3% (min ₦500, max ₦1,200); Pre-order items apply 1.5% (min ₦800, max ₦2,000), calculated on eligible post-discount product subtotal (excluding delivery).',
          'Each order stores an immutable fee snapshot at checkout so historical receipts never change if platform pricing rules are updated later.',
          'This fee is NOT an insurance premium or fiduciary trust charge.',
        ],
      },
      {
        heading: '3. Revenue Usage Disclosure',
        paragraphs: [PLATFORM_FEE_REVENUE_DISCLOSURE],
      },
    ],
  }),
  makeDoc({
    number: 13,
    slug: 'vendor-platform-service-fee-policy',
    title: 'Vendor Platform Service Fee Policy',
    category: 'Fees & Payments',
    summary: 'Plain-English explanation of the Vendor Platform Service Fee: Ready for Delivery 0.5% (₦500–₦1,800) and Pre-order 0.5% (₦1,500–₦3,000 cap).',
    relatedSlugs: ['customer-platform-service-fee-policy', 'vendor-agreement', 'payments-and-settlement-policy'],
    requiresVendorReacceptance: true,
    sections: [
      {
        heading: '1. Purpose & Plain-English Explanation',
        paragraphs: [
          'The Vendor Platform Service Fee is a charge for the marketplace services provided by UrPlug to support your selling activities.',
          'These services contribute to marketplace access, product listing, customer reach, order management, transaction records, platform maintenance, vendor support and marketplace administration.',
          'The fee is calculated separately per vendor sub-order on the eligible post-discount merchandise value of a successful sale (delivery fees excluded).',
        ],
      },
      {
        heading: '2. Separate Fee Schedules (Ready for Delivery vs Pre-order)',
        paragraphs: [
          'Ready for Delivery Vendor Fee (schedule 2026.4): 0.5% of eligible merchandise value per sub-order, minimum ₦500 and maximum ₦1,800.',
          'Pre-order Vendor Fee (schedule preorder-2026.2): 0.5% of eligible merchandise value per preorder sub-order, minimum ₦1,500 and absolute maximum ₦3,000.',
          'Hybrid vendors are charged strictly per product/order line fulfilment model—never based on their account label. Every order stores the schedule ID, version, and immutable fee snapshot at checkout so historical completed transactions are never recalculated.',
          'Third-party Bachs payment processing fees are separate from UrPlug platform service fees and may not be returned on refunds.',
        ],
      },
      {
        heading: '3. Use of Platform Service Revenue',
        paragraphs: [PLATFORM_FEE_REVENUE_DISCLOSURE],
      },
    ],
  }),
  makeDoc({
    number: 14,
    slug: 'inspection-and-delivery-verification-policy',
    title: 'Inspection and Delivery Verification Policy',
    category: 'Delivery & Inspection',
    summary: 'How the confidential one-time Delivery Verification Code and 24-hour inspection period protect both customer receipt and vendor accountability.',
    relatedSlugs: ['delivery-and-dispatch-policy', 'complaints-and-dispute-resolution-policy'],
    sections: [
      {
        heading: '1. Confidential Delivery Verification Code',
        paragraphs: [
          'When a vendor marks a sub-order Dispatched or Ready for Pickup, UrPlug generates a cryptographically random, single-use, expiring Delivery Verification Code distinct from your order reference, sub-order number, payment reference, and courier tracking number.',
          'Keep this code confidential until the package is physically in your hands. Only share it once you confirm your parcel has arrived. Giving the code confirms physical receipt—it does NOT waive your right to inspect the device or report a defect.',
        ],
      },
      {
        heading: '2. Brute-Force & Override Safeguards',
        paragraphs: [
          'Codes are hashed on the server, restricted to the assigned vendor shipment, invalidated immediately upon successful verification, and locked after 5 failed entry attempts. Authorised UrPlug Admins may override stalled deliveries only with a logged justification.',
        ],
      },
      {
        heading: '3. 24-Hour Post-Delivery Inspection Window',
        paragraphs: [
          'The 24-hour inspection timer starts strictly upon verified delivery/collection—never at payment, vendor acceptance, or dispatch. Customers may report problems at any time during the window (and statutory remedies remain intact beyond 24 hours).',
        ],
      },
    ],
  }),
  makeDoc({
    number: 15,
    slug: 'complaints-and-dispute-resolution-policy',
    title: 'Complaints and Dispute Resolution Policy',
    category: 'Delivery & Inspection',
    summary: 'Structured dispute intake, evidence preservation, vendor response, Admin moderation, and fair resolution outcomes.',
    relatedSlugs: ['returns-and-refunds-policy', 'inspection-and-delivery-verification-policy'],
    sections: [
      {
        heading: '1. Reporting Order & Delivery Problems',
        paragraphs: [
          'Customers can report wrong devices, undisclosed defects, missing accessories, non-delivery, damaged parcels, overdue dispatch, unapproved substitutions, or request delivery rescheduling.',
          'Opening a dispute immediately pauses inspection timers and flags vendor payout release for review.',
        ],
      },
      {
        heading: '2. Independent Review & Audit Trail',
        paragraphs: [
          'Vendors cannot delete or unilaterally close customer complaints. Both parties submit photo/video/courier evidence in Transaction Chat while UrPlug Administrators maintain timestamped investigation logs and internal review notes before issuing a decision.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 16,
    slug: 'customer-rights-and-responsibilities',
    title: 'Customer Rights and Responsibilities',
    category: 'Core Terms',
    summary: 'Clear summary of buyer entitlements and responsible marketplace conduct.',
    relatedSlugs: ['customer-terms-and-conditions', 'inspection-and-delivery-verification-policy'],
    sections: [
      {
        heading: '1. Customer Rights',
        paragraphs: [
          'Every buyer on UrPlug is entitled to truthful specifications, upfront defect alerts, transparent pricing with exact fee itemisation, verified delivery tracking, 24-hour physical inspection upon verified delivery, and fair complaint review.',
        ],
      },
      {
        heading: '2. Customer Responsibilities',
        paragraphs: [
          'Customers must provide accurate Nigerian delivery contact details, keep their Delivery Verification Code secret until physical handover, avoid abusive or fraudulent claims, and keep payments and transaction chats on-platform.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 17,
    slug: 'vendor-rights-and-responsibilities',
    title: 'Vendor Rights and Responsibilities',
    category: 'Core Terms',
    summary: 'Merchant protections, settlement visibility, and strict obligations for inventory honesty and dispatch.',
    relatedSlugs: ['vendor-agreement', 'vendor-platform-service-fee-policy', 'prohibited-activities-policy'],
    sections: [
      {
        heading: '1. Vendor Rights',
        paragraphs: [
          'Approved vendors have the right to list qualifying foreign-used hardware, see clear fee calculations before accepting orders, respond to disputes with courier or lab evidence, and access accurate settlement ledgers.',
        ],
      },
      {
        heading: '2. Vendor Responsibilities',
        paragraphs: [
          'Vendors must ship the exact item ordered within agreed timelines, protect customer phone/address privacy, honour warranties, and absorb return logistics where a listing discrepancy or unapproved substitution is confirmed.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 18,
    slug: 'reviews-and-ratings-policy',
    title: 'Reviews and Ratings Policy',
    category: 'Privacy & Safety',
    summary: 'Verified-purchase review integrity, anti-manipulation safeguards, and moderation rules.',
    relatedSlugs: ['prohibited-activities-policy', 'customer-rights-and-responsibilities'],
    sections: [
      {
        heading: '1. Verified Purchase Requirement',
        paragraphs: [
          'Only customers with qualifying orders may publish ratings across condition accuracy, delivery speed, communication, and packaging.',
          'UrPlug prohibits paid reviews, self-dealing orders, harassment, or removal of genuine negative reviews simply because a vendor disagrees with honest buyer feedback.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 19,
    slug: 'prohibited-activities-policy',
    title: 'Prohibited Activities Policy',
    category: 'Privacy & Safety',
    summary: 'Zero-tolerance prohibitions against stolen/counterfeit devices, mislabelled local units, off-platform payment evasion, and fraud.',
    relatedSlugs: ['foreign-used-device-policy', 'vendor-agreement', 'privacy-policy'],
    sections: [
      {
        heading: '1. Strictly Prohibited Conduct',
        paragraphs: [
          'Accounts will be suspended or referred for investigation if involved in: counterfeit goods, stolen or blacklisted IMEIs, local devices passed off as foreign-used, doctored photos or identity files, undisclosed major defects, unapproved substitutions, fake orders/reviews, off-platform bank transfer solicitation, or misuse of customer contact data.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 20,
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    category: 'Privacy & Safety',
    summary: 'How UrPlug collects, secures, limits, retains, and protects personal, KYC, and transaction data in alignment with Nigerian data-protection principles.',
    relatedSlugs: ['cookie-policy', 'urplug-rights-and-responsibilities'],
    sections: [
      {
        heading: '1. Data Collection & Minimisation',
        paragraphs: [
          'UrPlug collects only necessary identity, contact, delivery address, and payment reconciliation metadata needed to fulfil orders, prevent fraud, verify vendor authenticity, and resolve disputes.',
          'Vendor KYC documents (NIN/CAC) and buyer phone/address records are restricted by role-based access controls and are never publicly exposed on storefronts or unauthenticated APIs.',
        ],
      },
      {
        heading: '2. Rights & Retention',
        paragraphs: [
          'Users may request data review or correction through Profile / Support settings. Transaction and audit records are retained as needed for dispute resolution, accounting reconciliation, and Nigerian legal compliance.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 21,
    slug: 'cookie-policy',
    title: 'Cookie Policy',
    category: 'Privacy & Safety',
    summary: 'Use of essential local storage and session cookies for cart state, authentication, saved addresses, and Nigerian state preferences.',
    relatedSlugs: ['privacy-policy', 'about-urplug'],
    sections: [
      {
        heading: '1. Essential Storage & Session Tokens',
        paragraphs: [
          'UrPlug uses essential browser storage and HTTP session state to remember your shopping cart, Nigerian state filter, saved delivery addresses, and signed-in role without third-party invasive ad-tracking networks.',
        ],
      },
    ],
  }),
  makeDoc({
    number: 22,
    slug: 'urplug-rights-and-responsibilities',
    title: 'UrPlug’s Rights and Responsibilities',
    category: 'Core Terms',
    summary: 'Platform governance powers, fee-administration bounds, dispute neutrality, security safeguards, and operational commitments.',
    relatedSlugs: ['about-urplug', 'vendor-agreement', 'complaints-and-dispute-resolution-policy'],
    sections: [
      {
        heading: '1. Platform Responsibilities',
        paragraphs: [
          'UrPlug commits to enforcing its published Service fee rules (Ready for Delivery: Customer 0.3% ₦500–₦1,200, Vendor 0.5% ₦500–₦1,800; Pre-order: Customer 1.5% ₦800–₦2,000, Vendor 0.5% ₦1,500–₦3,000), single-payment Nigerian delivery quotes, and 100% vendor-paid return delivery on approved returns, while preserving immutable historical order and fee snapshots.',
        ],
      },
      {
        heading: '2. Governance & Enforcement Rights',
        paragraphs: [
          'UrPlug reserves the right to pause listings lacking mandatory disclosures, restrict violating accounts, override stalled deliveries with documented admin justification, and update platform policies with clear versioning and notice.',
        ],
      },
    ],
  }),
];
