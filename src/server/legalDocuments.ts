import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  legalAcceptances,
  legalDocuments,
  legalDocumentVersions,
  privacyRightsRequests,
} from '../db/schema.ts';
import { appendImmutableAuditLog, HttpDomainError } from './repository.ts';

export type LegalDocType =
  | 'customer_terms'
  | 'vendor_terms'
  | 'privacy_notice'
  | 'biometric_notice'
  | 'returns_policy'
  | 'warranty_policy'
  | 'customised_policy'
  | 'policy';

export type LegalVersionStatus = 'draft' | 'published' | 'archived';

export interface LegalDocumentDto {
  id: string;
  docType: LegalDocType;
  slug: string;
  title: string;
  description: string;
  requiresCounselReview: boolean;
  currentPublishedVersionId: string | null;
  isEditable: boolean;
  publishedVersion: LegalDocumentVersionDto | null;
  latestDraftVersion: LegalDocumentVersionDto | null;
  versions: LegalDocumentVersionDto[];
}

export interface LegalDocumentVersionDto {
  id: string;
  documentId: string;
  versionNumber: string;
  contentMarkdown: string;
  contentHash: string;
  status: LegalVersionStatus;
  changeSummary: string;
  requiresReacceptance: boolean;
  publishedByUid: string | null;
  publishedAt: string | null;
  effectiveDate: string | null;
  archivedAt: string | null;
  unresolvedPlaceholders: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LegalAcceptanceDto {
  id: string;
  userUid: string;
  userType: 'customer' | 'vendor';
  documentId: string;
  documentSlug?: string;
  documentTitle?: string;
  versionId: string;
  acceptedVersion: string;
  acceptedContentHash: string;
  consentType: string;
  acceptedAt: string;
}

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /\[INSERT[^\]]*\]/gi,
  /\[TO BE SUPPLIED[^\]]*\]/gi,
  /\[SPECIFY[^\]]*\]/gi,
  /\[PENDING[^\]]*\]/gi,
  /Effective date:\s*To be supplied by UrPlug\.?/gi,
];

export function computeContentHash(contentMarkdown: string): string {
  return crypto.createHash('sha256').update(contentMarkdown.trim(), 'utf8').digest('hex');
}

export function sanitizeLegalMarkdown(raw: string): string {
  return String(raw || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*>/gi, '')
    .replace(/on[a-z]+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/on[a-z]+\s*=\s*[^\s>]+/gi, '')
    .replace(/javascript\s*:/gi, 'blocked:')
    .replace(/data\s*:\s*text\/html/gi, 'blocked:')
    .trim();
}

export function detectUnresolvedPlaceholders(
  contentMarkdown: string,
  effectiveDate?: string | null
): string[] {
  const found = new Set<string>();
  const text = String(contentMarkdown || '');
  for (const pat of PLACEHOLDER_PATTERNS) {
    const matches = text.match(pat);
    if (matches) {
      for (const m of matches) {
        found.add(m.trim());
      }
    }
  }
  const cleanEff = String(effectiveDate || '').trim();
  if (
    !cleanEff ||
    /to be supplied/i.test(cleanEff) ||
    /\[insert/i.test(cleanEff) ||
    /\[pending/i.test(cleanEff)
  ) {
    found.add('Effective date must be supplied before publication');
  }
  return Array.from(found);
}

// ==================== INITIAL EDITABLE DRAFTS (COUNSEL REVIEW REQUIRED) ====================

export const DRAFT_CUSTOMER_TERMS_MARKDOWN = `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**  
> Operating Entity: UrPlug Tech Ltd.  
> Registered Address: [INSERT REGISTERED BUSINESS ADDRESS]  
> Official Support Email: Support@urplug.app (Phone: 0704 556 3622)  
> Privacy / DPO Contact: [INSERT PRIVACY / DATA PROTECTION CONTACT EMAIL]  
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG CUSTOMER TERMS AND CONDITIONS

Effective date: To be supplied by UrPlug.

## 1. Introduction

Welcome to UrPlug.

UrPlug is a technology marketplace that connects customers with independent vendors offering phones, laptops and other electronic devices.

These Customer Terms and Conditions explain the rules that apply when you create an account, browse listings, communicate with vendors, place orders and use UrPlug’s services.

By creating an account and accepting these terms, you agree to use UrPlug responsibly and in accordance with these conditions and applicable Nigerian laws.

## 2. What UrPlug does

UrPlug provides the digital marketplace through which customers can discover products, compare listings, communicate with vendors and place orders.

Unless a particular transaction clearly states otherwise, the vendor is the seller of the product, and the purchase contract is between the customer and that vendor.

UrPlug facilitates the marketplace experience and provides the platform services described on its website.

UrPlug does not claim to physically inspect or independently test every device listed by vendors. A listing, badge or verification status must not be interpreted as proof that UrPlug personally inspected a device.

Vendor identity verification and manual business checks are different from physical product inspection.

Nothing in these terms removes any legal responsibility UrPlug may have for its own services.

## 3. Customer accounts

You must provide accurate information when registering.

You are responsible for keeping your login details secure and for notifying UrPlug if you believe someone has accessed your account without permission.

Do not create an account using another person’s identity or information without lawful authority.

UrPlug may request additional information where reasonably necessary to protect an account, investigate suspected fraud or meet a legal obligation.

Customers must be legally capable of entering into the relevant transactions. Any special arrangements for minors must be governed by a separate legally approved policy.

## 4. Product information and condition

Customers should carefully review the product description, images, specifications, condition grade, price and disclosures before placing an order.

Devices may be pre-owned, refurbished, repaired, previously used or otherwise not in brand-new condition.

Vendors must disclose material information about the actual device, including relevant issues such as:

- Battery condition.
- Screen replacement.
- Battery replacement.
- Repairs or replaced parts.
- Face ID or fingerprint functionality.
- Network or SIM restrictions.
- Wi-Fi-only functionality.
- Charging or connectivity problems.
- Physical damage.
- Any other material condition or limitation.

The product condition and disclosures supplied by the vendor are important parts of the purchase.

Customers should not assume that every used device is in identical condition.

## 5. Prices and orders

The price, applicable service charges, delivery charges, taxes and other checkout costs must be displayed before payment.

An order is subject to payment confirmation and the order acceptance process displayed on UrPlug.

Do not assume that a failed, pending or abandoned payment has successfully completed an order.

Customers must not manipulate payment processes, exploit technical errors or falsely claim that a payment has been made.

Where an order includes promotional pricing or a bundle, the terms displayed and accepted during checkout apply to that order, subject to applicable law.

## 6. Payments and delivery

Customers must use the payment methods made available through UrPlug’s authorised payment process.

Delivery information provided at checkout must be accurate.

Customers should make reasonable arrangements to receive their orders and provide correct delivery contact details.

Where delivery is handled by a vendor or its authorised delivery representative, the applicable order and delivery information will be displayed to the customer.

Customers must not falsely claim that an order was not delivered where it was properly received.

## 7. Delivery confirmation and payment release

UrPlug may apply a post-delivery period before a vendor’s payment becomes eligible for release under the applicable payment and payout terms.

Where the order qualifies for the applicable release process:

- The relevant period starts from verified delivery confirmation, not merely a vendor’s unverified claim that delivery occurred.
- A customer may use the available Release Payment action to authorise earlier release.
- A customer who identifies a genuine problem should use the Report a Problem process promptly.
- A reported issue may place the affected vendor payout on hold while the matter is reviewed.
- If no complaint is received within the applicable inspection period, the payment may become eligible for release, subject to any other valid payment, security, legal or compliance hold.

The current inspection and payout period will be displayed in the relevant order information.

This process does not remove rights a customer may have under applicable consumer-protection law or an express vendor warranty.

## 8. Returns, refunds and complaints

Customers may report a product that is materially different from its description, not working as represented, damaged, missing components or otherwise affected by a genuine transaction problem.

Customers should provide a clear explanation and relevant supporting evidence, such as photographs or videos, where reasonably available.

UrPlug will review complaints and may request information from the vendor and customer.

Returns, replacements and refunds will be handled under the applicable UrPlug policy, the vendor’s valid promises and applicable Nigerian law.

Nothing in these terms should be interpreted as removing a customer’s mandatory statutory consumer rights or creating an unlawful blanket restriction on returns or refunds.

Customers should report problems promptly, particularly where the issue is visible or apparent upon delivery.

## 9. Customer conduct

Customers agree not to:

- Use UrPlug to facilitate fraud or unlawful transactions.
- Submit false payment confirmations.
- Create fake accounts to manipulate promotions.
- Submit false complaints.
- Threaten or harass vendors or other users.
- Manipulate ratings or reviews.
- Use another person’s account without permission.
- Attempt to bypass security features or payment protections.
- Misuse another person’s personal information.

## 10. Starter Packs and Combo Deals

Where vendors offer Starter Packs or Combo Deals, the listing page shows each included device and accessory, individual quantities, and bundle savings calculated from active component stock. Bundles may only combine products owned by the same verified vendor store, and UrPlug does not silently substitute missing components.

## 11. Compatible Accessories and Smart Recommendations

Product pages may display compatible accessories suggested by the vendor or UrPlug’s compatibility matcher, prioritising in-stock accessories from the same vendor first. Compatibility suggestions are optional convenience aids and are never preselected or added without your click.

## 12. Customised Devices and Modification Honesty

UrPlug’s Customise marketplace includes vendor-supplied customised devices and customisation service requests on customer-owned devices. Vendors must truthfully disclose the original manufacturer, original base model, modified exterior or internal parts, and warranty impact. A customised housing (for example, an older phone fitted into a newer-style shell) must never be advertised as a factory-original newer model.

## 13. Customer-Owned Customisation Handover and Scope Changes

If you submit your own device to a vendor for customisation, the vendor must record intake condition notes, cosmetic photos, and masked IMEI/serial details upon handover. Any extra work or additional charge beyond the accepted quote requires your explicit approval in your account before work proceeds.

## 14. Promo Codes, Discounts and Checkout Validation

Promotional codes and campaign discounts are validated and calculated server-side during checkout. Expired, suspended, out-of-budget, or ineligible codes are rejected cleanly with the reason shown before payment.

## 15. Ratings and reviews

Reviews should reflect genuine customer experiences. Only customers who completed a qualifying purchase may submit verified-purchase reviews under the applicable review policy. Reviews must not contain knowingly false statements, personal threats, private information or abusive content. UrPlug may investigate suspicious reviews and moderate content in accordance with its published review rules and applicable law.

## 16. Mandatory 30-Day Return Guarantee

Eligible purchases delivered through UrPlug carry a mandatory minimum 30-day return window counted from verified customer physical delivery confirmation. For **every approved return**, the vendor is responsible for **100% of the return delivery fee** and the customer is charged **₦0** for return delivery. This covers wrong items, mismatched specifications, incorrect size/dimensions or model/configuration, materially inaccurate condition disclosures, missing advertised items/accessories, or defective devices. Change-of-mind requests for accurately described items are distinct from listing-mismatch claims and reviewed under the Returns and Refund Policy.

## 17. Vendor Warranties and Claims

Each verified vendor confirms their additional hardware warranty terms (0, 3, 6, or 12 months) prior to listing products, and an immutable snapshot of those terms and exclusions is saved on your order at checkout. Warranty claims may be opened from your order view.

## 18. Gifts and Recipient Protections

Where UrPlug supports gifting, the customer placing and paying for the order remains responsible for the payment and purchase. The recipient receives gift tracking and delivery confirmation tools but does not obtain control over the purchaser’s payment account or receipts, and sender anonymity is respected when selected. Customers must provide accurate recipient information with appropriate permission.

## 19. Customer conduct

Customers agree not to:

- Use UrPlug to facilitate fraud or unlawful transactions.
- Submit false payment confirmations or fake dispute claims.
- Create fake accounts to manipulate promotions or referral codes.
- Threaten, extort, or harass vendors, couriers, or other users.
- Manipulate ratings or reviews or request off-platform payments to bypass protections.
- Use another person’s account without permission or misuse private contact data.

## 20. Customer information, privacy and biometric consent separation

UrPlug processes personal information in accordance with its Privacy Notice and the Nigeria Data Protection Act (NDPA). Ordinary customer registration does not require NIN or facial biometrics. Where elevated verification is ever required, biometric processing is governed by a separate Biometric Verification Notice and requires separate explicit consent.

## 21. Intellectual property

All UrPlug trademarks, software, layout, verification marks, and marketplace materials belong to UrPlug or its licensors. Customers may not scrape, mirror, or copy marketplace listings or trademarks without written permission.

## 22. Account restrictions, suspension and termination

UrPlug may investigate suspicious activity and may restrict or suspend an account where there is a reasonable security, fraud, legal or marketplace-integrity concern, providing notice and a channel to respond or appeal unless legally restricted.

## 23. Marketplace availability and technical interruptions

UrPlug aims to provide a dependable marketplace but does not guarantee uninterrupted availability during planned maintenance, telecommunications outages, or events beyond reasonable control.

## 24. Consumer rights and responsibility

Nothing in these terms limits or excludes mandatory statutory rights under Nigerian consumer-protection law (including FCCPC protections) or liability that cannot lawfully be excluded.

## 25. Changes to these terms and re-acceptance

UrPlug may publish updated versions of these terms with an effective date. Material updates that affect ongoing rights or obligations will require your review and active re-acceptance before continuing to use affected services.

## 26. Complaints, escalation and dispute resolution

Customers should report order problems promptly inside UrPlug and use our support channels first. UrPlug reviews evidence from both buyer and vendor impartially. Customers retain the right to approach appropriate Nigerian consumer-protection or regulatory authorities.

## 27. General legal terms (Assignment, Severability and Entire Agreement)

If any clause of these terms is held invalid or unenforceable by a competent court, the remaining clauses continue in full force. Customers may not transfer account rights without UrPlug’s consent. Together with the Privacy Notice, Returns and Refund Policy, Warranty Policy, and Customised Devices Policy, these terms form the entire agreement between you and UrPlug.

## 28. Governing law and official contact

These terms are governed by the laws of the Federal Republic of Nigeria, subject to competent Nigerian courts and consumer-protection forums. For questions, complaints or notices, contact UrPlug at Support@urplug.app (Phone: 0704 556 3622) or [INSERT REGISTERED BUSINESS ADDRESS].`;

export const DRAFT_VENDOR_TERMS_MARKDOWN = `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**  
> Operating Entity: UrPlug Tech Ltd.  
> Registered Address: [INSERT REGISTERED BUSINESS ADDRESS]  
> Official Support Email: Support@urplug.app (Phone: 0704 556 3622)  
> Privacy / DPO Contact: [INSERT PRIVACY / DATA PROTECTION CONTACT EMAIL]  
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG VENDOR TERMS AND CONDITIONS

Effective date: To be supplied by UrPlug.

## 1. Introduction

Welcome to UrPlug.

These Vendor Terms and Conditions apply to businesses and authorised representatives who apply to sell products through the UrPlug marketplace.

By submitting a vendor application and accepting these terms, you agree to comply with the requirements below.

Our objective is to create a marketplace where customers can make informed purchasing decisions and legitimate vendors can grow their businesses.

## 2. Vendor eligibility and application

Vendors must provide valid CAC business registration information acceptable under UrPlug’s onboarding requirements.

The applicant must provide accurate business and representative information and confirm that they are authorised to act for the business.

UrPlug may manually review:

- Registered business name.
- CAC registration type.
- CAC registration number.
- Business registration status.
- Applicant’s identity and authority.
- Business contact details.
- Submitted business social-media links.
- Supporting registration documents where provided or requested.

Submitting an application does not guarantee approval.

A vendor may be asked to clarify information or provide additional supporting evidence before approval.

## 3. Accuracy of vendor information

Vendors must provide accurate, current and complete information.

Vendors must notify UrPlug of material changes to their registered business information, contact details, ownership or authorised representatives.

Vendors must not impersonate another business, use another business’s CAC information without authority or submit misleading registration documents.

## 4. Products and lawful ownership

Vendors must ensure that products listed on UrPlug are lawfully obtained and that they have the legal authority to sell them.

Vendors must not list stolen, counterfeit, unlawfully obtained, prohibited or otherwise restricted products.

Where a device’s identity, network status or origin is relevant to a listing, the vendor must provide accurate information.

Vendors are responsible for ensuring their products comply with applicable Nigerian laws and marketplace policies.

## 5. Accurate product descriptions

This is one of the most important obligations of every UrPlug vendor.

Vendors must describe their products honestly and provide material information that could reasonably influence a customer’s purchasing decision.

For electronic devices, relevant disclosures may include:

- Whether the device is new, pre-owned or refurbished.
- Condition grade.
- Battery health or known battery limitations.
- Screen replacement.
- Battery replacement.
- Other component replacement.
- Repair history.
- Face ID or fingerprint limitations.
- SIM or network lock status.
- Wi-Fi-only restrictions.
- Charging or connectivity problems.
- Physical damage.
- Missing accessories.
- Any other known technical limitation.

Product photographs must fairly represent the actual product being offered.

Where a listing represents a specific physical device, the photographs must show that device rather than an unrelated model or an image that materially misrepresents its condition.

Vendors must not hide important defects in a description or use misleading titles, badges, photographs or promotional claims.

## 6. Vendor promises and representations

Any material promise, warranty, statement, offer or representation made by a vendor through UrPlug must be honoured.

This includes promises made through:

- Product listings.
- Product descriptions.
- Vendor messages.
- Order conversations.
- Promotional campaigns.
- Advertised delivery commitments.
- Warranty statements.
- Included accessories.
- Free gifts.
- Free delivery offers.
- Starter Packs and Combo Deals.
- Any other offer communicated to the customer through UrPlug.

Where a vendor offers a warranty, including a stated three-month warranty or any other advertised warranty period, the vendor must honour the warranty according to the terms shown to the customer and applicable law.

Vendors must not make promises simply to persuade customers to place orders and then refuse to fulfil them.

If a vendor cannot fulfil a promise because of a genuine and unforeseen problem, the vendor must inform the customer and UrPlug promptly and cooperate toward a fair resolution.

A vendor is responsible for the accuracy of commitments made through their authorised representatives.

## 7. Prices, promotions and stock

Vendors must provide accurate product prices and stock availability.

A vendor must not:

- Create fake original prices to exaggerate discounts.
- Advertise a discount that does not genuinely exist.
- Accept orders for unavailable products without proper disclosure.
- Change an accepted order’s price without the customer’s agreement.
- Misrepresent the contents of a bundle.
- Offer a promotion that cannot reasonably be fulfilled.

All platform promotion rules, campaign funding rules, stock reservations and customer eligibility requirements must be followed.

Where UrPlug provides a promotion or bundle-management system, the vendor remains responsible for the accuracy of the products and promises included in the campaign.

## 8. Order fulfilment and delivery

Vendors must fulfil confirmed orders within the delivery commitments communicated to customers.

Vendors must:

- Prepare the correct product.
- Check the product against the accepted listing.
- Package it responsibly.
- Include all promised accessories and items.
- Use the agreed delivery arrangement.
- Provide accurate fulfilment updates.
- Cooperate with delivery confirmation.
- Avoid falsely marking an order as delivered.

A vendor must not claim delivery has taken place before the customer or authorised recipient has actually received the product.

Where a genuine delay occurs, the vendor should inform the customer and UrPlug promptly.

## 9. Customer communication

Vendors must communicate respectfully and professionally.

Vendors must not harass, threaten, deceive or intimidate customers.

Vendors must not pressure customers to make payments outside the authorised checkout process or move transactions off UrPlug in order to avoid platform protections or applicable fees.

Customer information received through UrPlug must only be used for legitimate transaction fulfilment, support and other lawful purposes.

Vendors must not misuse customer contact information for unrelated marketing without the appropriate lawful basis or permission.

## 10. Payments and vendor payouts

Vendor payments and payouts are handled according to UrPlug’s applicable payment and settlement rules, which will be displayed to vendors.

Where the current payout process applies:

- The standard release period begins after verified delivery confirmation.
- The customer may authorise earlier release using the available Release Payment action.
- Where no complaint is received within the applicable 24-hour post-delivery period, the payment may become eligible for payout.
- A valid complaint, reversal, fraud investigation, legal requirement or other recognised hold may delay the affected payout while the matter is reviewed.
- A payment marked eligible for payout is not necessarily a payment already received by the vendor.
- A payout is considered completed only when the authorised payment provider confirms its successful execution.

Any applicable service fees or vendor charges will be disclosed through the platform or relevant vendor policy before they apply.

UrPlug will not represent this arrangement as a regulated escrow service unless the relevant legal and payment-provider requirements have been satisfied.

## 11. Mandatory 30-day returns, vendor warranties and customer complaints

Every vendor onboarded onto UrPlug must explicitly confirm compliance with UrPlug’s mandatory minimum **30-day customer return policy** and declare their additional hardware warranty period (**0, 3, 6, or 12 months**), covered scope, and clear exclusions before approval or publishing listings.

- **Return delivery fee (100% vendor responsibility):** For **every approved return**, the vendor bears **100%** of the return delivery fee and the customer pays **₦0**. This includes incorrect products, specifications/size/dimensions/model mismatches, materially inaccurate condition descriptions, missing advertised accessories, and defective or damaged-on-arrival items.
- **No surprise charges:** Vendors must maintain a valid Nigerian dispatch location and domestic delivery pricing before accepting orders. Customers complete **one payment at checkout** covering product price, applicable customer service fee, and Nigerian domestic delivery.
- Vendors must respond promptly to return cases and warranty claims without tampering with buyer evidence or intimidating buyers.

## 11A. Starter Packs, Combo Deals, Accessory Compatibility and Customised Devices

- **Same-vendor bundle ownership:** Starter Packs and Combo Deals created by a vendor may only include that vendor’s own active, approved inventory. Bundle stock is calculated automatically from constituent component stock and deducted atomically upon purchase without silent substitution.
- **Truthful compatibility links:** Compatible accessories linked to devices must match real connector, size, and model compatibility. Misleading links may be disabled by UrPlug administrators.
- **Customised devices honesty:** Vendors offering customised devices (including rear housing/chassis conversions) or customisation services must always identify the true original manufacturer and base model, list all modified parts, record masked IMEI/serial and intake photos on customer-owned handovers, and obtain recorded customer approval before performing or charging for any scope change.

## 12. Vendor reviews and marketplace integrity

Vendors must not create fake reviews, pay for dishonest reviews, manipulate ratings or pressure customers to change genuine reviews.

Vendors must not attempt to remove legitimate negative reviews by threatening or harassing customers.

UrPlug may investigate suspected review manipulation and take proportionate action under its published review policy.

## 13. Business social-media information

Social-media links submitted during registration are provided for UrPlug’s manual business verification process.

They are not automatically part of the vendor’s public storefront.

Vendors must not submit another person’s private account, misleading links or accounts they are not authorised to represent.

UrPlug may request clarification where the submitted information does not reasonably match the business application.

## 14. Confidentiality and customer information

Vendors must safeguard customer details obtained through UrPlug.

Vendors must not sell, publish, expose or misuse customer information.

Vendors must take reasonable steps to prevent unauthorised access to customer information and report suspected data misuse or security incidents promptly.

## 15. Intellectual property and business representation

Vendors must have the right to use all photographs, descriptions, logos and other content they submit.

Vendors must not impersonate another brand or business or upload content that infringes another party’s rights.

Vendors grant UrPlug permission to display submitted product and business content as reasonably necessary to operate and promote the marketplace, subject to the applicable platform rules.

## 16. Marketplace rules and prohibited conduct

Vendors must not:

- Submit false CAC information.
- Misrepresent their business identity or advertise a customised older device as a newer factory-original model.
- List stolen or counterfeit products.
- Misrepresent device condition.
- Manipulate reviews or ratings.
- Create fake discounts.
- Accept orders they cannot fulfil without proper disclosure.
- Use UrPlug customer information for unrelated purposes without lawful authority.
- Attempt to bypass platform security or payment processes.
- Engage in fraudulent, deceptive or unlawful activity.
- Use abusive, threatening or discriminatory communication.

## 17. Complaints, investigations and appropriate action

UrPlug aims to resolve disputes fairly and protect both customers and legitimate vendors.

Where a credible complaint or security concern arises, UrPlug may request relevant information from the parties, review records and investigate the matter.

Depending on the circumstances and applicable law, UrPlug may take proportionate measures such as:

- Requesting clarification or supporting evidence.
- Temporarily restricting a listing, starter pack, compatibility link, or customisation service.
- Pausing a promotion.
- Placing an affected payout on a valid review hold.
- Restricting certain vendor activities.
- Temporarily suspending an account.
- Requiring corrective action.
- Ending the vendor relationship in serious or repeated cases.

Where there are reasonable grounds to suspect fraud, theft or another criminal offence, UrPlug may preserve relevant records and cooperate with competent authorities or law-enforcement agencies where legally justified or required.

A customer complaint alone does not automatically establish criminal wrongdoing.

Vendors will be given a reasonable opportunity to respond where appropriate, except where immediate protective action is necessary for security, legal or marketplace-integrity reasons.

## 18. Responsibility for vendor conduct

Vendors are responsible for their own product listings, product descriptions, product condition disclosures, advertised promises, authorised representatives, order fulfilment and compliance with applicable law.

Where a vendor’s breach causes a valid claim, loss or expense for which the vendor is legally responsible, the vendor may be required to bear the reasonable resulting liability in accordance with applicable law.

This clause does not create an unlimited or automatic right to penalise a vendor or remove any non-excludable legal rights.

## 19. UrPlug’s marketplace role

UrPlug provides the platform through which independent vendors can offer products to customers.

Unless a particular transaction expressly states otherwise, vendors remain responsible for selling and fulfilling their products.

UrPlug does not claim to have physically inspected every listed device.

Vendor verification confirms that UrPlug has completed the relevant business verification process. It is not a guarantee that every product sold by that vendor is defect-free or that every vendor statement has been independently confirmed.

Nothing in this section removes responsibilities that UrPlug itself has under applicable law.

## 20. Account suspension and termination

A vendor may close their account by following the applicable account-closure process.

UrPlug may suspend or terminate vendor access where there is a serious or repeated breach, credible fraud concern, failure to meet verification requirements or another valid reason under these terms.

Where reasonably possible, UrPlug will explain the reason and provide a route to respond or appeal.

Outstanding customer orders, legitimate refund obligations, payout reconciliation and legal record-retention requirements must be handled appropriately after suspension or termination.

## 21. Updates to vendor terms

UrPlug may update these terms where its marketplace operations, policies or legal requirements change.

Each published version must carry an effective date.

Material changes will be communicated and may require the vendor to review and accept the new version before continuing to operate the vendor account.

Previously accepted versions must remain available for historical records.

## 22. Governing law and dispute resolution

These terms are governed by the laws applicable in the Federal Republic of Nigeria.

The parties should first make reasonable efforts to resolve disputes through the UrPlug support and dispute-resolution process.

Where a dispute cannot be resolved, either party may pursue the remedies available before a court or other legally competent dispute-resolution forum.

Nothing in these terms excludes a legal right or remedy that cannot lawfully be excluded.

## 23. Contact

Vendors may contact UrPlug at Support@urplug.app (Phone: 0704 556 3622) or [INSERT REGISTERED BUSINESS ADDRESS].`;

export const DRAFT_PRIVACY_NOTICE_MARKDOWN = `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**  
> Operating Entity: UrPlug Tech Ltd.  
> Registered Address: [INSERT REGISTERED BUSINESS ADDRESS]  
> Privacy / DPO Contact: [INSERT PRIVACY / DATA PROTECTION CONTACT EMAIL]  
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG PRIVACY NOTICE

## 1. Who operates UrPlug
This Privacy Notice applies to UrPlug, operated by **UrPlug Tech Ltd.** located at **[INSERT REGISTERED BUSINESS ADDRESS]**.

## 2. Categories of personal data we collect
- **Customer registration & contact data:** Full name, email address, phone number, and password credentials.
- **Orders, delivery & communication data:** Delivery addresses, order history, delivery confirmation status, transaction chat messages, and dispute evidence.
- **Vendor application & verification data:** Registered business name, store name, CAC registration type and number, business city/state, applicant legal name and position, business email/phone, supporting CAC documents (where supplied), and private business social-media links submitted for manual verification.
- **Elevated identity verification data (only where required):** Masked NIN reference, encrypted NIN where retention is legally justified, and verification metadata returned by our authorised identity verification provider (**[INSERT SELECTED IDENTITY PROVIDER NAME]**).

## 3. Why we collect each category & lawful basis
- Account creation, checkout, fulfilment, and support: **Contractual necessity** and **legitimate marketplace operations**.
- Manual vendor CAC & social-media verification: **Fraud prevention, marketplace integrity, and legal compliance**.
- Elevated NIN or biometric liveness checks (when triggered for risk or vendor representation): **Specific user consent** (and/or documented legal obligation under Nigeria Data Protection Act **[INSERT LAWFUL BASIS REVIEW DETAILS]**).

## 4. How customer, vendor, CAC, social-media, and NIN data are handled
- Social-media links submitted during vendor onboarding are reviewed internally by authorised verification staff and **never** published automatically on public storefronts.
- Ordinary customer registration does **not** request NIN, BVN, passport images, or facial liveness.
- When NIN is required, full NIN values are masked by default, encrypted at rest, excluded from ordinary application logs and customer support tables, and accessible only to specifically authorised Identity Verification Officers or Super Admins with a recorded written reason.

## 5. Identity-verification processing & international transfers
Where elevated verification is triggered, processing may involve **[INSERT SELECTED IDENTITY PROVIDER NAME]**. International transfer arrangements and safeguards: **[INSERT INTERNATIONAL TRANSFER DETAILS OR CONFIRM NIGERIA-ONLY PROCESSING]**.

## 6. Data retention
Retention schedules and criteria used to determine retention periods: **[INSERT APPROVED RETENTION TIMELINE / CRITERIA]**.

## 7. Your data protection rights
Under applicable Nigerian data protection law, you may request access, correction, deletion, restriction, objection, or withdrawal of consent where consent is the lawful basis via UrPlug’s Privacy Rights Request tool or by contacting **[INSERT PRIVACY / DATA PROTECTION CONTACT EMAIL]**.

## 8. Privacy complaints
To raise a privacy question or complaint, contact our Data Protection / Privacy contact at **[INSERT PRIVACY / DATA PROTECTION CONTACT EMAIL]**.`;

export const DRAFT_BIOMETRIC_NOTICE_MARKDOWN = `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**  
> Operating Entity: UrPlug Tech Ltd.  
> Identity Verification Provider: [INSERT SELECTED IDENTITY PROVIDER NAME]  
> Privacy / DPO Contact: [INSERT PRIVACY / DATA PROTECTION CONTACT EMAIL]  
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG BIOMETRIC VERIFICATION NOTICE

Please read this Biometric Verification Notice carefully before starting a live camera check. Accepting general UrPlug account terms does **not** automatically authorise biometric processing.

## 1. Why a live camera liveness check is conducted
UrPlug uses live camera liveness verification strictly when required to protect accounts against impersonation, detect spoofing or replay attacks, or verify an authorised vendor representative.

## 2. What information is processed & whether facial comparison occurs
- Live camera frames/challenge signals are captured inside an encrypted session handled by **[INSERT SELECTED IDENTITY PROVIDER NAME]**.
- Whether facial comparison against an identity document or registry image is performed: **[INSERT FACE MATCH SCOPE — YES/NO & WHEN USED]**.
- Whether an ID number or identity document is transmitted with this check: **[INSERT WHETHER NIN/ID NUMBER IS PASSED TO PROVIDER]**.

## 3. Storage & deletion of raw biometric media
- UrPlug prefers storing only verification status, provider name, provider session/job reference, timestamp, purpose, result code, and consent reference—not raw video streams or facial templates.
- Raw capture retention & deletion arrangements with provider: **[INSERT PROVIDER RETENTION AND DELETION TIMELINE]**.

## 4. Who receives the verification result
Only authorised UrPlug verification workflows and authorised Identity Verification Officers (with audited access controls) receive the verification outcome.

## 5. Declining, alternative routes & withdrawing consent
- You may decline camera biometric consent by closing this check before starting.
- Alternative manual verification options when camera access or consent is unavailable: **[INSERT ALTERNATIVE MANUAL REVIEW ELIGIBILITY CRITERIA]**.
- Where consent is the lawful basis, you may withdraw consent or request deletion at any time by submitting a Privacy Rights Request or writing to **[INSERT PRIVACY / DATA PROTECTION CONTACT EMAIL]**.`;

export const DRAFT_RETURNS_POLICY_MARKDOWN = `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**  
> Operating Entity: UrPlug Tech Ltd.  
> Official Support Email: Support@urplug.app (Phone: 0704 556 3622)  
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG RETURNS AND REFUND POLICY

## 1. Mandatory 30-Day Return Window
Every verified vendor operating on UrPlug commits to UrPlug’s mandatory minimum **30-day return window** starting from the recorded **verified delivery date** of the order.

## 2. Return Delivery Fee (100% Vendor Responsibility — ₦0 Customer Charge)
For **every approved return**, the responsible vendor pays **100% of the return delivery fee** and the customer pays **₦0** at every stage. Return delivery fees are recorded separately from the original domestic checkout delivery fee.

Eligible approved return grounds include:
- Incorrect product supplied, or wrong model / configuration delivered.
- Product specifications, size, or dimensions do not match the listing.
- Materially inaccurate condition description or undisclosed hardware defect.
- Missing items or accessories advertised as included, or transit damage.
- Pre-order failure to source or exceeded permitted delay window.

The customer may open a Return Case directly from **My Orders** with clear photo/video evidence. The vendor cannot alter or delete customer evidence.

## 3. Change-of-Mind vs Listing-Mismatch Requests
A product that accurately matches every disclosed specification, size, and condition differs from a listing-mismatch or defective-item claim. Voluntary change-of-mind requests are reviewed fairly under UrPlug’s return workflow; mandatory statutory consumer rights under Nigerian law are never limited. Where any return is approved, the customer is not charged the return delivery fee.

## 4. Escalation and Admin Review
If a vendor rejects a return request or fails to respond within SLA, the customer may escalate the Return Case to UrPlug’s Support & Disputes team for impartial review of order disclosures, handover logs, and buyer evidence.

## 5. Statutory Consumer Rights
Nothing in this policy limits non-excludable consumer rights under applicable Nigerian law, including the Federal Competition and Consumer Protection Act (FCCPA).`;

export const DRAFT_WARRANTY_POLICY_MARKDOWN = `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**  
> Operating Entity: UrPlug Tech Ltd.  
> Official Support Email: Support@urplug.app (Phone: 0704 556 3622)  
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG WARRANTY POLICY

## 1. Vendor-Declared Additional Hardware Warranty
Before vendor approval or listing activation, every UrPlug vendor declares an additional hardware warranty option (**0, 3, 6, or 12 months**), specifies covered hardware components, states clear exclusions, and outlines the warranty claim procedure.

## 2. Immutable Order-Time Warranty Snapshot
At checkout, an immutable snapshot of the vendor’s confirmed warranty duration, coverage summary, exclusions, and mandatory 30-day return commitment is permanently attached to each sub-order so terms cannot be retroactively downgraded after purchase.

## 3. What Is Covered vs Excluded
- **Covered:** Genuine hardware or functional failures occurring during normal use that were not disclosed prior to sale, as specified in the order’s warranty snapshot.
- **Excluded:** Physical drop/impact damage, liquid immersion after delivery, unauthorised third-party repairs or motherboard tampering after delivery, normal consumable battery wear beyond disclosed percentages, and issues explicitly disclosed on the product listing prior to checkout.

## 4. Claim Process
Customers can open a Warranty Claim from their order details page within the active warranty duration, attaching symptom notes and photos. Vendors must respond within SLA; unresolved claims may be escalated to UrPlug Administration.`;

export const DRAFT_CUSTOMISED_POLICY_MARKDOWN = `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**  
> Operating Entity: UrPlug Tech Ltd.  
> Official Support Email: Support@urplug.app (Phone: 0704 556 3622)  
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG CUSTOMISED DEVICES POLICY

## 1. Truthful Base Model Identity Rule
Every customised device sold on UrPlug—including aesthetic housing/chassis conversions (such as fitting an older smartphone into a newer-generation housing style)—must **truthfully state the original manufacturer and original base model** in the listing title and disclosures. Advertising a modified older device as a factory-original newer model is strictly prohibited.

## 2. Mandatory Disclosure of Modified and Original Parts
Vendors must list all replaced/modified parts (housing, back glass, battery, display, buttons, camera trim), identify which original internal components remain, and clearly explain how the modification affects water resistance, wireless charging, or warranty coverage.

## 3. Customer-Owned Device Customisation Requests
When a customer submits their own device for customisation:
- **Intake Handover Record:** The vendor must log device brand, original model, masked IMEI/serial (encrypted at rest, masked to last 4 digits), intake condition notes, and photos.
- **Scope-Change Customer Approval Gate:** Any additional repair, part replacement, or extra fee discovered during work requires a written Scope Change submitted in UrPlug and approved by the customer before execution or extra billing.

## 4. Verified Payment Only
Payments for customised device orders and approved service quotes are processed strictly through UrPlug’s verified payment flows.`;

export const CORE_LEGAL_DOCUMENT_SEEDS: Array<{
  id: string;
  docType: LegalDocType;
  slug: string;
  title: string;
  description: string;
  markdown: string;
}> = [
  {
    id: 'legal-customer-terms',
    docType: 'customer_terms',
    slug: 'customer-terms-and-conditions',
    title: 'UrPlug Customer Terms and Conditions',
    description:
      'Governs customer account registration, product disclosures, Starter Packs, 24h inspection, 30-day returns, warranties, and Nigerian law.',
    markdown: DRAFT_CUSTOMER_TERMS_MARKDOWN,
  },
  {
    id: 'legal-vendor-terms',
    docType: 'vendor_terms',
    slug: 'vendor-agreement',
    title: 'UrPlug Vendor Terms and Conditions',
    description:
      'Governs CAC vendor applications, honest disclosures, 30-day returns, warranty commitments, Starter Packs, Customise rules, and payouts.',
    markdown: DRAFT_VENDOR_TERMS_MARKDOWN,
  },
  {
    id: 'legal-privacy-notice',
    docType: 'privacy_notice',
    slug: 'privacy-policy',
    title: 'UrPlug Privacy Notice',
    description:
      'Explains categories of personal data collected, lawful bases, NIN & social-media safeguards, retention, and NDPA user rights.',
    markdown: DRAFT_PRIVACY_NOTICE_MARKDOWN,
  },
  {
    id: 'legal-biometric-notice',
    docType: 'biometric_notice',
    slug: 'biometric-verification-notice',
    title: 'UrPlug Biometric Verification Notice',
    description:
      'Separate notice presented before any live-camera facial liveness processing detailing purpose, provider scope, retention, and consent withdrawal.',
    markdown: DRAFT_BIOMETRIC_NOTICE_MARKDOWN,
  },
  {
    id: 'legal-returns-policy',
    docType: 'returns_policy',
    slug: 'returns-and-refund-policy',
    title: 'UrPlug Returns and Refund Policy',
    description:
      'Explains UrPlug’s mandatory 30-day return guarantee, 100% vendor-paid return delivery on every approved return (₦0 customer share), preorder cancellations, and escalation review.',
    markdown: DRAFT_RETURNS_POLICY_MARKDOWN,
  },
  {
    id: 'legal-warranty-policy',
    docType: 'warranty_policy',
    slug: 'warranty-policy',
    title: 'UrPlug Warranty Policy',
    description:
      'Details vendor-selected additional warranties (0, 3, 6, or 12 months), immutable order snapshots, exclusions, and claim handling.',
    markdown: DRAFT_WARRANTY_POLICY_MARKDOWN,
  },
  {
    id: 'legal-customised-policy',
    docType: 'customised_policy',
    slug: 'customised-devices-policy',
    title: 'UrPlug Customised Devices Policy',
    description:
      'Governs original-model honesty on housing conversions, customer-owned device handover records, and scope-change approvals.',
    markdown: DRAFT_CUSTOMISED_POLICY_MARKDOWN,
  },
  {
    id: 'legal-customer-preorder-policy',
    docType: 'policy',
    slug: 'customer-preorder-policy',
    title: 'UrPlug Customer Preorder Policy',
    description:
      'Explains how preorder sourcing works, estimated timelines vs guarantees, representative vs actual photos, delay notifications, cancellations, refunds, and the 24-hour inspection window starting after verified delivery.',
    markdown: `# UrPlug Customer Preorder Policy (Draft — Counsel Review Required)

**Status:** Draft version for UrPlug legal review prior to live commercial launch.

## 1. What a Preorder Listing Means
A **Preorder** item is **not** currently stocked for immediate same-day dispatch in Nigeria. It is sourced from a local or international supplier after checkout (or while already in transit from a supplier). Ready-stock items are always clearly separated from Preorder items.

## 2. Sourcing Status & Estimated Timelines
Every preorder listing must distinguish between:
- **Not Yet Ordered** (sourced after your order is confirmed),
- **Already Ordered from Supplier**,
- **In Supplier Preparation**,
- **In International Transit**, and
- **Arrived Nigeria / Customs Clearance**.

Delivery windows shown before checkout are **estimates**, not absolute guarantees. International freight, airline schedules, and customs clearance may affect arrival dates.

## 3. Photos, Condition & Disclosures
Preorder listings may display **Representative Model Photos** or **Supplier Reference Images** while the unit is being sourced. Such images are clearly labelled. Actual unit photos and serial/IMEI verification occur once the device reaches the vendor’s Nigerian hub before domestic dispatch.

## 4. Delays, Failure to Source & Cancellation Rights
- Vendors may log up to **2 documented delay extensions** with a revised ETA and explanation.
- If a vendor fails to source the exact model/condition disclosed, or exceeds allowed extensions, you are entitled to request a **full cancellation and refund** or an explicit written substitution review in Transaction Chat.
- No unapproved substitution is permitted.

## 5. Single Checkout Payment, Delivery Window & 24-Hour Inspection
- Every preorder listing records a **Sourcing Country** (where the item is sourced from, separate from Nigerian domestic dispatch) and an **Estimated Delivery Window** covering the entire period from order confirmation to delivery at your Nigerian address.
- Your **Nigerian domestic delivery fee** is calculated up front using the vendor’s configured Nigerian dispatch location and delivery zones. You make **one complete checkout payment** — there is no surprise second domestic delivery payment when the item arrives in Nigeria.
- Customer Pre-order Service Fee: **1.5%** (min **₦800**, max **₦2,000**, excluding delivery).
- Your **24-hour inspection window** starts **strictly after verified customer physical delivery confirmation** using your one-time Delivery Verification PIN — never from vendor status updates or payment time.

## 6. Statutory Rights
Nothing in this policy reduces your mandatory consumer protection rights under Nigerian law.`,
  },
  {
    id: 'legal-vendor-preorder-agreement',
    docType: 'vendor_terms',
    slug: 'vendor-preorder-agreement',
    title: 'UrPlug Vendor Preorder Agreement',
    description:
      'Governs vendor eligibility, operating models, honest sourcing disclosures, evidence requirements across the 12-step milestone lifecycle, exposure caps, delay limits, and failure-to-source refund accountability.',
    markdown: `# UrPlug Vendor Preorder Agreement (Draft — Counsel Review Required)

**Status:** Draft version for UrPlug legal review.

## 1. Explicit Backend Approval Required
Vendors may not publish preorder listings without:
1. An operating model set to **Preorder Sourcing** or **Hybrid**,
2. Explicit UrPlug Admin approval (\`preorderEnabled = true\`),
3. Acceptance of this current Vendor Preorder Agreement version, and
4. Compliance with any assigned maximum preorder exposure cap.

## 2. Truthful Sourcing & Photo Representation
- Never mark an item as Ready Stock / Available for Immediate Delivery if it must be ordered from a supplier after checkout.
- Never claim an item is already ordered or in transit without verifiable purchase/tracking evidence.
- Label non-actual images strictly as **Representative Model** or **Supplier Reference**. Upload **Actual Unit QC Photos** before domestic dispatch.

## 3. Mandatory Milestone Evidence & Delay Limits
Vendors must update preorder milestones accurately and upload supporting evidence at:
- Ordered from Supplier,
- International Transit,
- Arrived Nigeria Hub, and
- Actual Unit QC & Photos.

Maximum vendor-initiated delay extensions: **2 revisions**. Further delays require Admin review and may result in order cancellation and full buyer refund.

## 4. International Vendors
Non-Nigerian international vendors are not falsely required to supply Nigerian CAC numbers, but must complete jurisdiction-appropriate business identity verification and confirm Nigerian fulfillment/customs handling disclosures.

## 5. Failure to Source & Accountability
If you cannot deliver the exact model, specs, and condition ordered, you must notify UrPlug promptly, cooperate with full buyer refund processing, and accept applicable platform reliability restrictions.`,
  },
  {
    id: 'legal-internal-preorder-ops',
    docType: 'policy',
    slug: 'internal-preorder-operational-policy',
    title: 'UrPlug Internal Preorder Operational Policy',
    description:
      'Internal governance handbook for staff overseeing preorder permissions, international vendor verification, sourcing evidence checks, exposure limits, delay escalations, and fee policy Maker-Checker activation.',
    markdown: `# UrPlug Internal Preorder Operational Policy (Internal Governance)

**Audience:** Authorized UrPlug Operations, Trust & Safety, Finance, Legal, and Super Admin staff only.

## 1. Vendor Onboarding & Exposure Controls
- Verify business identity matching vendor jurisdiction (\`local_nigeria\` vs \`international\`).
- Keep \`preorderEnabled = false\` by default until manual review confirms sourcing track record, dispute history, and customs capability.
- Assign conservative \`preorderMaxExposureNaira\` limits for newly approved preorder vendors.

## 2. Evidence Verification & Dispute Escalation
- Spot-check supplier POs, airway bills/tracking docs, and hub arrival QC photos.
- Escalate any order hitting 2 vendor delay extensions to Operations review for buyer outreach or failure-to-source refund.
- Never mark a refund Completed without payment processor confirmation or reconciled settlement record.

## 3. Fee Schedule Governance (Ready for Delivery vs Pre-order)
- **Ready for Delivery Vendor Fee (\`2026.4\`)**: **0.5%**, minimum **₦500**, maximum **₦1,800** per sub-order.
- **Pre-order Vendor Fee (\`preorder-2026.2\`)**: **0.5%**, minimum **₦1,500**, maximum **₦3,000** (absolute hard cap **₦3,000**) per preorder sub-order.
- **Customer Fees (Preserved)**: Ready for Delivery **0.3%** (**₦500–₦1,200**); Pre-order **1.5%** (**₦800–₦2,000**).
- **Hybrid Vendors & Mixed Orders**: Fee schedule is selected strictly by the fulfilment model of each product/order line — never by the vendor’s hybrid account label.
- **Historical Transactions**: Never recalculated; every order preserves its applied schedule ID, version, and fee snapshot.
- Any modification to financial fee schedules requires authorised Super Admin access and Maker-Checker governance approval.
- Bachs processing fees are recorded separately from UrPlug platform service fees and must never be conflated. Note that Bachs processing fees may not be returned on refunds.`,
  },
  {
    id: 'legal-delivery-shipping-policy',
    docType: 'policy',
    slug: 'delivery-and-shipping-policy',
    title: 'UrPlug Delivery and Shipping Policy',
    description:
      'Distinguishes international sourcing from Nigerian domestic last-mile delivery, single-payment checkout quotes, and vendor dispatch configuration requirements.',
    markdown: `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**
> Operating Entity: UrPlug Tech Ltd.
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG DELIVERY AND SHIPPING POLICY

## 1. International Sourcing vs Nigerian Domestic Last-Mile Delivery
- **International Sourcing (Pre-order only):** For preorder products, the listed **Sourcing Country** identifies where the product is sourced internationally before arriving in Nigeria. It is never described as the domestic delivery origin.
- **Nigerian Domestic Last-Mile Delivery:** All final deliveries within Nigeria are priced using UrPlug’s authoritative delivery engine based on the vendor’s configured Nigerian dispatch location, active delivery zones, destination state/city, and applicable shipping class rules.

## 2. One Complete Checkout Payment
Customers see product subtotal, applicable customer service fee, Nigerian domestic delivery fee, and final total payable **before** payment. There is **no second surprise domestic delivery payment** when a preorder reaches Nigeria. If a valid domestic delivery quote cannot be generated, checkout is blocked with a clear explanation rather than inventing a charge.

## 3. Vendor Dispatch Readiness
Both Ready for Delivery and Pre-order vendors must maintain a valid Nigerian dispatch location and active delivery configuration before accepting customer orders.`,
  },
  {
    id: 'legal-cancellation-policy',
    docType: 'policy',
    slug: 'cancellation-policy',
    title: 'UrPlug Cancellation Policy',
    description:
      'Covers Ready for Delivery and Pre-order cancellation rights, vendor failure-to-source, delay extensions, and refund processing rules.',
    markdown: `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**
> Operating Entity: UrPlug Tech Ltd.
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG CANCELLATION POLICY

## 1. Ready for Delivery Cancellations
Orders may be requested for cancellation prior to dispatch. Once dispatched, cancellations follow the Returns and Refund Policy upon delivery.

## 2. Pre-order Cancellations
Customers may request full cancellation and refund if a vendor cannot source the exact product ordered, attempts an unapproved substitution, or exceeds the maximum permitted delay extensions (2 documented revisions).

## 3. Refund Execution
Refunds follow UrPlug’s financial approval controls (including Maker-Checker review above threshold) and are reconciled against the payment provider’s actual refund capability.`,
  },
  {
    id: 'legal-dispute-resolution-policy',
    docType: 'policy',
    slug: 'dispute-resolution-policy',
    title: 'UrPlug Dispute Resolution Policy',
    description:
      'Explains impartial evidence review, payout hold protections, escalation steps, and statutory regulatory remedies in Nigeria.',
    markdown: `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**
> Operating Entity: UrPlug Tech Ltd.
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG DISPUTE RESOLUTION POLICY

## 1. Evidence Preservation & Payout Holds
Opening a return case or order dispute immediately freezes settlement release for the affected sub-order while preserving customer evidence immutably.

## 2. Review & Escalation
Customers and vendors communicate inside Order Chat. Unresolved disputes may be escalated to UrPlug’s Support & Disputes team for impartial review. Nothing in this policy prevents either party from approaching competent Nigerian courts or consumer-protection bodies (including FCCPC).`,
  },
  {
    id: 'legal-payment-service-fee-policy',
    docType: 'policy',
    slug: 'payment-and-service-fee-policy',
    title: 'UrPlug Payment and Service Fee Policy',
    description:
      'Details customer and vendor service fee schedules for Ready for Delivery vs Pre-order, hybrid line-item calculation, and separate Bachs processing fee accounting.',
    markdown: `> **DRAFT NOTICE — REQUIRES LEGAL COUNSEL REVIEW BEFORE PUBLICATION**
> Operating Entity: UrPlug Tech Ltd.
> Effective Date: [INSERT EFFECTIVE DATE]

# URPLUG PAYMENT AND SERVICE FEE POLICY

## 1. Customer Service Fees
- **Ready for Delivery:** 0.3%, minimum **₦500**, maximum **₦1,200** per checkout (excluding delivery).
- **Pre-order:** 1.5%, minimum **₦800**, maximum **₦2,000** per checkout (excluding delivery).
At checkout, UrPlug displays the exact Naira service fee and a plain-language explanation of what it covers.

## 2. Vendor Service Fees
- **Ready for Delivery (\`2026.4\`):** 0.5%, minimum **₦500**, maximum **₦1,800** per sub-order.
- **Pre-order (\`preorder-2026.2\`):** 0.5%, minimum **₦1,500**, absolute maximum **₦3,000** per preorder sub-order.
- **Hybrid Vendors:** Each order line/sub-order is assessed strictly according to its product’s fulfilment model (Ready for Delivery vs Pre-order).

## 3. Separate Payment Processing Fees
Third-party payment processing charges imposed by Bachs are accounted separately from UrPlug platform service fees. Bachs processing fees may not be returned on refunds and are reconciled separately in UrPlug’s financial ledger.

## 4. Historical Order Protection
Completed historical transactions retain the exact fee schedule version and monetary fee applied at the time of checkout and are never recalculated.`,
  },
];

function mapVersionRow(row: typeof legalDocumentVersions.$inferSelect): LegalDocumentVersionDto {
  return {
    id: row.id,
    documentId: row.documentId,
    versionNumber: row.versionNumber,
    contentMarkdown: row.contentMarkdown,
    contentHash: row.contentHash,
    status: row.status as LegalVersionStatus,
    changeSummary: row.changeSummary || '',
    requiresReacceptance: Boolean(row.requiresReacceptance),
    publishedByUid: row.publishedByUid ?? null,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    effectiveDate: row.effectiveDate ?? null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    unresolvedPlaceholders: detectUnresolvedPlaceholders(row.contentMarkdown, row.effectiveDate),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function ensureLegalDocumentsSeeded(): Promise<void> {
  const existing = await db.select().from(legalDocuments);
  const existingIds = new Set(existing.map((d) => d.id));
  for (const seed of CORE_LEGAL_DOCUMENT_SEEDS) {
    if (!existingIds.has(seed.id)) {
      await db
        .insert(legalDocuments)
        .values({
          id: seed.id,
          docType: seed.docType,
          slug: seed.slug,
          title: seed.title,
          description: seed.description,
          requiresCounselReview: true,
          currentPublishedVersionId: null,
          isEditable: true,
        })
        .onConflictDoNothing();
    }
    const versions = await db
      .select()
      .from(legalDocumentVersions)
      .where(eq(legalDocumentVersions.documentId, seed.id));
    const clean = sanitizeLegalMarkdown(seed.markdown);
    const cleanHash = computeContentHash(clean);
    if (versions.length === 0) {
      await db
        .insert(legalDocumentVersions)
        .values({
          id: `${seed.id}-v1-draft`,
          documentId: seed.id,
          versionNumber: '1.0-draft',
          contentMarkdown: clean,
          contentHash: cleanHash,
          status: 'draft',
          changeSummary: 'Initial draft seeded for Nigerian legal counsel review before publication.',
          requiresReacceptance: false,
          effectiveDate: 'To be supplied by UrPlug',
        })
        .onConflictDoNothing();
    } else {
      const initialDraft = versions.find(
        (v) =>
          v.id === `${seed.id}-v1-draft` &&
          v.status === 'draft' &&
          (v.changeSummary || '').startsWith('Initial draft seeded')
      );
      if (initialDraft && initialDraft.contentHash !== cleanHash) {
        await db
          .update(legalDocumentVersions)
          .set({
            contentMarkdown: clean,
            contentHash: cleanHash,
            updatedAt: new Date(),
          })
          .where(eq(legalDocumentVersions.id, initialDraft.id));
      }
    }
  }
}

export async function listLegalDocumentsWithVersions(): Promise<LegalDocumentDto[]> {
  await ensureLegalDocumentsSeeded();
  const [docs, allVersions] = await Promise.all([
    db.select().from(legalDocuments),
    db.select().from(legalDocumentVersions).orderBy(desc(legalDocumentVersions.createdAt)),
  ]);

  return docs.map((doc) => {
    const docVersions = allVersions.filter((v) => v.documentId === doc.id).map(mapVersionRow);
    const publishedVersion =
      docVersions.find((v) => v.id === doc.currentPublishedVersionId && v.status === 'published') ||
      docVersions.find((v) => v.status === 'published') ||
      null;
    const latestDraftVersion = docVersions.find((v) => v.status === 'draft') || null;
    return {
      id: doc.id,
      docType: doc.docType as LegalDocType,
      slug: doc.slug,
      title: doc.title,
      description: doc.description || '',
      requiresCounselReview: Boolean(doc.requiresCounselReview),
      currentPublishedVersionId: doc.currentPublishedVersionId ?? null,
      isEditable: Boolean(doc.isEditable),
      publishedVersion,
      latestDraftVersion,
      versions: docVersions,
    };
  });
}

export async function getActiveDocumentForPublicReader(slugOrId: string): Promise<{
  document: LegalDocumentDto;
  activeVersion: LegalDocumentVersionDto;
  isDraftPreview: boolean;
} | null> {
  const all = await listLegalDocumentsWithVersions();
  const doc = all.find((d) => d.slug === slugOrId || d.id === slugOrId);
  if (!doc) return null;
  if (doc.publishedVersion) {
    return { document: doc, activeVersion: doc.publishedVersion, isDraftPreview: false };
  }
  const fallback = doc.latestDraftVersion || doc.versions[0];
  if (!fallback) return null;
  return { document: doc, activeVersion: fallback, isDraftPreview: true };
}

export async function createLegalDocumentDraft(params: {
  documentId: string;
  versionNumber: string;
  contentMarkdown: string;
  changeSummary: string;
  effectiveDate?: string | null;
  requiresReacceptance?: boolean;
  actorUid: string;
  actorRole: string;
}): Promise<LegalDocumentVersionDto> {
  await ensureLegalDocumentsSeeded();
  const docs = await db
    .select()
    .from(legalDocuments)
    .where(eq(legalDocuments.id, params.documentId))
    .limit(1);
  if (!docs[0]) {
    throw new HttpDomainError(404, 'Legal document not found.');
  }

  const cleanVersion = params.versionNumber.trim();
  if (!cleanVersion || cleanVersion.length > 40) {
    throw new HttpDomainError(400, 'Version number must be 1–40 characters.');
  }

  const cleanContent = sanitizeLegalMarkdown(params.contentMarkdown);
  if (cleanContent.length < 40) {
    throw new HttpDomainError(400, 'Document content is too short.');
  }

  const dup = await db
    .select()
    .from(legalDocumentVersions)
    .where(
      and(
        eq(legalDocumentVersions.documentId, params.documentId),
        eq(legalDocumentVersions.versionNumber, cleanVersion)
      )
    )
    .limit(1);
  if (dup[0]) {
    throw new HttpDomainError(409, `Version "${cleanVersion}" already exists for this document.`);
  }

  const versionId = `lv-${params.documentId}-${crypto.randomUUID().slice(0, 8)}`;
  const [created] = await db
    .insert(legalDocumentVersions)
    .values({
      id: versionId,
      documentId: params.documentId,
      versionNumber: cleanVersion,
      contentMarkdown: cleanContent,
      contentHash: computeContentHash(cleanContent),
      status: 'draft',
      changeSummary: params.changeSummary.trim() || 'Draft update',
      requiresReacceptance: Boolean(params.requiresReacceptance),
      effectiveDate: params.effectiveDate?.trim() || null,
    })
    .returning();

  await appendImmutableAuditLog({
    actorId: params.actorUid,
    actorRole: params.actorRole,
    department: 'technical_platform',
    action: 'legal_draft_created',
    targetType: 'legal_document_version',
    targetId: versionId,
    afterState: { documentId: params.documentId, versionNumber: cleanVersion },
    reason: params.changeSummary.trim() || 'Created legal document draft',
  });

  return mapVersionRow(created);
}

export async function updateLegalDocumentDraft(params: {
  versionId: string;
  contentMarkdown?: string;
  changeSummary?: string;
  effectiveDate?: string | null;
  requiresReacceptance?: boolean;
  actorUid: string;
  actorRole: string;
}): Promise<LegalDocumentVersionDto> {
  const existingRows = await db
    .select()
    .from(legalDocumentVersions)
    .where(eq(legalDocumentVersions.id, params.versionId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) {
    throw new HttpDomainError(404, 'Legal document version not found.');
  }
  if (existing.status !== 'draft') {
    throw new HttpDomainError(
      409,
      'Published or archived legal versions are immutable and cannot be overwritten. Create a new draft version instead.'
    );
  }

  const nextContent =
    params.contentMarkdown !== undefined
      ? sanitizeLegalMarkdown(params.contentMarkdown)
      : existing.contentMarkdown;
  if (nextContent.length < 40) {
    throw new HttpDomainError(400, 'Document content cannot be shorter than 40 characters.');
  }

  const [updated] = await db
    .update(legalDocumentVersions)
    .set({
      contentMarkdown: nextContent,
      contentHash: computeContentHash(nextContent),
      ...(params.changeSummary !== undefined ? { changeSummary: params.changeSummary.trim() } : {}),
      ...(params.effectiveDate !== undefined
        ? { effectiveDate: params.effectiveDate?.trim() || null }
        : {}),
      ...(params.requiresReacceptance !== undefined
        ? { requiresReacceptance: Boolean(params.requiresReacceptance) }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(legalDocumentVersions.id, existing.id))
    .returning();

  await appendImmutableAuditLog({
    actorId: params.actorUid,
    actorRole: params.actorRole,
    department: 'technical_platform',
    action: 'legal_draft_updated',
    targetType: 'legal_document_version',
    targetId: existing.id,
    afterState: {
      documentId: existing.documentId,
      versionNumber: existing.versionNumber,
      contentHash: updated.contentHash,
    },
    reason: params.changeSummary?.trim() || 'Edited legal document draft',
  });

  return mapVersionRow(updated);
}

export async function publishLegalDocumentVersion(params: {
  versionId: string;
  effectiveDate?: string;
  changeSummary?: string;
  requiresReacceptance?: boolean;
  actorUid: string;
  actorRole: string;
}): Promise<LegalDocumentVersionDto> {
  const existingRows = await db
    .select()
    .from(legalDocumentVersions)
    .where(eq(legalDocumentVersions.id, params.versionId))
    .limit(1);
  const target = existingRows[0];
  if (!target) {
    throw new HttpDomainError(404, 'Legal document version not found.');
  }
  if (target.status !== 'draft') {
    throw new HttpDomainError(
      409,
      `Version "${target.versionNumber}" is already ${target.status} and cannot be republished.`
    );
  }

  const nextEffective = (params.effectiveDate ?? target.effectiveDate ?? '').trim();
  const unresolved = detectUnresolvedPlaceholders(target.contentMarkdown, nextEffective);
  if (unresolved.length > 0) {
    throw new HttpDomainError(
      422,
      `Cannot publish while unresolved legal placeholders remain: ${unresolved.slice(0, 4).join('; ')}`
    );
  }

  const now = new Date();
  await db
    .update(legalDocumentVersions)
    .set({
      status: 'archived',
      archivedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(legalDocumentVersions.documentId, target.documentId),
        eq(legalDocumentVersions.status, 'published')
      )
    );

  const [published] = await db
    .update(legalDocumentVersions)
    .set({
      status: 'published',
      publishedByUid: params.actorUid,
      publishedAt: now,
      effectiveDate: nextEffective,
      changeSummary:
        params.changeSummary?.trim() || target.changeSummary || 'Published updated legal terms.',
      requiresReacceptance:
        params.requiresReacceptance !== undefined
          ? Boolean(params.requiresReacceptance)
          : target.requiresReacceptance,
      updatedAt: now,
    })
    .where(eq(legalDocumentVersions.id, target.id))
    .returning();

  await db
    .update(legalDocuments)
    .set({
      currentPublishedVersionId: target.id,
      updatedAt: now,
    })
    .where(eq(legalDocuments.id, target.documentId));

  await appendImmutableAuditLog({
    actorId: params.actorUid,
    actorRole: params.actorRole,
    department: 'technical_platform',
    action: 'legal_version_published',
    targetType: 'legal_document_version',
    targetId: target.id,
    afterState: {
      documentId: target.documentId,
      versionNumber: target.versionNumber,
      contentHash: target.contentHash,
      effectiveDate: nextEffective,
      requiresReacceptance: published.requiresReacceptance,
    },
    reason: params.changeSummary?.trim() || `Published ${target.versionNumber}`,
  });

  return mapVersionRow(published);
}

export async function archiveLegalDocumentVersion(params: {
  versionId: string;
  reason: string;
  actorUid: string;
  actorRole: string;
}): Promise<LegalDocumentVersionDto> {
  const existingRows = await db
    .select()
    .from(legalDocumentVersions)
    .where(eq(legalDocumentVersions.id, params.versionId))
    .limit(1);
  const target = existingRows[0];
  if (!target) {
    throw new HttpDomainError(404, 'Legal document version not found.');
  }
  if (target.status === 'archived') {
    return mapVersionRow(target);
  }
  const now = new Date();
  const [archived] = await db
    .update(legalDocumentVersions)
    .set({
      status: 'archived',
      archivedAt: now,
      updatedAt: now,
    })
    .where(eq(legalDocumentVersions.id, target.id))
    .returning();

  await db
    .update(legalDocuments)
    .set({ currentPublishedVersionId: null, updatedAt: now })
    .where(
      and(
        eq(legalDocuments.id, target.documentId),
        eq(legalDocuments.currentPublishedVersionId, target.id)
      )
    );

  await appendImmutableAuditLog({
    actorId: params.actorUid,
    actorRole: params.actorRole,
    department: 'technical_platform',
    action: 'legal_version_archived',
    targetType: 'legal_document_version',
    targetId: target.id,
    reason: params.reason || 'Archived legal document version',
  });

  return mapVersionRow(archived);
}

export async function recordLegalAcceptance(params: {
  userUid: string;
  userType: 'customer' | 'vendor';
  documentSlugOrId: string;
  versionId?: string;
  consentType?: string;
  sessionMeta?: Record<string, unknown>;
}): Promise<LegalAcceptanceDto> {
  await ensureLegalDocumentsSeeded();
  const docs = await listLegalDocumentsWithVersions();
  const doc = docs.find((d) => d.slug === params.documentSlugOrId || d.id === params.documentSlugOrId);
  if (!doc) {
    throw new HttpDomainError(404, 'Legal document not found.');
  }
  const version =
    (params.versionId ? doc.versions.find((v) => v.id === params.versionId) : undefined) ||
    doc.publishedVersion ||
    doc.latestDraftVersion ||
    doc.versions[0];
  if (!version) {
    throw new HttpDomainError(404, 'No version available to accept for this legal document.');
  }

  const accId = `lacc-${crypto.randomUUID()}`;
  const [inserted] = await db
    .insert(legalAcceptances)
    .values({
      id: accId,
      userUid: params.userUid,
      userType: params.userType,
      documentId: doc.id,
      versionId: version.id,
      acceptedVersion: version.versionNumber,
      acceptedContentHash: version.contentHash,
      consentType: params.consentType || 'terms_acceptance',
      sessionMeta: params.sessionMeta || {},
    })
    .returning();

  return {
    id: inserted.id,
    userUid: inserted.userUid,
    userType: inserted.userType as 'customer' | 'vendor',
    documentId: inserted.documentId,
    documentSlug: doc.slug,
    documentTitle: doc.title,
    versionId: inserted.versionId,
    acceptedVersion: inserted.acceptedVersion,
    acceptedContentHash: inserted.acceptedContentHash,
    consentType: inserted.consentType,
    acceptedAt: inserted.acceptedAt.toISOString(),
  };
}

export async function getUserLegalAcceptanceSummary(params: {
  userUid: string;
  userType: 'customer' | 'vendor';
}): Promise<{
  acceptances: LegalAcceptanceDto[];
  pendingReacceptances: Array<{
    documentId: string;
    slug: string;
    title: string;
    versionId: string;
    versionNumber: string;
    changeSummary: string;
    effectiveDate: string | null;
  }>;
}> {
  const [docs, userAcceptances] = await Promise.all([
    listLegalDocumentsWithVersions(),
    db
      .select()
      .from(legalAcceptances)
      .where(eq(legalAcceptances.userUid, params.userUid))
      .orderBy(desc(legalAcceptances.acceptedAt)),
  ]);

  const docById = new Map(docs.map((d) => [d.id, d]));
  const acceptedVersionIds = new Set(userAcceptances.map((a) => a.versionId));

  const targetSlugs =
    params.userType === 'vendor'
      ? [
          'vendor-agreement',
          'privacy-policy',
          'returns-and-refund-policy',
          'warranty-policy',
          'customised-devices-policy',
        ]
      : [
          'customer-terms-and-conditions',
          'privacy-policy',
          'returns-and-refund-policy',
          'warranty-policy',
          'customised-devices-policy',
        ];

  const pendingReacceptances: Array<{
    documentId: string;
    slug: string;
    title: string;
    versionId: string;
    versionNumber: string;
    changeSummary: string;
    effectiveDate: string | null;
  }> = [];

  for (const doc of docs) {
    if (!targetSlugs.includes(doc.slug)) continue;
    const pub = doc.publishedVersion;
    if (pub && pub.requiresReacceptance && !acceptedVersionIds.has(pub.id)) {
      pendingReacceptances.push({
        documentId: doc.id,
        slug: doc.slug,
        title: doc.title,
        versionId: pub.id,
        versionNumber: pub.versionNumber,
        changeSummary: pub.changeSummary,
        effectiveDate: pub.effectiveDate,
      });
    }
  }

  return {
    acceptances: userAcceptances.map((a) => {
      const doc = docById.get(a.documentId);
      return {
        id: a.id,
        userUid: a.userUid,
        userType: a.userType as 'customer' | 'vendor',
        documentId: a.documentId,
        documentSlug: doc?.slug,
        documentTitle: doc?.title,
        versionId: a.versionId,
        acceptedVersion: a.acceptedVersion,
        acceptedContentHash: a.acceptedContentHash,
        consentType: a.consentType,
        acceptedAt: a.acceptedAt.toISOString(),
      };
    }),
    pendingReacceptances,
  };
}

export async function createPrivacyRightsRequest(params: {
  userUid: string;
  requestType: 'access' | 'correction' | 'deletion' | 'restriction' | 'withdraw_consent' | 'objection';
  details: string;
  isDemo?: boolean;
}) {
  const id = `prr-${crypto.randomUUID()}`;
  const [created] = await db
    .insert(privacyRightsRequests)
    .values({
      id,
      userUid: params.userUid,
      requestType: params.requestType,
      status: 'submitted',
      details: params.details.trim(),
      isDemo: Boolean(params.isDemo),
    })
    .returning();
  return created;
}
