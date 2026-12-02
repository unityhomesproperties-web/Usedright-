-- Phase 3 Admin Control Centre, CAC-Only Vendor Onboarding, Identity Verification & Birthday Notification Engine
-- Note: Birthday engine deliberately collects ONLY birth_day (1-31) and birth_month (1-12); never birth year.

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_day integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_month integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS birthday_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_birthday_notified_year integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS restriction_status text NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS restriction_reason text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS restricted_by_uid text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS restricted_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_status text NOT NULL DEFAULT 'unverified';
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_last4 text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_verified_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS nin_provider_ref text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_status text NOT NULL DEFAULT 'not_started';
ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_verified_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS liveness_provider_ref text;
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
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS rep_nin_status text NOT NULL DEFAULT 'unverified';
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
  campaign_year integer NOT NULL,
  channel text NOT NULL DEFAULT 'in_app',
  notification_id text,
  status text NOT NULL DEFAULT 'delivered',
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bday_user_year_channel ON birthday_campaign_deliveries (user_uid, campaign_year, channel);
CREATE INDEX IF NOT EXISTS idx_bday_campaign_year ON birthday_campaign_deliveries (campaign_year);
