import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ==================== CORE USERS, SESSIONS & RBAC ====================

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    name: text('name').notNull(),
    phone: text('phone').default(''),
    state: text('state').default('Lagos State'),
    preferredDeliveryState: text('preferred_delivery_state'),
    preferredDeliveryCity: text('preferred_delivery_city'),
    locationSuggestionsEnabled: boolean('location_suggestions_enabled').notNull().default(true),
    preferredLocationConfirmedAt: timestamp('preferred_location_confirmed_at'),
    role: text('role').notNull().default('buyer'),
    passwordHash: text('password_hash'),
    isSuspended: boolean('is_suspended').notNull().default(false),
    sessionVersion: integer('session_version').notNull().default(1),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    emailVerified: boolean('email_verified').notNull().default(false),
    phoneVerified: boolean('phone_verified').notNull().default(false),
    primaryContactChannel: text('primary_contact_channel').notNull().default('email'),
    contactOtpHash: text('contact_otp_hash'),
    contactOtpChannel: text('contact_otp_channel'),
    contactOtpExpiresAt: timestamp('contact_otp_expires_at'),
    contactOtpAttempts: integer('contact_otp_attempts').notNull().default(0),
    contactOtpLockedUntil: timestamp('contact_otp_locked_until'),
    birthDay: integer('birth_day'),
    birthMonth: integer('birth_month'),
    birthdayOptIn: boolean('birthday_opt_in').notNull().default(false),
    marketingOptIn: boolean('marketing_opt_in').notNull().default(false),
    lastBirthdayNotifiedYear: integer('last_birthday_notified_year'),
    restrictionStatus: text('restriction_status').notNull().default('active'), // active | restricted | suspended
    restrictionReason: text('restriction_reason'),
    restrictedByUid: text('restricted_by_uid'),
    restrictedAt: timestamp('restricted_at'),
    ninStatus: text('nin_status').notNull().default('not_started'), // not_started | awaiting_user | in_progress | verified | passed | failed | manual_review | expired | cancelled | provider_unavailable | not_configured
    ninLast4: text('nin_last4'),
    ninHash: text('nin_hash'),
    ninEncrypted: text('nin_encrypted'),
    ninRetentionExpiresAt: timestamp('nin_retention_expires_at'),
    ninVerifiedName: text('nin_verified_name'),
    verifiedLegalName: text('verified_legal_name'),
    ninMismatchReported: boolean('nin_mismatch_reported').notNull().default(false),
    ninMismatchNotes: text('nin_mismatch_notes'),
    ninConsentRecordedAt: timestamp('nin_consent_recorded_at'),
    ninVerifiedAt: timestamp('nin_verified_at'),
    ninProviderRef: text('nin_provider_ref'),
    livenessStatus: text('liveness_status').notNull().default('not_started'), // not_started | awaiting_user | in_progress | passed | failed | manual_review | expired | cancelled | provider_unavailable | not_configured
    livenessVerifiedAt: timestamp('liveness_verified_at'),
    livenessProviderRef: text('liveness_provider_ref'),
    livenessAvatarConsent: boolean('liveness_avatar_consent').notNull().default(false),
    faceMatchStatus: text('face_match_status').notNull().default('not_performed'), // not_performed | pending | matched | not_matched
    profileAvatarFileId: text('profile_avatar_file_id'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_users_role').on(t.role),
    index('idx_users_state').on(t.state),
    index('idx_users_nin_hash').on(t.ninHash),
    index('idx_users_birth_md').on(t.birthMonth, t.birthDay),
  ]
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    roleSnapshot: text('role_snapshot').notNull(),
    sessionVersion: integer('session_version').notNull().default(1),
    revokedAt: timestamp('revoked_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_auth_sessions_user_uid').on(t.userUid),
    index('idx_auth_sessions_expires_at').on(t.expiresAt),
  ]
);

export const staffProfiles = pgTable('staff_profiles', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .notNull()
    .unique()
    .references(() => users.uid, { onDelete: 'cascade' }),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  hierarchyRole: text('hierarchy_role').notNull().default('department_staff'),
  rolePreset: text('role_preset').notNull().default('operations'),
  departments: jsonb('departments').$type<string[]>().notNull().default([]),
  permissions: jsonb('permissions')
    .$type<
      Record<
        string,
        { view: boolean; manage: boolean; approve: boolean; viewSensitive: boolean }
      >
    >()
    .notNull()
    .default({}),
  isActive: boolean('is_active').notNull().default(true),
  mfaRequired: boolean('mfa_required').notNull().default(true),
  createdBy: text('created_by').notNull().default('system'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ==================== VENDORS, KYC & PRIVATE SOCIAL VERIFICATION ====================

export const vendors = pgTable(
  'vendors',
  {
    id: text('id').primaryKey(),
    vendorNumber: text('vendor_number').notNull().unique(),
    ownerUid: text('owner_uid'),
    name: text('name').notNull(),
    city: text('city').default(''),
    state: text('state').notNull().default('Lagos State'),
    storefrontBannerFileId: text('storefront_banner_file_id'),
    storefrontLogoFileId: text('storefront_logo_file_id'),
    publicStorefrontSettings: jsonb('public_storefront_settings').$type<Record<string, unknown>>().default({}),
    verificationStatus: text('verification_status').notNull().default('Under Review'),
    identityStatus: text('identity_status').notNull().default('Under Review'),
    socialVerificationStatus: text('social_verification_status')
      .notNull()
      .default('Under Review'),
    kycDocuments: jsonb('kyc_documents').$type<Record<string, unknown>>().default({}),
    payoutBank: jsonb('payout_bank').$type<Record<string, unknown>>().default({}),
    originVerified: boolean('origin_verified').notNull().default(false),
    suspended: boolean('suspended').notNull().default(false),
    businessType: text('business_type').notNull().default('registered_business'),
    cacNumber: text('cac_number').default(''),
    cacStatus: text('cac_status').notNull().default('not_submitted'), // not_submitted | under_review | approved | needs_info | rejected
    cacVerifiedAt: timestamp('cac_verified_at'),
    cacDocumentFileId: text('cac_document_file_id'),
    repNinStatus: text('rep_nin_status').notNull().default('not_started'),
    repLivenessStatus: text('rep_liveness_status').notNull().default('not_started'),
    repFaceMatchStatus: text('rep_face_match_status').notNull().default('not_performed'),
    bankVerificationStatus: text('bank_verification_status').notNull().default('unverified'),
    resubmissionCount: integer('resubmission_count').notNull().default(0),
    lastVerificationNotes: text('last_verification_notes'),
    returnPolicy30DayAccepted: boolean('return_policy_30_day_accepted').notNull().default(true),
    returnPolicyConfirmedAt: timestamp('return_policy_confirmed_at'),
    additionalWarrantyMonths: integer('additional_warranty_months').notNull().default(3),
    warrantyCoverage: text('warranty_coverage').default('Hardware defects not caused by accidental damage, liquid ingress, or buyer modification.'),
    warrantyExclusions: text('warranty_exclusions').default('Physical impact damage, water damage, unauthorised third-party repairs, and pre-disclosed listing limitations.'),
    warrantyClaimProcess: text('warranty_claim_process').default('Submit a warranty claim directly inside your UrPlug order within the active warranty period.'),
    warrantyConfirmedAt: timestamp('warranty_confirmed_at'),
    bachsAccountId: text('bachs_account_id'),
    bachsOnboardingStatus: text('bachs_onboarding_status').notNull().default('not_started'),
    bachsTransfersEnabled: boolean('bachs_transfers_enabled').notNull().default(false),
    bachsPayoutsEnabled: boolean('bachs_payouts_enabled').notNull().default(false),
    bachsPayoutDestinationId: text('bachs_payout_destination_id'),
    bachsRequirementsDue: jsonb('bachs_requirements_due').$type<string[]>().notNull().default([]),
    payoutSchedule: text('payout_schedule').notNull().default('daily_batch'),
    reserveBalanceNaira: integer('reserve_balance_naira').notNull().default(0),
    operatingModel: text('operating_model').notNull().default('available_for_delivery'), // available_for_delivery | preorder_sourcing | hybrid
    country: text('country').notNull().default('Nigeria'),
    jurisdictionType: text('jurisdiction_type').notNull().default('local_nigeria'), // local_nigeria | international
    preorderEnabled: boolean('preorder_enabled').notNull().default(false),
    preorderApprovedAt: timestamp('preorder_approved_at'),
    preorderApprovedByUid: text('preorder_approved_by_uid'),
    preorderMaxExposureNaira: integer('preorder_max_exposure_naira').notNull().default(0),
    sourcingRegions: jsonb('sourcing_regions').$type<string[]>().notNull().default([]),
    nigerianPartnerName: text('nigerian_partner_name'),
    requestedOperatingModel: text('requested_operating_model'),
    operatingModelRequestStatus: text('operating_model_request_status'), // pending | approved | rejected
    operatingModelRequestNotes: text('operating_model_request_notes'),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendors_status').on(t.verificationStatus),
    index('idx_vendors_state').on(t.state),
    index('idx_vendors_owner_uid').on(t.ownerUid),
  ]
);

export const vendorVerificationEvents = pgTable(
  'vendor_verification_events',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    decision: text('decision').notNull(),
    actorUid: text('actor_uid').notNull(),
    notes: text('notes').default(''),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_vendor_verif_events_vendor_id').on(t.vendorId)]
);

// Private social media links for internal verification only (NEVER exposed to public APIs)
export const vendorSocialVerifications = pgTable(
  'vendor_social_verifications',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    handleOrUrl: text('handle_or_url').notNull(),
    normalizedUrl: text('normalized_url').notNull(),
    verified: boolean('verified').notNull().default(false),
    verifiedByUid: text('verified_by_uid'),
    verifiedAt: timestamp('verified_at'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_social_verif_vendor_id').on(t.vendorId),
    uniqueIndex('uq_vendor_social_platform_url').on(t.vendorId, t.platform, t.normalizedUrl),
  ]
);

export const vendorVerificationAccessLogs = pgTable(
  'vendor_verification_access_logs',
  {
    id: serial('id').primaryKey(),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    accessType: text('access_type').notNull(), // 'kyc_bank_reveal' | 'social_links_reveal'
    reason: text('reason').notNull(),
    accessedFields: jsonb('accessed_fields').$type<string[]>().notNull().default([]),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_access_logs_vendor_id').on(t.vendorId),
    index('idx_vendor_access_logs_actor_uid').on(t.actorUid),
  ]
);

// ==================== CATALOGUE, CATEGORIES, UNITS & PRICE HISTORY ====================

export const categories = pgTable('categories', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  label: text('label').notNull(),
  description: text('description').default(''),
  brandNewEnabled: boolean('brand_new_enabled').notNull().default(false),
  displayOrder: integer('display_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const listings = pgTable(
  'listings',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    category: text('category').notNull(),
    subcategory: text('subcategory'),
    brand: text('brand').notNull(),
    priceNaira: integer('price_naira').notNull(),
    stockQuantity: integer('stock_quantity').notNull().default(1),
    isSingleUnit: boolean('is_single_unit').notNull().default(true),
    cosmeticGrade: text('cosmetic_grade').notNull(),
    verifiedVendor: boolean('verified_vendor').notNull().default(false),
    originVerified: boolean('origin_verified').notNull().default(false),
    isCustomised: boolean('is_customised').notNull().default(false),
    compatibilityProfile: jsonb('compatibility_profile').$type<Record<string, unknown>>().default({}),
    customisationSpec: jsonb('customisation_spec').$type<Record<string, unknown>>().default({}),
    disclosedFaults: jsonb('disclosed_faults').$type<string[]>().notNull().default([]),
    conditionReport: jsonb('condition_report').$type<Record<string, unknown>>().notNull(),
    availabilityType: text('availability_type').notNull().default('ready_stock'), // ready_stock | preorder
    conditionType: text('condition_type').notNull().default('pre_owned'), // new | open_box | pre_owned | refurbished | repaired | for_parts
    listingStatus: text('listing_status').notNull().default('active'), // active | paused | draft | sold | archived | pending_review
    archivedAt: timestamp('archived_at'),
    preorderMetaJson: jsonb('preorder_meta_json').$type<Record<string, unknown>>(),
    categoryAttributesJson: jsonb('category_attributes_json').$type<Record<string, unknown>>(),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_listings_vendor_id').on(t.vendorId),
    index('idx_listings_category_price').on(t.category, t.priceNaira),
  ]
);

export const deviceUnits = pgTable(
  'device_units',
  {
    id: text('id').primaryKey(),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    configurationKey: text('configuration_key'),
    unitCode: text('unit_code'),
    imeiOrSerialHash: text('imei_or_serial_hash').notNull(),
    encryptedImei: text('encrypted_imei'),
    imeiLast4: text('imei_last4').notNull().default('0000'),
    storage: text('storage'),
    ram: text('ram'),
    color: text('color'),
    cosmeticGrade: text('cosmetic_grade').notNull(),
    unitPriceNaira: integer('unit_price_naira'),
    batteryHealth: integer('battery_health'),
    batteryCycles: integer('battery_cycles'),
    functionalStatus: text('functional_status').notNull().default('Fully Functional'),
    simLockStatus: text('sim_lock_status').default('Unlocked'),
    biometricStatus: text('biometric_status').default('Working'),
    screenOriginality: text('screen_originality').default('Original'),
    repairHistory: jsonb('repair_history').$type<Array<Record<string, unknown>>>().notNull().default([]),
    replacedComponents: jsonb('replaced_components').$type<string[]>().notNull().default([]),
    disclosedFaults: jsonb('disclosed_faults').$type<string[]>().notNull().default([]),
    unitPhotos: jsonb('unit_photos').$type<string[]>().notNull().default([]),
    hasActualPhotos: boolean('has_actual_photos').notNull().default(false),
    conditionReport: jsonb('condition_report').$type<Record<string, unknown>>().default({}),
    catalogueModelId: text('catalogue_model_id'),
    hardwareModelNumber: text('hardware_model_number'),
    applePartNumber: text('apple_part_number'),
    regionalVersionLabel: text('regional_version_label'),
    regionalIdSource: text('regional_id_source'),
    batteryCycleCountStatus: text('battery_cycle_count_status').notNull().default('not_disclosed'),
    batteryCycleCountSource: text('battery_cycle_count_source'),
    cameraShutterCount: integer('camera_shutter_count'),
    warrantyMonths: integer('warranty_months'),
    unitChecklistJson: jsonb('unit_checklist_json').$type<Record<string, unknown>>().default({}),
    subcategorySpecsJson: jsonb('subcategory_specs_json').$type<Record<string, unknown>>().default({}),
    vendorPhotoAuthenticityConfirmed: boolean('vendor_photo_authenticity_confirmed').notNull().default(false),
    deviceClassification: text('device_classification').notNull().default('standard_preowned'), // standard_preowned | customised_converted
    repairedMotherboard: boolean('repaired_motherboard').notNull().default(false),
    replacedPartsList: jsonb('replaced_parts_list').$type<string[]>().notNull().default([]),
    hasDefects: boolean('has_defects').notNull().default(false),
    defectNotes: text('defect_notes').default(''),
    unitNotes: text('unit_notes').default(''),
    quantityAvailable: integer('quantity_available').notNull().default(1),
    unitStatus: text('unit_status').notNull().default('available'), // available | reserved | sold | archived
    reservedBySessionRef: text('reserved_by_session_ref'),
    reservedUntil: timestamp('reserved_until'),
    allocatedOrderId: text('allocated_order_id'),
    conditionSummary: text('condition_summary').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_device_units_listing_id').on(t.listingId),
    index('idx_device_units_listing_status').on(t.listingId, t.unitStatus),
    uniqueIndex('uq_device_units_vendor_imei_hash').on(t.vendorId, t.imeiOrSerialHash),
  ]
);

export const listingPriceHistory = pgTable(
  'listing_price_history',
  {
    id: serial('id').primaryKey(),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    previousPriceNaira: integer('previous_price_naira').notNull(),
    newPriceNaira: integer('new_price_naira').notNull(),
    changedByUid: text('changed_by_uid').notNull(),
    reason: text('reason').default('Vendor price update'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_listing_price_history_listing_id').on(t.listingId)]
);

// ==================== CART, WISHLIST, ADDRESSES & RESERVATIONS ====================

export const carts = pgTable(
  'carts',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid'),
    sessionId: text('session_id'),
    deliveryMethod: text('delivery_method').notNull().default('usedright_delivery'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_carts_user_uid').on(t.userUid), index('idx_carts_session_id').on(t.sessionId)]
);

export const cartItems = pgTable(
  'cart_items',
  {
    id: text('id').primaryKey(),
    cartId: text('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    variationId: text('variation_id'),
    quantity: integer('quantity').notNull().default(1),
    selectedAccessories: jsonb('selected_accessories').$type<Record<string, unknown>[]>().default([]),
    unitPriceSnapshot: integer('unit_price_snapshot').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_cart_items_cart_id').on(t.cartId)]
);

export const wishlists = pgTable(
  'wishlists',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    savedPriceNaira: integer('saved_price_naira').notNull().default(0),
    savedStockQuantity: integer('saved_stock_quantity').notNull().default(1),
    targetPriceNaira: integer('target_price_naira'),
    priceDropAlertEnabled: boolean('price_drop_alert_enabled').notNull().default(true),
    restockAlertEnabled: boolean('restock_alert_enabled').notNull().default(true),
    lastNotifiedPriceNaira: integer('last_notified_price_naira'),
    lastNotifiedStockState: text('last_notified_stock_state').notNull().default('in_stock'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_wishlists_user_listing').on(t.userUid, t.listingId),
    index('idx_wishlists_user_uid').on(t.userUid),
    index('idx_wishlists_listing_id').on(t.listingId),
  ]
);

export const customerAddresses = pgTable(
  'customer_addresses',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone').notNull(),
    street: text('street').notNull(),
    city: text('city').notNull(),
    state: text('state').notNull(),
    landmark: text('landmark'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_customer_addresses_user_uid').on(t.userUid)]
);

export const inventoryReservations = pgTable(
  'inventory_reservations',
  {
    id: text('id').primaryKey(),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    variationId: text('variation_id'),
    sessionReference: text('session_reference').notNull(),
    buyerUid: text('buyer_uid').notNull(),
    quantity: integer('quantity').notNull().default(1),
    status: text('status').notNull().default('active'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_inv_res_listing_status').on(t.listingId, t.status),
    index('idx_inv_res_listing_var_status').on(t.listingId, t.variationId, t.status),
    index('idx_inv_res_expires_at').on(t.expiresAt),
  ]
);

// ==================== ORDERS, DELIVERY SUBSIDIES, PAYMENTS & LEDGER ====================

export const parentOrders = pgTable(
  'parent_orders',
  {
    id: text('id').primaryKey(),
    parentOrderNumber: text('parent_order_number').notNull().unique(),
    buyerUid: text('buyer_uid').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    subtotalAmount: integer('subtotal_amount').notNull().default(0),
    eligibleSubtotalNaira: integer('eligible_subtotal_naira').notNull().default(0),
    vendorDiscountNaira: integer('vendor_discount_naira').notNull().default(0),
    platformDiscountNaira: integer('platform_discount_naira').notNull().default(0),
    customerFeeRate: text('customer_fee_rate').notNull().default('0.003'),
    customerServiceFee: integer('customer_service_fee').notNull().default(0),
    customerProcessingSharePct: integer('customer_processing_share_pct').notNull().default(0),
    customerProcessingShareNaira: integer('customer_processing_share_naira').notNull().default(0),
    vendorProcessingSharePct: integer('vendor_processing_share_pct').notNull().default(0),
    vendorProcessingShareNaira: integer('vendor_processing_share_naira').notNull().default(0),
    urplugProcessingSharePct: integer('urplug_processing_share_pct').notNull().default(0),
    urplugProcessingShareNaira: integer('urplug_processing_share_naira').notNull().default(0),
    feeConfigVersion: text('fee_config_version').default('2026.3'),
    feeConfigSnapshotJson: jsonb('fee_config_snapshot_json').$type<Record<string, unknown>>(),
    ninThresholdNairaSnapshot: integer('nin_threshold_naira_snapshot').notNull().default(1000000),
    expectedPayerType: text('expected_payer_type').notNull().default('self'),
    declaredPayerName: text('declared_payer_name'),
    bachsCustomerName: text('bachs_customer_name'),
    bachsSenderName: text('bachs_sender_name'),
    customerDisplayNameSnapshot: text('customer_display_name_snapshot'),
    customerVerifiedLegalNameSnapshot: text('customer_verified_legal_name_snapshot'),
    actualDeliveryCost: integer('actual_delivery_cost').notNull().default(0),
    customerDeliveryCharge: integer('customer_delivery_charge').notNull().default(0),
    deliverySubsidy: integer('delivery_subsidy').notNull().default(0),
    subsidyPayer: text('subsidy_payer').notNull().default('none'), // 'platform' | 'vendor' | 'none'
    deliveryProvider: text('delivery_provider').notNull().default('vendor_managed'),
    deliveryQuote: integer('delivery_quote').notNull().default(0),
    deliveryPaymentStatus: text('delivery_payment_status').notNull().default('paid'),
    totalAmount: integer('total_amount').notNull(),
    deliveryMethod: text('delivery_method').notNull(),
    isGift: boolean('is_gift').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_parent_orders_buyer_uid').on(t.buyerUid)]
);

export const orders = pgTable(
  'orders',
  {
    id: text('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    parentOrderId: text('parent_order_id').references(() => parentOrders.id, {
      onDelete: 'set null',
    }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    buyerUid: text('buyer_uid').notNull(),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    fulfillmentStatus: text('fulfillment_status').notNull(),
    paymentStatus: text('payment_status').notNull(),
    totalAmount: integer('total_amount').notNull(),
    itemPrice: integer('item_price').notNull(),
    customerFee: integer('customer_fee').notNull().default(0),
    vendorFee: integer('vendor_fee').notNull().default(0),
    deliveryFee: integer('delivery_fee').notNull().default(0),
    actualDeliveryCost: integer('actual_delivery_cost').notNull().default(0),
    customerDeliveryCharge: integer('customer_delivery_charge').notNull().default(0),
    deliverySubsidy: integer('delivery_subsidy').notNull().default(0),
    subsidyPayer: text('subsidy_payer').notNull().default('none'),
    deliveryProvider: text('delivery_provider').notNull().default('vendor_managed'),
    deliveryQuote: integer('delivery_quote').notNull().default(0),
    deliveryPaymentStatus: text('delivery_payment_status').notNull().default('paid'),
    deliveryPinHash: text('delivery_pin_hash'),
    deliveryPinEncrypted: text('delivery_pin_encrypted'),
    deliveryCodeUsedAt: timestamp('delivery_code_used_at'),
    inspectionWindowHours: integer('inspection_window_hours').notNull().default(24),
    inspectionStartedAt: timestamp('inspection_started_at'),
    inspectionExpiresAt: timestamp('inspection_expires_at'),
    disputePaused: boolean('dispute_paused').notNull().default(false),
    allocatedUnitId: text('allocated_unit_id'),
    orderSnapshotJson: jsonb('order_snapshot_json').$type<Record<string, unknown>>(),
    eligibleSubtotalNaira: integer('eligible_subtotal_naira').notNull().default(0),
    vendorDiscountNaira: integer('vendor_discount_naira').notNull().default(0),
    platformDiscountNaira: integer('platform_discount_naira').notNull().default(0),
    customerProcessingShareNaira: integer('customer_processing_share_naira').notNull().default(0),
    vendorProcessingShareNaira: integer('vendor_processing_share_naira').notNull().default(0),
    urplugProcessingShareNaira: integer('urplug_processing_share_naira').notNull().default(0),
    feeConfigVersion: text('fee_config_version').default('2026.3'),
    feeConfigSnapshotJson: jsonb('fee_config_snapshot_json').$type<Record<string, unknown>>(),
    ninThresholdNairaSnapshot: integer('nin_threshold_naira_snapshot').notNull().default(1000000),
    expectedPayerType: text('expected_payer_type').notNull().default('self'),
    declaredPayerName: text('declared_payer_name'),
    bachsCustomerName: text('bachs_customer_name'),
    bachsSenderName: text('bachs_sender_name'),
    paymentProvider: text('payment_provider').notNull().default('bachs'),
    paymentState: text('payment_state').notNull().default('pending'),
    refundStatus: text('refund_status').notNull().default('none'),
    disputeStatusCol: text('dispute_status').notNull().default('none'),
    deliveryConfirmedByUid: text('delivery_confirmed_by_uid'),
    fulfillmentType: text('fulfillment_type').notNull().default('ready_stock'), // ready_stock | preorder
    preorderStage: text('preorder_stage'),
    preorderSourcingStatus: text('preorder_sourcing_status'),
    estimatedDeliveryStart: timestamp('estimated_delivery_start'),
    estimatedDeliveryEnd: timestamp('estimated_delivery_end'),
    delayCount: integer('delay_count').notNull().default(0),
    preorderPolicyVersionAccepted: text('preorder_policy_version_accepted'),
    fulfillmentGroupId: text('fulfillment_group_id'),
    originalEstimatedDeliveryStart: timestamp('original_estimated_delivery_start'),
    originalEstimatedDeliveryEnd: timestamp('original_estimated_delivery_end'),
    sourcingMode: text('sourcing_mode'),
    isActionRequired: boolean('is_action_required').notNull().default(false),
    receiptConfirmedAt: timestamp('receipt_confirmed_at'),
    receiptConfirmationMethod: text('receipt_confirmation_method'),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_orders_parent_order_id').on(t.parentOrderId),
    index('idx_orders_vendor_status').on(t.vendorId, t.fulfillmentStatus),
    index('idx_orders_buyer_uid').on(t.buyerUid),
    index('idx_orders_inspection_exp').on(t.inspectionExpiresAt),
  ]
);

export const deliverySubsidies = pgTable(
  'delivery_subsidies',
  {
    id: text('id').primaryKey(),
    parentOrderId: text('parent_order_id')
      .notNull()
      .references(() => parentOrders.id, { onDelete: 'cascade' }),
    orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
    vendorCount: integer('vendor_count').notNull().default(1),
    actualDeliveryCost: integer('actual_delivery_cost').notNull(),
    customerDeliveryCharge: integer('customer_delivery_charge').notNull(),
    deliverySubsidy: integer('delivery_subsidy').notNull(),
    subsidyPayer: text('subsidy_payer').notNull().default('platform'),
    deliveryProvider: text('delivery_provider').notNull().default('vendor_managed'),
    deliveryQuote: integer('delivery_quote').notNull(),
    deliveryPaymentStatus: text('delivery_payment_status').notNull().default('subsidy_recorded'),
    environment: text('environment').notNull().default('development'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_delivery_subsidies_parent').on(t.parentOrderId),
    index('idx_delivery_subsidies_order').on(t.orderId),
  ]
);

export const paymentSessions = pgTable(
  'payment_sessions',
  {
    reference: text('reference').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    buyerUid: text('buyer_uid').notNull(),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('initialized'),
    paymentProvider: text('payment_provider').notNull().default('bachs'),
    paymentState: text('payment_state').notNull().default('created'),
    bachsCheckoutId: text('bachs_checkout_id'),
    bachsPaymentId: text('bachs_payment_id'),
    bachsProcessingFeeNaira: integer('bachs_processing_fee_naira').notNull().default(0),
    customerProcessingShareNaira: integer('customer_processing_share_naira').notNull().default(0),
    urplugProcessingShareNaira: integer('urplug_processing_share_naira').notNull().default(0),
    vendorProcessingShareNaira: integer('vendor_processing_share_naira').notNull().default(0),
    estimatedBachsFeeNaira: integer('estimated_bachs_fee_naira').notNull().default(0),
    actualBachsFeeNaira: integer('actual_bachs_fee_naira'),
    feeReconciliationDeltaNaira: integer('fee_reconciliation_delta_naira').notNull().default(0),
    isFeeReconciled: boolean('is_fee_reconciled').notNull().default(false),
    expectedPayerType: text('expected_payer_type').notNull().default('self'),
    declaredPayerName: text('declared_payer_name'),
    bachsCustomerName: text('bachs_customer_name'),
    bachsSenderName: text('bachs_sender_name'),
    feeConfigSnapshotJson: jsonb('fee_config_snapshot_json').$type<Record<string, unknown>>(),
    reservedUnitIds: jsonb('reserved_unit_ids').$type<string[]>().notNull().default([]),
    isDemoTransaction: boolean('is_demo_transaction').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    expiresAt: timestamp('expires_at').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    verifiedAt: timestamp('verified_at'),
  },
  (t) => [index('idx_payment_sessions_buyer_status').on(t.buyerUid, t.status)]
);

export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull().default('bachs'),
    eventType: text('event_type').notNull(),
    providerEventId: text('provider_event_id').notNull().unique(),
    reference: text('reference'),
    signatureValid: boolean('signature_valid').notNull().default(false),
    processingStatus: text('processing_status').notNull().default('received'), // received | processed | ignored | failed
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    errorMessage: text('error_message'),
    receivedAt: timestamp('received_at').defaultNow().notNull(),
    processedAt: timestamp('processed_at'),
  },
  (t) => [
    index('idx_webhook_events_reference').on(t.reference),
    index('idx_webhook_events_status').on(t.processingStatus),
  ]
);

export const paymentHolds = pgTable(
  'payment_holds',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'cascade' }),
    orderNumber: text('order_number').notNull(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    grossAmount: integer('gross_amount').notNull(),
    netVendorPayout: integer('net_vendor_payout').notNull(),
    vendorFee: integer('vendor_fee').notNull().default(0),
    paymentProvider: text('payment_provider').notNull().default('bachs'),
    bachsTransferId: text('bachs_transfer_id'),
    bachsPayoutId: text('bachs_payout_id'),
    payoutBatchId: text('payout_batch_id'),
    bachsProcessingFeeNaira: integer('bachs_processing_fee_naira').notNull().default(0),
    customerProcessingShareNaira: integer('customer_processing_share_naira').notNull().default(0),
    urplugProcessingShareNaira: integer('urplug_processing_share_naira').notNull().default(0),
    vendorProcessingShareNaira: integer('vendor_processing_share_naira').notNull().default(0),
    feeConfigVersion: text('fee_config_version').default('2026.3'),
    payoutFeeNaira: integer('payout_fee_naira').notNull().default(0),
    payoutFeeBearer: text('payout_fee_bearer').notNull().default('vendor'),
    reserveHeldNaira: integer('reserve_held_naira').notNull().default(0),
    negativeLiabilityNaira: integer('negative_liability_naira').notNull().default(0),
    releaseEligibleAt: timestamp('release_eligible_at'),
    status: text('status').notNull(),
    disputePaused: boolean('dispute_paused').notNull().default(false),
    inspectionExpiresAt: timestamp('inspection_expires_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_payment_holds_vendor_status').on(t.vendorId, t.status)]
);

export const payoutBatches = pgTable(
  'payout_batches',
  {
    id: text('id').primaryKey(),
    batchDate: text('batch_date').notNull(),
    status: text('status').notNull().default('scheduled'), // scheduled | processing | completed | partial_failed | failed
    totalOrdersCount: integer('total_orders_count').notNull().default(0),
    totalGrossNaira: integer('total_gross_naira').notNull().default(0),
    totalPayoutNaira: integer('total_payout_naira').notNull().default(0),
    totalPayoutFeeNaira: integer('total_payout_fee_naira').notNull().default(0),
    triggeredByUid: text('triggered_by_uid').notNull().default('system'),
    notes: text('notes').default(''),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (t) => [index('idx_payout_batches_date_status').on(t.batchDate, t.status)]
);

export const vendorPayoutItems = pgTable(
  'vendor_payout_items',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => payoutBatches.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    bachsAccountId: text('bachs_account_id'),
    bachsTransferId: text('bachs_transfer_id'),
    bachsPayoutId: text('bachs_payout_id'),
    holdIds: jsonb('hold_ids').$type<string[]>().notNull().default([]),
    grossAmountNaira: integer('gross_amount_naira').notNull().default(0),
    commissionNaira: integer('commission_naira').notNull().default(0),
    processingShareNaira: integer('processing_share_naira').notNull().default(0),
    payoutFeeNaira: integer('payout_fee_naira').notNull().default(0),
    reserveDeductedNaira: integer('reserve_deducted_naira').notNull().default(0),
    negativeOffsetNaira: integer('negative_offset_naira').notNull().default(0),
    reserveSnapshotJson: jsonb('reserve_snapshot_json').$type<Record<string, unknown>>(),
    netPayoutNaira: integer('net_payout_naira').notNull().default(0),
    status: text('status').notNull().default('pending'), // pending | transfer_submitted | payout_submitted | paid | failed
    failureReason: text('failure_reason'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_payout_items_batch').on(t.batchId),
    index('idx_vendor_payout_items_vendor').on(t.vendorId, t.status),
  ]
);

export const vendorReserves = pgTable(
  'vendor_reserves',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    reserveType: text('reserve_type').notNull().default('rolling'), // rolling | fixed_hold | negative_liability
    amountNaira: integer('amount_naira').notNull().default(0),
    remainingNaira: integer('remaining_naira').notNull().default(0),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('active'), // active | released | offset
    releaseAt: timestamp('release_at'),
    createdByUid: text('created_by_uid').notNull().default('system'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_vendor_reserves_vendor_status').on(t.vendorId, t.status)]
);

export const ledgerAccounts = pgTable('ledger_accounts', {
  id: text('id').primaryKey(),
  accountCode: text('account_code').notNull().unique(),
  accountType: text('account_type').notNull(), // platform_service_fee | platform_delivery_subsidy | vendor_clearing | customer_refunds
  ownerType: text('owner_type').notNull(), // platform | vendor
  ownerId: text('owner_id').notNull(),
  currency: text('currency').notNull().default('NGN'),
  availableBalanceNaira: integer('available_balance_naira').notNull().default(0),
  heldBalanceNaira: integer('held_balance_naira').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ledgerJournals = pgTable(
  'ledger_journals',
  {
    id: text('id').primaryKey(),
    transactionRef: text('transaction_ref').notNull(),
    journalType: text('journal_type').notNull(), // order_capture | vendor_settlement | refund | payout_reserve | chargeback | reversal
    orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
    parentOrderId: text('parent_order_id').references(() => parentOrders.id, {
      onDelete: 'set null',
    }),
    totalDebitNaira: integer('total_debit_naira').notNull(),
    totalCreditNaira: integer('total_credit_naira').notNull(),
    currency: text('currency').notNull().default('NGN'),
    description: text('description').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    environment: text('environment').notNull().default('development'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_ledger_journals_tx_ref').on(t.transactionRef),
    index('idx_ledger_journals_order_id').on(t.orderId),
    index('idx_ledger_journals_is_demo').on(t.isDemo),
  ]
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: text('id').primaryKey(),
    journalId: text('journal_id').references(() => ledgerJournals.id, { onDelete: 'restrict' }),
    transactionRef: text('transaction_ref').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: 'restrict' }),
    orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
    parentOrderId: text('parent_order_id').references(() => parentOrders.id, {
      onDelete: 'set null',
    }),
    entryType: text('entry_type').notNull(), // 'debit' | 'credit'
    category: text('category').notNull(), // order_capture | customer_service_fee | vendor_platform_fee | delivery_subsidy | vendor_settlement | refund | gateway_clearing | payout_fee | reserve_hold | chargeback
    amountNaira: integer('amount_naira').notNull(),
    currency: text('currency').notNull().default('NGN'),
    description: text('description').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    environment: text('environment').notNull().default('development'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_ledger_entries_account_id').on(t.accountId),
    index('idx_ledger_entries_journal_id').on(t.journalId),
    index('idx_ledger_entries_order_id').on(t.orderId),
    index('idx_ledger_entries_tx_ref').on(t.transactionRef),
  ]
);

// ==================== MESSAGING, DISPUTES, EVIDENCE, FILES, WARRANTY & MODERATION ====================

export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    buyerUid: text('buyer_uid').notNull(),
    orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
    orderNumber: text('order_number'),
    stage: text('stage').notNull().default('pre_purchase'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_conversations_vendor_buyer').on(t.vendorId, t.buyerUid),
    index('idx_conversations_order_id').on(t.orderId),
  ]
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderRole: text('sender_role').notNull(),
    senderUid: text('sender_uid').notNull().default('system'),
    text: text('text').notNull(),
    isSystemMilestone: boolean('is_system_milestone').notNull().default(false),
    riskLevel: text('risk_level'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_messages_conv_created').on(t.conversationId, t.createdAt)]
);

export const disputeCategories = pgTable('dispute_categories', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  label: text('label').notNull(),
  description: text('description').notNull(),
  slaHours: integer('sla_hours').notNull().default(48),
  isActive: boolean('is_active').notNull().default(true),
});

export const evidenceRules = pgTable(
  'evidence_rules',
  {
    id: text('id').primaryKey(),
    disputeCategoryId: text('dispute_category_id')
      .notNull()
      .references(() => disputeCategories.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    requiredForResolution: boolean('required_for_resolution').notNull().default(true),
    acceptedMimeTypes: jsonb('accepted_mime_types').$type<string[]>().notNull().default([]),
    maxSizeMb: integer('max_size_mb').notNull().default(15),
  },
  (t) => [index('idx_evidence_rules_cat_id').on(t.disputeCategoryId)]
);

export const fileAttachments = pgTable(
  'file_attachments',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256Checksum: text('sha256_checksum').notNull(),
    scanStatus: text('scan_status').notNull().default('clean'), // pending | clean | quarantined
    visibility: text('visibility').notNull().default('private_case'), // private_case | vendor_kyc | public_catalog
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_file_attachments_owner').on(t.ownerUid)]
);

export const fileAccessLogs = pgTable(
  'file_access_logs',
  {
    id: serial('id').primaryKey(),
    fileId: text('file_id')
      .notNull()
      .references(() => fileAttachments.id, { onDelete: 'cascade' }),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_file_access_logs_file_id').on(t.fileId)]
);

export const disputes = pgTable(
  'disputes',
  {
    id: text('id').primaryKey(),
    disputeNumber: text('dispute_number').notNull().unique(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    buyerUid: text('buyer_uid').notNull(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    reason: text('reason').notNull(),
    status: text('status').notNull(),
    recommendedResolution: text('recommended_resolution'),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_disputes_order_id').on(t.orderId),
    index('idx_disputes_vendor_status').on(t.vendorId, t.status),
  ]
);

export const disputeEvidenceItems = pgTable(
  'dispute_evidence_items',
  {
    id: text('id').primaryKey(),
    disputeId: text('dispute_id')
      .notNull()
      .references(() => disputes.id, { onDelete: 'cascade' }),
    uploadedByUid: text('uploaded_by_uid').notNull(),
    fileAttachmentId: text('file_attachment_id').references(() => fileAttachments.id, {
      onDelete: 'set null',
    }),
    evidenceType: text('evidence_type').notNull(),
    description: text('description').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_dispute_evidence_dispute_id').on(t.disputeId)]
);

export const warrantyClaims = pgTable(
  'warranty_claims',
  {
    id: text('id').primaryKey(),
    claimNumber: text('claim_number').notNull().unique(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    buyerUid: text('buyer_uid').notNull(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    status: text('status').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_warranty_claims_order_id').on(t.orderId)]
);

export const moderationFlags = pgTable(
  'moderation_flags',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid').notNull(),
    userRole: text('user_role').notNull(),
    riskLevel: text('risk_level').notNull(),
    status: text('status').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_moderation_flags_status_risk').on(t.status, t.riskLevel)]
);

// ==================== REVIEWS, PROMOTIONS, NOTIFICATIONS & GOVERNANCE ====================

export const vendorReviews = pgTable(
  'vendor_reviews',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    buyerUid: text('buyer_uid').notNull(),
    rating: integer('rating').notNull(),
    comment: text('comment').default(''),
    isVerifiedPurchase: boolean('is_verified_purchase').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_vendor_reviews_order_buyer').on(t.orderId, t.buyerUid),
    index('idx_vendor_reviews_vendor_id').on(t.vendorId),
  ]
);

export const promotionsCampaigns = pgTable(
  'promotions_campaigns',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id').references(() => vendors.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    campaignType: text('campaign_type').notNull(), // product_discount | flash_sale | free_delivery | combo_deal | free_gift_accessory | buy_more_save_more | cashback | loyalty_seasonal | referral_reward
    discountType: text('discount_type').notNull().default('fixed'), // fixed | percentage | free_delivery | cashback | free_gift | credit
    discountValue: integer('discount_value').notNull().default(0),
    status: text('status').notNull().default('draft'), // active | draft | paused | ended | flagged
    fundingSource: text('funding_source').notNull().default('vendor_funded'), // vendor_funded | usedright_funded | shared_funded | partner_funded
    fundingShares: jsonb('funding_shares')
      .$type<{ vendorPct: number; platformPct: number; partnerPct?: number }>()
      .notNull()
      .default({ vendorPct: 100, platformPct: 0 }),
    eligibleListingIds: jsonb('eligible_listing_ids').$type<string[]>().notNull().default([]),
    eligibleCategories: jsonb('eligible_categories').$type<string[]>().notNull().default([]),
    comboItems: jsonb('combo_items').$type<Array<{ listingId: string; title?: string; quantity: number }>>().notNull().default([]),
    promoCode: text('promo_code'),
    budgetNaira: integer('budget_naira').notNull().default(0),
    spentNaira: integer('spent_naira').notNull().default(0),
    maxUses: integer('max_uses').notNull().default(0),
    usesCount: integer('uses_count').notNull().default(0),
    perBuyerLimit: integer('per_buyer_limit').notNull().default(1),
    minPurchaseQuantity: integer('min_purchase_quantity').notNull().default(1),
    cashbackPercent: integer('cashback_percent').notNull().default(0),
    cashbackMaxNaira: integer('cashback_max_naira').notNull().default(0),
    freeDeliveryThresholdNaira: integer('free_delivery_threshold_naira').notNull().default(0),
    freeGiftListingId: text('free_gift_listing_id'),
    referralRewardNaira: integer('referral_reward_naira').notNull().default(0),
    termsSummary: text('terms_summary').default(''),
    editHistory: jsonb('edit_history').$type<Array<Record<string, unknown>>>().notNull().default([]),
    complaintCount: integer('complaint_count').notNull().default(0),
    fulfilmentIssueCount: integer('fulfilment_issue_count').notNull().default(0),
    flagReason: text('flag_reason'),
    startsAt: timestamp('starts_at'),
    endsAt: timestamp('ends_at'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_promotions_vendor_status').on(t.vendorId, t.status),
    index('idx_promotions_promo_code').on(t.promoCode),
  ]
);

export const campaignRedemptions = pgTable(
  'campaign_redemptions',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => promotionsCampaigns.id, { onDelete: 'cascade' }),
    orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
    parentOrderId: text('parent_order_id'),
    buyerUid: text('buyer_uid').notNull(),
    discountAmount: integer('discount_amount').notNull().default(0),
    fundingSource: text('funding_source').notNull().default('vendor_funded'),
    promoCreditId: text('promo_credit_id'),
    status: text('status').notNull().default('applied'), // applied | reversed | clawed_back
    reversedAt: timestamp('reversed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_campaign_redemptions_campaign').on(t.campaignId),
    index('idx_campaign_redemptions_buyer').on(t.buyerUid, t.campaignId),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    recipientUid: text('recipient_uid').notNull(),
    recipientRole: text('recipient_role').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    type: text('type').notNull().default('system'),
    category: text('category').notNull().default('system'),
    orderId: text('order_id'),
    conversationId: text('conversation_id'),
    listingId: text('listing_id'),
    vendorId: text('vendor_id'),
    actionLabel: text('action_label'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    dedupKey: text('dedup_key').unique(),
    channel: text('channel').notNull().default('in_app'),
    deliveryStatus: text('delivery_status').notNull().default('delivered'),
    campaignKey: text('campaign_key'),
    isRead: boolean('is_read').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_notifications_recipient_read').on(t.recipientUid, t.isRead),
    index('idx_notifications_created_at').on(t.createdAt),
    index('idx_notifications_campaign_key').on(t.campaignKey),
  ]
);

export const makerCheckerApprovals = pgTable(
  'maker_checker_approvals',
  {
    id: text('id').primaryKey(),
    actionType: text('action_type').notNull(),
    department: text('department').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    makerUid: text('maker_uid').notNull(),
    makerName: text('maker_name').notNull(),
    makerRole: text('maker_role').notNull(),
    checkerUid: text('checker_uid'),
    checkerName: text('checker_name'),
    status: text('status').notNull().default('pending'),
    amountNaira: integer('amount_naira').default(0),
    beforeState: jsonb('before_state').$type<Record<string, unknown> | null>(),
    afterState: jsonb('after_state').$type<Record<string, unknown> | null>(),
    reason: text('reason').notNull(),
    supportingData: jsonb('supporting_data').$type<Record<string, unknown>>().default({}),
    decisionNote: text('decision_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    decidedAt: timestamp('decided_at'),
  },
  (t) => [index('idx_maker_checker_dept_status').on(t.department, t.status)]
);

export const immutableAuditLogs = pgTable(
  'immutable_audit_logs',
  {
    id: serial('id').primaryKey(),
    actorId: text('actor_id').notNull(),
    actorRole: text('actor_role').notNull(),
    department: text('department').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    beforeState: jsonb('before_state').$type<Record<string, unknown> | null>(),
    afterState: jsonb('after_state').$type<Record<string, unknown> | null>(),
    reason: text('reason').notNull(),
    approvalId: text('approval_id'),
    approverId: text('approver_id'),
    executionStatus: text('execution_status').notNull().default('executed'),
    actorType: text('actor_type').notNull().default('staff'),
    correlationId: text('correlation_id'),
    ipHash: text('ip_hash'),
    outcome: text('outcome').notNull().default('success'),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_audit_logs_dept_created').on(t.department, t.createdAt),
    index('idx_audit_logs_target').on(t.targetType, t.targetId),
  ]
);

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedBy: text('updated_by').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ==================== POSTGRESQL-BACKED BACKGROUND JOB QUEUE ====================

export const backgroundJobs = pgTable(
  'background_jobs',
  {
    id: text('id').primaryKey(),
    queueName: text('queue_name').notNull().default('default'),
    jobType: text('job_type').notNull(),
    idempotencyKey: text('idempotency_key').unique(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('pending'), // pending | processing | completed | failed | dead_letter
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    lockedAt: timestamp('locked_at'),
    lockedBy: text('locked_by'),
    lockExpiresAt: timestamp('lock_expires_at'),
    runAt: timestamp('run_at').defaultNow().notNull(),
    lastError: text('last_error'),
    result: jsonb('result').$type<Record<string, unknown> | null>(),
    completedAt: timestamp('completed_at'),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_bg_jobs_status_run_at').on(t.status, t.runAt),
    index('idx_bg_jobs_queue_status').on(t.queueName, t.status),
    index('idx_bg_jobs_lock_expires').on(t.lockExpiresAt),
  ]
);

// ==================== IDENTITY VERIFICATION, CAC DOCS, INVESTIGATIONS & BIRTHDAY CAMPAIGNS ====================

export const identityVerificationAttempts = pgTable(
  'identity_verification_attempts',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    vendorId: text('vendor_id'),
    subjectRole: text('subject_role').notNull().default('customer'), // customer | vendor_rep
    verificationType: text('verification_type').notNull(), // nin | liveness | face_match | cac | bank_nuban
    provider: text('provider').notNull(),
    providerReference: text('provider_reference'),
    status: text('status').notNull().default('pending'), // pending | passed | failed | needs_review
    maskedIdentifier: text('masked_identifier'),
    failureReason: text('failure_reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_id_verif_user').on(t.userUid),
    index('idx_id_verif_vendor').on(t.vendorId),
  ]
);

export const vendorKycDocuments = pgTable(
  'vendor_kyc_documents',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    uploadedByUid: text('uploaded_by_uid').notNull(),
    docType: text('doc_type').notNull(), // cac_certificate | status_report | rep_id | proof_of_address | bank_proof
    fileAttachmentId: text('file_attachment_id').references(() => fileAttachments.id, {
      onDelete: 'set null',
    }),
    fileName: text('file_name').notNull(),
    reviewStatus: text('review_status').notNull().default('pending'), // pending | approved | rejected | needs_info
    reviewedByUid: text('reviewed_by_uid'),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_vendor_kyc_docs_vendor').on(t.vendorId)]
);

export const investigationCases = pgTable(
  'investigation_cases',
  {
    id: text('id').primaryKey(),
    caseNumber: text('case_number').notNull().unique(),
    title: text('title').notNull(),
    caseType: text('case_type').notNull().default('fraud_review'), // dispute | fraud_review | account_restriction | nin_duplicate | safety_escalation
    severity: text('severity').notNull().default('medium'), // low | medium | high | critical
    status: text('status').notNull().default('open'), // open | investigating | awaiting_action | closed
    subjectType: text('subject_type').notNull(), // user | vendor | order | conversation
    subjectId: text('subject_id').notNull(),
    conversationId: text('conversation_id'),
    assignedToUid: text('assigned_to_uid'),
    openedByUid: text('opened_by_uid').notNull(),
    summary: text('summary').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    closedAt: timestamp('closed_at'),
  },
  (t) => [
    index('idx_inv_cases_status').on(t.status),
    index('idx_inv_cases_subject').on(t.subjectType, t.subjectId),
  ]
);

export const investigationCaseNotes = pgTable(
  'investigation_case_notes',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id')
      .notNull()
      .references(() => investigationCases.id, { onDelete: 'cascade' }),
    authorUid: text('author_uid').notNull(),
    authorName: text('author_name').notNull(),
    note: text('note').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_inv_case_notes_case').on(t.caseId)]
);

export const sensitiveDataAccessLogs = pgTable(
  'sensitive_data_access_logs',
  {
    id: serial('id').primaryKey(),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    targetType: text('target_type').notNull(), // conversation_messages | customer_kyc | vendor_cac_docs | vendor_bank | vendor_social | nin_reveal
    targetId: text('target_id').notNull(),
    caseId: text('case_id'),
    reason: text('reason').notNull(),
    outcome: text('outcome').notNull().default('allowed'),
    sessionMeta: jsonb('session_meta').$type<Record<string, unknown>>().default({}),
    fieldsAccessed: jsonb('fields_accessed').$type<string[]>().notNull().default([]),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_sens_access_target').on(t.targetType, t.targetId),
    index('idx_sens_access_actor').on(t.actorUid),
  ]
);

export const birthdayCampaignDeliveries = pgTable(
  'birthday_campaign_deliveries',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    recipientRole: text('recipient_role').notNull().default('customer'), // customer | vendor
    campaignYear: integer('campaign_year').notNull(),
    channel: text('channel').notNull().default('in_app'), // in_app | email | sms | email_suppressed_demo
    templateKey: text('template_key').notNull().default('default'),
    notificationId: text('notification_id'),
    rewardCreditId: text('reward_credit_id'),
    status: text('status').notNull().default('delivered'), // created | queued | sent | delivered | failed | retried | skipped_demo | skipped_opt_out
    deliveryStage: text('delivery_stage').notNull().default('delivered'),
    retryCount: integer('retry_count').notNull().default(0),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_bday_user_year_channel').on(t.userUid, t.campaignYear, t.channel),
    index('idx_bday_campaign_year').on(t.campaignYear),
  ]
);

// ==================== IDENTITY SESSIONS, CONSENTS, TEMPLATES, PROMO CREDITS & REFERRALS ====================

export const identityVerificationSessions = pgTable(
  'identity_verification_sessions',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    vendorId: text('vendor_id'),
    subjectRole: text('subject_role').notNull().default('customer'), // customer | vendor_rep
    verificationType: text('verification_type').notNull().default('liveness'), // liveness | nin | face_match
    purpose: text('purpose').notNull().default('account_security'),
    provider: text('provider').notNull(),
    providerSessionId: text('provider_session_id'),
    nonceToken: text('nonce_token').notNull().unique(),
    challengeActions: jsonb('challenge_actions').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('awaiting_user'), // not_started | awaiting_user | in_progress | passed | failed | needs_manual_review | expired | cancelled | provider_unavailable | not_configured
    resultCode: text('result_code'),
    providerStatus: text('provider_status'),
    webhookEventIds: jsonb('webhook_event_ids').$type<string[]>().notNull().default([]),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    cancelledAt: timestamp('cancelled_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_id_verif_sess_user').on(t.userUid),
    index('idx_id_verif_sess_exp').on(t.expiresAt),
  ]
);

export const identityConsentRecords = pgTable(
  'identity_consent_records',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    subjectRole: text('subject_role').notNull().default('customer'), // customer | vendor_rep
    consentScope: text('consent_scope').notNull(), // nin_verification | liveness_capture | face_match_optional
    consentVersion: text('consent_version').notNull().default('2026.1'),
    disclosureText: text('disclosure_text').notNull(),
    accepted: boolean('accepted').notNull().default(true),
    ipHash: text('ip_hash'),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (t) => [index('idx_id_consent_user_scope').on(t.userUid, t.consentScope)]
);

export const birthdayTemplates = pgTable('birthday_templates', {
  id: text('id').primaryKey(),
  templateKey: text('template_key').notNull().unique(),
  recipientRole: text('recipient_role').notNull().default('customer'), // customer | vendor
  channel: text('channel').notNull().default('in_app'), // in_app | email | sms
  subject: text('subject').notNull(),
  bodyTemplate: text('body_template').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  updatedByUid: text('updated_by_uid').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const birthdayRewardCampaigns = pgTable('birthday_reward_campaigns', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  recipientRole: text('recipient_role').notNull().default('customer'), // customer | vendor
  creditAmountNaira: integer('credit_amount_naira').notNull().default(0),
  minOrderNaira: integer('min_order_naira').notNull().default(50000),
  expiryDays: integer('expiry_days').notNull().default(14),
  fundingSource: text('funding_source').notNull().default('usedright_funded'),
  isActive: boolean('is_active').notNull().default(false),
  updatedByUid: text('updated_by_uid').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const promotionalCredits = pgTable(
  'promotional_credits',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(), // cashback | birthday | referral | loyalty
    campaignId: text('campaign_id'),
    sourceOrderId: text('source_order_id'),
    amountNaira: integer('amount_naira').notNull(),
    remainingNaira: integer('remaining_naira').notNull(),
    isWithdrawable: boolean('is_withdrawable').notNull().default(false),
    status: text('status').notNull().default('active'), // active | used | expired | reversed
    expiresAt: timestamp('expires_at').notNull(),
    reversedAt: timestamp('reversed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_promo_credits_user_status').on(t.userUid, t.status),
    index('idx_promo_credits_exp').on(t.expiresAt),
  ]
);

export const orderCampaignSnapshots = pgTable(
  'order_campaign_snapshots',
  {
    id: text('id').primaryKey(),
    parentOrderId: text('parent_order_id')
      .notNull()
      .references(() => parentOrders.id, { onDelete: 'cascade' }),
    orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
    campaignId: text('campaign_id').references(() => promotionsCampaigns.id, {
      onDelete: 'set null',
    }),
    campaignTitle: text('campaign_title').notNull(),
    campaignType: text('campaign_type').notNull(),
    fundingSource: text('funding_source').notNull(),
    fundingShares: jsonb('funding_shares')
      .$type<{ vendorPct: number; platformPct: number; partnerPct?: number }>()
      .notNull()
      .default({ vendorPct: 100, platformPct: 0 }),
    discountAppliedNaira: integer('discount_applied_naira').notNull().default(0),
    cashbackAwardedNaira: integer('cashback_awarded_naira').notNull().default(0),
    freeDeliveryCoveredNaira: integer('free_delivery_covered_naira').notNull().default(0),
    freeGiftListingId: text('free_gift_listing_id'),
    promoCode: text('promo_code'),
    status: text('status').notNull().default('applied'), // applied | reversed
    snapshotPayload: jsonb('snapshot_payload').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_ord_camp_snap_parent').on(t.parentOrderId),
    index('idx_ord_camp_snap_camp').on(t.campaignId),
  ]
);

export const referralClaims = pgTable(
  'referral_claims',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id').references(() => promotionsCampaigns.id, {
      onDelete: 'set null',
    }),
    referrerUid: text('referrer_uid').notNull(),
    refereeUid: text('referee_uid').notNull(),
    referralCode: text('referral_code').notNull(),
    qualifyingOrderId: text('qualifying_order_id'),
    rewardAmountNaira: integer('reward_amount_naira').notNull().default(0),
    rewardCreditId: text('reward_credit_id'),
    status: text('status').notNull().default('pending'), // pending | qualified | clawed_back | rejected
    qualifiedAt: timestamp('qualified_at'),
    clawedBackAt: timestamp('clawed_back_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_referral_claims_referee').on(t.refereeUid),
    index('idx_referral_claims_referrer').on(t.referrerUid),
  ]
);

// ==================== VENDOR APPLICATIONS, MANUAL VERIFICATION, LEGAL CMS & PRIVACY RIGHTS ====================

export const vendorApplications = pgTable(
  'vendor_applications',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    vendorId: text('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    registeredBusinessName: text('registered_business_name').notNull(),
    storeName: text('store_name').notNull(),
    cacType: text('cac_type').notNull().default('BN'), // BN | RC | IT | LP | LLP | OTHER
    cacNumber: text('cac_number').notNull(),
    businessCity: text('business_city').notNull(),
    businessState: text('business_state').notNull(),
    websiteUrl: text('website_url'),
    applicantLegalName: text('applicant_legal_name').notNull(),
    applicantPosition: text('applicant_position').notNull(),
    businessEmail: text('business_email').notNull(),
    businessPhone: text('business_phone').notNull(),
    authorityConfirmed: boolean('authority_confirmed').notNull().default(true),
    operatingModel: text('operating_model').notNull().default('available_for_delivery'), // available_for_delivery | preorder_sourcing | hybrid
    country: text('country').notNull().default('Nigeria'),
    sourcingRegions: jsonb('sourcing_regions').$type<string[]>().notNull().default([]),
    nigerianPartnerName: text('nigerian_partner_name'),
    internalInstagramPrimary: text('internal_instagram_primary').notNull().default(''),
    internalInstagramSecondary: text('internal_instagram_secondary').notNull().default(''),
    socialLinks: jsonb('social_links')
      .$type<Array<{ platform: string; url: string; handle?: string }>>()
      .notNull()
      .default([]),
    supportingDocFileId: text('supporting_doc_file_id'),
    status: text('status').notNull().default('submitted'), // draft | submitted | under_review | more_info_required | approved | not_approved | suspended
    requestedInfoFields: jsonb('requested_info_fields').$type<string[]>().notNull().default([]),
    requestedInfoMessage: text('requested_info_message'),
    vendorResponseNotes: text('vendor_response_notes'),
    reviewerUid: text('reviewer_uid'),
    reviewOutcome: text('review_outcome'),
    reviewNotes: text('review_notes'),
    acceptedAgreementVersion: text('accepted_agreement_version'),
    acceptedAgreementHash: text('accepted_agreement_hash'),
    returnPolicy30DayAccepted: boolean('return_policy_30_day_accepted').notNull().default(false),
    additionalWarrantyMonths: integer('additional_warranty_months').notNull().default(0),
    warrantyCoverage: text('warranty_coverage').default(''),
    warrantyExclusions: text('warranty_exclusions').default(''),
    warrantyCommitmentConfirmed: boolean('warranty_commitment_confirmed').notNull().default(false),
    submittedAt: timestamp('submitted_at'),
    reviewedAt: timestamp('reviewed_at'),
    approvedAt: timestamp('approved_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_apps_user').on(t.userUid),
    index('idx_vendor_apps_vendor').on(t.vendorId),
    index('idx_vendor_apps_status').on(t.status),
  ]
);

export const manualVerificationRecords = pgTable(
  'manual_verification_records',
  {
    id: text('id').primaryKey(),
    applicationId: text('application_id').references(() => vendorApplications.id, {
      onDelete: 'cascade',
    }),
    vendorId: text('vendor_id'),
    userUid: text('user_uid'),
    verificationType: text('verification_type').notNull(), // cac_manual | social_manual | camera_fallback
    reviewerUid: text('reviewer_uid').notNull(),
    verificationSource: text('verification_source').notNull(),
    evidenceReference: text('evidence_reference'),
    checklist: jsonb('checklist').$type<Record<string, unknown>>().notNull().default({}),
    result: text('result').notNull().default('pending'), // approved | needs_info | rejected | inconclusive | pending
    notes: text('notes').default(''),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_manual_verif_app').on(t.applicationId),
    index('idx_manual_verif_vendor').on(t.vendorId),
    index('idx_manual_verif_type').on(t.verificationType),
  ]
);

export const legalDocuments = pgTable(
  'legal_documents',
  {
    id: text('id').primaryKey(),
    docType: text('doc_type').notNull(), // customer_terms | vendor_terms | privacy_notice | biometric_notice | policy
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').default(''),
    requiresCounselReview: boolean('requires_counsel_review').notNull().default(true),
    currentPublishedVersionId: text('current_published_version_id'),
    isEditable: boolean('is_editable').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_legal_docs_type').on(t.docType)]
);

export const legalDocumentVersions = pgTable(
  'legal_document_versions',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => legalDocuments.id, { onDelete: 'cascade' }),
    versionNumber: text('version_number').notNull(),
    contentMarkdown: text('content_markdown').notNull(),
    contentHash: text('content_hash').notNull(),
    status: text('status').notNull().default('draft'), // draft | published | archived
    changeSummary: text('change_summary').default(''),
    requiresReacceptance: boolean('requires_reacceptance').notNull().default(false),
    publishedByUid: text('published_by_uid'),
    publishedAt: timestamp('published_at'),
    effectiveDate: text('effective_date'),
    archivedAt: timestamp('archived_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_legal_doc_ver_doc').on(t.documentId, t.status),
    uniqueIndex('uq_legal_doc_ver_num').on(t.documentId, t.versionNumber),
  ]
);

export const legalAcceptances = pgTable(
  'legal_acceptances',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    userType: text('user_type').notNull().default('customer'), // customer | vendor
    documentId: text('document_id')
      .notNull()
      .references(() => legalDocuments.id, { onDelete: 'cascade' }),
    versionId: text('version_id')
      .notNull()
      .references(() => legalDocumentVersions.id, { onDelete: 'cascade' }),
    acceptedVersion: text('accepted_version').notNull(),
    acceptedContentHash: text('accepted_content_hash').notNull(),
    consentType: text('consent_type').notNull().default('terms_acceptance'), // terms_acceptance | privacy_ack | biometric_consent | material_reacceptance
    sessionMeta: jsonb('session_meta').$type<Record<string, unknown>>().default({}),
    acceptedAt: timestamp('accepted_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_legal_acc_user_doc').on(t.userUid, t.documentId),
    index('idx_legal_acc_ver').on(t.versionId),
  ]
);

export const privacyRightsRequests = pgTable(
  'privacy_rights_requests',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    requestType: text('request_type').notNull(), // access | correction | deletion | restriction | withdraw_consent | objection
    status: text('status').notNull().default('submitted'), // submitted | in_review | completed | declined
    details: text('details').notNull(),
    resolutionNotes: text('resolution_notes'),
    handledByUid: text('handled_by_uid'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_privacy_req_user').on(t.userUid),
    index('idx_privacy_req_status').on(t.status),
  ]
);

// ==================== VENDOR STARTER PACKS, COMPATIBILITY, RETURNS & CUSTOMISE MARKETPLACE ====================

export const starterPacks = pgTable(
  'starter_packs',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').default(''),
    mainListingId: text('main_listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    packagePriceNaira: integer('package_price_naira').notNull(),
    combinedIndividualPriceNaira: integer('combined_individual_price_naira').notNull(),
    stockQuantity: integer('stock_quantity').notNull().default(1),
    promoLabel: text('promo_label').default('STARTER PACK'),
    campaignId: text('campaign_id').references(() => promotionsCampaigns.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('active'), // active | paused | ended | flagged
    flagReason: text('flag_reason'),
    startsAt: timestamp('starts_at'),
    endsAt: timestamp('ends_at'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_starter_packs_vendor').on(t.vendorId, t.status),
    index('idx_starter_packs_main_listing').on(t.mainListingId),
  ]
);

export const starterPackItems = pgTable(
  'starter_pack_items',
  {
    id: text('id').primaryKey(),
    starterPackId: text('starter_pack_id')
      .notNull()
      .references(() => starterPacks.id, { onDelete: 'cascade' }),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    componentRole: text('component_role').notNull().default('accessory'), // main_device | accessory
    quantity: integer('quantity').notNull().default(1),
    unitPriceSnapshot: integer('unit_price_snapshot').notNull().default(0),
    titleSnapshot: text('title_snapshot').notNull(),
  },
  (t) => [
    index('idx_starter_pack_items_pack').on(t.starterPackId),
    index('idx_starter_pack_items_listing').on(t.listingId),
  ]
);

export const listingAccessoryLinks = pgTable(
  'listing_accessory_links',
  {
    id: text('id').primaryKey(),
    deviceListingId: text('device_listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    accessoryListingId: text('accessory_listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    accessoryType: text('accessory_type').notNull().default('accessory'),
    compatibilityNotes: text('compatibility_notes').default(''),
    verifiedCompatibility: boolean('verified_compatibility').notNull().default(true),
    disabledByAdmin: boolean('disabled_by_admin').notNull().default(false),
    adminNote: text('admin_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_listing_acc_links_device').on(t.deviceListingId),
    index('idx_listing_acc_links_vendor').on(t.vendorId),
    uniqueIndex('uq_listing_acc_pair').on(t.deviceListingId, t.accessoryListingId),
  ]
);

export const returnCases = pgTable(
  'return_cases',
  {
    id: text('id').primaryKey(),
    caseNumber: text('case_number').notNull().unique(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    buyerUid: text('buyer_uid').notNull(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(), // defective_or_damaged | wrong_item | undisclosed_fault | missing_items | goodwill_change_of_mind
    description: text('description').notNull(),
    isVoluntaryGoodwill: boolean('is_voluntary_goodwill').notNull().default(false),
    evidenceFileIds: jsonb('evidence_file_ids').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('requested'), // requested | vendor_responded | approved | rejected | in_transit | refunded | escalated | closed
    vendorResponse: text('vendor_response'),
    adminDecision: text('admin_decision'),
    returnDeliveryCostNaira: integer('return_delivery_cost_naira').notNull().default(0),
    vendorDeliveryShareNaira: integer('vendor_delivery_share_naira').notNull().default(0),
    buyerDeliveryShareNaira: integer('buyer_delivery_share_naira').notNull().default(0),
    refundAmountNaira: integer('refund_amount_naira').notNull().default(0),
    refundReference: text('refund_reference'),
    deliveredAtSnapshot: timestamp('delivered_at_snapshot'),
    returnDeadlineAt: timestamp('return_deadline_at').notNull(),
    policyVersionSnapshot: text('policy_version_snapshot').default('2026.1'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_return_cases_order').on(t.orderId),
    index('idx_return_cases_buyer').on(t.buyerUid),
    index('idx_return_cases_vendor').on(t.vendorId, t.status),
  ]
);

export const returnCaseEvents = pgTable(
  'return_case_events',
  {
    id: text('id').primaryKey(),
    returnCaseId: text('return_case_id')
      .notNull()
      .references(() => returnCases.id, { onDelete: 'cascade' }),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    eventType: text('event_type').notNull(),
    message: text('message').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_return_case_events_case').on(t.returnCaseId)]
);

export const customiseServices = pgTable(
  'customise_services',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').default(''),
    compatibleModels: jsonb('compatible_models').$type<string[]>().notNull().default([]),
    pricingType: text('pricing_type').notNull().default('fixed'), // fixed | quote_based
    basePriceNaira: integer('base_price_naira').notNull().default(0),
    turnaroundDays: integer('turnaround_days').notNull().default(5),
    workmanshipWarrantyMonths: integer('workmanship_warranty_months').notNull().default(3),
    partsWarrantyMonths: integer('parts_warranty_months').notNull().default(3),
    isActive: boolean('is_active').notNull().default(true),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_customise_services_vendor').on(t.vendorId, t.isActive)]
);

export const customiseRequests = pgTable(
  'customise_requests',
  {
    id: text('id').primaryKey(),
    requestNumber: text('request_number').notNull().unique(),
    customerUid: text('customer_uid').notNull(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    serviceId: text('service_id').references(() => customiseServices.id, { onDelete: 'set null' }),
    mode: text('mode').notNull().default('customer_owned'), // customer_owned | vendor_supplied
    originalManufacturer: text('original_manufacturer').notNull(),
    originalModel: text('original_model').notNull(),
    requestedFinish: text('requested_finish').notNull(),
    workScope: text('work_scope').notNull(),
    referenceImageIds: jsonb('reference_image_ids').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('submitted'), // submitted | quoted | quote_accepted | quote_rejected | paid | handover_recorded | in_progress | scope_change_pending | completed | disputed | cancelled
    quoteAmountNaira: integer('quote_amount_naira'),
    quoteNotes: text('quote_notes'),
    quoteAcceptedAt: timestamp('quote_accepted_at'),
    paymentStatus: text('payment_status').notNull().default('unpaid'), // unpaid | demo_paid | verified_paid | refunded
    paymentReference: text('payment_reference'),
    deliveryMethod: text('delivery_method').default('usedright_delivery'),
    completionImageIds: jsonb('completion_image_ids').$type<string[]>().notNull().default([]),
    flaggedByAdmin: boolean('flagged_by_admin').notNull().default(false),
    flagReason: text('flag_reason'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_customise_req_customer').on(t.customerUid),
    index('idx_customise_req_vendor').on(t.vendorId, t.status),
  ]
);

export const customiseHandoverRecords = pgTable(
  'customise_handover_records',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => customiseRequests.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(), // inbound_to_vendor | outbound_to_customer
    deviceIdentity: text('device_identity').notNull(),
    encryptedImeiOrSerial: text('encrypted_imei_or_serial'),
    imeiLast4: text('imei_last4'),
    existingCondition: text('existing_condition').notNull(),
    accessoriesReceived: jsonb('accessories_received').$type<string[]>().notNull().default([]),
    photoFileIds: jsonb('photo_file_ids').$type<string[]>().notNull().default([]),
    receivingPartyUid: text('receiving_party_uid').notNull(),
    receivingPartyName: text('receiving_party_name').notNull(),
    notes: text('notes').default(''),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (t) => [index('idx_customise_handover_req').on(t.requestId)]
);

export const customiseScopeChanges = pgTable(
  'customise_scope_changes',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => customiseRequests.id, { onDelete: 'cascade' }),
    proposedByUid: text('proposed_by_uid').notNull(),
    description: text('description').notNull(),
    additionalCostNaira: integer('additional_cost_naira').notNull().default(0),
    status: text('status').notNull().default('pending_customer'), // pending_customer | approved | rejected
    customerDecisionAt: timestamp('customer_decision_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_customise_scope_req').on(t.requestId)]
);

export const customiseProgressEvents = pgTable(
  'customise_progress_events',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => customiseRequests.id, { onDelete: 'cascade' }),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    stage: text('stage').notNull(),
    note: text('note').notNull(),
    photoFileIds: jsonb('photo_file_ids').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_customise_prog_req').on(t.requestId)]
);

// ==================== CENTRAL CATALOGUE, UNIT PHOTOS & GEMINI AI DESCRIPTION LOGS ====================

export const catalogueModels = pgTable(
  'catalogue_models',
  {
    id: text('id').primaryKey(),
    category: text('category').notNull(),
    subcategory: text('subcategory'),
    brand: text('brand').notNull(),
    model: text('model').notNull(),
    modelNumber: text('model_number'),
    modelYear: integer('model_year'),
    defaultSpecs: jsonb('default_specs').$type<Record<string, unknown>>().notNull().default({}),
    specifications: jsonb('specifications').$type<Record<string, unknown>>().notNull().default({}),
    identifiers: jsonb('identifiers').$type<Record<string, unknown>>().notNull().default({}),
    storageOptions: jsonb('storage_options').$type<string[]>().notNull().default([]),
    colorOptions: jsonb('color_options').$type<string[]>().notNull().default([]),
    ramOptions: jsonb('ram_options').$type<string[]>().notNull().default([]),
    connectivityOptions: jsonb('connectivity_options').$type<string[]>().notNull().default([]),
    caseSizeOptions: jsonb('case_size_options').$type<string[]>().notNull().default([]),
    editionOptions: jsonb('edition_options').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('approved'), // approved | provisional | rejected | merged
    submittedByVendorId: text('submitted_by_vendor_id'),
    submittedByUid: text('submitted_by_uid'),
    sourceRequestId: text('source_request_id'),
    mergedIntoModelId: text('merged_into_model_id'),
    rejectionReason: text('rejection_reason'),
    reviewedByUid: text('reviewed_by_uid'),
    reviewedAt: timestamp('reviewed_at'),
    isActive: boolean('is_active').notNull().default(true),
    createdByUid: text('created_by_uid').notNull().default('system'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_catalogue_models_cat_brand').on(t.category, t.brand),
    uniqueIndex('uq_catalogue_models_cat_brand_model').on(t.category, t.brand, t.model),
  ]
);

export const catalogueModelRequests = pgTable(
  'catalogue_model_requests',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    requestedByUid: text('requested_by_uid').notNull(),
    category: text('category').notNull(),
    subcategory: text('subcategory'),
    brand: text('brand').notNull(),
    model: text('model').notNull(),
    modelYear: integer('model_year'),
    notes: text('notes').default(''),
    status: text('status').notNull().default('pending'), // pending | approved | rejected | merged
    reviewedByUid: text('reviewed_by_uid'),
    reviewNotes: text('review_notes'),
    approvedCatalogueModelId: text('approved_catalogue_model_id'),
    provisionalModelId: text('provisional_model_id'),
    mergedIntoModelId: text('merged_into_model_id'),
    reviewHistory: jsonb('review_history').$type<Array<Record<string, unknown>>>().notNull().default([]),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_cat_model_req_vendor').on(t.vendorId, t.status),
    index('idx_cat_model_req_status').on(t.status),
  ]
);

export const deviceUnitPhotos = pgTable(
  'device_unit_photos',
  {
    id: text('id').primaryKey(),
    unitId: text('unit_id')
      .notNull()
      .references(() => deviceUnits.id, { onDelete: 'cascade' }),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    photoType: text('photo_type').notNull().default('other'), // front | back | frame | screen_on | defect | other
    fileAttachmentId: text('file_attachment_id').references(() => fileAttachments.id, {
      onDelete: 'set null',
    }),
    url: text('url').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_device_unit_photos_unit').on(t.unitId),
    index('idx_device_unit_photos_listing').on(t.listingId),
  ]
);

export const aiDescriptionLogs = pgTable(
  'ai_description_logs',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    requestedByUid: text('requested_by_uid').notNull(),
    listingId: text('listing_id'),
    mode: text('mode').notNull().default('generate'), // generate | improve
    modelId: text('model_id').notNull(),
    promptHash: text('prompt_hash').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    estimatedCostUsdMicros: integer('estimated_cost_usd_micros').notNull().default(0),
    status: text('status').notNull().default('success'), // success | fallback_template | error | cached
    vendorApproved: boolean('vendor_approved').notNull().default(false),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_ai_desc_logs_vendor_created').on(t.vendorId, t.createdAt),
    index('idx_ai_desc_logs_prompt_hash').on(t.promptHash),
  ]
);

// ==================== VERIFIED PRODUCT REVIEWS ====================

export const productReviews = pgTable(
  'product_reviews',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    buyerUid: text('buyer_uid').notNull(),
    buyerName: text('buyer_name').notNull(),
    rating: integer('rating').notNull(),
    criteriaRatings: jsonb('criteria_ratings').$type<Record<string, number>>().notNull().default({}),
    comment: text('comment').notNull(),
    verifiedPurchase: boolean('verified_purchase').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_product_reviews_listing').on(t.listingId, t.createdAt),
    uniqueIndex('uq_product_reviews_order_listing_buyer').on(t.orderId, t.listingId, t.buyerUid),
  ]
);

// ==================== EDITORIAL GUIDES & INSIGHTS CMS ====================

export const articleCategories = pgTable(
  'article_categories',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_article_categories_slug').on(t.slug),
    index('idx_article_categories_sort').on(t.sortOrder),
  ]
);

export const articleAuthors = pgTable(
  'article_authors',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    roleTitle: text('role_title').notNull().default('Editorial Desk'),
    bio: text('bio').default(''),
    avatarUrl: text('avatar_url').default('/assets/urplug-icon-192.png'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_article_authors_slug').on(t.slug)]
);

export const articles = pgTable(
  'articles',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    subtitle: text('subtitle').default(''),
    excerpt: text('excerpt').notNull(),
    contentHtml: text('content_html').notNull(),
    tableOfContentsJson: jsonb('table_of_contents_json')
      .$type<Array<{ id: string; text: string; level: 2 | 3 }>>()
      .notNull()
      .default([]),
    faqJson: jsonb('faq_json')
      .$type<Array<{ question: string; answer: string }>>()
      .notNull()
      .default([]),
    citationsJson: jsonb('citations_json')
      .$type<Array<{ label: string; url: string }>>()
      .notNull()
      .default([]),
    categoryId: text('category_id')
      .notNull()
      .references(() => articleCategories.id, { onDelete: 'restrict' }),
    authorId: text('author_id')
      .notNull()
      .references(() => articleAuthors.id, { onDelete: 'restrict' }),
    tagsJson: jsonb('tags_json').$type<string[]>().notNull().default([]),
    relatedCategorySlugs: jsonb('related_category_slugs').$type<string[]>().notNull().default([]),
    relatedListingIds: jsonb('related_listing_ids').$type<string[]>().notNull().default([]),
    featuredImage: text('featured_image').notNull(),
    featuredImageAlt: text('featured_image_alt').notNull().default('UrPlug guide illustration'),
    seoTitle: text('seo_title').default(''),
    metaDescription: text('meta_description').default(''),
    canonicalUrl: text('canonical_url').default(''),
    readingTimeMinutes: integer('reading_time_minutes').notNull().default(5),
    status: text('status').notNull().default('draft'), // draft | published | archived
    isFeatured: boolean('is_featured').notNull().default(false),
    showOnHomepage: boolean('show_on_homepage').notNull().default(false),
    homepageOrder: integer('homepage_order').notNull().default(99),
    publishedAt: timestamp('published_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdByUid: text('created_by_uid').default('system'),
    updatedByUid: text('updated_by_uid').default('system'),
  },
  (t) => [
    uniqueIndex('uq_articles_slug').on(t.slug),
    index('idx_articles_status_published').on(t.status, t.publishedAt),
    index('idx_articles_category').on(t.categoryId, t.status),
    index('idx_articles_homepage').on(t.status, t.showOnHomepage, t.homepageOrder),
  ]
);

// ==================== PHASE 2 SECURITY, FINANCE & OPERATIONS TABLES ====================

export const refundRequests = pgTable(
  'refund_requests',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    returnCaseId: text('return_case_id'),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    buyerUid: text('buyer_uid').notNull(),
    method: text('method').notNull().default('manual_bank_transfer'), // bachs_api | manual_bank_transfer
    status: text('status').notNull().default('pending'), // pending | approved | submitted | completed | failed | rejected
    amountNaira: integer('amount_naira').notNull(),
    currency: text('currency').notNull().default('NGN'),
    reason: text('reason').notNull(),
    bachsPaymentId: text('bachs_payment_id'),
    bachsRefundId: text('bachs_refund_id'),
    providerReference: text('provider_reference'),
    evidenceFileId: text('evidence_file_id'),
    evidenceNote: text('evidence_note'),
    approvalId: text('approval_id'),
    failureReason: text('failure_reason'),
    retryCount: integer('retry_count').notNull().default(0),
    requestedByUid: text('requested_by_uid').notNull(),
    approvedByUid: text('approved_by_uid'),
    submittedByUid: text('submitted_by_uid'),
    completedByUid: text('completed_by_uid'),
    submittedAt: timestamp('submitted_at'),
    completedAt: timestamp('completed_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_refund_requests_order').on(t.orderId),
    index('idx_refund_requests_status').on(t.status),
    index('idx_refund_requests_bachs_refund').on(t.bachsRefundId),
  ]
);

export const vendorBankChangeRequests = pgTable(
  'vendor_bank_change_requests',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    requestedByUid: text('requested_by_uid').notNull(),
    bankName: text('bank_name').notNull(),
    bankCode: text('bank_code').notNull(),
    accountNumberLast4: text('account_number_last4').notNull(),
    accountNumberEncrypted: text('account_number_encrypted').notNull(),
    accountName: text('account_name').notNull(),
    previousBankLast4: text('previous_bank_last4'),
    status: text('status').notNull().default('cooling_off'), // cooling_off | approved | rejected | active | cancelled
    stepUpVerified: boolean('step_up_verified').notNull().default(false),
    stepUpMethod: text('step_up_method').notNull().default('password'),
    coolingOffEndsAt: timestamp('cooling_off_ends_at').notNull(),
    approvalId: text('approval_id'),
    reviewedByUid: text('reviewed_by_uid'),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_bank_chg_vendor').on(t.vendorId, t.status),
    index('idx_vendor_bank_chg_cooling').on(t.coolingOffEndsAt),
  ]
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: text('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    requestedIpHash: text('requested_ip_hash'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_pw_reset_user').on(t.userUid),
    index('idx_pw_reset_expires').on(t.expiresAt),
  ]
);

export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull().default(1),
    resetAt: timestamp('reset_at').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_rate_limit_reset_at').on(t.resetAt)]
);

export const wsAuthTickets = pgTable(
  'ws_auth_tickets',
  {
    id: text('id').primaryKey(),
    ticketHash: text('ticket_hash').notNull().unique(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    sessionVersion: integer('session_version').notNull().default(1),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_ws_auth_tickets_user').on(t.userUid),
    index('idx_ws_auth_tickets_expires').on(t.expiresAt),
  ]
);

// ==================== MULTI-CATEGORY ATTRIBUTES, LISTING HISTORY & UNIVERSAL PREORDER ====================

export const categoryAttributes = pgTable(
  'category_attributes',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    label: text('label').notNull(),
    fieldType: text('field_type').notNull().default('text'), // text | select | multi_select | number | boolean | textarea | games_list | parts_list
    optionsJson: jsonb('options_json').$type<string[]>().notNull().default([]),
    isRequired: boolean('is_required').notNull().default(false),
    isFilterable: boolean('is_filterable').notNull().default(false),
    helpText: text('help_text').default(''),
    groupName: text('group_name').default('Specifications'),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_category_attributes_cat_key').on(t.categoryId, t.key),
    index('idx_category_attributes_cat_order').on(t.categoryId, t.displayOrder),
  ]
);

export const listingChangeHistory = pgTable(
  'listing_change_history',
  {
    id: serial('id').primaryKey(),
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    changedByUid: text('changed_by_uid').notNull(),
    changedByRole: text('changed_by_role').notNull().default('vendor'),
    changeType: text('change_type').notNull(), // price | stock | status | condition | specs | images | preorder | full_edit | archive | restore
    changedFields: jsonb('changed_fields').$type<string[]>().notNull().default([]),
    beforeSummary: jsonb('before_summary').$type<Record<string, unknown>>().default({}),
    afterSummary: jsonb('after_summary').$type<Record<string, unknown>>().default({}),
    reason: text('reason').default('Vendor listing update'),
    appliesToFutureOrdersOnly: boolean('applies_to_future_orders_only').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_listing_change_hist_listing').on(t.listingId, t.createdAt),
    index('idx_listing_change_hist_vendor').on(t.vendorId, t.createdAt),
  ]
);

export const preorderMilestones = pgTable(
  'preorder_milestones',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    stage: text('stage').notNull(),
    status: text('status').notNull().default('completed'), // completed | delayed | failed | disputed | cancelled
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    evidenceFileId: text('evidence_file_id').references(() => fileAttachments.id, {
      onDelete: 'set null',
    }),
    customerMessage: text('customer_message').default(''),
    internalNotes: text('internal_notes').default(''),
    revisedEtaStart: timestamp('revised_eta_start'),
    revisedEtaEnd: timestamp('revised_eta_end'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_preorder_milestones_order').on(t.orderId, t.createdAt),
    index('idx_preorder_milestones_vendor').on(t.vendorId, t.createdAt),
  ]
);

export const fulfilmentGroups = pgTable(
  'fulfilment_groups',
  {
    id: text('id').primaryKey(),
    parentOrderId: text('parent_order_id').references(() => parentOrders.id, {
      onDelete: 'cascade',
    }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    buyerUid: text('buyer_uid').notNull(),
    shipmentNumber: integer('shipment_number').notNull().default(1),
    fulfillmentType: text('fulfillment_type').notNull().default('ready_stock'), // ready_stock | preorder
    sourcingMode: text('sourcing_mode'), // local_nigeria | international | null
    status: text('status').notNull().default('active'),
    estimatedDeliveryStart: timestamp('estimated_delivery_start'),
    estimatedDeliveryEnd: timestamp('estimated_delivery_end'),
    originalEstimatedDeliveryStart: timestamp('original_estimated_delivery_start'),
    originalEstimatedDeliveryEnd: timestamp('original_estimated_delivery_end'),
    deliveryWindowLabel: text('delivery_window_label'),
    subtotalNaira: integer('subtotal_naira').notNull().default(0),
    deliveryFeeShareNaira: integer('delivery_fee_share_naira').notNull().default(0),
    customerFeeShareNaira: integer('customer_fee_share_naira').notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_fulfilment_groups_parent').on(t.parentOrderId),
    index('idx_fulfilment_groups_vendor').on(t.vendorId, t.fulfillmentType),
    index('idx_fulfilment_groups_buyer').on(t.buyerUid),
  ]
);

export const orderShipmentEvents = pgTable(
  'order_shipment_events',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    fulfillmentGroupId: text('fulfillment_group_id').references(() => fulfilmentGroups.id, {
      onDelete: 'set null',
    }),
    eventSource: text('event_source').notNull().default('vendor'), // system | vendor | buyer | admin | courier_manual
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    description: text('description').default(''),
    locationLabel: text('location_label'),
    carrierName: text('carrier_name'),
    trackingReference: text('tracking_reference'),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    idempotencyKey: text('idempotency_key'),
    isException: boolean('is_exception').notNull().default(false),
    isPlatformVerified: boolean('is_platform_verified').notNull().default(false),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_order_shipment_events_order').on(t.orderId, t.createdAt),
    uniqueIndex('uq_order_shipment_events_idem').on(t.orderId, t.idempotencyKey),
  ]
);

export const preorderAlternativeProposals = pgTable(
  'preorder_alternative_proposals',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    buyerUid: text('buyer_uid').notNull(),
    status: text('status').notNull().default('pending_customer'), // pending_customer | accepted | rejected | expired | cancelled
    mismatchReason: text('mismatch_reason').notNull(),
    originalSpecSummary: text('original_spec_summary').notNull(),
    proposedTitle: text('proposed_title').notNull(),
    proposedSpecSummary: text('proposed_spec_summary').notNull(),
    proposedCondition: text('proposed_condition').notNull(),
    priceDifferenceNaira: integer('price_difference_naira').notNull().default(0), // negative = cheaper, positive = higher
    evidenceFileId: text('evidence_file_id').references(() => fileAttachments.id, {
      onDelete: 'set null',
    }),
    proposedByUid: text('proposed_by_uid').notNull(),
    customerDecisionNotes: text('customer_decision_notes'),
    decidedByUid: text('decided_by_uid'),
    decidedAt: timestamp('decided_at'),
    expiresAt: timestamp('expires_at').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_preorder_alt_order').on(t.orderId, t.status),
    index('idx_preorder_alt_buyer').on(t.buyerUid, t.status),
  ]
);

export const preorderDelayRecords = pgTable(
  'preorder_delay_records',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    extensionNumber: integer('extension_number').notNull(),
    originalEstimatedDeliveryStart: timestamp('original_estimated_delivery_start'),
    originalEstimatedDeliveryEnd: timestamp('original_estimated_delivery_end'),
    previousEstimatedDeliveryStart: timestamp('previous_estimated_delivery_start'),
    previousEstimatedDeliveryEnd: timestamp('previous_estimated_delivery_end'),
    revisedEstimatedDeliveryStart: timestamp('revised_estimated_delivery_start'),
    revisedEstimatedDeliveryEnd: timestamp('revised_estimated_delivery_end'),
    reason: text('reason').notNull(),
    customerMessage: text('customer_message').notNull(),
    evidenceFileId: text('evidence_file_id').references(() => fileAttachments.id, {
      onDelete: 'set null',
    }),
    escalatedToAdmin: boolean('escalated_to_admin').notNull().default(false),
    recordedByUid: text('recorded_by_uid').notNull(),
    recordedByRole: text('recorded_by_role').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_preorder_delay_order').on(t.orderId, t.extensionNumber)]
);

export const orderEvidenceRecords = pgTable(
  'order_evidence_records',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    milestoneId: text('milestone_id'),
    proposalId: text('proposal_id'),
    fileAttachmentId: text('file_attachment_id')
      .notNull()
      .references(() => fileAttachments.id, { onDelete: 'restrict' }),
    evidenceKind: text('evidence_kind').notNull(),
    caption: text('caption').default(''),
    verificationStatus: text('verification_status').notNull().default('vendor_submitted'), // vendor_submitted | platform_verified | rejected
    uploadedByUid: text('uploaded_by_uid').notNull(),
    uploadedByRole: text('uploaded_by_role').notNull(),
    reviewedByUid: text('reviewed_by_uid'),
    reviewNotes: text('review_notes'),
    reviewedAt: timestamp('reviewed_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_order_evidence_order').on(t.orderId, t.createdAt),
    index('idx_order_evidence_status').on(t.verificationStatus),
  ]
);

// ==================== VENDOR-MANAGED DELIVERY PRICING SYSTEM ====================

export const vendorDeliveryProfiles = pgTable(
  'vendor_delivery_profiles',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .unique()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    dispatchCountry: text('dispatch_country').notNull().default('Nigeria'),
    dispatchState: text('dispatch_state').notNull().default('Lagos State'),
    dispatchCityOrLga: text('dispatch_city_or_lga').notNull().default('Ikeja'),
    localAreaKeywords: jsonb('local_area_keywords').$type<string[]>().notNull().default([]),
    currency: text('currency').notNull().default('NGN'),
    localDeliveryFeeNaira: integer('local_delivery_fee_naira').notNull().default(2500),
    sameStateDeliveryFeeNaira: integer('same_state_delivery_fee_naira').notNull().default(3500),
    defaultInterstateFeeNaira: integer('default_interstate_fee_naira').notNull().default(5000),
    localEtaMinDays: integer('local_eta_min_days').notNull().default(1),
    localEtaMaxDays: integer('local_eta_max_days').notNull().default(2),
    sameStateEtaMinDays: integer('same_state_eta_min_days').notNull().default(1),
    sameStateEtaMaxDays: integer('same_state_eta_max_days').notNull().default(3),
    interstateEtaMinDays: integer('interstate_eta_min_days').notNull().default(3),
    interstateEtaMaxDays: integer('interstate_eta_max_days').notNull().default(6),
    shippingClassSurchargesJson: jsonb('shipping_class_surcharges_json')
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
    profileVersion: integer('profile_version').notNull().default(1),
    status: text('status').notNull().default('active'), // active | draft | flagged_review
    pickupEnabled: boolean('pickup_enabled').notNull().default(true),
    pickupInstructions: text('pickup_instructions'),
    suspiciousPricingFlag: boolean('suspicious_pricing_flag').notNull().default(false),
    suspiciousPricingNotes: text('suspicious_pricing_notes'),
    updatedByUid: text('updated_by_uid'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_del_prof_state').on(t.dispatchState),
    index('idx_vendor_del_prof_flag').on(t.suspiciousPricingFlag, t.status),
  ]
);

export const vendorDeliveryStateRules = pgTable(
  'vendor_delivery_state_rules',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id')
      .notNull()
      .references(() => vendorDeliveryProfiles.id, { onDelete: 'cascade' }),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    stateName: text('state_name').notNull(), // canonical 36 states + 'Abuja (FCT)'
    ruleType: text('rule_type').notNull().default('default'), // default | custom | free | unavailable
    feeNaira: integer('fee_naira'), // 0 strictly means free when ruleType = 'free'
    etaMinDays: integer('eta_min_days'),
    etaMaxDays: integer('eta_max_days'),
    notes: text('notes'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_vendor_del_state_rule').on(t.profileId, t.stateName),
    index('idx_vendor_del_state_vendor').on(t.vendorId, t.ruleType),
  ]
);

export const vendorDeliveryAuditLogs = pgTable(
  'vendor_delivery_audit_logs',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    profileId: text('profile_id').references(() => vendorDeliveryProfiles.id, {
      onDelete: 'set null',
    }),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(), // profile_created | profile_updated | state_rule_updated | bulk_updated | admin_flagged | admin_cleared
    beforeSnapshot: jsonb('before_snapshot').$type<Record<string, unknown>>().default({}),
    afterSnapshot: jsonb('after_snapshot').$type<Record<string, unknown>>().default({}),
    reason: text('reason').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_del_audit_vendor').on(t.vendorId, t.createdAt),
    index('idx_vendor_del_audit_action').on(t.action),
  ]
);

// ==================== VENDOR AVAILABILITY, PRESENCE & SAME-DAY DELIVERY ====================

export const vendorAvailabilitySettings = pgTable(
  'vendor_availability_settings',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .unique()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    timezone: text('timezone').notNull().default('Africa/Lagos'),
    manualOverride: text('manual_override').notNull().default('auto'), // auto | open | closed | paused
    pauseReason: text('pause_reason'),
    reopensAt: text('reopens_at'), // ISO string or null
    operatingHoursJson: jsonb('operating_hours_json')
      .$type<Record<string, { open: boolean; start: string; end: string }>>()
      .notNull()
      .default({}),
    holidayClosuresJson: jsonb('holiday_closures_json')
      .$type<Array<{ date: string; label: string }>>()
      .notNull()
      .default([]),
    acceptReadyOrdersWhenClosed: boolean('accept_ready_orders_when_closed').notNull().default(true),
    acceptPreordersWhenClosed: boolean('accept_preorders_when_closed').notNull().default(true),
    expectedResponseLabel: text('expected_response_label').default('Usually responds within 2 hours'),
    acknowledgementWindowMinutes: integer('acknowledgement_window_minutes').notNull().default(120),
    adminPaused: boolean('admin_paused').notNull().default(false),
    adminPauseReason: text('admin_pause_reason'),
    adminPausedByUid: text('admin_paused_by_uid'),
    adminPausedAt: timestamp('admin_paused_at'),
    updatedByUid: text('updated_by_uid'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_avail_override').on(t.manualOverride, t.adminPaused),
  ]
);

export const vendorPresence = pgTable(
  'vendor_presence',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .unique()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    lastHeartbeatAt: timestamp('last_heartbeat_at').defaultNow().notNull(),
    activeSessionCount: integer('active_session_count').notNull().default(1),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_presence_hb').on(t.lastHeartbeatAt),
  ]
);

export const vendorSameDayRules = pgTable(
  'vendor_same_day_rules',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    stateName: text('state_name').notNull(), // canonical Nigerian state
    cityOrLgaPattern: text('city_or_lga_pattern'), // optional comma-separated areas or null for entire state
    enabled: boolean('enabled').notNull().default(true),
    feeNaira: integer('fee_naira').notNull().default(4000),
    cutoffHour: integer('cutoff_hour').notNull().default(11),
    cutoffMinute: integer('cutoff_minute').notNull().default(0),
    dispatchStartHour: integer('dispatch_start_hour').notNull().default(9),
    arrivalWindowLabel: text('arrival_window_label').notNull().default('Same day between 2:00 PM – 7:00 PM'),
    operatingDaysJson: jsonb('operating_days_json')
      .$type<number[]>() // 0=Sun..6=Sat in Africa/Lagos
      .notNull()
      .default([1, 2, 3, 4, 5, 6]),
    dailyCapacity: integer('daily_capacity').notNull().default(10),
    restrictions: text('restrictions'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_vendor_sameday_vendor_state').on(t.vendorId, t.stateName, t.enabled),
  ]
);

export const vendorSameDayCapacityUsage = pgTable(
  'vendor_same_day_capacity_usage',
  {
    id: text('id').primaryKey(),
    vendorId: text('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    ruleId: text('rule_id')
      .notNull()
      .references(() => vendorSameDayRules.id, { onDelete: 'cascade' }),
    serviceDate: text('service_date').notNull(), // YYYY-MM-DD in Africa/Lagos
    reservedCount: integer('reserved_count').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_sameday_cap_rule_date').on(t.ruleId, t.serviceDate),
    index('idx_sameday_cap_vendor_date').on(t.vendorId, t.serviceDate),
  ]
);
