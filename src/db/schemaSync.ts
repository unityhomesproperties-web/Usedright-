import { pool, withDbRetry } from './index.ts';

let schemaSynced = false;
let schemaSyncPromise: Promise<void> | null = null;

const ADMIN_CONTROL_CENTRE_DDL_STATEMENTS: string[] = [
  `ALTER TABLE inventory_reservations ADD COLUMN IF NOT EXISTS variation_id text`,
  `CREATE INDEX IF NOT EXISTS idx_inv_res_listing_var_status ON inventory_reservations (listing_id, variation_id, status)`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_day integer`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_month integer`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS birthday_opt_in boolean NOT NULL DEFAULT false`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_birthday_notified_year integer`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS restriction_status text NOT NULL DEFAULT 'active'`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS restriction_reason text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS restricted_by_uid text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS restricted_at timestamp`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_status text NOT NULL DEFAULT 'not_started'`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_last4 text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_hash text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_verified_name text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_consent_recorded_at timestamp`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_verified_at timestamp`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_provider_ref text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_status text NOT NULL DEFAULT 'not_started'`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_verified_at timestamp`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_provider_ref text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_avatar_consent boolean NOT NULL DEFAULT false`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS face_match_status text NOT NULL DEFAULT 'not_performed'`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_avatar_file_id text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamp`,
  `CREATE INDEX IF NOT EXISTS idx_users_nin_hash ON users (nin_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_users_birth_md ON users (birth_month, birth_day)`,

  `ALTER TABLE staff_profiles ADD COLUMN IF NOT EXISTS role_preset text NOT NULL DEFAULT 'operations'`,

  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS business_type text NOT NULL DEFAULT 'registered_business'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cac_number text DEFAULT ''`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cac_status text NOT NULL DEFAULT 'not_submitted'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cac_verified_at timestamp`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cac_document_file_id text`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS rep_nin_status text NOT NULL DEFAULT 'not_started'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS rep_liveness_status text NOT NULL DEFAULT 'not_started'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS rep_face_match_status text NOT NULL DEFAULT 'not_performed'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_verification_status text NOT NULL DEFAULT 'unverified'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS resubmission_count integer NOT NULL DEFAULT 0`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS last_verification_notes text`,

  `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'in_app'`,
  `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS delivery_status text NOT NULL DEFAULT 'delivered'`,
  `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS campaign_key text`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_campaign_key ON notifications (campaign_key)`,

  `ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS actor_type text NOT NULL DEFAULT 'staff'`,
  `ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS correlation_id text`,
  `ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS ip_hash text`,
  `ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'success'`,

  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS funding_source text NOT NULL DEFAULT 'vendor_funded'`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS funding_shares jsonb NOT NULL DEFAULT '{"vendorPct":100,"platformPct":0}'::jsonb`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS eligible_listing_ids jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS eligible_categories jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS combo_items jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS promo_code text`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS budget_naira integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS spent_naira integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS max_uses integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS uses_count integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS per_buyer_limit integer NOT NULL DEFAULT 1`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS min_purchase_quantity integer NOT NULL DEFAULT 1`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS cashback_percent integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS cashback_max_naira integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS free_delivery_threshold_naira integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS free_gift_listing_id text`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS referral_reward_naira integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS terms_summary text DEFAULT ''`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS edit_history jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS complaint_count integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS fulfilment_issue_count integer NOT NULL DEFAULT 0`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS flag_reason text`,
  `ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now()`,
  `CREATE INDEX IF NOT EXISTS idx_promotions_promo_code ON promotions_campaigns (promo_code)`,

  `ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS parent_order_id text`,
  `ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS funding_source text NOT NULL DEFAULT 'vendor_funded'`,
  `ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS promo_credit_id text`,
  `ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'applied'`,
  `ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS reversed_at timestamp`,

  `ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS recipient_role text NOT NULL DEFAULT 'customer'`,
  `ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS template_key text NOT NULL DEFAULT 'default'`,
  `ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS reward_credit_id text`,
  `ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS delivery_stage text NOT NULL DEFAULT 'delivered'`,
  `ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0`,
  `ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS error_message text`,
  `ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now()`,

  `CREATE TABLE IF NOT EXISTS identity_verification_attempts (
    id text PRIMARY KEY,
    user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    vendor_id text,
    subject_role text NOT NULL DEFAULT 'customer',
    verification_type text NOT NULL,
    provider text NOT NULL,
    provider_reference text,
    status text NOT NULL DEFAULT 'pending',
    masked_identifier text,
    failure_reason text,
    metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_id_verif_user ON identity_verification_attempts (user_uid)`,
  `CREATE INDEX IF NOT EXISTS idx_id_verif_vendor ON identity_verification_attempts (vendor_id)`,

  `CREATE TABLE IF NOT EXISTS identity_verification_sessions (
    id text PRIMARY KEY,
    user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    vendor_id text,
    subject_role text NOT NULL DEFAULT 'customer',
    verification_type text NOT NULL DEFAULT 'liveness',
    provider text NOT NULL,
    nonce_token text NOT NULL UNIQUE,
    challenge_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL DEFAULT 'pending',
    expires_at timestamp NOT NULL,
    used_at timestamp,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_id_verif_sess_user ON identity_verification_sessions (user_uid)`,

  `CREATE TABLE IF NOT EXISTS identity_consent_records (
    id text PRIMARY KEY,
    user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    subject_role text NOT NULL DEFAULT 'customer',
    consent_scope text NOT NULL,
    consent_version text NOT NULL DEFAULT '2026.1',
    disclosure_text text NOT NULL,
    accepted boolean NOT NULL DEFAULT true,
    ip_hash text,
    recorded_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_id_consent_user_scope ON identity_consent_records (user_uid, consent_scope)`,

  `CREATE TABLE IF NOT EXISTS birthday_templates (
    id text PRIMARY KEY,
    template_key text NOT NULL UNIQUE,
    recipient_role text NOT NULL DEFAULT 'customer',
    channel text NOT NULL DEFAULT 'in_app',
    subject text NOT NULL,
    body_template text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    updated_by_uid text NOT NULL DEFAULT 'system',
    updated_at timestamp NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS birthday_reward_campaigns (
    id text PRIMARY KEY,
    title text NOT NULL,
    recipient_role text NOT NULL DEFAULT 'customer',
    credit_amount_naira integer NOT NULL DEFAULT 0,
    min_order_naira integer NOT NULL DEFAULT 50000,
    expiry_days integer NOT NULL DEFAULT 14,
    funding_source text NOT NULL DEFAULT 'usedright_funded',
    is_active boolean NOT NULL DEFAULT false,
    updated_by_uid text NOT NULL DEFAULT 'system',
    updated_at timestamp NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS promotional_credits (
    id text PRIMARY KEY,
    user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    source_type text NOT NULL,
    campaign_id text,
    source_order_id text,
    amount_naira integer NOT NULL,
    remaining_naira integer NOT NULL,
    is_withdrawable boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'active',
    expires_at timestamp NOT NULL,
    reversed_at timestamp,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_promo_credits_user_status ON promotional_credits (user_uid, status)`,

  `CREATE TABLE IF NOT EXISTS order_campaign_snapshots (
    id text PRIMARY KEY,
    parent_order_id text NOT NULL REFERENCES parent_orders(id) ON DELETE CASCADE,
    order_id text REFERENCES orders(id) ON DELETE SET NULL,
    campaign_id text REFERENCES promotions_campaigns(id) ON DELETE SET NULL,
    campaign_title text NOT NULL,
    campaign_type text NOT NULL,
    funding_source text NOT NULL,
    funding_shares jsonb NOT NULL DEFAULT '{"vendorPct":100,"platformPct":0}'::jsonb,
    discount_applied_naira integer NOT NULL DEFAULT 0,
    cashback_awarded_naira integer NOT NULL DEFAULT 0,
    free_delivery_covered_naira integer NOT NULL DEFAULT 0,
    free_gift_listing_id text,
    promo_code text,
    status text NOT NULL DEFAULT 'applied',
    snapshot_payload jsonb DEFAULT '{}'::jsonb,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ord_camp_snap_parent ON order_campaign_snapshots (parent_order_id)`,

  `CREATE TABLE IF NOT EXISTS referral_claims (
    id text PRIMARY KEY,
    campaign_id text REFERENCES promotions_campaigns(id) ON DELETE SET NULL,
    referrer_uid text NOT NULL,
    referee_uid text NOT NULL,
    referral_code text NOT NULL,
    qualifying_order_id text,
    reward_amount_naira integer NOT NULL DEFAULT 0,
    reward_credit_id text,
    status text NOT NULL DEFAULT 'pending',
    qualified_at timestamp,
    clawed_back_at timestamp,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_claims_referee ON referral_claims (referee_uid)`,

  `CREATE TABLE IF NOT EXISTS vendor_kyc_documents (
    id text PRIMARY KEY,
    vendor_id text NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    uploaded_by_uid text NOT NULL,
    doc_type text NOT NULL,
    file_attachment_id text REFERENCES file_attachments(id) ON DELETE SET NULL,
    file_name text NOT NULL,
    review_status text NOT NULL DEFAULT 'pending',
    reviewed_by_uid text,
    review_notes text,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vendor_kyc_docs_vendor ON vendor_kyc_documents (vendor_id)`,

  `CREATE TABLE IF NOT EXISTS investigation_cases (
    id text PRIMARY KEY,
    case_number text NOT NULL UNIQUE,
    title text NOT NULL,
    case_type text NOT NULL DEFAULT 'fraud_review',
    severity text NOT NULL DEFAULT 'medium',
    status text NOT NULL DEFAULT 'open',
    subject_type text NOT NULL,
    subject_id text NOT NULL,
    conversation_id text,
    assigned_to_uid text,
    opened_by_uid text NOT NULL,
    summary text NOT NULL,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now(),
    closed_at timestamp
  )`,
  `CREATE INDEX IF NOT EXISTS idx_inv_cases_status ON investigation_cases (status)`,
  `CREATE INDEX IF NOT EXISTS idx_inv_cases_subject ON investigation_cases (subject_type, subject_id)`,

  `CREATE TABLE IF NOT EXISTS investigation_case_notes (
    id text PRIMARY KEY,
    case_id text NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
    author_uid text NOT NULL,
    author_name text NOT NULL,
    note text NOT NULL,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_inv_case_notes_case ON investigation_case_notes (case_id)`,

  `CREATE TABLE IF NOT EXISTS sensitive_data_access_logs (
    id serial PRIMARY KEY,
    actor_uid text NOT NULL,
    actor_role text NOT NULL,
    target_type text NOT NULL,
    target_id text NOT NULL,
    case_id text,
    reason text NOT NULL,
    fields_accessed jsonb NOT NULL DEFAULT '[]'::jsonb,
    environment text NOT NULL DEFAULT 'development',
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sens_access_target ON sensitive_data_access_logs (target_type, target_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sens_access_actor ON sensitive_data_access_logs (actor_uid)`,

  `CREATE TABLE IF NOT EXISTS birthday_campaign_deliveries (
    id text PRIMARY KEY,
    user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    recipient_role text NOT NULL DEFAULT 'customer',
    campaign_year integer NOT NULL,
    channel text NOT NULL DEFAULT 'in_app',
    template_key text NOT NULL DEFAULT 'default',
    notification_id text,
    reward_credit_id text,
    status text NOT NULL DEFAULT 'delivered',
    delivery_stage text NOT NULL DEFAULT 'delivered',
    retry_count integer NOT NULL DEFAULT 0,
    error_message text,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_bday_user_year_channel ON birthday_campaign_deliveries (user_uid, campaign_year, channel)`,
  `CREATE INDEX IF NOT EXISTS idx_bday_campaign_year ON birthday_campaign_deliveries (campaign_year)`,

  // Contact OTP + encrypted NIN handling + enhanced liveness session tracking + append-only sensitive log metadata
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified boolean NOT NULL DEFAULT false`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS primary_contact_channel text NOT NULL DEFAULT 'email'`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS contact_otp_hash text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS contact_otp_expires_at timestamp`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_encrypted text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_retention_expires_at timestamp`,

  `ALTER TABLE sensitive_data_access_logs ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'allowed'`,
  `ALTER TABLE sensitive_data_access_logs ADD COLUMN IF NOT EXISTS session_meta jsonb DEFAULT '{}'::jsonb`,

  `ALTER TABLE identity_verification_sessions ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'account_security'`,
  `ALTER TABLE identity_verification_sessions ADD COLUMN IF NOT EXISTS provider_session_id text`,
  `ALTER TABLE identity_verification_sessions ADD COLUMN IF NOT EXISTS result_code text`,
  `ALTER TABLE identity_verification_sessions ADD COLUMN IF NOT EXISTS provider_status text`,
  `ALTER TABLE identity_verification_sessions ADD COLUMN IF NOT EXISTS webhook_event_ids jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE identity_verification_sessions ADD COLUMN IF NOT EXISTS cancelled_at timestamp`,

  `CREATE TABLE IF NOT EXISTS vendor_applications (
    id text PRIMARY KEY,
    user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    vendor_id text REFERENCES vendors(id) ON DELETE SET NULL,
    registered_business_name text NOT NULL,
    store_name text NOT NULL,
    cac_type text NOT NULL DEFAULT 'BN',
    cac_number text NOT NULL,
    business_city text NOT NULL,
    business_state text NOT NULL,
    website_url text,
    applicant_legal_name text NOT NULL,
    applicant_position text NOT NULL,
    business_email text NOT NULL,
    business_phone text NOT NULL,
    authority_confirmed boolean NOT NULL DEFAULT true,
    social_links jsonb NOT NULL DEFAULT '[]'::jsonb,
    supporting_doc_file_id text,
    status text NOT NULL DEFAULT 'submitted',
    requested_info_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
    requested_info_message text,
    vendor_response_notes text,
    reviewer_uid text,
    review_outcome text,
    review_notes text,
    accepted_agreement_version text,
    accepted_agreement_hash text,
    submitted_at timestamp,
    reviewed_at timestamp,
    approved_at timestamp,
    is_demo boolean NOT NULL DEFAULT false,
    environment text NOT NULL DEFAULT 'development',
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vendor_apps_user ON vendor_applications (user_uid)`,
  `CREATE INDEX IF NOT EXISTS idx_vendor_apps_vendor ON vendor_applications (vendor_id)`,
  `CREATE INDEX IF NOT EXISTS idx_vendor_apps_status ON vendor_applications (status)`,

  `CREATE TABLE IF NOT EXISTS manual_verification_records (
    id text PRIMARY KEY,
    application_id text REFERENCES vendor_applications(id) ON DELETE CASCADE,
    vendor_id text,
    user_uid text,
    verification_type text NOT NULL,
    reviewer_uid text NOT NULL,
    verification_source text NOT NULL,
    evidence_reference text,
    checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
    result text NOT NULL DEFAULT 'pending',
    notes text DEFAULT '',
    is_demo boolean NOT NULL DEFAULT false,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_manual_verif_app ON manual_verification_records (application_id)`,
  `CREATE INDEX IF NOT EXISTS idx_manual_verif_vendor ON manual_verification_records (vendor_id)`,
  `CREATE INDEX IF NOT EXISTS idx_manual_verif_type ON manual_verification_records (verification_type)`,

  `CREATE TABLE IF NOT EXISTS legal_documents (
    id text PRIMARY KEY,
    doc_type text NOT NULL,
    slug text NOT NULL UNIQUE,
    title text NOT NULL,
    description text DEFAULT '',
    requires_counsel_review boolean NOT NULL DEFAULT true,
    current_published_version_id text,
    is_editable boolean NOT NULL DEFAULT true,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_legal_docs_type ON legal_documents (doc_type)`,

  `CREATE TABLE IF NOT EXISTS legal_document_versions (
    id text PRIMARY KEY,
    document_id text NOT NULL REFERENCES legal_documents(id) ON DELETE CASCADE,
    version_number text NOT NULL,
    content_markdown text NOT NULL,
    content_hash text NOT NULL,
    status text NOT NULL DEFAULT 'draft',
    change_summary text DEFAULT '',
    requires_reacceptance boolean NOT NULL DEFAULT false,
    published_by_uid text,
    published_at timestamp,
    effective_date text,
    archived_at timestamp,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_legal_doc_ver_doc ON legal_document_versions (document_id, status)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_legal_doc_ver_num ON legal_document_versions (document_id, version_number)`,

  `CREATE TABLE IF NOT EXISTS legal_acceptances (
    id text PRIMARY KEY,
    user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    user_type text NOT NULL DEFAULT 'customer',
    document_id text NOT NULL REFERENCES legal_documents(id) ON DELETE CASCADE,
    version_id text NOT NULL REFERENCES legal_document_versions(id) ON DELETE CASCADE,
    accepted_version text NOT NULL,
    accepted_content_hash text NOT NULL,
    consent_type text NOT NULL DEFAULT 'terms_acceptance',
    session_meta jsonb DEFAULT '{}'::jsonb,
    accepted_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_legal_acc_user_doc ON legal_acceptances (user_uid, document_id)`,
  `CREATE INDEX IF NOT EXISTS idx_legal_acc_ver ON legal_acceptances (version_id)`,

  `CREATE TABLE IF NOT EXISTS privacy_rights_requests (
    id text PRIMARY KEY,
    user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    request_type text NOT NULL,
    status text NOT NULL DEFAULT 'submitted',
    details text NOT NULL,
    resolution_notes text,
    handled_by_uid text,
    is_demo boolean NOT NULL DEFAULT false,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_privacy_req_user ON privacy_rights_requests (user_uid)`,
  `CREATE INDEX IF NOT EXISTS idx_privacy_req_status ON privacy_rights_requests (status)`,

  // Vendors & Applications Return Policy / Warranty + Listings Subcategory / Compatibility / Customisation
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS return_policy_30_day_accepted boolean NOT NULL DEFAULT true`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS return_policy_confirmed_at timestamp`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS additional_warranty_months integer NOT NULL DEFAULT 3`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS warranty_coverage text DEFAULT 'Hardware defects not caused by accidental damage, liquid ingress, or buyer modification.'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS warranty_exclusions text DEFAULT 'Physical impact damage, water damage, unauthorised third-party repairs, and pre-disclosed listing limitations.'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS warranty_claim_process text DEFAULT 'Submit a warranty claim directly inside your UrPlug order within the active warranty period.'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS warranty_confirmed_at timestamp`,

  `ALTER TABLE vendor_applications ADD COLUMN IF NOT EXISTS return_policy_30_day_accepted boolean NOT NULL DEFAULT false`,
  `ALTER TABLE vendor_applications ADD COLUMN IF NOT EXISTS additional_warranty_months integer NOT NULL DEFAULT 0`,
  `ALTER TABLE vendor_applications ADD COLUMN IF NOT EXISTS warranty_coverage text DEFAULT ''`,
  `ALTER TABLE vendor_applications ADD COLUMN IF NOT EXISTS warranty_exclusions text DEFAULT ''`,
  `ALTER TABLE vendor_applications ADD COLUMN IF NOT EXISTS warranty_commitment_confirmed boolean NOT NULL DEFAULT false`,

  `ALTER TABLE listings ADD COLUMN IF NOT EXISTS subcategory text`,
  `ALTER TABLE listings ADD COLUMN IF NOT EXISTS is_customised boolean NOT NULL DEFAULT false`,
  `ALTER TABLE listings ADD COLUMN IF NOT EXISTS compatibility_profile jsonb DEFAULT '{}'::jsonb`,
  `ALTER TABLE listings ADD COLUMN IF NOT EXISTS customisation_spec jsonb DEFAULT '{}'::jsonb`,

  `CREATE TABLE IF NOT EXISTS starter_packs (
    id text PRIMARY KEY,
    vendor_id text NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    slug text NOT NULL UNIQUE,
    title text NOT NULL,
    description text DEFAULT '',
    main_listing_id text NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    package_price_naira integer NOT NULL,
    combined_individual_price_naira integer NOT NULL,
    stock_quantity integer NOT NULL DEFAULT 1,
    promo_label text DEFAULT 'STARTER PACK',
    campaign_id text REFERENCES promotions_campaigns(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'active',
    flag_reason text,
    starts_at timestamp,
    ends_at timestamp,
    metadata jsonb DEFAULT '{}'::jsonb,
    is_demo boolean NOT NULL DEFAULT false,
    environment text NOT NULL DEFAULT 'development',
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_starter_packs_vendor ON starter_packs (vendor_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_starter_packs_main_listing ON starter_packs (main_listing_id)`,

  `CREATE TABLE IF NOT EXISTS starter_pack_items (
    id text PRIMARY KEY,
    starter_pack_id text NOT NULL REFERENCES starter_packs(id) ON DELETE CASCADE,
    listing_id text NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    component_role text NOT NULL DEFAULT 'accessory',
    quantity integer NOT NULL DEFAULT 1,
    unit_price_snapshot integer NOT NULL DEFAULT 0,
    title_snapshot text NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_starter_pack_items_pack ON starter_pack_items (starter_pack_id)`,
  `CREATE INDEX IF NOT EXISTS idx_starter_pack_items_listing ON starter_pack_items (listing_id)`,

  `CREATE TABLE IF NOT EXISTS listing_accessory_links (
    id text PRIMARY KEY,
    device_listing_id text NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    accessory_listing_id text NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    vendor_id text NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    accessory_type text NOT NULL DEFAULT 'accessory',
    compatibility_notes text DEFAULT '',
    verified_compatibility boolean NOT NULL DEFAULT true,
    disabled_by_admin boolean NOT NULL DEFAULT false,
    admin_note text,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_listing_acc_links_device ON listing_accessory_links (device_listing_id)`,
  `CREATE INDEX IF NOT EXISTS idx_listing_acc_links_vendor ON listing_accessory_links (vendor_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_listing_acc_pair ON listing_accessory_links (device_listing_id, accessory_listing_id)`,

  `CREATE TABLE IF NOT EXISTS return_cases (
    id text PRIMARY KEY,
    case_number text NOT NULL UNIQUE,
    order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    buyer_uid text NOT NULL,
    vendor_id text NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    reason text NOT NULL,
    description text NOT NULL,
    is_voluntary_goodwill boolean NOT NULL DEFAULT false,
    evidence_file_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL DEFAULT 'requested',
    vendor_response text,
    admin_decision text,
    return_delivery_cost_naira integer NOT NULL DEFAULT 0,
    vendor_delivery_share_naira integer NOT NULL DEFAULT 0,
    buyer_delivery_share_naira integer NOT NULL DEFAULT 0,
    refund_amount_naira integer NOT NULL DEFAULT 0,
    refund_reference text,
    delivered_at_snapshot timestamp,
    return_deadline_at timestamp NOT NULL,
    policy_version_snapshot text DEFAULT '2026.1',
    is_demo boolean NOT NULL DEFAULT false,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_return_cases_order ON return_cases (order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_return_cases_buyer ON return_cases (buyer_uid)`,
  `CREATE INDEX IF NOT EXISTS idx_return_cases_vendor ON return_cases (vendor_id, status)`,

  `CREATE TABLE IF NOT EXISTS return_case_events (
    id text PRIMARY KEY,
    return_case_id text NOT NULL REFERENCES return_cases(id) ON DELETE CASCADE,
    actor_uid text NOT NULL,
    actor_role text NOT NULL,
    event_type text NOT NULL,
    message text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_return_case_events_case ON return_case_events (return_case_id)`,

  `CREATE TABLE IF NOT EXISTS customise_services (
    id text PRIMARY KEY,
    vendor_id text NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    title text NOT NULL,
    description text DEFAULT '',
    compatible_models jsonb NOT NULL DEFAULT '[]'::jsonb,
    pricing_type text NOT NULL DEFAULT 'fixed',
    base_price_naira integer NOT NULL DEFAULT 0,
    turnaround_days integer NOT NULL DEFAULT 5,
    workmanship_warranty_months integer NOT NULL DEFAULT 3,
    parts_warranty_months integer NOT NULL DEFAULT 3,
    is_active boolean NOT NULL DEFAULT true,
    is_demo boolean NOT NULL DEFAULT false,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_customise_services_vendor ON customise_services (vendor_id, is_active)`,

  `CREATE TABLE IF NOT EXISTS customise_requests (
    id text PRIMARY KEY,
    request_number text NOT NULL UNIQUE,
    customer_uid text NOT NULL,
    vendor_id text NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    service_id text REFERENCES customise_services(id) ON DELETE SET NULL,
    mode text NOT NULL DEFAULT 'customer_owned',
    original_manufacturer text NOT NULL,
    original_model text NOT NULL,
    requested_finish text NOT NULL,
    work_scope text NOT NULL,
    reference_image_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL DEFAULT 'submitted',
    quote_amount_naira integer,
    quote_notes text,
    quote_accepted_at timestamp,
    payment_status text NOT NULL DEFAULT 'unpaid',
    payment_reference text,
    delivery_method text DEFAULT 'usedright_delivery',
    completion_image_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    flagged_by_admin boolean NOT NULL DEFAULT false,
    flag_reason text,
    is_demo boolean NOT NULL DEFAULT false,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_customise_req_customer ON customise_requests (customer_uid)`,
  `CREATE INDEX IF NOT EXISTS idx_customise_req_vendor ON customise_requests (vendor_id, status)`,

  `CREATE TABLE IF NOT EXISTS customise_handover_records (
    id text PRIMARY KEY,
    request_id text NOT NULL REFERENCES customise_requests(id) ON DELETE CASCADE,
    direction text NOT NULL,
    device_identity text NOT NULL,
    encrypted_imei_or_serial text,
    imei_last4 text,
    existing_condition text NOT NULL,
    accessories_received jsonb NOT NULL DEFAULT '[]'::jsonb,
    photo_file_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    receiving_party_uid text NOT NULL,
    receiving_party_name text NOT NULL,
    notes text DEFAULT '',
    recorded_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_customise_handover_req ON customise_handover_records (request_id)`,

  `CREATE TABLE IF NOT EXISTS customise_scope_changes (
    id text PRIMARY KEY,
    request_id text NOT NULL REFERENCES customise_requests(id) ON DELETE CASCADE,
    proposed_by_uid text NOT NULL,
    description text NOT NULL,
    additional_cost_naira integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'pending_customer',
    customer_decision_at timestamp,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_customise_scope_req ON customise_scope_changes (request_id)`,

  `CREATE TABLE IF NOT EXISTS customise_progress_events (
    id text PRIMARY KEY,
    request_id text NOT NULL REFERENCES customise_requests(id) ON DELETE CASCADE,
    actor_uid text NOT NULL,
    actor_role text NOT NULL,
    stage text NOT NULL,
    note text NOT NULL,
    photo_file_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_customise_prog_req ON customise_progress_events (request_id)`,
];

const REQUIRED_COLUMNS: Array<{ table: string; column: string }> = [
  { table: 'users', column: 'email_verified' },
  { table: 'users', column: 'phone_verified' },
  { table: 'users', column: 'primary_contact_channel' },
  { table: 'users', column: 'nin_encrypted' },
  { table: 'users', column: 'birth_day' },
  { table: 'users', column: 'birth_month' },
  { table: 'users', column: 'birthday_opt_in' },
  { table: 'users', column: 'marketing_opt_in' },
  { table: 'users', column: 'restriction_status' },
  { table: 'users', column: 'nin_hash' },
  { table: 'users', column: 'nin_verified_name' },
  { table: 'users', column: 'liveness_status' },
  { table: 'users', column: 'liveness_avatar_consent' },
  { table: 'users', column: 'face_match_status' },
  { table: 'staff_profiles', column: 'role_preset' },
  { table: 'vendors', column: 'business_type' },
  { table: 'vendors', column: 'cac_number' },
  { table: 'vendors', column: 'cac_status' },
  { table: 'notifications', column: 'campaign_key' },
  { table: 'immutable_audit_logs', column: 'actor_type' },
  { table: 'promotions_campaigns', column: 'funding_source' },
  { table: 'promotions_campaigns', column: 'funding_shares' },
  { table: 'sensitive_data_access_logs', column: 'outcome' },
  { table: 'identity_verification_sessions', column: 'purpose' },
  { table: 'vendors', column: 'return_policy_30_day_accepted' },
  { table: 'vendors', column: 'additional_warranty_months' },
  { table: 'vendor_applications', column: 'return_policy_30_day_accepted' },
  { table: 'listings', column: 'subcategory' },
  { table: 'listings', column: 'is_customised' },
  { table: 'inventory_reservations', column: 'variation_id' },
];

const REQUIRED_TABLES = [
  'identity_verification_attempts',
  'identity_verification_sessions',
  'identity_consent_records',
  'birthday_templates',
  'birthday_reward_campaigns',
  'promotional_credits',
  'order_campaign_snapshots',
  'referral_claims',
  'vendor_kyc_documents',
  'investigation_cases',
  'investigation_case_notes',
  'sensitive_data_access_logs',
  'birthday_campaign_deliveries',
  'vendor_applications',
  'manual_verification_records',
  'legal_documents',
  'legal_document_versions',
  'legal_acceptances',
  'privacy_rights_requests',
  'starter_packs',
  'starter_pack_items',
  'listing_accessory_links',
  'return_cases',
  'return_case_events',
  'customise_services',
  'customise_requests',
  'customise_handover_records',
  'customise_scope_changes',
  'customise_progress_events',
];

export async function ensureAdminControlCentreSchema(): Promise<void> {
  if (schemaSynced) return;
  if (schemaSyncPromise) return schemaSyncPromise;

  schemaSyncPromise = (async () => {
    try {
      const colCheck = await withDbRetry(() =>
        pool.query<{ table_name: string; column_name: string }>(
          `SELECT table_name, column_name
           FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name IN ('users','staff_profiles','vendors','vendor_applications','listings','inventory_reservations','notifications','immutable_audit_logs','promotions_campaigns','campaign_redemptions','birthday_campaign_deliveries','sensitive_data_access_logs','identity_verification_sessions')`
        )
      );
      const tblCheck = await withDbRetry(() =>
        pool.query<{ table_name: string }>(
          `SELECT table_name
           FROM information_schema.tables
           WHERE table_schema = 'public'`
        )
      );

      const existingCols = new Set(colCheck.rows.map((r) => `${r.table_name}.${r.column_name}`));
      const existingTables = new Set(tblCheck.rows.map((r) => r.table_name));

      const allColsPresent = REQUIRED_COLUMNS.every((c) => existingCols.has(`${c.table}.${c.column}`));
      const allTablesPresent = REQUIRED_TABLES.every((t) => existingTables.has(t));

      if (allColsPresent && allTablesPresent) {
        schemaSynced = true;
        return;
      }

      for (const stmt of ADMIN_CONTROL_CENTRE_DDL_STATEMENTS) {
        await withDbRetry(() => pool.query(stmt));
      }
      schemaSynced = true;
    } catch (err) {
      schemaSyncPromise = null;
      throw err;
    }
  })();

  return schemaSyncPromise;
}
