-- Phase 3 Identity Verification, Campaigns, Promotional Credits, Birthday Engine & Control Centre Schema
-- Matches src/db/schema.ts and src/db/schemaSync.ts idempotently

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_day integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_month integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS birthday_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_birthday_notified_year integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS restriction_status text NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS restriction_reason text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS restricted_by_uid text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS restricted_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_status text NOT NULL DEFAULT 'not_started';
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_last4 text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_verified_name text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_consent_recorded_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_verified_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_provider_ref text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_status text NOT NULL DEFAULT 'not_started';
ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_verified_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_provider_ref text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_avatar_consent boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS face_match_status text NOT NULL DEFAULT 'not_performed';
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_avatar_file_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamp;
CREATE INDEX IF NOT EXISTS idx_users_nin_hash ON users (nin_hash);
CREATE INDEX IF NOT EXISTS idx_users_birth_md ON users (birth_month, birth_day);

ALTER TABLE staff_profiles ADD COLUMN IF NOT EXISTS role_preset text NOT NULL DEFAULT 'operations';

ALTER TABLE vendors ADD COLUMN IF NOT EXISTS business_type text NOT NULL DEFAULT 'registered_business';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cac_number text DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cac_status text NOT NULL DEFAULT 'not_submitted';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cac_verified_at timestamp;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cac_document_file_id text;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS rep_nin_status text NOT NULL DEFAULT 'not_started';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS rep_liveness_status text NOT NULL DEFAULT 'not_started';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS rep_face_match_status text NOT NULL DEFAULT 'not_performed';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_verification_status text NOT NULL DEFAULT 'unverified';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS resubmission_count integer NOT NULL DEFAULT 0;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS last_verification_notes text;

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'in_app';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS delivery_status text NOT NULL DEFAULT 'delivered';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS campaign_key text;
CREATE INDEX IF NOT EXISTS idx_notifications_campaign_key ON notifications (campaign_key);

ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS actor_type text NOT NULL DEFAULT 'staff';
ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS correlation_id text;
ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS ip_hash text;
ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'success';

ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS funding_source text NOT NULL DEFAULT 'vendor_funded';
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS funding_shares jsonb NOT NULL DEFAULT '{"vendorPct":100,"platformPct":0}'::jsonb;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS eligible_listing_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS eligible_categories jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS combo_items jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS promo_code text;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS budget_naira integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS spent_naira integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS max_uses integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS uses_count integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS per_buyer_limit integer NOT NULL DEFAULT 1;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS min_purchase_quantity integer NOT NULL DEFAULT 1;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS cashback_percent integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS cashback_max_naira integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS free_delivery_threshold_naira integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS free_gift_listing_id text;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS referral_reward_naira integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS terms_summary text DEFAULT '';
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS edit_history jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS complaint_count integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS fulfilment_issue_count integer NOT NULL DEFAULT 0;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS flag_reason text;
ALTER TABLE promotions_campaigns ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_promotions_promo_code ON promotions_campaigns (promo_code);

ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS parent_order_id text;
ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS funding_source text NOT NULL DEFAULT 'vendor_funded';
ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS promo_credit_id text;
ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'applied';
ALTER TABLE campaign_redemptions ADD COLUMN IF NOT EXISTS reversed_at timestamp;

ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS recipient_role text NOT NULL DEFAULT 'customer';
ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS template_key text NOT NULL DEFAULT 'default';
ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS reward_credit_id text;
ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS delivery_stage text NOT NULL DEFAULT 'delivered';
ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0;
ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS error_message text;
ALTER TABLE birthday_campaign_deliveries ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS identity_verification_attempts (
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
);
CREATE INDEX IF NOT EXISTS idx_id_verif_user ON identity_verification_attempts (user_uid);
CREATE INDEX IF NOT EXISTS idx_id_verif_vendor ON identity_verification_attempts (vendor_id);

CREATE TABLE IF NOT EXISTS identity_verification_sessions (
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
);
CREATE INDEX IF NOT EXISTS idx_id_verif_sess_user ON identity_verification_sessions (user_uid);
CREATE INDEX IF NOT EXISTS idx_id_verif_sess_exp ON identity_verification_sessions (expires_at);

CREATE TABLE IF NOT EXISTS identity_consent_records (
  id text PRIMARY KEY,
  user_uid text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  subject_role text NOT NULL DEFAULT 'customer',
  consent_scope text NOT NULL,
  consent_version text NOT NULL DEFAULT '2026.1',
  disclosure_text text NOT NULL,
  accepted boolean NOT NULL DEFAULT true,
  ip_hash text,
  recorded_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_id_consent_user_scope ON identity_consent_records (user_uid, consent_scope);

CREATE TABLE IF NOT EXISTS birthday_templates (
  id text PRIMARY KEY,
  template_key text NOT NULL UNIQUE,
  recipient_role text NOT NULL DEFAULT 'customer',
  channel text NOT NULL DEFAULT 'in_app',
  subject text NOT NULL,
  body_template text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  updated_by_uid text NOT NULL DEFAULT 'system',
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS birthday_reward_campaigns (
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
);

CREATE TABLE IF NOT EXISTS promotional_credits (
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
);
CREATE INDEX IF NOT EXISTS idx_promo_credits_user_status ON promotional_credits (user_uid, status);
CREATE INDEX IF NOT EXISTS idx_promo_credits_exp ON promotional_credits (expires_at);

CREATE TABLE IF NOT EXISTS order_campaign_snapshots (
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
);
CREATE INDEX IF NOT EXISTS idx_ord_camp_snap_parent ON order_campaign_snapshots (parent_order_id);
CREATE INDEX IF NOT EXISTS idx_ord_camp_snap_camp ON order_campaign_snapshots (campaign_id);

CREATE TABLE IF NOT EXISTS referral_claims (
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
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_claims_referee ON referral_claims (referee_uid);
CREATE INDEX IF NOT EXISTS idx_referral_claims_referrer ON referral_claims (referrer_uid);

CREATE TABLE IF NOT EXISTS vendor_kyc_documents (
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
);
CREATE INDEX IF NOT EXISTS idx_vendor_kyc_docs_vendor ON vendor_kyc_documents (vendor_id);

CREATE TABLE IF NOT EXISTS investigation_cases (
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
);
CREATE INDEX IF NOT EXISTS idx_inv_cases_status ON investigation_cases (status);
CREATE INDEX IF NOT EXISTS idx_inv_cases_subject ON investigation_cases (subject_type, subject_id);

CREATE TABLE IF NOT EXISTS investigation_case_notes (
  id text PRIMARY KEY,
  case_id text NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
  author_uid text NOT NULL,
  author_name text NOT NULL,
  note text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_case_notes_case ON investigation_case_notes (case_id);

CREATE TABLE IF NOT EXISTS sensitive_data_access_logs (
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
);
CREATE INDEX IF NOT EXISTS idx_sens_access_target ON sensitive_data_access_logs (target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_sens_access_actor ON sensitive_data_access_logs (actor_uid);

CREATE TABLE IF NOT EXISTS birthday_campaign_deliveries (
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
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bday_user_year_channel ON birthday_campaign_deliveries (user_uid, campaign_year, channel);
CREATE INDEX IF NOT EXISTS idx_bday_campaign_year ON birthday_campaign_deliveries (campaign_year);
