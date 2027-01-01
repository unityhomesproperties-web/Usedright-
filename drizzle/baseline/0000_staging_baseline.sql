CREATE TABLE "ai_description_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"requested_by_uid" text NOT NULL,
	"listing_id" text,
	"mode" text DEFAULT 'generate' NOT NULL,
	"model_id" text NOT NULL,
	"prompt_hash" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd_micros" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'success' NOT NULL,
	"vendor_approved" boolean DEFAULT false NOT NULL,
	"approved_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "article_authors" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"role_title" text DEFAULT 'Editorial Desk' NOT NULL,
	"bio" text DEFAULT '',
	"avatar_url" text DEFAULT '/assets/urplug-icon-192.png',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "article_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '',
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "articles" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"subtitle" text DEFAULT '',
	"excerpt" text NOT NULL,
	"content_html" text NOT NULL,
	"table_of_contents_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"faq_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"citations_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"category_id" text NOT NULL,
	"author_id" text NOT NULL,
	"tags_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"related_category_slugs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"related_listing_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"featured_image" text NOT NULL,
	"featured_image_alt" text DEFAULT 'UrPlug guide illustration' NOT NULL,
	"seo_title" text DEFAULT '',
	"meta_description" text DEFAULT '',
	"canonical_url" text DEFAULT '',
	"reading_time_minutes" integer DEFAULT 5 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL,
	"show_on_homepage" boolean DEFAULT false NOT NULL,
	"homepage_order" integer DEFAULT 99 NOT NULL,
	"published_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_by_uid" text DEFAULT 'system',
	"updated_by_uid" text DEFAULT 'system'
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"token_hash" text NOT NULL,
	"role_snapshot" text NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"revoked_at" timestamp,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "auth_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "background_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"queue_name" text DEFAULT 'default' NOT NULL,
	"job_type" text NOT NULL,
	"idempotency_key" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"locked_at" timestamp,
	"locked_by" text,
	"lock_expires_at" timestamp,
	"run_at" timestamp DEFAULT now() NOT NULL,
	"last_error" text,
	"result" jsonb,
	"completed_at" timestamp,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "background_jobs_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "birthday_campaign_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"recipient_role" text DEFAULT 'customer' NOT NULL,
	"campaign_year" integer NOT NULL,
	"channel" text DEFAULT 'in_app' NOT NULL,
	"template_key" text DEFAULT 'default' NOT NULL,
	"notification_id" text,
	"reward_credit_id" text,
	"status" text DEFAULT 'delivered' NOT NULL,
	"delivery_stage" text DEFAULT 'delivered' NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "birthday_reward_campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"recipient_role" text DEFAULT 'customer' NOT NULL,
	"credit_amount_naira" integer DEFAULT 0 NOT NULL,
	"min_order_naira" integer DEFAULT 50000 NOT NULL,
	"expiry_days" integer DEFAULT 14 NOT NULL,
	"funding_source" text DEFAULT 'usedright_funded' NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"updated_by_uid" text DEFAULT 'system' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "birthday_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"template_key" text NOT NULL,
	"recipient_role" text DEFAULT 'customer' NOT NULL,
	"channel" text DEFAULT 'in_app' NOT NULL,
	"subject" text NOT NULL,
	"body_template" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_by_uid" text DEFAULT 'system' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "birthday_templates_template_key_unique" UNIQUE("template_key")
);
--> statement-breakpoint
CREATE TABLE "campaign_redemptions" (
	"id" text PRIMARY KEY NOT NULL,
	"campaign_id" text NOT NULL,
	"order_id" text,
	"parent_order_id" text,
	"buyer_uid" text NOT NULL,
	"discount_amount" integer DEFAULT 0 NOT NULL,
	"funding_source" text DEFAULT 'vendor_funded' NOT NULL,
	"promo_credit_id" text,
	"status" text DEFAULT 'applied' NOT NULL,
	"reversed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cart_items" (
	"id" text PRIMARY KEY NOT NULL,
	"cart_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"variation_id" text,
	"quantity" integer DEFAULT 1 NOT NULL,
	"selected_accessories" jsonb DEFAULT '[]'::jsonb,
	"unit_price_snapshot" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "carts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text,
	"session_id" text,
	"delivery_method" text DEFAULT 'usedright_delivery' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalogue_model_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"requested_by_uid" text NOT NULL,
	"category" text NOT NULL,
	"subcategory" text,
	"brand" text NOT NULL,
	"model" text NOT NULL,
	"model_year" integer,
	"notes" text DEFAULT '',
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by_uid" text,
	"review_notes" text,
	"approved_catalogue_model_id" text,
	"provisional_model_id" text,
	"merged_into_model_id" text,
	"review_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalogue_models" (
	"id" text PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"subcategory" text,
	"brand" text NOT NULL,
	"model" text NOT NULL,
	"model_number" text,
	"model_year" integer,
	"default_specs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"specifications" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"identifiers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"storage_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"color_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ram_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"connectivity_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"case_size_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"edition_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'approved' NOT NULL,
	"submitted_by_vendor_id" text,
	"submitted_by_uid" text,
	"source_request_id" text,
	"merged_into_model_id" text,
	"rejection_reason" text,
	"reviewed_by_uid" text,
	"reviewed_at" timestamp,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_uid" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"label" text NOT NULL,
	"description" text DEFAULT '',
	"brand_new_enabled" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "category_attributes" (
	"id" text PRIMARY KEY NOT NULL,
	"category_id" text NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"field_type" text DEFAULT 'text' NOT NULL,
	"options_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_required" boolean DEFAULT false NOT NULL,
	"is_filterable" boolean DEFAULT false NOT NULL,
	"help_text" text DEFAULT '',
	"group_name" text DEFAULT 'Specifications',
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"order_id" text,
	"order_number" text,
	"stage" text DEFAULT 'pre_purchase' NOT NULL,
	"payload" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_addresses" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"label" text NOT NULL,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"street" text NOT NULL,
	"city" text NOT NULL,
	"state" text NOT NULL,
	"landmark" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customise_handover_records" (
	"id" text PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"direction" text NOT NULL,
	"device_identity" text NOT NULL,
	"encrypted_imei_or_serial" text,
	"imei_last4" text,
	"existing_condition" text NOT NULL,
	"accessories_received" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"photo_file_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"receiving_party_uid" text NOT NULL,
	"receiving_party_name" text NOT NULL,
	"notes" text DEFAULT '',
	"recorded_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customise_progress_events" (
	"id" text PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"actor_uid" text NOT NULL,
	"actor_role" text NOT NULL,
	"stage" text NOT NULL,
	"note" text NOT NULL,
	"photo_file_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customise_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"request_number" text NOT NULL,
	"customer_uid" text NOT NULL,
	"vendor_id" text NOT NULL,
	"service_id" text,
	"mode" text DEFAULT 'customer_owned' NOT NULL,
	"original_manufacturer" text NOT NULL,
	"original_model" text NOT NULL,
	"requested_finish" text NOT NULL,
	"work_scope" text NOT NULL,
	"reference_image_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"quote_amount_naira" integer,
	"quote_notes" text,
	"quote_accepted_at" timestamp,
	"payment_status" text DEFAULT 'unpaid' NOT NULL,
	"payment_reference" text,
	"delivery_method" text DEFAULT 'usedright_delivery',
	"completion_image_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"flagged_by_admin" boolean DEFAULT false NOT NULL,
	"flag_reason" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "customise_requests_request_number_unique" UNIQUE("request_number")
);
--> statement-breakpoint
CREATE TABLE "customise_scope_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"proposed_by_uid" text NOT NULL,
	"description" text NOT NULL,
	"additional_cost_naira" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending_customer' NOT NULL,
	"customer_decision_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customise_services" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '',
	"compatible_models" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pricing_type" text DEFAULT 'fixed' NOT NULL,
	"base_price_naira" integer DEFAULT 0 NOT NULL,
	"turnaround_days" integer DEFAULT 5 NOT NULL,
	"workmanship_warranty_months" integer DEFAULT 3 NOT NULL,
	"parts_warranty_months" integer DEFAULT 3 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delivery_subsidies" (
	"id" text PRIMARY KEY NOT NULL,
	"parent_order_id" text NOT NULL,
	"order_id" text,
	"vendor_count" integer DEFAULT 1 NOT NULL,
	"actual_delivery_cost" integer NOT NULL,
	"customer_delivery_charge" integer NOT NULL,
	"delivery_subsidy" integer NOT NULL,
	"subsidy_payer" text DEFAULT 'platform' NOT NULL,
	"delivery_provider" text DEFAULT 'vendor_managed' NOT NULL,
	"delivery_quote" integer NOT NULL,
	"delivery_payment_status" text DEFAULT 'subsidy_recorded' NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_unit_photos" (
	"id" text PRIMARY KEY NOT NULL,
	"unit_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"photo_type" text DEFAULT 'other' NOT NULL,
	"file_attachment_id" text,
	"url" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_units" (
	"id" text PRIMARY KEY NOT NULL,
	"listing_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"configuration_key" text,
	"unit_code" text,
	"imei_or_serial_hash" text NOT NULL,
	"encrypted_imei" text,
	"imei_last4" text DEFAULT '0000' NOT NULL,
	"storage" text,
	"ram" text,
	"color" text,
	"cosmetic_grade" text NOT NULL,
	"unit_price_naira" integer,
	"battery_health" integer,
	"battery_cycles" integer,
	"functional_status" text DEFAULT 'Fully Functional' NOT NULL,
	"sim_lock_status" text DEFAULT 'Unlocked',
	"biometric_status" text DEFAULT 'Working',
	"screen_originality" text DEFAULT 'Original',
	"repair_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"replaced_components" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"disclosed_faults" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unit_photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"has_actual_photos" boolean DEFAULT false NOT NULL,
	"condition_report" jsonb DEFAULT '{}'::jsonb,
	"catalogue_model_id" text,
	"hardware_model_number" text,
	"apple_part_number" text,
	"regional_version_label" text,
	"regional_id_source" text,
	"battery_cycle_count_status" text DEFAULT 'not_disclosed' NOT NULL,
	"battery_cycle_count_source" text,
	"camera_shutter_count" integer,
	"warranty_months" integer,
	"unit_checklist_json" jsonb DEFAULT '{}'::jsonb,
	"subcategory_specs_json" jsonb DEFAULT '{}'::jsonb,
	"vendor_photo_authenticity_confirmed" boolean DEFAULT false NOT NULL,
	"device_classification" text DEFAULT 'standard_preowned' NOT NULL,
	"repaired_motherboard" boolean DEFAULT false NOT NULL,
	"replaced_parts_list" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"has_defects" boolean DEFAULT false NOT NULL,
	"defect_notes" text DEFAULT '',
	"unit_notes" text DEFAULT '',
	"quantity_available" integer DEFAULT 1 NOT NULL,
	"unit_status" text DEFAULT 'available' NOT NULL,
	"reserved_by_session_ref" text,
	"reserved_until" timestamp,
	"allocated_order_id" text,
	"condition_summary" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dispute_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"label" text NOT NULL,
	"description" text NOT NULL,
	"sla_hours" integer DEFAULT 48 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "dispute_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "dispute_evidence_items" (
	"id" text PRIMARY KEY NOT NULL,
	"dispute_id" text NOT NULL,
	"uploaded_by_uid" text NOT NULL,
	"file_attachment_id" text,
	"evidence_type" text NOT NULL,
	"description" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "disputes" (
	"id" text PRIMARY KEY NOT NULL,
	"dispute_number" text NOT NULL,
	"order_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"vendor_id" text NOT NULL,
	"reason" text NOT NULL,
	"status" text NOT NULL,
	"recommended_resolution" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "disputes_dispute_number_unique" UNIQUE("dispute_number")
);
--> statement-breakpoint
CREATE TABLE "evidence_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"dispute_category_id" text NOT NULL,
	"label" text NOT NULL,
	"required_for_resolution" boolean DEFAULT true NOT NULL,
	"accepted_mime_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"max_size_mb" integer DEFAULT 15 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file_access_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"file_id" text NOT NULL,
	"actor_uid" text NOT NULL,
	"actor_role" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file_attachments" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_uid" text NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256_checksum" text NOT NULL,
	"scan_status" text DEFAULT 'clean' NOT NULL,
	"visibility" text DEFAULT 'private_case' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "file_attachments_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "fulfilment_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"parent_order_id" text,
	"vendor_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"shipment_number" integer DEFAULT 1 NOT NULL,
	"fulfillment_type" text DEFAULT 'ready_stock' NOT NULL,
	"sourcing_mode" text,
	"status" text DEFAULT 'active' NOT NULL,
	"estimated_delivery_start" timestamp,
	"estimated_delivery_end" timestamp,
	"original_estimated_delivery_start" timestamp,
	"original_estimated_delivery_end" timestamp,
	"delivery_window_label" text,
	"subtotal_naira" integer DEFAULT 0 NOT NULL,
	"delivery_fee_share_naira" integer DEFAULT 0 NOT NULL,
	"customer_fee_share_naira" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity_consent_records" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"subject_role" text DEFAULT 'customer' NOT NULL,
	"consent_scope" text NOT NULL,
	"consent_version" text DEFAULT '2026.1' NOT NULL,
	"disclosure_text" text NOT NULL,
	"accepted" boolean DEFAULT true NOT NULL,
	"ip_hash" text,
	"recorded_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity_verification_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"vendor_id" text,
	"subject_role" text DEFAULT 'customer' NOT NULL,
	"verification_type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_reference" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"masked_identifier" text,
	"failure_reason" text,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity_verification_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"vendor_id" text,
	"subject_role" text DEFAULT 'customer' NOT NULL,
	"verification_type" text DEFAULT 'liveness' NOT NULL,
	"purpose" text DEFAULT 'account_security' NOT NULL,
	"provider" text NOT NULL,
	"provider_session_id" text,
	"nonce_token" text NOT NULL,
	"challenge_actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'awaiting_user' NOT NULL,
	"result_code" text,
	"provider_status" text,
	"webhook_event_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"cancelled_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "identity_verification_sessions_nonce_token_unique" UNIQUE("nonce_token")
);
--> statement-breakpoint
CREATE TABLE "immutable_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"actor_role" text NOT NULL,
	"department" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"before_state" jsonb,
	"after_state" jsonb,
	"reason" text NOT NULL,
	"approval_id" text,
	"approver_id" text,
	"execution_status" text DEFAULT 'executed' NOT NULL,
	"actor_type" text DEFAULT 'staff' NOT NULL,
	"correlation_id" text,
	"ip_hash" text,
	"outcome" text DEFAULT 'success' NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_reservations" (
	"id" text PRIMARY KEY NOT NULL,
	"listing_id" text NOT NULL,
	"variation_id" text,
	"session_reference" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investigation_case_notes" (
	"id" text PRIMARY KEY NOT NULL,
	"case_id" text NOT NULL,
	"author_uid" text NOT NULL,
	"author_name" text NOT NULL,
	"note" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investigation_cases" (
	"id" text PRIMARY KEY NOT NULL,
	"case_number" text NOT NULL,
	"title" text NOT NULL,
	"case_type" text DEFAULT 'fraud_review' NOT NULL,
	"severity" text DEFAULT 'medium' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"conversation_id" text,
	"assigned_to_uid" text,
	"opened_by_uid" text NOT NULL,
	"summary" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"closed_at" timestamp,
	CONSTRAINT "investigation_cases_case_number_unique" UNIQUE("case_number")
);
--> statement-breakpoint
CREATE TABLE "ledger_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"account_code" text NOT NULL,
	"account_type" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"available_balance_naira" integer DEFAULT 0 NOT NULL,
	"held_balance_naira" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_accounts_account_code_unique" UNIQUE("account_code")
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"journal_id" text,
	"transaction_ref" text NOT NULL,
	"account_id" text NOT NULL,
	"order_id" text,
	"parent_order_id" text,
	"entry_type" text NOT NULL,
	"category" text NOT NULL,
	"amount_naira" integer NOT NULL,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"description" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"environment" text DEFAULT 'development' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ledger_journals" (
	"id" text PRIMARY KEY NOT NULL,
	"transaction_ref" text NOT NULL,
	"journal_type" text NOT NULL,
	"order_id" text,
	"parent_order_id" text,
	"total_debit_naira" integer NOT NULL,
	"total_credit_naira" integer NOT NULL,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"description" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"environment" text DEFAULT 'development' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legal_acceptances" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"user_type" text DEFAULT 'customer' NOT NULL,
	"document_id" text NOT NULL,
	"version_id" text NOT NULL,
	"accepted_version" text NOT NULL,
	"accepted_content_hash" text NOT NULL,
	"consent_type" text DEFAULT 'terms_acceptance' NOT NULL,
	"session_meta" jsonb DEFAULT '{}'::jsonb,
	"accepted_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legal_document_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL,
	"version_number" text NOT NULL,
	"content_markdown" text NOT NULL,
	"content_hash" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"change_summary" text DEFAULT '',
	"requires_reacceptance" boolean DEFAULT false NOT NULL,
	"published_by_uid" text,
	"published_at" timestamp,
	"effective_date" text,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legal_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"doc_type" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '',
	"requires_counsel_review" boolean DEFAULT true NOT NULL,
	"current_published_version_id" text,
	"is_editable" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "legal_documents_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "listing_accessory_links" (
	"id" text PRIMARY KEY NOT NULL,
	"device_listing_id" text NOT NULL,
	"accessory_listing_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"accessory_type" text DEFAULT 'accessory' NOT NULL,
	"compatibility_notes" text DEFAULT '',
	"verified_compatibility" boolean DEFAULT true NOT NULL,
	"disabled_by_admin" boolean DEFAULT false NOT NULL,
	"admin_note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listing_change_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"listing_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"changed_by_uid" text NOT NULL,
	"changed_by_role" text DEFAULT 'vendor' NOT NULL,
	"change_type" text NOT NULL,
	"changed_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"before_summary" jsonb DEFAULT '{}'::jsonb,
	"after_summary" jsonb DEFAULT '{}'::jsonb,
	"reason" text DEFAULT 'Vendor listing update',
	"applies_to_future_orders_only" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listing_price_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"listing_id" text NOT NULL,
	"previous_price_naira" integer NOT NULL,
	"new_price_naira" integer NOT NULL,
	"changed_by_uid" text NOT NULL,
	"reason" text DEFAULT 'Vendor price update',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"subcategory" text,
	"brand" text NOT NULL,
	"price_naira" integer NOT NULL,
	"stock_quantity" integer DEFAULT 1 NOT NULL,
	"is_single_unit" boolean DEFAULT true NOT NULL,
	"cosmetic_grade" text NOT NULL,
	"verified_vendor" boolean DEFAULT false NOT NULL,
	"origin_verified" boolean DEFAULT false NOT NULL,
	"is_customised" boolean DEFAULT false NOT NULL,
	"compatibility_profile" jsonb DEFAULT '{}'::jsonb,
	"customisation_spec" jsonb DEFAULT '{}'::jsonb,
	"disclosed_faults" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"condition_report" jsonb NOT NULL,
	"availability_type" text DEFAULT 'ready_stock' NOT NULL,
	"condition_type" text DEFAULT 'pre_owned' NOT NULL,
	"listing_status" text DEFAULT 'active' NOT NULL,
	"archived_at" timestamp,
	"preorder_meta_json" jsonb,
	"category_attributes_json" jsonb,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"payload" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maker_checker_approvals" (
	"id" text PRIMARY KEY NOT NULL,
	"action_type" text NOT NULL,
	"department" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"maker_uid" text NOT NULL,
	"maker_name" text NOT NULL,
	"maker_role" text NOT NULL,
	"checker_uid" text,
	"checker_name" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"amount_naira" integer DEFAULT 0,
	"before_state" jsonb,
	"after_state" jsonb,
	"reason" text NOT NULL,
	"supporting_data" jsonb DEFAULT '{}'::jsonb,
	"decision_note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"decided_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "manual_verification_records" (
	"id" text PRIMARY KEY NOT NULL,
	"application_id" text,
	"vendor_id" text,
	"user_uid" text,
	"verification_type" text NOT NULL,
	"reviewer_uid" text NOT NULL,
	"verification_source" text NOT NULL,
	"evidence_reference" text,
	"checklist" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"result" text DEFAULT 'pending' NOT NULL,
	"notes" text DEFAULT '',
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" text PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"sender_role" text NOT NULL,
	"sender_uid" text DEFAULT 'system' NOT NULL,
	"text" text NOT NULL,
	"is_system_milestone" boolean DEFAULT false NOT NULL,
	"risk_level" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moderation_flags" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"user_role" text NOT NULL,
	"risk_level" text NOT NULL,
	"status" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"recipient_uid" text NOT NULL,
	"recipient_role" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"type" text DEFAULT 'system' NOT NULL,
	"category" text DEFAULT 'system' NOT NULL,
	"order_id" text,
	"conversation_id" text,
	"listing_id" text,
	"vendor_id" text,
	"action_label" text,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"dedup_key" text,
	"channel" text DEFAULT 'in_app' NOT NULL,
	"delivery_status" text DEFAULT 'delivered' NOT NULL,
	"campaign_key" text,
	"is_read" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_dedup_key_unique" UNIQUE("dedup_key")
);
--> statement-breakpoint
CREATE TABLE "order_campaign_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"parent_order_id" text NOT NULL,
	"order_id" text,
	"campaign_id" text,
	"campaign_title" text NOT NULL,
	"campaign_type" text NOT NULL,
	"funding_source" text NOT NULL,
	"funding_shares" jsonb DEFAULT '{"vendorPct":100,"platformPct":0}'::jsonb NOT NULL,
	"discount_applied_naira" integer DEFAULT 0 NOT NULL,
	"cashback_awarded_naira" integer DEFAULT 0 NOT NULL,
	"free_delivery_covered_naira" integer DEFAULT 0 NOT NULL,
	"free_gift_listing_id" text,
	"promo_code" text,
	"status" text DEFAULT 'applied' NOT NULL,
	"snapshot_payload" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_evidence_records" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"milestone_id" text,
	"proposal_id" text,
	"file_attachment_id" text NOT NULL,
	"evidence_kind" text NOT NULL,
	"caption" text DEFAULT '',
	"verification_status" text DEFAULT 'vendor_submitted' NOT NULL,
	"uploaded_by_uid" text NOT NULL,
	"uploaded_by_role" text NOT NULL,
	"reviewed_by_uid" text,
	"review_notes" text,
	"reviewed_at" timestamp,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_shipment_events" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"fulfillment_group_id" text,
	"event_source" text DEFAULT 'vendor' NOT NULL,
	"event_type" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '',
	"location_label" text,
	"carrier_name" text,
	"tracking_reference" text,
	"actor_uid" text NOT NULL,
	"actor_role" text NOT NULL,
	"idempotency_key" text,
	"is_exception" boolean DEFAULT false NOT NULL,
	"is_platform_verified" boolean DEFAULT false NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" text PRIMARY KEY NOT NULL,
	"order_number" text NOT NULL,
	"parent_order_id" text,
	"vendor_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"listing_id" text NOT NULL,
	"fulfillment_status" text NOT NULL,
	"payment_status" text NOT NULL,
	"total_amount" integer NOT NULL,
	"item_price" integer NOT NULL,
	"customer_fee" integer DEFAULT 0 NOT NULL,
	"vendor_fee" integer DEFAULT 0 NOT NULL,
	"delivery_fee" integer DEFAULT 0 NOT NULL,
	"actual_delivery_cost" integer DEFAULT 0 NOT NULL,
	"customer_delivery_charge" integer DEFAULT 0 NOT NULL,
	"delivery_subsidy" integer DEFAULT 0 NOT NULL,
	"subsidy_payer" text DEFAULT 'none' NOT NULL,
	"delivery_provider" text DEFAULT 'vendor_managed' NOT NULL,
	"delivery_quote" integer DEFAULT 0 NOT NULL,
	"delivery_payment_status" text DEFAULT 'paid' NOT NULL,
	"delivery_pin_hash" text,
	"delivery_pin_encrypted" text,
	"delivery_code_used_at" timestamp,
	"inspection_window_hours" integer DEFAULT 24 NOT NULL,
	"inspection_started_at" timestamp,
	"inspection_expires_at" timestamp,
	"dispute_paused" boolean DEFAULT false NOT NULL,
	"allocated_unit_id" text,
	"order_snapshot_json" jsonb,
	"eligible_subtotal_naira" integer DEFAULT 0 NOT NULL,
	"vendor_discount_naira" integer DEFAULT 0 NOT NULL,
	"platform_discount_naira" integer DEFAULT 0 NOT NULL,
	"customer_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"vendor_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"urplug_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"fee_config_version" text DEFAULT '2026.3',
	"fee_config_snapshot_json" jsonb,
	"nin_threshold_naira_snapshot" integer DEFAULT 1000000 NOT NULL,
	"expected_payer_type" text DEFAULT 'self' NOT NULL,
	"declared_payer_name" text,
	"bachs_customer_name" text,
	"bachs_sender_name" text,
	"payment_provider" text DEFAULT 'bachs' NOT NULL,
	"payment_state" text DEFAULT 'pending' NOT NULL,
	"refund_status" text DEFAULT 'none' NOT NULL,
	"dispute_status" text DEFAULT 'none' NOT NULL,
	"delivery_confirmed_by_uid" text,
	"fulfillment_type" text DEFAULT 'ready_stock' NOT NULL,
	"preorder_stage" text,
	"preorder_sourcing_status" text,
	"estimated_delivery_start" timestamp,
	"estimated_delivery_end" timestamp,
	"delay_count" integer DEFAULT 0 NOT NULL,
	"preorder_policy_version_accepted" text,
	"fulfillment_group_id" text,
	"original_estimated_delivery_start" timestamp,
	"original_estimated_delivery_end" timestamp,
	"sourcing_mode" text,
	"is_action_required" boolean DEFAULT false NOT NULL,
	"receipt_confirmed_at" timestamp,
	"receipt_confirmation_method" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "orders_order_number_unique" UNIQUE("order_number")
);
--> statement-breakpoint
CREATE TABLE "parent_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"parent_order_number" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"subtotal_amount" integer DEFAULT 0 NOT NULL,
	"eligible_subtotal_naira" integer DEFAULT 0 NOT NULL,
	"vendor_discount_naira" integer DEFAULT 0 NOT NULL,
	"platform_discount_naira" integer DEFAULT 0 NOT NULL,
	"customer_fee_rate" text DEFAULT '0.003' NOT NULL,
	"customer_service_fee" integer DEFAULT 0 NOT NULL,
	"customer_processing_share_pct" integer DEFAULT 0 NOT NULL,
	"customer_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"vendor_processing_share_pct" integer DEFAULT 0 NOT NULL,
	"vendor_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"urplug_processing_share_pct" integer DEFAULT 0 NOT NULL,
	"urplug_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"fee_config_version" text DEFAULT '2026.3',
	"fee_config_snapshot_json" jsonb,
	"nin_threshold_naira_snapshot" integer DEFAULT 1000000 NOT NULL,
	"expected_payer_type" text DEFAULT 'self' NOT NULL,
	"declared_payer_name" text,
	"bachs_customer_name" text,
	"bachs_sender_name" text,
	"customer_display_name_snapshot" text,
	"customer_verified_legal_name_snapshot" text,
	"actual_delivery_cost" integer DEFAULT 0 NOT NULL,
	"customer_delivery_charge" integer DEFAULT 0 NOT NULL,
	"delivery_subsidy" integer DEFAULT 0 NOT NULL,
	"subsidy_payer" text DEFAULT 'none' NOT NULL,
	"delivery_provider" text DEFAULT 'vendor_managed' NOT NULL,
	"delivery_quote" integer DEFAULT 0 NOT NULL,
	"delivery_payment_status" text DEFAULT 'paid' NOT NULL,
	"total_amount" integer NOT NULL,
	"delivery_method" text NOT NULL,
	"is_gift" boolean DEFAULT false NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "parent_orders_parent_order_number_unique" UNIQUE("parent_order_number"),
	CONSTRAINT "parent_orders_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "password_reset_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"requested_ip_hash" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "password_reset_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "payment_holds" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"order_number" text NOT NULL,
	"vendor_id" text NOT NULL,
	"gross_amount" integer NOT NULL,
	"net_vendor_payout" integer NOT NULL,
	"vendor_fee" integer DEFAULT 0 NOT NULL,
	"payment_provider" text DEFAULT 'bachs' NOT NULL,
	"bachs_transfer_id" text,
	"bachs_payout_id" text,
	"payout_batch_id" text,
	"bachs_processing_fee_naira" integer DEFAULT 0 NOT NULL,
	"customer_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"urplug_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"vendor_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"fee_config_version" text DEFAULT '2026.3',
	"payout_fee_naira" integer DEFAULT 0 NOT NULL,
	"payout_fee_bearer" text DEFAULT 'vendor' NOT NULL,
	"reserve_held_naira" integer DEFAULT 0 NOT NULL,
	"negative_liability_naira" integer DEFAULT 0 NOT NULL,
	"release_eligible_at" timestamp,
	"status" text NOT NULL,
	"dispute_paused" boolean DEFAULT false NOT NULL,
	"inspection_expires_at" timestamp,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"payload" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "payment_holds_order_id_unique" UNIQUE("order_id")
);
--> statement-breakpoint
CREATE TABLE "payment_sessions" (
	"reference" text PRIMARY KEY NOT NULL,
	"idempotency_key" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"status" text DEFAULT 'initialized' NOT NULL,
	"payment_provider" text DEFAULT 'bachs' NOT NULL,
	"payment_state" text DEFAULT 'created' NOT NULL,
	"bachs_checkout_id" text,
	"bachs_payment_id" text,
	"bachs_processing_fee_naira" integer DEFAULT 0 NOT NULL,
	"customer_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"urplug_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"vendor_processing_share_naira" integer DEFAULT 0 NOT NULL,
	"estimated_bachs_fee_naira" integer DEFAULT 0 NOT NULL,
	"actual_bachs_fee_naira" integer,
	"fee_reconciliation_delta_naira" integer DEFAULT 0 NOT NULL,
	"is_fee_reconciled" boolean DEFAULT false NOT NULL,
	"expected_payer_type" text DEFAULT 'self' NOT NULL,
	"declared_payer_name" text,
	"bachs_customer_name" text,
	"bachs_sender_name" text,
	"fee_config_snapshot_json" jsonb,
	"reserved_unit_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_demo_transaction" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"verified_at" timestamp,
	CONSTRAINT "payment_sessions_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "payment_webhook_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'bachs' NOT NULL,
	"event_type" text NOT NULL,
	"provider_event_id" text NOT NULL,
	"reference" text,
	"signature_valid" boolean DEFAULT false NOT NULL,
	"processing_status" text DEFAULT 'received' NOT NULL,
	"payload" jsonb NOT NULL,
	"error_message" text,
	"received_at" timestamp DEFAULT now() NOT NULL,
	"processed_at" timestamp,
	CONSTRAINT "payment_webhook_events_provider_event_id_unique" UNIQUE("provider_event_id")
);
--> statement-breakpoint
CREATE TABLE "payout_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"batch_date" text NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"total_orders_count" integer DEFAULT 0 NOT NULL,
	"total_gross_naira" integer DEFAULT 0 NOT NULL,
	"total_payout_naira" integer DEFAULT 0 NOT NULL,
	"total_payout_fee_naira" integer DEFAULT 0 NOT NULL,
	"triggered_by_uid" text DEFAULT 'system' NOT NULL,
	"notes" text DEFAULT '',
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" text DEFAULT 'system' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "preorder_alternative_proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"status" text DEFAULT 'pending_customer' NOT NULL,
	"mismatch_reason" text NOT NULL,
	"original_spec_summary" text NOT NULL,
	"proposed_title" text NOT NULL,
	"proposed_spec_summary" text NOT NULL,
	"proposed_condition" text NOT NULL,
	"price_difference_naira" integer DEFAULT 0 NOT NULL,
	"evidence_file_id" text,
	"proposed_by_uid" text NOT NULL,
	"customer_decision_notes" text,
	"decided_by_uid" text,
	"decided_at" timestamp,
	"expires_at" timestamp NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "preorder_delay_records" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"extension_number" integer NOT NULL,
	"original_estimated_delivery_start" timestamp,
	"original_estimated_delivery_end" timestamp,
	"previous_estimated_delivery_start" timestamp,
	"previous_estimated_delivery_end" timestamp,
	"revised_estimated_delivery_start" timestamp,
	"revised_estimated_delivery_end" timestamp,
	"reason" text NOT NULL,
	"customer_message" text NOT NULL,
	"evidence_file_id" text,
	"escalated_to_admin" boolean DEFAULT false NOT NULL,
	"recorded_by_uid" text NOT NULL,
	"recorded_by_role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "preorder_milestones" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"stage" text NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"actor_uid" text NOT NULL,
	"actor_role" text NOT NULL,
	"evidence_file_id" text,
	"customer_message" text DEFAULT '',
	"internal_notes" text DEFAULT '',
	"revised_eta_start" timestamp,
	"revised_eta_end" timestamp,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "privacy_rights_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"request_type" text NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"details" text NOT NULL,
	"resolution_notes" text,
	"handled_by_uid" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"buyer_name" text NOT NULL,
	"rating" integer NOT NULL,
	"criteria_ratings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"comment" text NOT NULL,
	"verified_purchase" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "promotional_credits" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"source_type" text NOT NULL,
	"campaign_id" text,
	"source_order_id" text,
	"amount_naira" integer NOT NULL,
	"remaining_naira" integer NOT NULL,
	"is_withdrawable" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"reversed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "promotions_campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text,
	"title" text NOT NULL,
	"campaign_type" text NOT NULL,
	"discount_type" text DEFAULT 'fixed' NOT NULL,
	"discount_value" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"funding_source" text DEFAULT 'vendor_funded' NOT NULL,
	"funding_shares" jsonb DEFAULT '{"vendorPct":100,"platformPct":0}'::jsonb NOT NULL,
	"eligible_listing_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"eligible_categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"combo_items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"promo_code" text,
	"budget_naira" integer DEFAULT 0 NOT NULL,
	"spent_naira" integer DEFAULT 0 NOT NULL,
	"max_uses" integer DEFAULT 0 NOT NULL,
	"uses_count" integer DEFAULT 0 NOT NULL,
	"per_buyer_limit" integer DEFAULT 1 NOT NULL,
	"min_purchase_quantity" integer DEFAULT 1 NOT NULL,
	"cashback_percent" integer DEFAULT 0 NOT NULL,
	"cashback_max_naira" integer DEFAULT 0 NOT NULL,
	"free_delivery_threshold_naira" integer DEFAULT 0 NOT NULL,
	"free_gift_listing_id" text,
	"referral_reward_naira" integer DEFAULT 0 NOT NULL,
	"terms_summary" text DEFAULT '',
	"edit_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"complaint_count" integer DEFAULT 0 NOT NULL,
	"fulfilment_issue_count" integer DEFAULT 0 NOT NULL,
	"flag_reason" text,
	"starts_at" timestamp,
	"ends_at" timestamp,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit_buckets" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"reset_at" timestamp NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"campaign_id" text,
	"referrer_uid" text NOT NULL,
	"referee_uid" text NOT NULL,
	"referral_code" text NOT NULL,
	"qualifying_order_id" text,
	"reward_amount_naira" integer DEFAULT 0 NOT NULL,
	"reward_credit_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"qualified_at" timestamp,
	"clawed_back_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refund_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"return_case_id" text,
	"vendor_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"method" text DEFAULT 'manual_bank_transfer' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"amount_naira" integer NOT NULL,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"reason" text NOT NULL,
	"bachs_payment_id" text,
	"bachs_refund_id" text,
	"provider_reference" text,
	"evidence_file_id" text,
	"evidence_note" text,
	"approval_id" text,
	"failure_reason" text,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"requested_by_uid" text NOT NULL,
	"approved_by_uid" text,
	"submitted_by_uid" text,
	"completed_by_uid" text,
	"submitted_at" timestamp,
	"completed_at" timestamp,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "return_case_events" (
	"id" text PRIMARY KEY NOT NULL,
	"return_case_id" text NOT NULL,
	"actor_uid" text NOT NULL,
	"actor_role" text NOT NULL,
	"event_type" text NOT NULL,
	"message" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "return_cases" (
	"id" text PRIMARY KEY NOT NULL,
	"case_number" text NOT NULL,
	"order_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"vendor_id" text NOT NULL,
	"reason" text NOT NULL,
	"description" text NOT NULL,
	"is_voluntary_goodwill" boolean DEFAULT false NOT NULL,
	"evidence_file_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"vendor_response" text,
	"admin_decision" text,
	"return_delivery_cost_naira" integer DEFAULT 0 NOT NULL,
	"vendor_delivery_share_naira" integer DEFAULT 0 NOT NULL,
	"buyer_delivery_share_naira" integer DEFAULT 0 NOT NULL,
	"refund_amount_naira" integer DEFAULT 0 NOT NULL,
	"refund_reference" text,
	"delivered_at_snapshot" timestamp,
	"return_deadline_at" timestamp NOT NULL,
	"policy_version_snapshot" text DEFAULT '2026.1',
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "return_cases_case_number_unique" UNIQUE("case_number")
);
--> statement-breakpoint
CREATE TABLE "sensitive_data_access_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_uid" text NOT NULL,
	"actor_role" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"case_id" text,
	"reason" text NOT NULL,
	"outcome" text DEFAULT 'allowed' NOT NULL,
	"session_meta" jsonb DEFAULT '{}'::jsonb,
	"fields_accessed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"hierarchy_role" text DEFAULT 'department_staff' NOT NULL,
	"role_preset" text DEFAULT 'operations' NOT NULL,
	"departments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"permissions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"mfa_required" boolean DEFAULT true NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "staff_profiles_user_uid_unique" UNIQUE("user_uid"),
	CONSTRAINT "staff_profiles_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "starter_pack_items" (
	"id" text PRIMARY KEY NOT NULL,
	"starter_pack_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"component_role" text DEFAULT 'accessory' NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"unit_price_snapshot" integer DEFAULT 0 NOT NULL,
	"title_snapshot" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "starter_packs" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '',
	"main_listing_id" text NOT NULL,
	"package_price_naira" integer NOT NULL,
	"combined_individual_price_naira" integer NOT NULL,
	"stock_quantity" integer DEFAULT 1 NOT NULL,
	"promo_label" text DEFAULT 'STARTER PACK',
	"campaign_id" text,
	"status" text DEFAULT 'active' NOT NULL,
	"flag_reason" text,
	"starts_at" timestamp,
	"ends_at" timestamp,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "starter_packs_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text DEFAULT '',
	"state" text DEFAULT 'Lagos State',
	"preferred_delivery_state" text,
	"preferred_delivery_city" text,
	"location_suggestions_enabled" boolean DEFAULT true NOT NULL,
	"preferred_location_confirmed_at" timestamp,
	"role" text DEFAULT 'buyer' NOT NULL,
	"password_hash" text,
	"is_suspended" boolean DEFAULT false NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"mfa_enabled" boolean DEFAULT false NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"phone_verified" boolean DEFAULT false NOT NULL,
	"primary_contact_channel" text DEFAULT 'email' NOT NULL,
	"contact_otp_hash" text,
	"contact_otp_channel" text,
	"contact_otp_expires_at" timestamp,
	"contact_otp_attempts" integer DEFAULT 0 NOT NULL,
	"contact_otp_locked_until" timestamp,
	"birth_day" integer,
	"birth_month" integer,
	"birthday_opt_in" boolean DEFAULT false NOT NULL,
	"marketing_opt_in" boolean DEFAULT false NOT NULL,
	"last_birthday_notified_year" integer,
	"restriction_status" text DEFAULT 'active' NOT NULL,
	"restriction_reason" text,
	"restricted_by_uid" text,
	"restricted_at" timestamp,
	"nin_status" text DEFAULT 'not_started' NOT NULL,
	"nin_last4" text,
	"nin_hash" text,
	"nin_encrypted" text,
	"nin_retention_expires_at" timestamp,
	"nin_verified_name" text,
	"verified_legal_name" text,
	"nin_mismatch_reported" boolean DEFAULT false NOT NULL,
	"nin_mismatch_notes" text,
	"nin_consent_recorded_at" timestamp,
	"nin_verified_at" timestamp,
	"nin_provider_ref" text,
	"liveness_status" text DEFAULT 'not_started' NOT NULL,
	"liveness_verified_at" timestamp,
	"liveness_provider_ref" text,
	"liveness_avatar_consent" boolean DEFAULT false NOT NULL,
	"face_match_status" text DEFAULT 'not_performed' NOT NULL,
	"profile_avatar_file_id" text,
	"last_login_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "vendor_applications" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"vendor_id" text,
	"registered_business_name" text NOT NULL,
	"store_name" text NOT NULL,
	"cac_type" text DEFAULT 'BN' NOT NULL,
	"cac_number" text NOT NULL,
	"business_city" text NOT NULL,
	"business_state" text NOT NULL,
	"website_url" text,
	"applicant_legal_name" text NOT NULL,
	"applicant_position" text NOT NULL,
	"business_email" text NOT NULL,
	"business_phone" text NOT NULL,
	"authority_confirmed" boolean DEFAULT true NOT NULL,
	"operating_model" text DEFAULT 'available_for_delivery' NOT NULL,
	"country" text DEFAULT 'Nigeria' NOT NULL,
	"sourcing_regions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"nigerian_partner_name" text,
	"internal_instagram_primary" text DEFAULT '' NOT NULL,
	"internal_instagram_secondary" text DEFAULT '' NOT NULL,
	"social_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"supporting_doc_file_id" text,
	"status" text DEFAULT 'submitted' NOT NULL,
	"requested_info_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requested_info_message" text,
	"vendor_response_notes" text,
	"reviewer_uid" text,
	"review_outcome" text,
	"review_notes" text,
	"accepted_agreement_version" text,
	"accepted_agreement_hash" text,
	"return_policy_30_day_accepted" boolean DEFAULT false NOT NULL,
	"additional_warranty_months" integer DEFAULT 0 NOT NULL,
	"warranty_coverage" text DEFAULT '',
	"warranty_exclusions" text DEFAULT '',
	"warranty_commitment_confirmed" boolean DEFAULT false NOT NULL,
	"submitted_at" timestamp,
	"reviewed_at" timestamp,
	"approved_at" timestamp,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_availability_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"timezone" text DEFAULT 'Africa/Lagos' NOT NULL,
	"manual_override" text DEFAULT 'auto' NOT NULL,
	"pause_reason" text,
	"reopens_at" text,
	"operating_hours_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"holiday_closures_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"accept_ready_orders_when_closed" boolean DEFAULT true NOT NULL,
	"accept_preorders_when_closed" boolean DEFAULT true NOT NULL,
	"expected_response_label" text DEFAULT 'Usually responds within 2 hours',
	"acknowledgement_window_minutes" integer DEFAULT 120 NOT NULL,
	"admin_paused" boolean DEFAULT false NOT NULL,
	"admin_pause_reason" text,
	"admin_paused_by_uid" text,
	"admin_paused_at" timestamp,
	"updated_by_uid" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_availability_settings_vendor_id_unique" UNIQUE("vendor_id")
);
--> statement-breakpoint
CREATE TABLE "vendor_bank_change_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"requested_by_uid" text NOT NULL,
	"bank_name" text NOT NULL,
	"bank_code" text NOT NULL,
	"account_number_last4" text NOT NULL,
	"account_number_encrypted" text NOT NULL,
	"account_name" text NOT NULL,
	"previous_bank_last4" text,
	"status" text DEFAULT 'cooling_off' NOT NULL,
	"step_up_verified" boolean DEFAULT false NOT NULL,
	"step_up_method" text DEFAULT 'password' NOT NULL,
	"cooling_off_ends_at" timestamp NOT NULL,
	"approval_id" text,
	"reviewed_by_uid" text,
	"review_notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_delivery_audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"profile_id" text,
	"actor_uid" text NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"before_snapshot" jsonb DEFAULT '{}'::jsonb,
	"after_snapshot" jsonb DEFAULT '{}'::jsonb,
	"reason" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_delivery_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"dispatch_country" text DEFAULT 'Nigeria' NOT NULL,
	"dispatch_state" text DEFAULT 'Lagos State' NOT NULL,
	"dispatch_city_or_lga" text DEFAULT 'Ikeja' NOT NULL,
	"local_area_keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"local_delivery_fee_naira" integer DEFAULT 2500 NOT NULL,
	"same_state_delivery_fee_naira" integer DEFAULT 3500 NOT NULL,
	"default_interstate_fee_naira" integer DEFAULT 5000 NOT NULL,
	"local_eta_min_days" integer DEFAULT 1 NOT NULL,
	"local_eta_max_days" integer DEFAULT 2 NOT NULL,
	"same_state_eta_min_days" integer DEFAULT 1 NOT NULL,
	"same_state_eta_max_days" integer DEFAULT 3 NOT NULL,
	"interstate_eta_min_days" integer DEFAULT 3 NOT NULL,
	"interstate_eta_max_days" integer DEFAULT 6 NOT NULL,
	"shipping_class_surcharges_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"profile_version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"pickup_enabled" boolean DEFAULT true NOT NULL,
	"pickup_instructions" text,
	"suspicious_pricing_flag" boolean DEFAULT false NOT NULL,
	"suspicious_pricing_notes" text,
	"updated_by_uid" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_delivery_profiles_vendor_id_unique" UNIQUE("vendor_id")
);
--> statement-breakpoint
CREATE TABLE "vendor_delivery_state_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"profile_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"state_name" text NOT NULL,
	"rule_type" text DEFAULT 'default' NOT NULL,
	"fee_naira" integer,
	"eta_min_days" integer,
	"eta_max_days" integer,
	"notes" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_kyc_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"uploaded_by_uid" text NOT NULL,
	"doc_type" text NOT NULL,
	"file_attachment_id" text,
	"file_name" text NOT NULL,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by_uid" text,
	"review_notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_payout_items" (
	"id" text PRIMARY KEY NOT NULL,
	"batch_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"bachs_account_id" text,
	"bachs_transfer_id" text,
	"bachs_payout_id" text,
	"hold_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"gross_amount_naira" integer DEFAULT 0 NOT NULL,
	"commission_naira" integer DEFAULT 0 NOT NULL,
	"processing_share_naira" integer DEFAULT 0 NOT NULL,
	"payout_fee_naira" integer DEFAULT 0 NOT NULL,
	"reserve_deducted_naira" integer DEFAULT 0 NOT NULL,
	"negative_offset_naira" integer DEFAULT 0 NOT NULL,
	"reserve_snapshot_json" jsonb,
	"net_payout_naira" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"failure_reason" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_payout_items_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "vendor_presence" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"last_heartbeat_at" timestamp DEFAULT now() NOT NULL,
	"active_session_count" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_presence_vendor_id_unique" UNIQUE("vendor_id")
);
--> statement-breakpoint
CREATE TABLE "vendor_reserves" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"reserve_type" text DEFAULT 'rolling' NOT NULL,
	"amount_naira" integer DEFAULT 0 NOT NULL,
	"remaining_naira" integer DEFAULT 0 NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"release_at" timestamp,
	"created_by_uid" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"rating" integer NOT NULL,
	"comment" text DEFAULT '',
	"is_verified_purchase" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_same_day_capacity_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"rule_id" text NOT NULL,
	"service_date" text NOT NULL,
	"reserved_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_same_day_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"state_name" text NOT NULL,
	"city_or_lga_pattern" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"fee_naira" integer DEFAULT 4000 NOT NULL,
	"cutoff_hour" integer DEFAULT 11 NOT NULL,
	"cutoff_minute" integer DEFAULT 0 NOT NULL,
	"dispatch_start_hour" integer DEFAULT 9 NOT NULL,
	"arrival_window_label" text DEFAULT 'Same day between 2:00 PM – 7:00 PM' NOT NULL,
	"operating_days_json" jsonb DEFAULT '[1,2,3,4,5,6]'::jsonb NOT NULL,
	"daily_capacity" integer DEFAULT 10 NOT NULL,
	"restrictions" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_social_verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"platform" text NOT NULL,
	"handle_or_url" text NOT NULL,
	"normalized_url" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"verified_by_uid" text,
	"verified_at" timestamp,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_verification_access_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_uid" text NOT NULL,
	"actor_role" text NOT NULL,
	"vendor_id" text NOT NULL,
	"access_type" text NOT NULL,
	"reason" text NOT NULL,
	"accessed_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_verification_events" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_id" text NOT NULL,
	"event_type" text NOT NULL,
	"decision" text NOT NULL,
	"actor_uid" text NOT NULL,
	"notes" text DEFAULT '',
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_number" text NOT NULL,
	"owner_uid" text,
	"name" text NOT NULL,
	"city" text DEFAULT '',
	"state" text DEFAULT 'Lagos State' NOT NULL,
	"storefront_banner_file_id" text,
	"storefront_logo_file_id" text,
	"public_storefront_settings" jsonb DEFAULT '{}'::jsonb,
	"verification_status" text DEFAULT 'Under Review' NOT NULL,
	"identity_status" text DEFAULT 'Under Review' NOT NULL,
	"social_verification_status" text DEFAULT 'Under Review' NOT NULL,
	"kyc_documents" jsonb DEFAULT '{}'::jsonb,
	"payout_bank" jsonb DEFAULT '{}'::jsonb,
	"origin_verified" boolean DEFAULT false NOT NULL,
	"suspended" boolean DEFAULT false NOT NULL,
	"business_type" text DEFAULT 'registered_business' NOT NULL,
	"cac_number" text DEFAULT '',
	"cac_status" text DEFAULT 'not_submitted' NOT NULL,
	"cac_verified_at" timestamp,
	"cac_document_file_id" text,
	"rep_nin_status" text DEFAULT 'not_started' NOT NULL,
	"rep_liveness_status" text DEFAULT 'not_started' NOT NULL,
	"rep_face_match_status" text DEFAULT 'not_performed' NOT NULL,
	"bank_verification_status" text DEFAULT 'unverified' NOT NULL,
	"resubmission_count" integer DEFAULT 0 NOT NULL,
	"last_verification_notes" text,
	"return_policy_30_day_accepted" boolean DEFAULT true NOT NULL,
	"return_policy_confirmed_at" timestamp,
	"additional_warranty_months" integer DEFAULT 3 NOT NULL,
	"warranty_coverage" text DEFAULT 'Hardware defects not caused by accidental damage, liquid ingress, or buyer modification.',
	"warranty_exclusions" text DEFAULT 'Physical impact damage, water damage, unauthorised third-party repairs, and pre-disclosed listing limitations.',
	"warranty_claim_process" text DEFAULT 'Submit a warranty claim directly inside your UrPlug order within the active warranty period.',
	"warranty_confirmed_at" timestamp,
	"bachs_account_id" text,
	"bachs_onboarding_status" text DEFAULT 'not_started' NOT NULL,
	"bachs_transfers_enabled" boolean DEFAULT false NOT NULL,
	"bachs_payouts_enabled" boolean DEFAULT false NOT NULL,
	"bachs_payout_destination_id" text,
	"bachs_requirements_due" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"payout_schedule" text DEFAULT 'daily_batch' NOT NULL,
	"reserve_balance_naira" integer DEFAULT 0 NOT NULL,
	"operating_model" text DEFAULT 'available_for_delivery' NOT NULL,
	"country" text DEFAULT 'Nigeria' NOT NULL,
	"jurisdiction_type" text DEFAULT 'local_nigeria' NOT NULL,
	"preorder_enabled" boolean DEFAULT false NOT NULL,
	"preorder_approved_at" timestamp,
	"preorder_approved_by_uid" text,
	"preorder_max_exposure_naira" integer DEFAULT 0 NOT NULL,
	"sourcing_regions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"nigerian_partner_name" text,
	"requested_operating_model" text,
	"operating_model_request_status" text,
	"operating_model_request_notes" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"payload" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vendors_vendor_number_unique" UNIQUE("vendor_number")
);
--> statement-breakpoint
CREATE TABLE "warranty_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"claim_number" text NOT NULL,
	"order_id" text NOT NULL,
	"buyer_uid" text NOT NULL,
	"vendor_id" text NOT NULL,
	"status" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "warranty_claims_claim_number_unique" UNIQUE("claim_number")
);
--> statement-breakpoint
CREATE TABLE "wishlists" (
	"id" text PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"listing_id" text NOT NULL,
	"saved_price_naira" integer DEFAULT 0 NOT NULL,
	"saved_stock_quantity" integer DEFAULT 1 NOT NULL,
	"target_price_naira" integer,
	"price_drop_alert_enabled" boolean DEFAULT true NOT NULL,
	"restock_alert_enabled" boolean DEFAULT true NOT NULL,
	"last_notified_price_naira" integer,
	"last_notified_stock_state" text DEFAULT 'in_stock' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ws_auth_tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"ticket_hash" text NOT NULL,
	"user_uid" text NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"expires_at" timestamp NOT NULL,
	"consumed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ws_auth_tickets_ticket_hash_unique" UNIQUE("ticket_hash")
);
--> statement-breakpoint
ALTER TABLE "ai_description_logs" ADD CONSTRAINT "ai_description_logs_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_category_id_article_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."article_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_author_id_article_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."article_authors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "birthday_campaign_deliveries" ADD CONSTRAINT "birthday_campaign_deliveries_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_redemptions" ADD CONSTRAINT "campaign_redemptions_campaign_id_promotions_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."promotions_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_redemptions" ADD CONSTRAINT "campaign_redemptions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogue_model_requests" ADD CONSTRAINT "catalogue_model_requests_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_attributes" ADD CONSTRAINT "category_attributes_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customise_handover_records" ADD CONSTRAINT "customise_handover_records_request_id_customise_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."customise_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customise_progress_events" ADD CONSTRAINT "customise_progress_events_request_id_customise_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."customise_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customise_requests" ADD CONSTRAINT "customise_requests_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customise_requests" ADD CONSTRAINT "customise_requests_service_id_customise_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."customise_services"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customise_scope_changes" ADD CONSTRAINT "customise_scope_changes_request_id_customise_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."customise_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customise_services" ADD CONSTRAINT "customise_services_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_subsidies" ADD CONSTRAINT "delivery_subsidies_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_subsidies" ADD CONSTRAINT "delivery_subsidies_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_unit_photos" ADD CONSTRAINT "device_unit_photos_unit_id_device_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."device_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_unit_photos" ADD CONSTRAINT "device_unit_photos_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_unit_photos" ADD CONSTRAINT "device_unit_photos_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_unit_photos" ADD CONSTRAINT "device_unit_photos_file_attachment_id_file_attachments_id_fk" FOREIGN KEY ("file_attachment_id") REFERENCES "public"."file_attachments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_units" ADD CONSTRAINT "device_units_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_units" ADD CONSTRAINT "device_units_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute_evidence_items" ADD CONSTRAINT "dispute_evidence_items_dispute_id_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."disputes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute_evidence_items" ADD CONSTRAINT "dispute_evidence_items_file_attachment_id_file_attachments_id_fk" FOREIGN KEY ("file_attachment_id") REFERENCES "public"."file_attachments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_rules" ADD CONSTRAINT "evidence_rules_dispute_category_id_dispute_categories_id_fk" FOREIGN KEY ("dispute_category_id") REFERENCES "public"."dispute_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_access_logs" ADD CONSTRAINT "file_access_logs_file_id_file_attachments_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."file_attachments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfilment_groups" ADD CONSTRAINT "fulfilment_groups_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfilment_groups" ADD CONSTRAINT "fulfilment_groups_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_consent_records" ADD CONSTRAINT "identity_consent_records_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_verification_attempts" ADD CONSTRAINT "identity_verification_attempts_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD CONSTRAINT "identity_verification_sessions_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation_case_notes" ADD CONSTRAINT "investigation_case_notes_case_id_investigation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."investigation_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_journal_id_ledger_journals_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."ledger_journals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_journals" ADD CONSTRAINT "ledger_journals_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_journals" ADD CONSTRAINT "ledger_journals_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_document_id_legal_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."legal_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_version_id_legal_document_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."legal_document_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_document_versions" ADD CONSTRAINT "legal_document_versions_document_id_legal_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."legal_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_accessory_links" ADD CONSTRAINT "listing_accessory_links_device_listing_id_listings_id_fk" FOREIGN KEY ("device_listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_accessory_links" ADD CONSTRAINT "listing_accessory_links_accessory_listing_id_listings_id_fk" FOREIGN KEY ("accessory_listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_accessory_links" ADD CONSTRAINT "listing_accessory_links_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_change_history" ADD CONSTRAINT "listing_change_history_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_change_history" ADD CONSTRAINT "listing_change_history_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_price_history" ADD CONSTRAINT "listing_price_history_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_verification_records" ADD CONSTRAINT "manual_verification_records_application_id_vendor_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."vendor_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_campaign_snapshots" ADD CONSTRAINT "order_campaign_snapshots_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_campaign_snapshots" ADD CONSTRAINT "order_campaign_snapshots_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_campaign_snapshots" ADD CONSTRAINT "order_campaign_snapshots_campaign_id_promotions_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."promotions_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_evidence_records" ADD CONSTRAINT "order_evidence_records_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_evidence_records" ADD CONSTRAINT "order_evidence_records_file_attachment_id_file_attachments_id_fk" FOREIGN KEY ("file_attachment_id") REFERENCES "public"."file_attachments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_shipment_events" ADD CONSTRAINT "order_shipment_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_shipment_events" ADD CONSTRAINT "order_shipment_events_fulfillment_group_id_fulfilment_groups_id_fk" FOREIGN KEY ("fulfillment_group_id") REFERENCES "public"."fulfilment_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_holds" ADD CONSTRAINT "payment_holds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_holds" ADD CONSTRAINT "payment_holds_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_alternative_proposals" ADD CONSTRAINT "preorder_alternative_proposals_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_alternative_proposals" ADD CONSTRAINT "preorder_alternative_proposals_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_alternative_proposals" ADD CONSTRAINT "preorder_alternative_proposals_evidence_file_id_file_attachments_id_fk" FOREIGN KEY ("evidence_file_id") REFERENCES "public"."file_attachments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_delay_records" ADD CONSTRAINT "preorder_delay_records_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_delay_records" ADD CONSTRAINT "preorder_delay_records_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_delay_records" ADD CONSTRAINT "preorder_delay_records_evidence_file_id_file_attachments_id_fk" FOREIGN KEY ("evidence_file_id") REFERENCES "public"."file_attachments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_milestones" ADD CONSTRAINT "preorder_milestones_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_milestones" ADD CONSTRAINT "preorder_milestones_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preorder_milestones" ADD CONSTRAINT "preorder_milestones_evidence_file_id_file_attachments_id_fk" FOREIGN KEY ("evidence_file_id") REFERENCES "public"."file_attachments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_rights_requests" ADD CONSTRAINT "privacy_rights_requests_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotional_credits" ADD CONSTRAINT "promotional_credits_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions_campaigns" ADD CONSTRAINT "promotions_campaigns_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_claims" ADD CONSTRAINT "referral_claims_campaign_id_promotions_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."promotions_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_case_events" ADD CONSTRAINT "return_case_events_return_case_id_return_cases_id_fk" FOREIGN KEY ("return_case_id") REFERENCES "public"."return_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_cases" ADD CONSTRAINT "return_cases_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_cases" ADD CONSTRAINT "return_cases_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "starter_pack_items" ADD CONSTRAINT "starter_pack_items_starter_pack_id_starter_packs_id_fk" FOREIGN KEY ("starter_pack_id") REFERENCES "public"."starter_packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "starter_pack_items" ADD CONSTRAINT "starter_pack_items_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "starter_packs" ADD CONSTRAINT "starter_packs_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "starter_packs" ADD CONSTRAINT "starter_packs_main_listing_id_listings_id_fk" FOREIGN KEY ("main_listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "starter_packs" ADD CONSTRAINT "starter_packs_campaign_id_promotions_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."promotions_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_applications" ADD CONSTRAINT "vendor_applications_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_applications" ADD CONSTRAINT "vendor_applications_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_availability_settings" ADD CONSTRAINT "vendor_availability_settings_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_bank_change_requests" ADD CONSTRAINT "vendor_bank_change_requests_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_delivery_audit_logs" ADD CONSTRAINT "vendor_delivery_audit_logs_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_delivery_audit_logs" ADD CONSTRAINT "vendor_delivery_audit_logs_profile_id_vendor_delivery_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."vendor_delivery_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_delivery_profiles" ADD CONSTRAINT "vendor_delivery_profiles_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_delivery_state_rules" ADD CONSTRAINT "vendor_delivery_state_rules_profile_id_vendor_delivery_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."vendor_delivery_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_delivery_state_rules" ADD CONSTRAINT "vendor_delivery_state_rules_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_kyc_documents" ADD CONSTRAINT "vendor_kyc_documents_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_kyc_documents" ADD CONSTRAINT "vendor_kyc_documents_file_attachment_id_file_attachments_id_fk" FOREIGN KEY ("file_attachment_id") REFERENCES "public"."file_attachments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_payout_items" ADD CONSTRAINT "vendor_payout_items_batch_id_payout_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."payout_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_payout_items" ADD CONSTRAINT "vendor_payout_items_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_presence" ADD CONSTRAINT "vendor_presence_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_reserves" ADD CONSTRAINT "vendor_reserves_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_reviews" ADD CONSTRAINT "vendor_reviews_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_reviews" ADD CONSTRAINT "vendor_reviews_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_same_day_capacity_usage" ADD CONSTRAINT "vendor_same_day_capacity_usage_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_same_day_capacity_usage" ADD CONSTRAINT "vendor_same_day_capacity_usage_rule_id_vendor_same_day_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."vendor_same_day_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_same_day_rules" ADD CONSTRAINT "vendor_same_day_rules_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_social_verifications" ADD CONSTRAINT "vendor_social_verifications_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_verification_access_logs" ADD CONSTRAINT "vendor_verification_access_logs_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_verification_events" ADD CONSTRAINT "vendor_verification_events_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws_auth_tickets" ADD CONSTRAINT "ws_auth_tickets_user_uid_users_uid_fk" FOREIGN KEY ("user_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ai_desc_logs_vendor_created" ON "ai_description_logs" USING btree ("vendor_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_ai_desc_logs_prompt_hash" ON "ai_description_logs" USING btree ("prompt_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_article_authors_slug" ON "article_authors" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_article_categories_slug" ON "article_categories" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "idx_article_categories_sort" ON "article_categories" USING btree ("sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_articles_slug" ON "articles" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "idx_articles_status_published" ON "articles" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "idx_articles_category" ON "articles" USING btree ("category_id","status");--> statement-breakpoint
CREATE INDEX "idx_articles_homepage" ON "articles" USING btree ("status","show_on_homepage","homepage_order");--> statement-breakpoint
CREATE INDEX "idx_auth_sessions_user_uid" ON "auth_sessions" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_auth_sessions_expires_at" ON "auth_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_bg_jobs_status_run_at" ON "background_jobs" USING btree ("status","run_at");--> statement-breakpoint
CREATE INDEX "idx_bg_jobs_queue_status" ON "background_jobs" USING btree ("queue_name","status");--> statement-breakpoint
CREATE INDEX "idx_bg_jobs_lock_expires" ON "background_jobs" USING btree ("lock_expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_bday_user_year_channel" ON "birthday_campaign_deliveries" USING btree ("user_uid","campaign_year","channel");--> statement-breakpoint
CREATE INDEX "idx_bday_campaign_year" ON "birthday_campaign_deliveries" USING btree ("campaign_year");--> statement-breakpoint
CREATE INDEX "idx_campaign_redemptions_campaign" ON "campaign_redemptions" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "idx_campaign_redemptions_buyer" ON "campaign_redemptions" USING btree ("buyer_uid","campaign_id");--> statement-breakpoint
CREATE INDEX "idx_cart_items_cart_id" ON "cart_items" USING btree ("cart_id");--> statement-breakpoint
CREATE INDEX "idx_carts_user_uid" ON "carts" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_carts_session_id" ON "carts" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "idx_cat_model_req_vendor" ON "catalogue_model_requests" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_cat_model_req_status" ON "catalogue_model_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_catalogue_models_cat_brand" ON "catalogue_models" USING btree ("category","brand");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_catalogue_models_cat_brand_model" ON "catalogue_models" USING btree ("category","brand","model");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_category_attributes_cat_key" ON "category_attributes" USING btree ("category_id","key");--> statement-breakpoint
CREATE INDEX "idx_category_attributes_cat_order" ON "category_attributes" USING btree ("category_id","display_order");--> statement-breakpoint
CREATE INDEX "idx_conversations_vendor_buyer" ON "conversations" USING btree ("vendor_id","buyer_uid");--> statement-breakpoint
CREATE INDEX "idx_conversations_order_id" ON "conversations" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_customer_addresses_user_uid" ON "customer_addresses" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_customise_handover_req" ON "customise_handover_records" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "idx_customise_prog_req" ON "customise_progress_events" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "idx_customise_req_customer" ON "customise_requests" USING btree ("customer_uid");--> statement-breakpoint
CREATE INDEX "idx_customise_req_vendor" ON "customise_requests" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_customise_scope_req" ON "customise_scope_changes" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "idx_customise_services_vendor" ON "customise_services" USING btree ("vendor_id","is_active");--> statement-breakpoint
CREATE INDEX "idx_delivery_subsidies_parent" ON "delivery_subsidies" USING btree ("parent_order_id");--> statement-breakpoint
CREATE INDEX "idx_delivery_subsidies_order" ON "delivery_subsidies" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_device_unit_photos_unit" ON "device_unit_photos" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "idx_device_unit_photos_listing" ON "device_unit_photos" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "idx_device_units_listing_id" ON "device_units" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "idx_device_units_listing_status" ON "device_units" USING btree ("listing_id","unit_status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_device_units_vendor_imei_hash" ON "device_units" USING btree ("vendor_id","imei_or_serial_hash");--> statement-breakpoint
CREATE INDEX "idx_dispute_evidence_dispute_id" ON "dispute_evidence_items" USING btree ("dispute_id");--> statement-breakpoint
CREATE INDEX "idx_disputes_order_id" ON "disputes" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_disputes_vendor_status" ON "disputes" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_evidence_rules_cat_id" ON "evidence_rules" USING btree ("dispute_category_id");--> statement-breakpoint
CREATE INDEX "idx_file_access_logs_file_id" ON "file_access_logs" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "idx_file_attachments_owner" ON "file_attachments" USING btree ("owner_uid");--> statement-breakpoint
CREATE INDEX "idx_fulfilment_groups_parent" ON "fulfilment_groups" USING btree ("parent_order_id");--> statement-breakpoint
CREATE INDEX "idx_fulfilment_groups_vendor" ON "fulfilment_groups" USING btree ("vendor_id","fulfillment_type");--> statement-breakpoint
CREATE INDEX "idx_fulfilment_groups_buyer" ON "fulfilment_groups" USING btree ("buyer_uid");--> statement-breakpoint
CREATE INDEX "idx_id_consent_user_scope" ON "identity_consent_records" USING btree ("user_uid","consent_scope");--> statement-breakpoint
CREATE INDEX "idx_id_verif_user" ON "identity_verification_attempts" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_id_verif_vendor" ON "identity_verification_attempts" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "idx_id_verif_sess_user" ON "identity_verification_sessions" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_id_verif_sess_exp" ON "identity_verification_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_dept_created" ON "immutable_audit_logs" USING btree ("department","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_target" ON "immutable_audit_logs" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "idx_inv_res_listing_status" ON "inventory_reservations" USING btree ("listing_id","status");--> statement-breakpoint
CREATE INDEX "idx_inv_res_listing_var_status" ON "inventory_reservations" USING btree ("listing_id","variation_id","status");--> statement-breakpoint
CREATE INDEX "idx_inv_res_expires_at" ON "inventory_reservations" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_inv_case_notes_case" ON "investigation_case_notes" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "idx_inv_cases_status" ON "investigation_cases" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_inv_cases_subject" ON "investigation_cases" USING btree ("subject_type","subject_id");--> statement-breakpoint
CREATE INDEX "idx_ledger_entries_account_id" ON "ledger_entries" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "idx_ledger_entries_journal_id" ON "ledger_entries" USING btree ("journal_id");--> statement-breakpoint
CREATE INDEX "idx_ledger_entries_order_id" ON "ledger_entries" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_ledger_entries_tx_ref" ON "ledger_entries" USING btree ("transaction_ref");--> statement-breakpoint
CREATE INDEX "idx_ledger_journals_tx_ref" ON "ledger_journals" USING btree ("transaction_ref");--> statement-breakpoint
CREATE INDEX "idx_ledger_journals_order_id" ON "ledger_journals" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_ledger_journals_is_demo" ON "ledger_journals" USING btree ("is_demo");--> statement-breakpoint
CREATE INDEX "idx_legal_acc_user_doc" ON "legal_acceptances" USING btree ("user_uid","document_id");--> statement-breakpoint
CREATE INDEX "idx_legal_acc_ver" ON "legal_acceptances" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "idx_legal_doc_ver_doc" ON "legal_document_versions" USING btree ("document_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_legal_doc_ver_num" ON "legal_document_versions" USING btree ("document_id","version_number");--> statement-breakpoint
CREATE INDEX "idx_legal_docs_type" ON "legal_documents" USING btree ("doc_type");--> statement-breakpoint
CREATE INDEX "idx_listing_acc_links_device" ON "listing_accessory_links" USING btree ("device_listing_id");--> statement-breakpoint
CREATE INDEX "idx_listing_acc_links_vendor" ON "listing_accessory_links" USING btree ("vendor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_listing_acc_pair" ON "listing_accessory_links" USING btree ("device_listing_id","accessory_listing_id");--> statement-breakpoint
CREATE INDEX "idx_listing_change_hist_listing" ON "listing_change_history" USING btree ("listing_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_listing_change_hist_vendor" ON "listing_change_history" USING btree ("vendor_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_listing_price_history_listing_id" ON "listing_price_history" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "idx_listings_vendor_id" ON "listings" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "idx_listings_category_price" ON "listings" USING btree ("category","price_naira");--> statement-breakpoint
CREATE INDEX "idx_maker_checker_dept_status" ON "maker_checker_approvals" USING btree ("department","status");--> statement-breakpoint
CREATE INDEX "idx_manual_verif_app" ON "manual_verification_records" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "idx_manual_verif_vendor" ON "manual_verification_records" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "idx_manual_verif_type" ON "manual_verification_records" USING btree ("verification_type");--> statement-breakpoint
CREATE INDEX "idx_messages_conv_created" ON "messages" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_moderation_flags_status_risk" ON "moderation_flags" USING btree ("status","risk_level");--> statement-breakpoint
CREATE INDEX "idx_notifications_recipient_read" ON "notifications" USING btree ("recipient_uid","is_read");--> statement-breakpoint
CREATE INDEX "idx_notifications_created_at" ON "notifications" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_notifications_campaign_key" ON "notifications" USING btree ("campaign_key");--> statement-breakpoint
CREATE INDEX "idx_ord_camp_snap_parent" ON "order_campaign_snapshots" USING btree ("parent_order_id");--> statement-breakpoint
CREATE INDEX "idx_ord_camp_snap_camp" ON "order_campaign_snapshots" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "idx_order_evidence_order" ON "order_evidence_records" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_order_evidence_status" ON "order_evidence_records" USING btree ("verification_status");--> statement-breakpoint
CREATE INDEX "idx_order_shipment_events_order" ON "order_shipment_events" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_order_shipment_events_idem" ON "order_shipment_events" USING btree ("order_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_orders_parent_order_id" ON "orders" USING btree ("parent_order_id");--> statement-breakpoint
CREATE INDEX "idx_orders_vendor_status" ON "orders" USING btree ("vendor_id","fulfillment_status");--> statement-breakpoint
CREATE INDEX "idx_orders_buyer_uid" ON "orders" USING btree ("buyer_uid");--> statement-breakpoint
CREATE INDEX "idx_orders_inspection_exp" ON "orders" USING btree ("inspection_expires_at");--> statement-breakpoint
CREATE INDEX "idx_parent_orders_buyer_uid" ON "parent_orders" USING btree ("buyer_uid");--> statement-breakpoint
CREATE INDEX "idx_pw_reset_user" ON "password_reset_tokens" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_pw_reset_expires" ON "password_reset_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_payment_holds_vendor_status" ON "payment_holds" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_payment_sessions_buyer_status" ON "payment_sessions" USING btree ("buyer_uid","status");--> statement-breakpoint
CREATE INDEX "idx_webhook_events_reference" ON "payment_webhook_events" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "idx_webhook_events_status" ON "payment_webhook_events" USING btree ("processing_status");--> statement-breakpoint
CREATE INDEX "idx_payout_batches_date_status" ON "payout_batches" USING btree ("batch_date","status");--> statement-breakpoint
CREATE INDEX "idx_preorder_alt_order" ON "preorder_alternative_proposals" USING btree ("order_id","status");--> statement-breakpoint
CREATE INDEX "idx_preorder_alt_buyer" ON "preorder_alternative_proposals" USING btree ("buyer_uid","status");--> statement-breakpoint
CREATE INDEX "idx_preorder_delay_order" ON "preorder_delay_records" USING btree ("order_id","extension_number");--> statement-breakpoint
CREATE INDEX "idx_preorder_milestones_order" ON "preorder_milestones" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_preorder_milestones_vendor" ON "preorder_milestones" USING btree ("vendor_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_privacy_req_user" ON "privacy_rights_requests" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_privacy_req_status" ON "privacy_rights_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_product_reviews_listing" ON "product_reviews" USING btree ("listing_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_product_reviews_order_listing_buyer" ON "product_reviews" USING btree ("order_id","listing_id","buyer_uid");--> statement-breakpoint
CREATE INDEX "idx_promo_credits_user_status" ON "promotional_credits" USING btree ("user_uid","status");--> statement-breakpoint
CREATE INDEX "idx_promo_credits_exp" ON "promotional_credits" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_promotions_vendor_status" ON "promotions_campaigns" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_promotions_promo_code" ON "promotions_campaigns" USING btree ("promo_code");--> statement-breakpoint
CREATE INDEX "idx_rate_limit_reset_at" ON "rate_limit_buckets" USING btree ("reset_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_referral_claims_referee" ON "referral_claims" USING btree ("referee_uid");--> statement-breakpoint
CREATE INDEX "idx_referral_claims_referrer" ON "referral_claims" USING btree ("referrer_uid");--> statement-breakpoint
CREATE INDEX "idx_refund_requests_order" ON "refund_requests" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_refund_requests_status" ON "refund_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_refund_requests_bachs_refund" ON "refund_requests" USING btree ("bachs_refund_id");--> statement-breakpoint
CREATE INDEX "idx_return_case_events_case" ON "return_case_events" USING btree ("return_case_id");--> statement-breakpoint
CREATE INDEX "idx_return_cases_order" ON "return_cases" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_return_cases_buyer" ON "return_cases" USING btree ("buyer_uid");--> statement-breakpoint
CREATE INDEX "idx_return_cases_vendor" ON "return_cases" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_sens_access_target" ON "sensitive_data_access_logs" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "idx_sens_access_actor" ON "sensitive_data_access_logs" USING btree ("actor_uid");--> statement-breakpoint
CREATE INDEX "idx_starter_pack_items_pack" ON "starter_pack_items" USING btree ("starter_pack_id");--> statement-breakpoint
CREATE INDEX "idx_starter_pack_items_listing" ON "starter_pack_items" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "idx_starter_packs_vendor" ON "starter_packs" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_starter_packs_main_listing" ON "starter_packs" USING btree ("main_listing_id");--> statement-breakpoint
CREATE INDEX "idx_users_role" ON "users" USING btree ("role");--> statement-breakpoint
CREATE INDEX "idx_users_state" ON "users" USING btree ("state");--> statement-breakpoint
CREATE INDEX "idx_users_nin_hash" ON "users" USING btree ("nin_hash");--> statement-breakpoint
CREATE INDEX "idx_users_birth_md" ON "users" USING btree ("birth_month","birth_day");--> statement-breakpoint
CREATE INDEX "idx_vendor_apps_user" ON "vendor_applications" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_vendor_apps_vendor" ON "vendor_applications" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "idx_vendor_apps_status" ON "vendor_applications" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_vendor_avail_override" ON "vendor_availability_settings" USING btree ("manual_override","admin_paused");--> statement-breakpoint
CREATE INDEX "idx_vendor_bank_chg_vendor" ON "vendor_bank_change_requests" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_vendor_bank_chg_cooling" ON "vendor_bank_change_requests" USING btree ("cooling_off_ends_at");--> statement-breakpoint
CREATE INDEX "idx_vendor_del_audit_vendor" ON "vendor_delivery_audit_logs" USING btree ("vendor_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_vendor_del_audit_action" ON "vendor_delivery_audit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX "idx_vendor_del_prof_state" ON "vendor_delivery_profiles" USING btree ("dispatch_state");--> statement-breakpoint
CREATE INDEX "idx_vendor_del_prof_flag" ON "vendor_delivery_profiles" USING btree ("suspicious_pricing_flag","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_vendor_del_state_rule" ON "vendor_delivery_state_rules" USING btree ("profile_id","state_name");--> statement-breakpoint
CREATE INDEX "idx_vendor_del_state_vendor" ON "vendor_delivery_state_rules" USING btree ("vendor_id","rule_type");--> statement-breakpoint
CREATE INDEX "idx_vendor_kyc_docs_vendor" ON "vendor_kyc_documents" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "idx_vendor_payout_items_batch" ON "vendor_payout_items" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "idx_vendor_payout_items_vendor" ON "vendor_payout_items" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "idx_vendor_presence_hb" ON "vendor_presence" USING btree ("last_heartbeat_at");--> statement-breakpoint
CREATE INDEX "idx_vendor_reserves_vendor_status" ON "vendor_reserves" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_vendor_reviews_order_buyer" ON "vendor_reviews" USING btree ("order_id","buyer_uid");--> statement-breakpoint
CREATE INDEX "idx_vendor_reviews_vendor_id" ON "vendor_reviews" USING btree ("vendor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sameday_cap_rule_date" ON "vendor_same_day_capacity_usage" USING btree ("rule_id","service_date");--> statement-breakpoint
CREATE INDEX "idx_sameday_cap_vendor_date" ON "vendor_same_day_capacity_usage" USING btree ("vendor_id","service_date");--> statement-breakpoint
CREATE INDEX "idx_vendor_sameday_vendor_state" ON "vendor_same_day_rules" USING btree ("vendor_id","state_name","enabled");--> statement-breakpoint
CREATE INDEX "idx_vendor_social_verif_vendor_id" ON "vendor_social_verifications" USING btree ("vendor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_vendor_social_platform_url" ON "vendor_social_verifications" USING btree ("vendor_id","platform","normalized_url");--> statement-breakpoint
CREATE INDEX "idx_vendor_access_logs_vendor_id" ON "vendor_verification_access_logs" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "idx_vendor_access_logs_actor_uid" ON "vendor_verification_access_logs" USING btree ("actor_uid");--> statement-breakpoint
CREATE INDEX "idx_vendor_verif_events_vendor_id" ON "vendor_verification_events" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "idx_vendors_status" ON "vendors" USING btree ("verification_status");--> statement-breakpoint
CREATE INDEX "idx_vendors_state" ON "vendors" USING btree ("state");--> statement-breakpoint
CREATE INDEX "idx_vendors_owner_uid" ON "vendors" USING btree ("owner_uid");--> statement-breakpoint
CREATE INDEX "idx_warranty_claims_order_id" ON "warranty_claims" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_wishlists_user_listing" ON "wishlists" USING btree ("user_uid","listing_id");--> statement-breakpoint
CREATE INDEX "idx_wishlists_user_uid" ON "wishlists" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_wishlists_listing_id" ON "wishlists" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "idx_ws_auth_tickets_user" ON "ws_auth_tickets" USING btree ("user_uid");--> statement-breakpoint
CREATE INDEX "idx_ws_auth_tickets_expires" ON "ws_auth_tickets" USING btree ("expires_at");