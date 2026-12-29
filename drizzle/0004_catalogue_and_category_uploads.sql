-- 0004: Provisional catalogue governance, category-specific options, and unit quantity support
ALTER TABLE device_units
  ADD COLUMN IF NOT EXISTS quantity_available integer NOT NULL DEFAULT 1;

ALTER TABLE catalogue_models
  ADD COLUMN IF NOT EXISTS connectivity_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS case_size_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS edition_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS submitted_by_vendor_id text,
  ADD COLUMN IF NOT EXISTS submitted_by_uid text,
  ADD COLUMN IF NOT EXISTS source_request_id text,
  ADD COLUMN IF NOT EXISTS merged_into_model_id text,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS reviewed_by_uid text,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamp;

ALTER TABLE catalogue_model_requests
  ADD COLUMN IF NOT EXISTS subcategory text,
  ADD COLUMN IF NOT EXISTS provisional_model_id text,
  ADD COLUMN IF NOT EXISTS merged_into_model_id text,
  ADD COLUMN IF NOT EXISTS review_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb;
