-- UsedRight Phase 2 Database & Backend Foundation Baseline Migration
-- Note: Managed via Drizzle Kit (`src/db/schema.ts`) and Cloud SQL UpdateSchema RPC.
-- Includes foreign keys, unique constraints, performance indexes, commercial delivery cap/subsidy fields,
-- private vendor verification access logs, ledger tables, and PostgreSQL-backed background_jobs queue.

-- 1. Drop legacy physical inspection claim column if present
ALTER TABLE listings DROP COLUMN IF EXISTS used_right_inspected;

-- 2. Environment isolation & commercial subsidy columns on existing tables
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';

ALTER TABLE vendors ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';

ALTER TABLE listings ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';

ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS subtotal_amount integer NOT NULL DEFAULT 0;
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS customer_fee_rate text NOT NULL DEFAULT '0.005';
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS customer_service_fee integer NOT NULL DEFAULT 0;
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS actual_delivery_cost integer NOT NULL DEFAULT 0;
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS customer_delivery_charge integer NOT NULL DEFAULT 0;
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS delivery_subsidy integer NOT NULL DEFAULT 0;
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS subsidy_payer text NOT NULL DEFAULT 'none';
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS delivery_provider text NOT NULL DEFAULT 'vendor_managed';
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS delivery_quote integer NOT NULL DEFAULT 0;
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS delivery_payment_status text NOT NULL DEFAULT 'paid';
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';

ALTER TABLE orders ADD COLUMN IF NOT EXISTS actual_delivery_cost integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_delivery_charge integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_subsidy integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS subsidy_payer text NOT NULL DEFAULT 'none';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_provider text NOT NULL DEFAULT 'vendor_managed';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_quote integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_payment_status text NOT NULL DEFAULT 'paid';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';

ALTER TABLE payment_sessions ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';
ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';
ALTER TABLE payment_holds ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE payment_holds ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';
ALTER TABLE disputes ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE disputes ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';
ALTER TABLE immutable_audit_logs ADD COLUMN IF NOT EXISTS environment text NOT NULL DEFAULT 'development';

-- 3. Background jobs queue table & indexes
CREATE TABLE IF NOT EXISTS background_jobs (
  id text PRIMARY KEY,
  queue_name text NOT NULL DEFAULT 'default',
  job_type text NOT NULL,
  idempotency_key text UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  locked_at timestamp,
  locked_by text,
  lock_expires_at timestamp,
  run_at timestamp NOT NULL DEFAULT now(),
  last_error text,
  result jsonb,
  completed_at timestamp,
  environment text NOT NULL DEFAULT 'development',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bg_jobs_status_run_at ON background_jobs (status, run_at);
CREATE INDEX IF NOT EXISTS idx_bg_jobs_queue_status ON background_jobs (queue_name, status);
CREATE INDEX IF NOT EXISTS idx_bg_jobs_lock_expires ON background_jobs (lock_expires_at);
