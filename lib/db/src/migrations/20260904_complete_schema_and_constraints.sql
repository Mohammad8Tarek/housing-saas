-- ============================================================
-- MASTER MIGRATION: 20260904_complete_schema_and_constraints.sql
-- Description: Complete schema definitions, column additions, indexes & constraints
-- Applicable to: Both public schema and all tenant schemas (taal_housing, el_waha_new, etc.)
-- Safe & Idempotent: Can be executed multiple times without errors or data loss
-- ============================================================

DO $$
DECLARE
  schema_names text[];
  target_schema text;
BEGIN
  -- 1. Ensure required extensions exist in public
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  CREATE EXTENSION IF NOT EXISTS "pgcrypto";

  -- 2. First snapshot all target schemas into an array so NO table cursors are open
  SELECT array_agg(s_name) INTO schema_names FROM (
    SELECT 'public' AS s_name
    UNION
    SELECT schema_name AS s_name 
    FROM public.properties 
    WHERE schema_name IS NOT NULL AND schema_name <> ''
    UNION
    SELECT schema_name AS s_name 
    FROM information_schema.schemata 
    WHERE schema_name NOT IN ('information_schema', 'pg_catalog', 'pg_toast', 'public') 
      AND schema_name NOT LIKE 'pg_%'
  ) t;

  IF schema_names IS NULL THEN
    schema_names := ARRAY['public'];
  END IF;

  FOREACH target_schema IN ARRAY schema_names
  LOOP
    RAISE NOTICE '>>> Applying master migrations to schema: %', target_schema;
    EXECUTE 'SET search_path TO ' || quote_ident(target_schema) || ', public';

    -- --------------------------------------------------------
    -- Table: activities
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "activities" (
      "id" SERIAL PRIMARY KEY,
      "title_ar" TEXT,
      "title_en" TEXT,
      "description_ar" TEXT,
      "description_en" TEXT,
      "category" TEXT DEFAULT 'general'::text,
      "location_ar" TEXT,
      "location_en" TEXT,
      "start_date" DATE,
      "end_date" DATE,
      "start_time" TEXT,
      "max_participants" INTEGER,
      "status" TEXT DEFAULT 'planned'::text,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "cover_image" TEXT,
      "expires_at" TIMESTAMPTZ,
      "is_published" BOOLEAN DEFAULT false,
      "target_departments" TEXT[] DEFAULT '{}'::text[]
    );

    -- Ensure all columns exist
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "title_ar" TEXT;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "title_en" TEXT;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "description_ar" TEXT;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "description_en" TEXT;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'general'::text;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "location_ar" TEXT;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "location_en" TEXT;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "start_date" DATE;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "end_date" DATE;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "start_time" TEXT;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "max_participants" INTEGER;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'planned'::text;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "cover_image" TEXT;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "is_published" BOOLEAN DEFAULT false;
    ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "target_departments" TEXT[] DEFAULT '{}'::text[];

    -- --------------------------------------------------------
    -- Table: activity_logs
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "activity_logs" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "username" TEXT,
      "user_id" INTEGER,
      "user_role" TEXT,
      "action" TEXT,
      "action_type" TEXT DEFAULT 'INFO'::text,
      "module" TEXT DEFAULT 'system'::text,
      "severity" TEXT DEFAULT 'info'::text,
      "entity_type" TEXT,
      "entity_id" BIGINT,
      "timestamp" TIMESTAMPTZ DEFAULT now(),
      "details" TEXT,
      "ip_address" TEXT,
      "user_agent" TEXT
    );

    -- Ensure all columns exist
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "username" TEXT;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "user_id" INTEGER;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "user_role" TEXT;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "action" TEXT;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "action_type" TEXT DEFAULT 'INFO'::text;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "module" TEXT DEFAULT 'system'::text;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "severity" TEXT DEFAULT 'info'::text;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "entity_type" TEXT;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "entity_id" BIGINT;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "timestamp" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "details" TEXT;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "ip_address" TEXT;
    ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "user_agent" TEXT;

    -- --------------------------------------------------------
    -- Table: activity_registrations
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "activity_registrations" (
      "id" SERIAL PRIMARY KEY,
      "profile_id" INTEGER,
      "activity_id" INTEGER,
      "status" TEXT DEFAULT 'joined'::text,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "badge_number" TEXT,
      "attended" BOOLEAN NOT NULL DEFAULT FALSE,
      "attended_at" TIMESTAMPTZ
    );

    -- Ensure all columns exist
    ALTER TABLE "activity_registrations" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "activity_registrations" ADD COLUMN IF NOT EXISTS "activity_id" INTEGER;
    ALTER TABLE "activity_registrations" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'joined'::text;
    ALTER TABLE "activity_registrations" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "activity_registrations" ADD COLUMN IF NOT EXISTS "badge_number" TEXT;
    ALTER TABLE "activity_registrations" ADD COLUMN IF NOT EXISTS "attended" BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE "activity_registrations" ADD COLUMN IF NOT EXISTS "attended_at" TIMESTAMPTZ;

    -- --------------------------------------------------------
    -- Table: assignments
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "assignments" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "profile_id" INTEGER,
      "room_id" INTEGER,
      "bed_number" INTEGER,
      "check_in_date" TEXT,
      "expected_check_out_date" TEXT,
      "check_out_date" TEXT,
      "notes" TEXT DEFAULT ''::text,
      "status" TEXT DEFAULT 'ACTIVE'::text,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "contract_end_date" TEXT,
      "is_entire_room" BOOLEAN DEFAULT false
    );

    -- Ensure all columns exist
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "bed_number" INTEGER;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "check_in_date" TEXT;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "expected_check_out_date" TEXT;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "check_out_date" TEXT;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "notes" TEXT DEFAULT ''::text;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "contract_end_date" TEXT;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "is_entire_room" BOOLEAN DEFAULT false;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "check_out_reason" TEXT;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "has_policy_exception" BOOLEAN DEFAULT false;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "policy_exception_reason" TEXT;
    ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "policy_approved_by" TEXT;

    -- --------------------------------------------------------
    -- Table: buildings
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "buildings" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "name" TEXT,
      "location" TEXT DEFAULT ''::text,
      "capacity" INTEGER DEFAULT 0,
      "status" TEXT DEFAULT 'active'::text,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "buildings" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "buildings" ADD COLUMN IF NOT EXISTS "name" TEXT;
    ALTER TABLE "buildings" ADD COLUMN IF NOT EXISTS "location" TEXT DEFAULT ''::text;
    ALTER TABLE "buildings" ADD COLUMN IF NOT EXISTS "capacity" INTEGER DEFAULT 0;
    ALTER TABLE "buildings" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'active'::text;
    ALTER TABLE "buildings" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: evaluations
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "evaluations" (
      "id" SERIAL PRIMARY KEY,
      "profile_id" INTEGER,
      "rating" REAL,
      "comment" TEXT,
      "category" TEXT DEFAULT 'general'::text,
      "submitted_at" TIMESTAMPTZ DEFAULT now(),
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "title_ar" TEXT,
      "title_en" TEXT,
      "description_ar" TEXT,
      "description_en" TEXT,
      "department" TEXT,
      "profile_rating" REAL,
      "profile_response" TEXT,
      "expires_at" TIMESTAMPTZ,
      "status" TEXT DEFAULT 'pending'::text,
      "survey_template_id" INTEGER
    );

    -- Ensure all columns exist
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "rating" REAL;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "comment" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'general'::text;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "submitted_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "title_ar" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "title_en" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "description_ar" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "description_en" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "department" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "profile_rating" REAL;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "profile_response" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "employee_rating" REAL;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "employee_response" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'pending'::text;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "survey_template_id" INTEGER;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "public_token" TEXT;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "is_public" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "evaluations" ADD COLUMN IF NOT EXISTS "opens_at" TIMESTAMPTZ;

    -- --------------------------------------------------------
    -- Table: floors
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "floors" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "building_id" INTEGER,
      "floor_number" TEXT,
      "description" TEXT DEFAULT ''::text,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "floors" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "floors" ADD COLUMN IF NOT EXISTS "building_id" INTEGER;
    ALTER TABLE "floors" ADD COLUMN IF NOT EXISTS "floor_number" TEXT;
    ALTER TABLE "floors" ADD COLUMN IF NOT EXISTS "description" TEXT DEFAULT ''::text;
    ALTER TABLE "floors" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: hosting_companions
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "hosting_companions" (
      "id" SERIAL PRIMARY KEY,
      "hosting_id" INTEGER,
      "name" TEXT,
      "id_number" TEXT,
      "relation" TEXT,
      "is_child" INTEGER DEFAULT 0,
      "age" INTEGER,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "document_type" TEXT,
      "document_image" TEXT,
      "document_file_name" TEXT
    );

    -- Ensure all columns exist
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "hosting_id" INTEGER;
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "name" TEXT;
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "id_number" TEXT;
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "relation" TEXT;
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "is_child" INTEGER DEFAULT 0;
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "age" INTEGER;
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "document_type" TEXT;
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "document_image" TEXT;
    ALTER TABLE "hosting_companions" ADD COLUMN IF NOT EXISTS "document_file_name" TEXT;

    -- --------------------------------------------------------
    -- Table: hosting_request_approval_steps
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "hosting_request_approval_steps" (
      "id" SERIAL PRIMARY KEY,
      "request_id" INTEGER,
      "step_order" INTEGER,
      "role_required" VARCHAR(50),
      "status" VARCHAR(30) DEFAULT 'pending'::character varying,
      "signed_by_user_id" INTEGER,
      "signed_at" TIMESTAMPTZ,
      "signature_image_url_snapshot" TEXT,
      "comment" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "request_id" INTEGER;
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "step_order" INTEGER;
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "role_required" VARCHAR(50);
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "status" VARCHAR(30) DEFAULT 'pending'::character varying;
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "signed_by_user_id" INTEGER;
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "signed_at" TIMESTAMPTZ;
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "signature_image_url_snapshot" TEXT;
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "comment" TEXT;
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "label_en" TEXT;
    ALTER TABLE "hosting_request_approval_steps" ADD COLUMN IF NOT EXISTS "label_ar" TEXT;

    -- --------------------------------------------------------
    -- Table: hosting_requests
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "hosting_requests" (
      "id" SERIAL PRIMARY KEY,
      "request_number" VARCHAR(20),
      "property_id" INTEGER,
      "hotel_id" INTEGER,
      "visit_hotel_id" INTEGER,
      "requester_user_id" INTEGER,
      "profile_name" VARCHAR(200),
      "clock_number" VARCHAR(50),
      "department" VARCHAR(150),
      "position" VARCHAR(150),
      "number_of_rooms" INTEGER,
      "family_members_count" INTEGER,
      "family_members_included" VARCHAR(100),
      "from_date" DATE,
      "to_date" DATE,
      "consumed_days" INTEGER,
      "remarks" TEXT,
      "status" VARCHAR(30) DEFAULT 'in_signing'::character varying,
      "current_step_order" INTEGER DEFAULT 1,
      "rejected_at_step" INTEGER,
      "rejection_reason" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now(),
      "guest_hosting_id" INTEGER,
      "guest_hosting_status" VARCHAR(30),
      "assigned_room_id" INTEGER,
      "attachment_data" TEXT
    );

    -- Ensure all columns exist
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "request_number" VARCHAR(20);
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "hotel_id" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "visit_hotel_id" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "requester_user_id" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "profile_name" VARCHAR(200);
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "clock_number" VARCHAR(50);
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "department" VARCHAR(150);
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "position" VARCHAR(150);
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "number_of_rooms" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "family_members_count" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "family_members_included" VARCHAR(100);
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "from_date" DATE;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "to_date" DATE;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "consumed_days" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "remarks" TEXT;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "status" VARCHAR(30) DEFAULT 'in_signing'::character varying;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "current_step_order" INTEGER DEFAULT 1;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "rejected_at_step" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "guest_hosting_id" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "guest_hosting_status" VARCHAR(30);
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "assigned_room_id" INTEGER;
    ALTER TABLE "hosting_requests" ADD COLUMN IF NOT EXISTS "attachment_data" TEXT;

    -- --------------------------------------------------------
    -- Table: hostings
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "hostings" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "profile_id" INTEGER,
      "hosting_type" TEXT DEFAULT 'SAME_ROOM'::text,
      "guests_count" INTEGER DEFAULT 1,
      "expected_from" TEXT,
      "expected_to" TEXT,
      "actual_check_in" TEXT,
      "actual_check_out" TEXT,
      "room_id" INTEGER,
      "room_type" TEXT,
      "status" TEXT DEFAULT 'PENDING'::text,
      "notes" TEXT DEFAULT ''::text,
      "created_by" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "hosting_type" TEXT DEFAULT 'SAME_ROOM'::text;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "guests_count" INTEGER DEFAULT 1;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "expected_from" TEXT;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "expected_to" TEXT;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "actual_check_in" TEXT;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "actual_check_out" TEXT;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "room_type" TEXT;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'PENDING'::text;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "notes" TEXT DEFAULT ''::text;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "created_by" TEXT;
    ALTER TABLE "hostings" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: hr_sync_config
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "hr_sync_config" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "api_url" TEXT DEFAULT ''::text,
      "api_key" TEXT DEFAULT ''::text,
      "field_mapping" JSONB DEFAULT '{}'::jsonb,
      "is_active" BOOLEAN DEFAULT false,
      "last_sync_at" TIMESTAMPTZ,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "api_url" TEXT DEFAULT ''::text;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "api_key" TEXT DEFAULT ''::text;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "field_mapping" JSONB DEFAULT '{}'::jsonb;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN DEFAULT false;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "last_sync_at" TIMESTAMPTZ;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "auto_checkout_on_departure" BOOLEAN DEFAULT true;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "auto_vacation_sync" BOOLEAN DEFAULT true;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "target_property_ids" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "sources" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "esign_config" JSONB DEFAULT '{}'::jsonb;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "esign_configs" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "hr_sync_config" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: hr_sync_log
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "hr_sync_log" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "sync_type" TEXT DEFAULT 'manual'::text,
      "status" TEXT DEFAULT 'pending'::text,
      "records_processed" INTEGER DEFAULT 0,
      "records_created" INTEGER DEFAULT 0,
      "records_updated" INTEGER DEFAULT 0,
      "errors" TEXT,
      "started_at" TIMESTAMPTZ DEFAULT now(),
      "completed_at" TIMESTAMPTZ
    );

    -- Ensure all columns exist
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "sync_type" TEXT DEFAULT 'manual'::text;
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'pending'::text;
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "records_processed" INTEGER DEFAULT 0;
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "records_created" INTEGER DEFAULT 0;
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "records_updated" INTEGER DEFAULT 0;
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "errors" TEXT;
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "started_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "hr_sync_log" ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMPTZ;

    -- --------------------------------------------------------
    -- Table: key_audit_log
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "key_audit_log" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "key_id" INTEGER,
      "action" TEXT,
      "performed_by" INTEGER,
      "card_number" TEXT,
      "room_number" TEXT,
      "details" JSONB,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "key_audit_log" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "key_audit_log" ADD COLUMN IF NOT EXISTS "key_id" INTEGER;
    ALTER TABLE "key_audit_log" ADD COLUMN IF NOT EXISTS "action" TEXT;
    ALTER TABLE "key_audit_log" ADD COLUMN IF NOT EXISTS "performed_by" INTEGER;
    ALTER TABLE "key_audit_log" ADD COLUMN IF NOT EXISTS "card_number" TEXT;
    ALTER TABLE "key_audit_log" ADD COLUMN IF NOT EXISTS "room_number" TEXT;
    ALTER TABLE "key_audit_log" ADD COLUMN IF NOT EXISTS "details" JSONB;
    ALTER TABLE "key_audit_log" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: lookup_values
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "lookup_values" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "category" TEXT,
      "value" TEXT,
      "parent_value" TEXT,
      "sort_order" INTEGER DEFAULT 0,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "disabled" BOOLEAN DEFAULT false,
      "extra_value" TEXT
    );

    -- Ensure all columns exist
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "category" TEXT;
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "value" TEXT;
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "parent_value" TEXT;
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "sort_order" INTEGER DEFAULT 0;
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "disabled" BOOLEAN DEFAULT false;
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "extra_value" TEXT;
    ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "value_ar" TEXT DEFAULT ''::text;

    -- --------------------------------------------------------
    -- Table: maintenance
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "maintenance" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "room_id" INTEGER,
      "problem_type" TEXT,
      "description" TEXT DEFAULT ''::text,
      "status" TEXT DEFAULT 'open'::text,
      "priority" TEXT DEFAULT 'medium'::text,
      "reported_at" TIMESTAMPTZ DEFAULT now(),
      "due_date" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "started_at" TIMESTAMPTZ,
      "resolved_at" TIMESTAMPTZ,
      "notes" TEXT,
      "reported_by" TEXT,
      "category" TEXT DEFAULT 'maintenance'::text,
      "assigned_to" INTEGER,
      "photo_url" TEXT,
      "photo_urls" JSONB,
      "escalation_level" INTEGER NOT NULL DEFAULT 0,
      "escalated_at" TIMESTAMPTZ,
      "parent_id" INTEGER,
      "rating" INTEGER,
      "rating_comment" TEXT,
      "rated_at" TIMESTAMPTZ,
      "rated_by_profile_id" INTEGER
    );

    -- Ticket system: request source, first assignment time, history / comments
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "source" TEXT;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "assigned_at" TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS "maintenance_events" (
      "id" SERIAL PRIMARY KEY,
      "ticket_id" INTEGER NOT NULL REFERENCES "maintenance"("id") ON DELETE CASCADE,
      "type" TEXT NOT NULL,
      "from_value" TEXT,
      "to_value" TEXT,
      "comment" TEXT,
      "actor_name" TEXT,
      "actor_user_id" INTEGER,
      "actor_profile_id" INTEGER,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_maintenance_events_ticket ON "maintenance_events"("ticket_id", "created_at");
    -- Service catalogue per property (names, department, target minutes)
    CREATE TABLE IF NOT EXISTS "maintenance_services" (
      "id" SERIAL PRIMARY KEY,
      "category" TEXT NOT NULL DEFAULT 'maintenance',
      "key" TEXT NOT NULL,
      "label_ar" TEXT NOT NULL,
      "label_en" TEXT NOT NULL,
      "target_minutes" INTEGER NOT NULL DEFAULT 240,
      "active" BOOLEAN NOT NULL DEFAULT true,
      "sort_order" INTEGER NOT NULL DEFAULT 0,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_maintenance_services_category_key ON "maintenance_services"("category", "key");

    -- One ACTIVE stay per person (only when existing data allows it)
    IF NOT EXISTS (
      SELECT 1 FROM "assignments" WHERE "status" = 'ACTIVE'
      GROUP BY "profile_id" HAVING count(*) > 1
    ) THEN
      CREATE UNIQUE INDEX IF NOT EXISTS uq_assignments_one_active_per_profile
        ON "assignments" ("profile_id") WHERE "status" = 'ACTIVE';
    END IF;

    -- Reports emailed on a schedule
    CREATE TABLE IF NOT EXISTS "report_schedules" (
      "id" SERIAL PRIMARY KEY,
      "report_key" TEXT NOT NULL,
      "frequency" TEXT NOT NULL DEFAULT 'daily',
      "day_of_week" INTEGER,
      "day_of_month" INTEGER,
      "hour" INTEGER NOT NULL DEFAULT 8,
      "recipients" TEXT NOT NULL,
      "lang" TEXT NOT NULL DEFAULT 'ar',
      "filters" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "enabled" BOOLEAN NOT NULL DEFAULT true,
      "created_by" INTEGER NOT NULL,
      "created_by_name" TEXT,
      "last_run_at" TIMESTAMPTZ,
      "last_status" TEXT,
      "last_error" TEXT,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Ensure all columns exist
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "problem_type" TEXT;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "description" TEXT DEFAULT ''::text;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'open'::text;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "priority" TEXT DEFAULT 'medium'::text;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "reported_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "due_date" TEXT;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "started_at" TIMESTAMPTZ;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "resolved_at" TIMESTAMPTZ;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "notes" TEXT;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "reported_by" TEXT;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'maintenance'::text;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "assigned_to" INTEGER;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "photo_url" TEXT;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "photo_urls" JSONB;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "escalation_level" INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "escalated_at" TIMESTAMPTZ;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "parent_id" INTEGER;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "rating" INTEGER;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "rating_comment" TEXT;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "rated_at" TIMESTAMPTZ;
    ALTER TABLE "maintenance" ADD COLUMN IF NOT EXISTS "rated_by_profile_id" INTEGER;

    -- --------------------------------------------------------
    -- Table: password_history
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "password_history" (
      "id" SERIAL PRIMARY KEY,
      "user_id" INTEGER,
      "password_hash" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "password_history" ADD COLUMN IF NOT EXISTS "user_id" INTEGER;
    ALTER TABLE "password_history" ADD COLUMN IF NOT EXISTS "password_hash" TEXT;
    ALTER TABLE "password_history" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: password_reset_tokens (forgot-password flow, per tenant)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
      "id" SERIAL PRIMARY KEY,
      "profile_id" TEXT NOT NULL,
      "property_id" INTEGER NOT NULL,
      "token_hash" TEXT NOT NULL,
      "expires_at" TIMESTAMPTZ NOT NULL,
      "used_at" TIMESTAMPTZ,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "password_reset_tokens" ADD COLUMN IF NOT EXISTS "profile_id" TEXT NOT NULL;
    ALTER TABLE "password_reset_tokens" ADD COLUMN IF NOT EXISTS "property_id" INTEGER NOT NULL;
    ALTER TABLE "password_reset_tokens" ADD COLUMN IF NOT EXISTS "token_hash" TEXT NOT NULL;
    ALTER TABLE "password_reset_tokens" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ NOT NULL;
    ALTER TABLE "password_reset_tokens" ADD COLUMN IF NOT EXISTS "used_at" TIMESTAMPTZ;
    ALTER TABLE "password_reset_tokens" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ NOT NULL DEFAULT now();
    CREATE INDEX IF NOT EXISTS "idx_reset_tokens_profile_id" ON "password_reset_tokens" ("profile_id");
    CREATE INDEX IF NOT EXISTS "idx_reset_tokens_token_hash" ON "password_reset_tokens" ("token_hash");
    CREATE INDEX IF NOT EXISTS "idx_reset_tokens_expires_at" ON "password_reset_tokens" ("expires_at");

    -- --------------------------------------------------------
    -- Table: property_housing_ratings (weekly pulse votes, public scope)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "property_housing_ratings" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER NOT NULL,
      "profile_id" INTEGER NOT NULL,
      "rating" TEXT NOT NULL,
      "score" INTEGER NOT NULL,
      "comment" TEXT,
      "category" TEXT NOT NULL DEFAULT 'general',
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "property_housing_ratings" ADD COLUMN IF NOT EXISTS "property_id" INTEGER NOT NULL;
    ALTER TABLE "property_housing_ratings" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER NOT NULL;
    ALTER TABLE "property_housing_ratings" ADD COLUMN IF NOT EXISTS "rating" TEXT NOT NULL;
    ALTER TABLE "property_housing_ratings" ADD COLUMN IF NOT EXISTS "score" INTEGER NOT NULL;
    ALTER TABLE "property_housing_ratings" ADD COLUMN IF NOT EXISTS "comment" TEXT;
    ALTER TABLE "property_housing_ratings" ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'general';
    ALTER TABLE "property_housing_ratings" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ NOT NULL DEFAULT now();
    CREATE INDEX IF NOT EXISTS "idx_prop_housing_ratings_cooldown" ON "property_housing_ratings" ("profile_id", "created_at" DESC);
    CREATE INDEX IF NOT EXISTS "idx_prop_housing_ratings_prop" ON "property_housing_ratings" ("property_id", "created_at" DESC);

    -- --------------------------------------------------------
    -- Table: property_housing_pulse_config (weekly pulse settings, public scope)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "property_housing_pulse_config" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER NOT NULL UNIQUE,
      "enabled" BOOLEAN NOT NULL DEFAULT true,
      "rating_type" TEXT NOT NULL DEFAULT 'faces',
      "allow_comment" BOOLEAN NOT NULL DEFAULT true,
      "comment_required" BOOLEAN NOT NULL DEFAULT false,
      "cooldown_days" INTEGER NOT NULL DEFAULT 7,
      "title_ar" TEXT NOT NULL DEFAULT 'استطلاع جودة السكن الأسبوعي',
      "title_en" TEXT NOT NULL DEFAULT 'Weekly Housing Quality Pulse',
      "question_ar" TEXT NOT NULL DEFAULT 'ما مدى رضاك عن مستوى السكن ونظافته وخدماته هذا الأسبوع؟',
      "question_en" TEXT NOT NULL DEFAULT 'How satisfied are you with housing conditions, cleanliness & services this week?',
      "force_prompt_after" TIMESTAMPTZ,
      "last_pushed_at" TIMESTAMPTZ,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "property_id" INTEGER NOT NULL UNIQUE;
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "enabled" BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "rating_type" TEXT NOT NULL DEFAULT 'faces';
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "allow_comment" BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "comment_required" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "cooldown_days" INTEGER NOT NULL DEFAULT 7;
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "title_ar" TEXT NOT NULL DEFAULT 'استطلاع جودة السكن الأسبوعي';
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "title_en" TEXT NOT NULL DEFAULT 'Weekly Housing Quality Pulse';
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "question_ar" TEXT NOT NULL DEFAULT 'ما مدى رضاك عن مستوى السكن ونظافته وخدماته هذا الأسبوع؟';
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "question_en" TEXT NOT NULL DEFAULT 'How satisfied are you with housing conditions, cleanliness & services this week?';
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "force_prompt_after" TIMESTAMPTZ;
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "last_pushed_at" TIMESTAMPTZ;
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ NOT NULL DEFAULT now();
    ALTER TABLE "property_housing_pulse_config" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now();
    CREATE INDEX IF NOT EXISTS "idx_prop_housing_pulse_prop" ON "property_housing_pulse_config" ("property_id");

    -- --------------------------------------------------------
    -- Table: room_moves (move audit trail, public scope)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_moves" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER NOT NULL,
      "assignment_id" INTEGER,
      "profile_id" INTEGER NOT NULL,
      "employee_id" TEXT,
      "resident_name" TEXT NOT NULL,
      "resident_name_en" TEXT,
      "department" TEXT,
      "job_title" TEXT,
      "old_room_id" INTEGER,
      "old_room_number" TEXT NOT NULL,
      "old_bed_number" INTEGER,
      "old_building_name" TEXT,
      "old_room_type" TEXT,
      "new_room_id" INTEGER NOT NULL,
      "new_room_number" TEXT NOT NULL,
      "new_bed_number" INTEGER,
      "new_building_name" TEXT,
      "new_room_type" TEXT,
      "move_reason" TEXT,
      "reason_code" TEXT DEFAULT 'GENERAL',
      "action_by_user_id" INTEGER,
      "action_by_username" TEXT NOT NULL DEFAULT 'System',
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "property_id" INTEGER NOT NULL;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "assignment_id" INTEGER;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER NOT NULL;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "employee_id" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "resident_name" TEXT NOT NULL;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "resident_name_en" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "department" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "job_title" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "old_room_id" INTEGER;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "old_room_number" TEXT NOT NULL;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "old_bed_number" INTEGER;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "old_building_name" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "old_room_type" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "new_room_id" INTEGER NOT NULL;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "new_room_number" TEXT NOT NULL;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "new_bed_number" INTEGER;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "new_building_name" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "new_room_type" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "move_reason" TEXT;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "reason_code" TEXT DEFAULT 'GENERAL';
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "action_by_user_id" INTEGER;
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "action_by_username" TEXT NOT NULL DEFAULT 'System';
    ALTER TABLE "room_moves" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ NOT NULL DEFAULT now();
    CREATE INDEX IF NOT EXISTS "idx_room_moves_prop" ON "room_moves" ("property_id", "created_at" DESC);
    CREATE INDEX IF NOT EXISTS "idx_room_moves_profile" ON "room_moves" ("profile_id");
    CREATE INDEX IF NOT EXISTS "idx_room_moves_created" ON "room_moves" ("created_at" DESC);

    -- --------------------------------------------------------
    -- Table: user_password_reset_otps (admin password reset, public scope)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "user_password_reset_otps" (
      "id" SERIAL PRIMARY KEY,
      "user_id" INTEGER NOT NULL,
      "identifier" TEXT NOT NULL,
      "otp_hash" TEXT NOT NULL,
      "token_hash" TEXT,
      "attempts" INTEGER NOT NULL DEFAULT 0,
      "max_attempts" INTEGER NOT NULL DEFAULT 5,
      "is_verified" BOOLEAN NOT NULL DEFAULT FALSE,
      "resend_count" INTEGER NOT NULL DEFAULT 0,
      "last_resend_at" TIMESTAMPTZ,
      "expires_at" TIMESTAMPTZ NOT NULL,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Ensure all columns exist
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "user_id" INTEGER NOT NULL;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "identifier" TEXT NOT NULL;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "otp_hash" TEXT NOT NULL;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "token_hash" TEXT;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "max_attempts" INTEGER NOT NULL DEFAULT 5;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "is_verified" BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "resend_count" INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "last_resend_at" TIMESTAMPTZ;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ NOT NULL;
    ALTER TABLE "user_password_reset_otps" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW();
    CREATE INDEX IF NOT EXISTS "idx_user_otps_user" ON "user_password_reset_otps" ("user_id");
    CREATE INDEX IF NOT EXISTS "idx_user_otps_identifier" ON "user_password_reset_otps" ("identifier");
    CREATE INDEX IF NOT EXISTS "idx_user_otps_expires" ON "user_password_reset_otps" ("expires_at");

    -- --------------------------------------------------------
    -- Table: portal_comment_likes
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_comment_likes" (
      "id" SERIAL PRIMARY KEY,
      "comment_id" INTEGER,
      "profile_id" INTEGER,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_comment_likes" ADD COLUMN IF NOT EXISTS "comment_id" INTEGER;
    ALTER TABLE "portal_comment_likes" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "portal_comment_likes" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_comments
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_comments" (
      "id" SERIAL PRIMARY KEY,
      "content_type" TEXT,
      "content_id" INTEGER,
      "profile_id" INTEGER,
      "text" TEXT,
      "parent_comment_id" INTEGER,
      "likes_count" INTEGER DEFAULT 0,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_comments" ADD COLUMN IF NOT EXISTS "content_type" TEXT;
    ALTER TABLE "portal_comments" ADD COLUMN IF NOT EXISTS "content_id" INTEGER;
    ALTER TABLE "portal_comments" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "portal_comments" ADD COLUMN IF NOT EXISTS "text" TEXT;
    ALTER TABLE "portal_comments" ADD COLUMN IF NOT EXISTS "parent_comment_id" INTEGER;
    ALTER TABLE "portal_comments" ADD COLUMN IF NOT EXISTS "likes_count" INTEGER DEFAULT 0;
    ALTER TABLE "portal_comments" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_contacts
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_contacts" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "name_ar" TEXT,
      "name_en" TEXT,
      "role_ar" TEXT,
      "role_en" TEXT,
      "email" TEXT,
      "phone" TEXT,
      "extension" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "name_ar" TEXT;
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "name_en" TEXT;
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "role_ar" TEXT;
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "role_en" TEXT;
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "email" TEXT;
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "phone" TEXT;
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "extension" TEXT;
    ALTER TABLE "portal_contacts" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_conversation_participants
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_conversation_participants" (
      "id" SERIAL PRIMARY KEY,
      "conversation_id" INTEGER,
      "profile_id" INTEGER,
      "joined_at" TIMESTAMPTZ DEFAULT now(),
      "last_read_at" TIMESTAMPTZ
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_conversation_participants" ADD COLUMN IF NOT EXISTS "conversation_id" INTEGER;
    ALTER TABLE "portal_conversation_participants" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "portal_conversation_participants" ADD COLUMN IF NOT EXISTS "joined_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "portal_conversation_participants" ADD COLUMN IF NOT EXISTS "last_read_at" TIMESTAMPTZ;

    -- --------------------------------------------------------
    -- Table: portal_conversations
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_conversations" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "subject" TEXT,
      "is_group" BOOLEAN DEFAULT false,
      "created_by" INTEGER,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_conversations" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "portal_conversations" ADD COLUMN IF NOT EXISTS "subject" TEXT;
    ALTER TABLE "portal_conversations" ADD COLUMN IF NOT EXISTS "is_group" BOOLEAN DEFAULT false;
    ALTER TABLE "portal_conversations" ADD COLUMN IF NOT EXISTS "created_by" INTEGER;
    ALTER TABLE "portal_conversations" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "portal_conversations" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_documents
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_documents" (
      "id" SERIAL PRIMARY KEY,
      "title_ar" TEXT,
      "title_en" TEXT,
      "file_name" TEXT,
      "file_type" TEXT,
      "file_data" TEXT,
      "category" TEXT DEFAULT 'policy'::text,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "is_latest" BOOLEAN DEFAULT true,
      "version_group_id" UUID
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "title_ar" TEXT;
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "title_en" TEXT;
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "file_name" TEXT;
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "file_type" TEXT;
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "file_data" TEXT;
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'policy'::text;
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "is_latest" BOOLEAN DEFAULT true;
    ALTER TABLE "portal_documents" ADD COLUMN IF NOT EXISTS "version_group_id" UUID;

    -- --------------------------------------------------------
    -- Table: portal_feedback
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_feedback" (
      "id" SERIAL PRIMARY KEY,
      "content_type" TEXT,
      "content_id" INTEGER,
      "profile_id" INTEGER,
      "rating" REAL,
      "comment" TEXT,
      "helpful" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_feedback" ADD COLUMN IF NOT EXISTS "content_type" TEXT;
    ALTER TABLE "portal_feedback" ADD COLUMN IF NOT EXISTS "content_id" INTEGER;
    ALTER TABLE "portal_feedback" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "portal_feedback" ADD COLUMN IF NOT EXISTS "rating" REAL;
    ALTER TABLE "portal_feedback" ADD COLUMN IF NOT EXISTS "comment" TEXT;
    ALTER TABLE "portal_feedback" ADD COLUMN IF NOT EXISTS "helpful" TEXT;
    ALTER TABLE "portal_feedback" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "portal_feedback" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_food_menu
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_food_menu" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "name" TEXT,
      "name_ar" TEXT,
      "description" TEXT,
      "description_ar" TEXT,
      "price" TEXT DEFAULT '0'::text,
      "meal_type" TEXT DEFAULT 'daily'::text,
      "category" TEXT DEFAULT 'main'::text,
      "date" DATE,
      "available" BOOLEAN DEFAULT true,
      "image_url" TEXT,
      "created_by" INTEGER,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "name" TEXT;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "name_ar" TEXT;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "description" TEXT;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "description_ar" TEXT;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "price" TEXT DEFAULT '0'::text;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "meal_type" TEXT DEFAULT 'daily'::text;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'main'::text;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "date" DATE;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "available" BOOLEAN DEFAULT true;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "image_url" TEXT;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "created_by" INTEGER;
    ALTER TABLE "portal_food_menu" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_meal_orders
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_meal_orders" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "profile_id" INTEGER,
      "menu_item_id" INTEGER,
      "quantity" INTEGER DEFAULT 1,
      "order_date" DATE,
      "status" TEXT DEFAULT 'confirmed'::text,
      "notes" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_meal_orders" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "portal_meal_orders" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "portal_meal_orders" ADD COLUMN IF NOT EXISTS "menu_item_id" INTEGER;
    ALTER TABLE "portal_meal_orders" ADD COLUMN IF NOT EXISTS "quantity" INTEGER DEFAULT 1;
    ALTER TABLE "portal_meal_orders" ADD COLUMN IF NOT EXISTS "order_date" DATE;
    ALTER TABLE "portal_meal_orders" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'confirmed'::text;
    ALTER TABLE "portal_meal_orders" ADD COLUMN IF NOT EXISTS "notes" TEXT;
    ALTER TABLE "portal_meal_orders" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_message_reads
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_message_reads" (
      "id" SERIAL PRIMARY KEY,
      "message_id" INTEGER,
      "profile_id" INTEGER,
      "read_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_message_reads" ADD COLUMN IF NOT EXISTS "message_id" INTEGER;
    ALTER TABLE "portal_message_reads" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "portal_message_reads" ADD COLUMN IF NOT EXISTS "read_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_messages
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_messages" (
      "id" SERIAL PRIMARY KEY,
      "conversation_id" INTEGER,
      "sender_id" INTEGER,
      "content" TEXT,
      "content_type" TEXT DEFAULT 'text'::text,
      "is_edited" BOOLEAN DEFAULT false,
      "is_deleted" BOOLEAN DEFAULT false,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "edited_at" TIMESTAMPTZ,
      "deleted_at" TIMESTAMPTZ
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "conversation_id" INTEGER;
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "sender_id" INTEGER;
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "content" TEXT;
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "content_type" TEXT DEFAULT 'text'::text;
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "is_edited" BOOLEAN DEFAULT false;
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "is_deleted" BOOLEAN DEFAULT false;
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "edited_at" TIMESTAMPTZ;
    ALTER TABLE "portal_messages" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ;

    -- --------------------------------------------------------
    -- Table: portal_notification_reads
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_notification_reads" (
      "id" SERIAL PRIMARY KEY,
      "notification_id" INTEGER,
      "profile_id" INTEGER,
      "read_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_notification_reads" ADD COLUMN IF NOT EXISTS "notification_id" INTEGER;
    ALTER TABLE "portal_notification_reads" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "portal_notification_reads" ADD COLUMN IF NOT EXISTS "read_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_notifications
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_notifications" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "title" TEXT,
      "title_ar" TEXT,
      "message" TEXT,
      "message_ar" TEXT,
      "type" TEXT DEFAULT 'announcement'::text,
      "priority" TEXT DEFAULT 'medium'::text,
      "target_all" BOOLEAN DEFAULT true,
      "department" TEXT,
      "created_by" INTEGER,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "expires_at" TIMESTAMPTZ
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "title" TEXT;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "title_ar" TEXT;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "message" TEXT;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "message_ar" TEXT;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "type" TEXT DEFAULT 'announcement'::text;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "priority" TEXT DEFAULT 'medium'::text;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "target_all" BOOLEAN DEFAULT true;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "department" TEXT;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "created_by" INTEGER;
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "portal_notifications" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ;

    -- --------------------------------------------------------
    -- Table: portal_transport_bookings
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_transport_bookings" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "profile_id" INTEGER,
      "schedule_id" INTEGER,
      "booking_date" DATE,
      "status" TEXT DEFAULT 'confirmed'::text,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_transport_bookings" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "portal_transport_bookings" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "portal_transport_bookings" ADD COLUMN IF NOT EXISTS "schedule_id" INTEGER;
    ALTER TABLE "portal_transport_bookings" ADD COLUMN IF NOT EXISTS "booking_date" DATE;
    ALTER TABLE "portal_transport_bookings" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'confirmed'::text;
    ALTER TABLE "portal_transport_bookings" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_transport_schedules
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_transport_schedules" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "route" TEXT,
      "route_ar" TEXT,
      "location" TEXT,
      "location_ar" TEXT,
      "departure" TEXT,
      "arrival" TEXT,
      "days" TEXT DEFAULT 'daily'::text,
      "custom_days" TEXT,
      "capacity" INTEGER DEFAULT 20,
      "notes" TEXT,
      "notes_ar" TEXT,
      "active" BOOLEAN DEFAULT true,
      "created_by" INTEGER,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "route" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "route_ar" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "location" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "location_ar" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "departure" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "arrival" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "days" TEXT DEFAULT 'daily'::text;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "custom_days" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "capacity" INTEGER DEFAULT 20;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "notes" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "notes_ar" TEXT;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "active" BOOLEAN DEFAULT true;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "created_by" INTEGER;
    ALTER TABLE "portal_transport_schedules" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: profile_documents
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "profile_documents" (
      "id" SERIAL PRIMARY KEY,
      "profile_id" INTEGER,
      "file_name" TEXT,
      "file_type" TEXT,
      "file_data" TEXT,
      "uploaded_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "file_name" TEXT;
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "file_type" TEXT;
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "file_data" TEXT;
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "uploaded_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: profile_portal_accounts
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "profile_portal_accounts" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "profile_id" TEXT,
      "password_hash" TEXT,
      "must_change_password" BOOLEAN DEFAULT true,
      "is_active" BOOLEAN DEFAULT true,
      "failed_attempts" INTEGER DEFAULT 0,
      "locked_until" TIMESTAMPTZ,
      "last_login_at" TIMESTAMPTZ,
      "password_changed_at" TIMESTAMPTZ,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now(),
      "reset_required" BOOLEAN DEFAULT true
    );

    -- Ensure all columns exist
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "profile_id" TEXT;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "password_hash" TEXT;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "must_change_password" BOOLEAN DEFAULT true;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN DEFAULT true;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "failed_attempts" INTEGER DEFAULT 0;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "locked_until" TIMESTAMPTZ;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "last_login_at" TIMESTAMPTZ;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "password_changed_at" TIMESTAMPTZ;
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "profile_portal_accounts" ADD COLUMN IF NOT EXISTS "reset_required" BOOLEAN DEFAULT true;

    -- --------------------------------------------------------
    -- Table: profile_vacations
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "profile_vacations" (
      "id" SERIAL PRIMARY KEY,
      "profile_id" INTEGER,
      "start_date" TEXT,
      "end_date" TEXT,
      "actual_return_date" TEXT,
      "notes" TEXT DEFAULT ''::text,
      "status" TEXT DEFAULT 'ACTIVE'::text,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "start_date" TEXT;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "end_date" TEXT;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "actual_return_date" TEXT;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "notes" TEXT DEFAULT ''::text;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'ACTIVE'::text;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: profiles
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "profiles" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "profile_id" TEXT,
      "first_name" TEXT,
      "last_name" TEXT,
      "national_id" TEXT,
      "nationality" TEXT DEFAULT ''::text,
      "address" TEXT DEFAULT ''::text,
      "job_title" TEXT DEFAULT ''::text,
      "level" TEXT DEFAULT ''::text,
      "phone" TEXT DEFAULT ''::text,
      "department" TEXT DEFAULT ''::text,
      "status" TEXT DEFAULT 'active'::text,
      "hire_date" TEXT,
      "gender" TEXT DEFAULT 'M'::text,
      "id_image" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "photo_url" TEXT,
      "email" TEXT DEFAULT ''::text,
      "emergency_contact" TEXT DEFAULT ''::text,
      "third_name" TEXT DEFAULT ''::text,
      "fourth_name" TEXT DEFAULT ''::text,
      "date_of_birth" TEXT DEFAULT ''::text,
      "vacation_start_date" TEXT,
      "vacation_end_date" TEXT,
      "vacation_notes" TEXT DEFAULT ''::text,
      "employment_type" TEXT DEFAULT 'INTERNAL'::text,
      "company_name" TEXT,
      "contract_end_date" TEXT,
      "id_documents" JSONB DEFAULT '[]'::jsonb,
      "previous_profile_id" TEXT DEFAULT ''::text
    );

    -- Ensure all columns exist
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "profile_id" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "first_name" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "last_name" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "national_id" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "nationality" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "address" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "job_title" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "level" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "phone" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "department" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'active'::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "hire_date" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "gender" TEXT DEFAULT 'M'::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "id_image" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "photo_url" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "email" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "emergency_contact" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "third_name" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "fourth_name" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "first_name_ar" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "last_name_ar" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "third_name_ar" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "fourth_name_ar" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "job_title_ar" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "department_ar" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "date_of_birth" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "vacation_start_date" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "vacation_end_date" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "vacation_notes" TEXT DEFAULT ''::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "employment_type" TEXT DEFAULT 'INTERNAL'::text;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "company_name" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "contract_end_date" TEXT;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "id_documents" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "previous_profile_id" TEXT DEFAULT ''::text;

    -- --------------------------------------------------------
    -- Table: properties
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "properties" (
      "id" SERIAL PRIMARY KEY,
      "name" TEXT,
      "code" TEXT,
      "display_name" TEXT,
      "logo" TEXT,
      "primary_color" TEXT DEFAULT '#0F2A44'::text,
      "default_language" TEXT DEFAULT 'en'::text,
      "status" TEXT DEFAULT 'active'::text,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "schema_name" TEXT
    );

    -- Ensure all columns exist
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "name" TEXT;
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "code" TEXT;
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "display_name" TEXT;
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "logo" TEXT;
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "primary_color" TEXT DEFAULT '#0F2A44'::text;
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "default_language" TEXT DEFAULT 'en'::text;
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'active'::text;
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "schema_name" TEXT;

    -- --------------------------------------------------------
    -- Table: property_hotek_encoders
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "property_hotek_encoders" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "server_id" INTEGER,
      "name" TEXT,
      "encoder_code" TEXT,
      "desk_name" TEXT,
      "ip_address" TEXT,
      "is_active" BOOLEAN DEFAULT true,
      "is_default" BOOLEAN DEFAULT false,
      "last_seen_at" TIMESTAMPTZ,
      "last_error" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "server_id" INTEGER;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "name" TEXT;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "encoder_code" TEXT;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "desk_name" TEXT;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "ip_address" TEXT;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN DEFAULT true;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "is_default" BOOLEAN DEFAULT false;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMPTZ;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "last_error" TEXT;
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "property_hotek_encoders" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: property_hotek_servers
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "property_hotek_servers" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "name" TEXT,
      "host" TEXT,
      "port" INTEGER,
      "protocol" TEXT DEFAULT 'fidelio'::text,
      "workstation" TEXT DEFAULT 'WS1'::text,
      "server_code" TEXT,
      "is_active" BOOLEAN DEFAULT true,
      "is_default" BOOLEAN DEFAULT false,
      "last_seen_at" TIMESTAMPTZ,
      "last_success_at" TIMESTAMPTZ,
      "last_error" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "name" TEXT;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "host" TEXT;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "port" INTEGER;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "protocol" TEXT DEFAULT 'fidelio'::text;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "workstation" TEXT DEFAULT 'WS1'::text;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "server_code" TEXT;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN DEFAULT true;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "is_default" BOOLEAN DEFAULT false;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMPTZ;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "last_success_at" TIMESTAMPTZ;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "last_error" TEXT;
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "property_hotek_servers" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: push_subscriptions
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "push_subscriptions" (
      "id" SERIAL PRIMARY KEY,
      "profile_id" INTEGER,
      "property_id" INTEGER,
      "endpoint" TEXT,
      "p256dh_key" TEXT,
      "auth_key" TEXT,
      "user_agent" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "last_used_at" TIMESTAMPTZ
    );

    -- Ensure all columns exist
    ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "endpoint" TEXT;
    ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "p256dh_key" TEXT;
    ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "auth_key" TEXT;
    ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "user_agent" TEXT;
    ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "last_used_at" TIMESTAMPTZ;

    -- --------------------------------------------------------
    -- Table: device_tokens (native FCM push tokens)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "device_tokens" (
      "id" SERIAL PRIMARY KEY,
      "profile_id" INTEGER,
      "property_id" INTEGER,
      "token" TEXT,
      "platform" TEXT DEFAULT 'android',
      "device_name" TEXT,
      "user_agent" TEXT,
      "failure_count" INTEGER DEFAULT 0,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "last_used_at" TIMESTAMPTZ
    );

    -- Ensure all columns exist
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "token" TEXT;
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "platform" TEXT DEFAULT 'android';
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "device_name" TEXT;
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "user_agent" TEXT;
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "failure_count" INTEGER DEFAULT 0;
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "last_used_at" TIMESTAMPTZ;
    CREATE UNIQUE INDEX IF NOT EXISTS "uq_device_tokens_token" ON "device_tokens" ("token");
    CREATE INDEX IF NOT EXISTS "idx_device_tokens_profile_id" ON "device_tokens" ("profile_id");
    CREATE INDEX IF NOT EXISTS "idx_device_tokens_property_id" ON "device_tokens" ("property_id");

    -- --------------------------------------------------------
    -- Table: reservations
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "reservations" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "room_id" INTEGER,
      "room_type" TEXT,
      "first_name" TEXT,
      "last_name" TEXT,
      "check_in_date" TEXT,
      "check_out_date" TEXT,
      "notes" TEXT DEFAULT ''::text,
      "guest_id_card_number" TEXT DEFAULT ''::text,
      "guest_phone" TEXT DEFAULT ''::text,
      "job_title" TEXT DEFAULT ''::text,
      "department" TEXT DEFAULT ''::text,
      "status" TEXT DEFAULT 'UPCOMING'::text,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "nationality" TEXT DEFAULT ''::text,
      "gender" TEXT DEFAULT ''::text,
      "profile_code" TEXT DEFAULT ''::text,
      "level" TEXT DEFAULT ''::text,
      "bed_number" TEXT,
      "employment_type" TEXT DEFAULT 'INTERNAL'::text,
      "company_name" TEXT DEFAULT ''::text
    );

    -- Ensure all columns exist
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "room_type" TEXT;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "first_name" TEXT;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "last_name" TEXT;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "check_in_date" TEXT;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "check_out_date" TEXT;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "notes" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "guest_id_card_number" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "guest_phone" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "job_title" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "department" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'UPCOMING'::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "nationality" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "gender" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "profile_code" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "level" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "bed_number" TEXT;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "employment_type" TEXT DEFAULT 'INTERNAL'::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "company_name" TEXT DEFAULT ''::text;
    ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "employee_code" TEXT NOT NULL DEFAULT ''::text;

    -- --------------------------------------------------------
    -- Table: room_beds
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_beds" (
      "id" SERIAL PRIMARY KEY,
      "room_id" INTEGER,
      "bed_number" INTEGER,
      "bed_type" TEXT,
      "status" TEXT DEFAULT 'AVAILABLE'::text,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "room_beds" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "room_beds" ADD COLUMN IF NOT EXISTS "bed_number" INTEGER;
    ALTER TABLE "room_beds" ADD COLUMN IF NOT EXISTS "bed_type" TEXT;
    ALTER TABLE "room_beds" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'AVAILABLE'::text;
    ALTER TABLE "room_beds" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "room_beds" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: room_import_history
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_import_history" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "building_id" INTEGER,
      "file_name" TEXT,
      "uploaded_by" INTEGER,
      "uploaded_by_name" TEXT,
      "upload_date" TIMESTAMPTZ DEFAULT now(),
      "import_mode" TEXT DEFAULT 'create_update'::text,
      "total_rows" INTEGER DEFAULT 0,
      "created_rows" INTEGER DEFAULT 0,
      "updated_rows" INTEGER DEFAULT 0,
      "failed_rows" INTEGER DEFAULT 0,
      "status" TEXT DEFAULT 'COMPLETED'::text,
      "errors" JSONB DEFAULT '[]'::jsonb,
      "warnings" JSONB DEFAULT '[]'::jsonb,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "building_id" INTEGER;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "file_name" TEXT;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "uploaded_by" INTEGER;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "uploaded_by_name" TEXT;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "upload_date" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "import_mode" TEXT DEFAULT 'create_update'::text;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "total_rows" INTEGER DEFAULT 0;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "created_rows" INTEGER DEFAULT 0;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "updated_rows" INTEGER DEFAULT 0;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "failed_rows" INTEGER DEFAULT 0;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'COMPLETED'::text;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "errors" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "warnings" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "room_import_history" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: room_import_jobs
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_import_jobs" (
      "id" SERIAL PRIMARY KEY,
      "status" TEXT DEFAULT 'pending'::text,
      "total_rooms" INTEGER DEFAULT 0,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "room_import_jobs" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'pending'::text;
    ALTER TABLE "room_import_jobs" ADD COLUMN IF NOT EXISTS "total_rooms" INTEGER DEFAULT 0;
    ALTER TABLE "room_import_jobs" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: room_import_templates
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_import_templates" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "name" TEXT,
      "description" TEXT,
      "column_mapping" JSONB,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "room_import_templates" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "room_import_templates" ADD COLUMN IF NOT EXISTS "name" TEXT;
    ALTER TABLE "room_import_templates" ADD COLUMN IF NOT EXISTS "description" TEXT;
    ALTER TABLE "room_import_templates" ADD COLUMN IF NOT EXISTS "column_mapping" JSONB;
    ALTER TABLE "room_import_templates" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "room_import_templates" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: room_keys
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_keys" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "assignment_id" INTEGER,
      "room_id" INTEGER,
      "lock_id" INTEGER,
      "profile_id" INTEGER,
      "card_number" TEXT,
      "card_type" TEXT DEFAULT 'guest'::text,
      "issued_by" INTEGER,
      "issued_at" TIMESTAMPTZ DEFAULT now(),
      "expires_at" TIMESTAMPTZ,
      "revoked_at" TIMESTAMPTZ,
      "revoked_by" INTEGER,
      "status" TEXT DEFAULT 'active'::text,
      "notes" TEXT
    );

    -- Ensure all columns exist
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "assignment_id" INTEGER;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "lock_id" INTEGER;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "card_number" TEXT;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "card_type" TEXT DEFAULT 'guest'::text;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "issued_by" INTEGER;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "issued_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "revoked_at" TIMESTAMPTZ;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "revoked_by" INTEGER;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'active'::text;
    ALTER TABLE "room_keys" ADD COLUMN IF NOT EXISTS "notes" TEXT;

    -- --------------------------------------------------------
    -- Table: room_locks
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_locks" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "room_id" INTEGER,
      "lock_number" TEXT,
      "protocol" TEXT DEFAULT 'mifare'::text,
      "status" TEXT DEFAULT 'active'::text,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "lock_number" TEXT;
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "protocol" TEXT DEFAULT 'mifare'::text;
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'active'::text;
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "lock_model" TEXT;
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "encoder_id" INTEGER;
    ALTER TABLE "room_locks" ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMPTZ;

    -- --------------------------------------------------------
    -- Table: rooms
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "rooms" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "building_id" INTEGER,
      "floor_id" INTEGER,
      "room_number" TEXT,
      "room_type" TEXT DEFAULT 'single'::text,
      "capacity" INTEGER DEFAULT 1,
      "current_occupancy" INTEGER DEFAULT 0,
      "status" TEXT DEFAULT 'available'::text,
      "gender" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "view" TEXT,
      "bed_type" TEXT,
      "classification" TEXT,
      "separator_door" BOOLEAN DEFAULT false,
      "size" TEXT,
      "size_sqm" INTEGER,
      "features" TEXT,
      "features_list" JSONB DEFAULT '[]'::jsonb,
      "notes" TEXT DEFAULT ''::text,
      "is_active" BOOLEAN DEFAULT true,
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "building_id" INTEGER;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "floor_id" INTEGER;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "room_number" TEXT;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "room_type" TEXT DEFAULT 'single'::text;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "capacity" INTEGER DEFAULT 1;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "current_occupancy" INTEGER DEFAULT 0;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'available'::text;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "gender" TEXT;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "view" TEXT;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "bed_type" TEXT;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "classification" TEXT;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "separator_door" BOOLEAN DEFAULT false;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "size" TEXT;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "size_sqm" INTEGER;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "features" TEXT;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "features_list" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "notes" TEXT DEFAULT ''::text;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN DEFAULT true;
    ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: room_inventory
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_inventory" (
      "id" SERIAL PRIMARY KEY,
      "room_id" INTEGER NOT NULL REFERENCES "rooms"("id") ON DELETE CASCADE,
      "item_name" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'electronics',
      "quantity" INTEGER NOT NULL DEFAULT 1,
      "condition" TEXT NOT NULL DEFAULT 'good',
      "barcode" TEXT,
      "serial_number" TEXT,
      "model_number" TEXT,
      "last_inspected_at" TIMESTAMPTZ,
      "inspected_by" TEXT,
      "notes" TEXT,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "item_name" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'electronics';
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "quantity" INTEGER DEFAULT 1;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "condition" TEXT DEFAULT 'good';
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "barcode" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "serial_number" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "model_number" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "last_inspected_at" TIMESTAMPTZ;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "inspected_by" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "notes" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: settings
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "settings" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "system_name" TEXT DEFAULT 'Sunrise Staff Housing'::text,
      "system_logo" TEXT,
      "default_language" TEXT DEFAULT 'en'::text,
      "primary_color" TEXT DEFAULT '#0F2A44'::text,
      "sidebar_color" TEXT DEFAULT '#1e293b'::text,
      "button_color" TEXT DEFAULT '#C9A24D'::text,
      "departure_alerts_enabled" BOOLEAN DEFAULT true,
      "departure_alert_threshold" INTEGER DEFAULT 3,
      "report_footer" TEXT DEFAULT 'Generated by Sunrise Housing System'::text,
      "updated_at" TIMESTAMPTZ DEFAULT now(),
      "portal_contact_email" TEXT,
      "portal_contact_phone" TEXT,
      "portal_contact_ext" TEXT,
      "password_min_length" INTEGER NOT NULL DEFAULT 8,
      "password_require_uppercase" BOOLEAN NOT NULL DEFAULT TRUE,
      "password_require_lowercase" BOOLEAN NOT NULL DEFAULT TRUE,
      "password_require_number" BOOLEAN NOT NULL DEFAULT TRUE,
      "password_require_symbol" BOOLEAN NOT NULL DEFAULT FALSE,
      "password_expiry_days" INTEGER NOT NULL DEFAULT 90,
      "password_history_count" INTEGER NOT NULL DEFAULT 5,
      "lockout_threshold" INTEGER NOT NULL DEFAULT 5,
      "lockout_duration_minutes" INTEGER NOT NULL DEFAULT 15
    );

    -- Ensure all columns exist
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "system_name" TEXT DEFAULT 'Sunrise Staff Housing'::text;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "system_logo" TEXT;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "default_language" TEXT DEFAULT 'en'::text;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "primary_color" TEXT DEFAULT '#0F2A44'::text;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "sidebar_color" TEXT DEFAULT '#1e293b'::text;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "button_color" TEXT DEFAULT '#C9A24D'::text;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "departure_alerts_enabled" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "departure_alert_threshold" INTEGER DEFAULT 3;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "report_footer" TEXT DEFAULT 'Generated by Sunrise Housing System'::text;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "maintenance_report_enabled" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "maintenance_report_emails" TEXT;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_report_enabled" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_report_emails" TEXT;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "maintenance_report_lang" TEXT NOT NULL DEFAULT 'en';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "maintenance_report_hour" INTEGER NOT NULL DEFAULT 22;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "maintenance_report_minute" INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "maintenance_report_last_sent" TEXT;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_report_lang" TEXT NOT NULL DEFAULT 'en';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_report_hour" INTEGER NOT NULL DEFAULT 21;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_report_minute" INTEGER NOT NULL DEFAULT 30;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_report_last_sent" TEXT;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "maintenance_escalation_enabled" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "maintenance_escalation_hours" INTEGER NOT NULL DEFAULT 12;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "whatsapp_safety_level" TEXT NOT NULL DEFAULT 'balanced';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "portal_contact_email" TEXT;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "portal_contact_phone" TEXT;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "portal_contact_ext" TEXT;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "password_min_length" INTEGER NOT NULL DEFAULT 8;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "password_require_uppercase" BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "password_require_lowercase" BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "password_require_number" BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "password_require_symbol" BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "password_expiry_days" INTEGER NOT NULL DEFAULT 90;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "password_history_count" INTEGER NOT NULL DEFAULT 5;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "lockout_threshold" INTEGER NOT NULL DEFAULT 5;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "require_two_factor_roles" TEXT NOT NULL DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "lockout_duration_minutes" INTEGER NOT NULL DEFAULT 15;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_0_capacity" INTEGER DEFAULT 1;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_1_capacity" INTEGER DEFAULT 1;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_2_capacity" INTEGER DEFAULT 2;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_3_capacity" INTEGER DEFAULT 3;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_4_capacity" INTEGER DEFAULT 4;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_5_capacity" INTEGER DEFAULT 5;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_6_capacity" INTEGER DEFAULT 6;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_0_allow_entire" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_1_allow_entire" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_2_allow_entire" BOOLEAN DEFAULT false;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_5_allow_entire" BOOLEAN DEFAULT false;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_level_6_allow_entire" BOOLEAN DEFAULT false;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "custom_level_rules" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "job_level_policies" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_department_clustering" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_strict_department_segregation" BOOLEAN DEFAULT false;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_strict_gender_segregation" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_strict_family_segregation" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_adaptive_learning" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "policy_require_exception_approval" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "visit_max_nights" INTEGER DEFAULT 7;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "visit_max_visits_per_year" INTEGER DEFAULT 2;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "visit_min_service_months" INTEGER DEFAULT 6;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "visit_cooldown_days" INTEGER DEFAULT 90;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "visit_require_national_id" BOOLEAN DEFAULT true;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "curfew_enabled" BOOLEAN DEFAULT false;
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "curfew_time" TEXT DEFAULT '23:00';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_rules_text" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "family_visit_policy_text" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_policy_text" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hr_contact_1_name" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hr_contact_1_title" TEXT DEFAULT 'HR Manager';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hr_contact_1_phone" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hr_contact_1_email" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hr_contact_2_name" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hr_contact_2_title" TEXT DEFAULT 'Assistant HR Manager';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hr_contact_2_phone" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hr_contact_2_email" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_manager_1_name" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_manager_1_title" TEXT DEFAULT 'Housing Manager';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_manager_1_phone" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_manager_1_email" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_manager_2_name" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_manager_2_title" TEXT DEFAULT 'Assistant Housing Manager';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_manager_2_phone" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "housing_manager_2_email" TEXT DEFAULT '';
    ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "hosting_request_signature_policy" JSONB DEFAULT '[]'::jsonb;

    -- --------------------------------------------------------
    -- Table: survey_item_responses
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "survey_item_responses" (
      "id" SERIAL PRIMARY KEY,
      "template_id" INTEGER,
      "profile_id" INTEGER,
      "item_id" INTEGER,
      "rating_value" REAL,
      "text_value" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "template_id" INTEGER;
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "survey_item_responses" ALTER COLUMN "profile_id" DROP NOT NULL;
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "item_id" INTEGER;
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "rating_value" REAL;
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "text_value" TEXT;
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'portal';
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "department" TEXT;
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "respondent_key" TEXT;
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "na" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "survey_item_responses" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: survey_items
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "survey_items" (
      "id" SERIAL PRIMARY KEY,
      "template_id" INTEGER,
      "title_ar" TEXT,
      "title_en" TEXT,
      "type" TEXT DEFAULT 'rating'::text,
      "required" BOOLEAN DEFAULT true,
      "order_index" INTEGER DEFAULT 0,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "template_id" INTEGER;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "title_ar" TEXT;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "title_en" TEXT;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "type" TEXT DEFAULT 'rating'::text;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "required" BOOLEAN DEFAULT true;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "section_ar" TEXT;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "section_en" TEXT;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "allow_na" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "order_index" INTEGER DEFAULT 0;
    ALTER TABLE "survey_items" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: survey_responses
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "survey_responses" (
      "id" SERIAL PRIMARY KEY,
      "survey_id" INTEGER,
      "profile_id" INTEGER,
      "rating" REAL,
      "comment" TEXT,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "survey_responses" ADD COLUMN IF NOT EXISTS "survey_id" INTEGER;
    ALTER TABLE "survey_responses" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "survey_responses" ADD COLUMN IF NOT EXISTS "rating" REAL;
    ALTER TABLE "survey_responses" ADD COLUMN IF NOT EXISTS "comment" TEXT;
    ALTER TABLE "survey_responses" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: surveys
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "surveys" (
      "id" SERIAL PRIMARY KEY,
      "title_ar" TEXT,
      "title_en" TEXT,
      "description_ar" TEXT,
      "description_en" TEXT,
      "category" TEXT DEFAULT 'general'::text,
      "department" TEXT,
      "status" TEXT DEFAULT 'active'::text,
      "created_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "surveys" ADD COLUMN IF NOT EXISTS "title_ar" TEXT;
    ALTER TABLE "surveys" ADD COLUMN IF NOT EXISTS "title_en" TEXT;
    ALTER TABLE "surveys" ADD COLUMN IF NOT EXISTS "description_ar" TEXT;
    ALTER TABLE "surveys" ADD COLUMN IF NOT EXISTS "description_en" TEXT;
    ALTER TABLE "surveys" ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'general'::text;
    ALTER TABLE "surveys" ADD COLUMN IF NOT EXISTS "department" TEXT;
    ALTER TABLE "surveys" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'active'::text;
    ALTER TABLE "surveys" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: user_mfa (two-step verification; used in public)
    CREATE TABLE IF NOT EXISTS "user_mfa" (
      "user_id" INTEGER PRIMARY KEY,
      "secret_enc" TEXT,
      "pending_secret_enc" TEXT,
      "enabled" BOOLEAN NOT NULL DEFAULT false,
      "recovery_hashes" TEXT[] NOT NULL DEFAULT '{}',
      "last_used_step" BIGINT,
      "enabled_at" TIMESTAMPTZ,
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Table: user_sessions
    -- --------------------------------------------------------
    -- Global app-wide key/value config (public only; e.g. the shared VAPID keys)
    CREATE TABLE IF NOT EXISTS "app_config" (
      "key" TEXT PRIMARY KEY,
      "value" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS "user_sessions" (
      "sid" VARCHAR(255),
      "sess" JSONB,
      "expire" TIMESTAMP
    );

    -- Ensure all columns exist
    ALTER TABLE "user_sessions" ADD COLUMN IF NOT EXISTS "sid" VARCHAR(255);
    ALTER TABLE "user_sessions" ADD COLUMN IF NOT EXISTS "sess" JSONB;
    ALTER TABLE "user_sessions" ADD COLUMN IF NOT EXISTS "expire" TIMESTAMP;

    -- --------------------------------------------------------
    -- Table: user_signatures
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "user_signatures" (
      "id" SERIAL PRIMARY KEY,
      "user_id" INTEGER,
      "signature_image_url" TEXT,
      "uploaded_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Ensure all columns exist
    ALTER TABLE "user_signatures" ADD COLUMN IF NOT EXISTS "user_id" INTEGER;
    ALTER TABLE "user_signatures" ADD COLUMN IF NOT EXISTS "signature_image_url" TEXT;
    ALTER TABLE "user_signatures" ADD COLUMN IF NOT EXISTS "uploaded_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "user_signatures" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: users
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "users" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "username" TEXT,
      "password_hash" TEXT,
      "roles" TEXT[] DEFAULT '{}'::text[],
      "permissions" TEXT[] DEFAULT '{}'::text[],
      "status" TEXT DEFAULT 'active'::text,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "property_ids" TEXT[] DEFAULT '{}'::integer[],
      "photo_url" TEXT,
      "last_login_at" TIMESTAMPTZ,
      "updated_at" TIMESTAMPTZ DEFAULT now(),
      "email" TEXT,
      "phone" TEXT,
      "department" TEXT,
      "job_title" TEXT,
      "failed_login_attempts" INTEGER DEFAULT 0,
      "locked_until" TIMESTAMPTZ,
      "password_changed_at" TIMESTAMPTZ,
      "last_property_id" INTEGER
    );

    -- Ensure all columns exist
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "username" TEXT;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_hash" TEXT;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "roles" TEXT[] DEFAULT '{}'::text[];
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "permissions" TEXT[] DEFAULT '{}'::text[];
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "denied_permissions" TEXT[] DEFAULT '{}'::text[];
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "permission_scopes" JSONB DEFAULT '{}'::jsonb;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'active'::text;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "property_ids" TEXT[] DEFAULT '{}'::integer[];
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "photo_url" TEXT;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_login_at" TIMESTAMPTZ;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email" TEXT;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "phone" TEXT;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "department" TEXT;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "job_title" TEXT;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "failed_login_attempts" INTEGER DEFAULT 0;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "locked_until" TIMESTAMPTZ;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_changed_at" TIMESTAMPTZ;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_property_id" INTEGER;
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role_template_id" INTEGER;
    CREATE TABLE IF NOT EXISTS "role_templates" (
      "id" SERIAL PRIMARY KEY,
      "key" TEXT NOT NULL UNIQUE,
      "name_ar" TEXT NOT NULL,
      "name_en" TEXT NOT NULL,
      "permissions" TEXT[] NOT NULL DEFAULT '{}',
      "is_system" BOOLEAN NOT NULL DEFAULT false,
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- --------------------------------------------------------
    -- Table: permission_upgrades
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "permission_upgrades" (
      "name" TEXT PRIMARY KEY,
      "applied_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- --------------------------------------------------------
    -- Table: permission_upgrade_snapshots
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "permission_upgrade_snapshots" (
      "upgrade" TEXT NOT NULL,
      "kind" TEXT NOT NULL,
      "record_id" INTEGER NOT NULL,
      "permissions" TEXT[],
      "denied_permissions" TEXT[],
      "permission_scopes" JSONB,
      PRIMARY KEY ("upgrade", "kind", "record_id")
    );

    -- --------------------------------------------------------
    -- Table: ws_sessions
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "ws_sessions" (
      "id" SERIAL PRIMARY KEY,
      "user_id" INTEGER,
      "property_id" INTEGER,
      "session_key" TEXT,
      "connected_at" TIMESTAMPTZ DEFAULT now(),
      "last_ping_at" TIMESTAMPTZ DEFAULT now(),
      "server_node" TEXT,
      "is_active" BOOLEAN DEFAULT true
    );

    -- Ensure all columns exist
    ALTER TABLE "ws_sessions" ADD COLUMN IF NOT EXISTS "user_id" INTEGER;
    ALTER TABLE "ws_sessions" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "ws_sessions" ADD COLUMN IF NOT EXISTS "session_key" TEXT;
    ALTER TABLE "ws_sessions" ADD COLUMN IF NOT EXISTS "connected_at" TIMESTAMPTZ DEFAULT now();
    -- --------------------------------------------------------
    -- Table: room_inventory
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_inventory" (
      "id" SERIAL PRIMARY KEY,
      "room_id" INTEGER NOT NULL,
      "item_name" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'electronics',
      "quantity" INTEGER NOT NULL DEFAULT 1,
      "condition" TEXT NOT NULL DEFAULT 'good',
      "barcode" TEXT,
      "serial_number" TEXT,
      "model_number" TEXT,
      "last_inspected_at" TIMESTAMPTZ,
      "inspected_by" TEXT,
      "notes" TEXT,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "room_id" INTEGER;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "item_name" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "category" TEXT DEFAULT 'electronics';
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "quantity" INTEGER DEFAULT 1;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "condition" TEXT DEFAULT 'good';
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "barcode" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "serial_number" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "model_number" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "last_inspected_at" TIMESTAMPTZ;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "inspected_by" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "notes" TEXT;
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "room_inventory" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    -- --------------------------------------------------------
    -- Table: portal_feedback & comments
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "portal_feedback" (
      "id" SERIAL PRIMARY KEY,
      "content_type" TEXT NOT NULL,
      "content_id" INTEGER NOT NULL,
      "profile_id" INTEGER NOT NULL,
      "rating" REAL,
      "comment" TEXT,
      "helpful" TEXT,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS "portal_comments" (
      "id" SERIAL PRIMARY KEY,
      "content_type" TEXT NOT NULL,
      "content_id" INTEGER NOT NULL,
      "profile_id" INTEGER NOT NULL,
      "text" TEXT NOT NULL,
      "parent_comment_id" INTEGER,
      "likes_count" INTEGER NOT NULL DEFAULT 0,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS "portal_comment_likes" (
      "id" SERIAL PRIMARY KEY,
      "comment_id" INTEGER NOT NULL,
      "profile_id" INTEGER NOT NULL,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- ========================================================
    -- CONSTRAINTS & DATA CLEANING
    -- ========================================================

    -- Profiles status & gender & employment_type
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'profiles') THEN
      UPDATE profiles SET gender = 'M' 
        WHERE gender IS NULL OR gender = '' OR lower(gender) IN ('m', 'male', 'ذكر');
      UPDATE profiles SET gender = 'F' 
        WHERE lower(gender) IN ('f', 'female', 'أنثى', 'انثى');
      UPDATE profiles SET gender = 'M' 
        WHERE gender NOT IN ('M', 'F', 'OTHER');

      UPDATE profiles SET status = 'UNASSIGNED' 
        WHERE status IS NULL OR status = '' OR status NOT IN ('UNASSIGNED', 'IN_HOUSE', 'CHECKED_OUT', 'VACATION', 'ACTIVE', 'INACTIVE', 'TERMINATED', 'PENDING', 'LEFT');

      UPDATE profiles SET employment_type = 'INTERNAL' 
        WHERE employment_type IS NULL OR employment_type = '' OR employment_type NOT IN ('INTERNAL', 'THIRD_PARTY', 'CONTRACTOR', 'GUEST', 'TEMPORARY');

      ALTER TABLE profiles DROP CONSTRAINT IF EXISTS chk_profiles_status;
      ALTER TABLE profiles ADD CONSTRAINT chk_profiles_status 
        CHECK (status IN ('UNASSIGNED', 'IN_HOUSE', 'CHECKED_OUT', 'VACATION', 'ACTIVE', 'INACTIVE', 'TERMINATED', 'PENDING', 'LEFT', 'TRANSFERRED', 'DEPARTED'));

      ALTER TABLE profiles DROP CONSTRAINT IF EXISTS chk_profiles_gender;
      ALTER TABLE profiles ADD CONSTRAINT chk_profiles_gender 
        CHECK (gender IN ('M', 'F', 'OTHER') OR gender IS NULL);

      ALTER TABLE profiles DROP CONSTRAINT IF EXISTS chk_profiles_employment_type;
      ALTER TABLE profiles ADD CONSTRAINT chk_profiles_employment_type 
        CHECK (employment_type IN ('INTERNAL', 'THIRD_PARTY', 'CONTRACTOR', 'GUEST', 'TEMPORARY'));
    END IF;

    -- Reservations status
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'reservations') THEN
      UPDATE reservations 
        SET status = 'UPCOMING' 
        WHERE status IS NULL OR status = '' OR status NOT IN ('UPCOMING', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW', 'COMPLETED');

      ALTER TABLE reservations DROP CONSTRAINT IF EXISTS chk_reservations_status;
      ALTER TABLE reservations ADD CONSTRAINT chk_reservations_status 
        CHECK (status IN ('UPCOMING', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW', 'COMPLETED'));
    END IF;

    -- Assignments status
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'assignments') THEN
      UPDATE assignments 
        SET status = 'ACTIVE' 
        WHERE status IS NULL OR status = '' OR status NOT IN ('ACTIVE', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED', 'TRANSFERRED', 'MOVED', 'LEFT');

      ALTER TABLE assignments DROP CONSTRAINT IF EXISTS chk_assignments_status;
      ALTER TABLE assignments ADD CONSTRAINT chk_assignments_status 
        CHECK (status IN ('ACTIVE', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED', 'TRANSFERRED', 'MOVED', 'LEFT'));
    END IF;

    -- Rooms status and occupancy
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'rooms') THEN
      UPDATE rooms SET capacity = 1 WHERE capacity IS NULL OR capacity < 1;
      UPDATE rooms SET current_occupancy = 0 WHERE current_occupancy IS NULL OR current_occupancy < 0;
      UPDATE rooms SET status = 'available' 
        WHERE status IS NULL OR status = '' OR status NOT IN ('available', 'occupied', 'dirty', 'occupied_dirty', 'occupied_vacation', 'out_of_service', 'out_of_order');

      ALTER TABLE rooms DROP CONSTRAINT IF EXISTS chk_rooms_capacity;
      ALTER TABLE rooms ADD CONSTRAINT chk_rooms_capacity CHECK (capacity >= 1);

      ALTER TABLE rooms DROP CONSTRAINT IF EXISTS chk_rooms_occupancy;
      ALTER TABLE rooms ADD CONSTRAINT chk_rooms_occupancy CHECK (current_occupancy >= 0);

      ALTER TABLE rooms DROP CONSTRAINT IF EXISTS chk_rooms_status;
      ALTER TABLE rooms ADD CONSTRAINT chk_rooms_status 
        CHECK (status IN ('available', 'occupied', 'dirty', 'occupied_dirty', 'occupied_vacation', 'out_of_service', 'out_of_order', 'room_vacant', 'bed_vacant', 'room_and_bed_vacant', 'inspected', 'in_cleaning'));
    END IF;

    -- Maintenance status and priority
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'maintenance') THEN
      UPDATE maintenance SET status = 'pending' 
        WHERE status IS NULL OR status = '' OR status NOT IN ('open', 'pending', 'in_progress', 'resolved', 'completed', 'cancelled', 'escalated', 'closed');
      UPDATE maintenance SET priority = 'normal' 
        WHERE priority IS NULL OR priority = '' OR priority NOT IN ('low', 'normal', 'medium', 'high', 'urgent', 'emergency', 'LOW', 'MEDIUM', 'HIGH', 'URGENT');

      ALTER TABLE maintenance DROP CONSTRAINT IF EXISTS chk_maintenance_status;
      ALTER TABLE maintenance ADD CONSTRAINT chk_maintenance_status 
        CHECK (status IN ('open', 'pending', 'in_progress', 'resolved', 'completed', 'cancelled', 'escalated', 'closed'));

      ALTER TABLE maintenance DROP CONSTRAINT IF EXISTS chk_maintenance_priority;
      ALTER TABLE maintenance ADD CONSTRAINT chk_maintenance_priority 
        CHECK (priority IN ('low', 'normal', 'medium', 'high', 'urgent', 'emergency', 'LOW', 'MEDIUM', 'HIGH', 'URGENT'));
    END IF;

    -- ========================================================
    -- PERFORMANCE INDEXES
    -- ========================================================
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'rooms') THEN
      CREATE INDEX IF NOT EXISTS idx_rooms_building ON rooms(building_id);
      CREATE INDEX IF NOT EXISTS idx_rooms_building_id ON rooms(building_id);
      CREATE INDEX IF NOT EXISTS idx_rooms_floor ON rooms(floor_id);
      CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);
      CREATE INDEX IF NOT EXISTS idx_rooms_number ON rooms(room_number);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'profiles') THEN
      CREATE INDEX IF NOT EXISTS idx_profiles_profile_id ON profiles(profile_id);
      CREATE INDEX IF NOT EXISTS idx_profiles_national_id ON profiles(national_id);
      CREATE INDEX IF NOT EXISTS idx_profiles_national_id_btree ON profiles(national_id) WHERE national_id IS NOT NULL AND national_id != '';
      CREATE INDEX IF NOT EXISTS idx_profiles_phone ON profiles(phone);
      CREATE INDEX IF NOT EXISTS idx_profiles_department ON profiles(department);
      CREATE INDEX IF NOT EXISTS idx_profiles_status ON profiles(status);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'assignments') THEN
      CREATE INDEX IF NOT EXISTS idx_assignments_profile ON assignments(profile_id);
      CREATE INDEX IF NOT EXISTS idx_assignments_profile_id ON assignments(profile_id);
      CREATE INDEX IF NOT EXISTS idx_assignments_room ON assignments(room_id);
      CREATE INDEX IF NOT EXISTS idx_assignments_room_id ON assignments(room_id);
      CREATE INDEX IF NOT EXISTS idx_assignments_status ON assignments(status);
      CREATE INDEX IF NOT EXISTS idx_assignments_room_status ON assignments(room_id, status);
      CREATE INDEX IF NOT EXISTS idx_assignments_profile_status ON assignments(profile_id, status);
      CREATE INDEX IF NOT EXISTS idx_assignments_profile_status_active ON assignments(profile_id, status) WHERE status = 'ACTIVE';
      CREATE INDEX IF NOT EXISTS idx_assignments_policy_exception ON assignments(has_policy_exception);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'reservations') THEN
      CREATE INDEX IF NOT EXISTS idx_reservations_room_id ON reservations(room_id);
      CREATE INDEX IF NOT EXISTS idx_reservations_status ON reservations(status);
      CREATE INDEX IF NOT EXISTS idx_reservations_check_in ON reservations(check_in_date);
      CREATE INDEX IF NOT EXISTS idx_reservations_room_status ON reservations(room_id, status);
      CREATE INDEX IF NOT EXISTS idx_reservations_checkin_status ON reservations(check_in_date, status);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'maintenance') THEN
      CREATE INDEX IF NOT EXISTS idx_maintenance_status ON maintenance(status);
      CREATE INDEX IF NOT EXISTS idx_maintenance_priority ON maintenance(priority);
      CREATE INDEX IF NOT EXISTS idx_maintenance_room_id ON maintenance(room_id);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'activity_logs') THEN
      CREATE INDEX IF NOT EXISTS idx_activity_logs_timestamp ON activity_logs("timestamp" DESC);
      CREATE INDEX IF NOT EXISTS idx_activity_logs_property_timestamp ON activity_logs(property_id, "timestamp" DESC);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'portal_messages') THEN
      CREATE INDEX IF NOT EXISTS idx_portal_messages_conv ON portal_messages(conversation_id);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'room_inventory') THEN
      CREATE INDEX IF NOT EXISTS idx_room_inventory_room_id ON room_inventory(room_id);
      CREATE INDEX IF NOT EXISTS idx_room_inventory_condition ON room_inventory(condition);
      CREATE INDEX IF NOT EXISTS idx_room_inventory_category ON room_inventory(category);
      CREATE INDEX IF NOT EXISTS idx_room_inventory_room_category ON room_inventory(room_id, category);
    END IF;

    -- --------------------------------------------------------
    -- Table: workers
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "workers" (
      "id" SERIAL PRIMARY KEY,
      "name" TEXT NOT NULL,
      "phone" TEXT NOT NULL DEFAULT '',
      "national_id" TEXT DEFAULT '',
      "specialty" TEXT NOT NULL DEFAULT 'general',
      "status" TEXT NOT NULL DEFAULT 'available',
      "worker_type" TEXT NOT NULL DEFAULT 'internal',
      "company_name" TEXT DEFAULT '',
      "daily_rate" INTEGER DEFAULT 0,
      "notes" TEXT DEFAULT '',
      "profile_id" INTEGER,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "name" TEXT;
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "phone" TEXT DEFAULT '';
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "national_id" TEXT DEFAULT '';
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "specialty" TEXT DEFAULT 'general';
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'available';
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "worker_type" TEXT DEFAULT 'internal';
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "company_name" TEXT DEFAULT '';
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "daily_rate" INTEGER DEFAULT 0;
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "notes" TEXT DEFAULT '';
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    ALTER TABLE "workers" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT now();

    CREATE INDEX IF NOT EXISTS idx_workers_specialty ON workers(specialty);
    CREATE INDEX IF NOT EXISTS idx_workers_status ON workers(status);
    CREATE INDEX IF NOT EXISTS idx_workers_type ON workers(worker_type);
    CREATE INDEX IF NOT EXISTS idx_workers_profile_id ON workers(profile_id);

    -- Ensure maintenance has worker_id and rating columns/indexes
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'maintenance') THEN
      ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS "worker_id" INTEGER;
      CREATE INDEX IF NOT EXISTS idx_maintenance_worker_id ON maintenance(worker_id);
      CREATE INDEX IF NOT EXISTS idx_maintenance_rating ON maintenance(rating);
      CREATE INDEX IF NOT EXISTS idx_maintenance_rated_at ON maintenance(rated_at);
    END IF;

    -- Ensure settings has smtp configuration columns
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'settings') THEN
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS "smtp_host" TEXT;
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS "smtp_port" INTEGER NOT NULL DEFAULT 587;
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS "smtp_secure" BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS "smtp_user" TEXT;
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS "smtp_pass" TEXT;
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS "smtp_from" TEXT;
    END IF;

    -- --------------------------------------------------------
    -- Table: gate_logs
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "gate_logs" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "profile_id" INTEGER,
      "employee_id" VARCHAR(50) NOT NULL,
      "full_name" VARCHAR(255) NOT NULL,
      "department" VARCHAR(100),
      "job_title" VARCHAR(100),
      "room_number" VARCHAR(50),
      "building_name" VARCHAR(100),
      "direction" VARCHAR(10) NOT NULL DEFAULT 'IN',
      "status" VARCHAR(20) NOT NULL DEFAULT 'GRANTED',
      "reason" TEXT,
      "scanned_by" VARCHAR(100) NOT NULL DEFAULT 'Security Officer',
      "scan_method" VARCHAR(50) NOT NULL DEFAULT 'QR_SCAN',
      "notes" TEXT,
      "scanned_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "employee_id" VARCHAR(50);
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "full_name" VARCHAR(255);
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "department" VARCHAR(100);
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "job_title" VARCHAR(100);
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "room_number" VARCHAR(50);
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "building_name" VARCHAR(100);
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "direction" VARCHAR(10) DEFAULT 'IN';
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) DEFAULT 'GRANTED';
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "reason" TEXT;
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "scanned_by" VARCHAR(100) DEFAULT 'Security Officer';
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "scan_method" VARCHAR(50) DEFAULT 'QR_SCAN';
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "notes" TEXT;
    ALTER TABLE "gate_logs" ADD COLUMN IF NOT EXISTS "scanned_at" TIMESTAMPTZ DEFAULT NOW();

    CREATE INDEX IF NOT EXISTS idx_gate_logs_property_id ON gate_logs(property_id);
    CREATE INDEX IF NOT EXISTS idx_gate_logs_profile_id ON gate_logs(profile_id);
    CREATE INDEX IF NOT EXISTS idx_gate_logs_employee_id ON gate_logs(employee_id);
    CREATE INDEX IF NOT EXISTS idx_gate_logs_direction ON gate_logs(direction);
    CREATE INDEX IF NOT EXISTS idx_gate_logs_status ON gate_logs(status);
    CREATE INDEX IF NOT EXISTS idx_gate_logs_scanned_at ON gate_logs(scanned_at);

    -- --------------------------------------------------------
    -- Table: gate_devices
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "gate_devices" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER NOT NULL,
      "name" VARCHAR(120) NOT NULL,
      "device_type" VARCHAR(30) NOT NULL DEFAULT 'BIOMETRIC',
      "vendor" VARCHAR(40) NOT NULL DEFAULT 'GENERIC',
      "serial_number" VARCHAR(120),
      "ip_address" VARCHAR(64),
      "port" INTEGER,
      "direction" VARCHAR(10) NOT NULL DEFAULT 'IN',
      "api_key_hash" TEXT NOT NULL,
      "api_key_prefix" VARCHAR(16),
      "enabled" BOOLEAN NOT NULL DEFAULT TRUE,
      "last_seen_at" TIMESTAMPTZ,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "property_id" INTEGER;
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "name" VARCHAR(120);
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "device_type" VARCHAR(30) DEFAULT 'BIOMETRIC';
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "vendor" VARCHAR(40) DEFAULT 'GENERIC';
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "serial_number" VARCHAR(120);
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "ip_address" VARCHAR(64);
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "port" INTEGER;
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "direction" VARCHAR(10) DEFAULT 'IN';
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "api_key_hash" TEXT;
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "api_key_prefix" VARCHAR(16);
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "enabled" BOOLEAN DEFAULT TRUE;
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMPTZ;
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE "gate_devices" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT NOW();

    CREATE INDEX IF NOT EXISTS idx_gate_devices_property_id ON gate_devices(property_id);
    CREATE INDEX IF NOT EXISTS idx_gate_devices_serial_number ON gate_devices(serial_number);
    CREATE INDEX IF NOT EXISTS idx_gate_devices_enabled ON gate_devices(enabled);

    -- --------------------------------------------------------
    -- Table: property_whatsapp_configs (per tenant)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "property_whatsapp_configs" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "phone_number" TEXT,
      "status" TEXT NOT NULL DEFAULT 'disconnected',
      "qr_code" TEXT,
      "is_auto_send_enabled" BOOLEAN NOT NULL DEFAULT true,
      "welcome_template_ar" TEXT NOT NULL DEFAULT '',
      "welcome_template_en" TEXT NOT NULL DEFAULT '',
      "supervisor_contact" TEXT DEFAULT '',
      "is_reservation_send_enabled" BOOLEAN NOT NULL DEFAULT true,
      "reservation_template_ar" TEXT NOT NULL DEFAULT '',
      "reservation_template_en" TEXT NOT NULL DEFAULT '',
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_prop_wa_config_prop ON "property_whatsapp_configs"("property_id");

    -- --------------------------------------------------------
    -- Table: whatsapp_delivery_logs (per tenant)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "whatsapp_delivery_logs" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "recipient_phone" TEXT NOT NULL,
      "recipient_name" TEXT,
      "message_type" TEXT NOT NULL DEFAULT 'CHECKIN_WELCOME',
      "message_content" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'SENT',
      "error_message" TEXT,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_wa_del_logs_created ON "whatsapp_delivery_logs"("created_at");

    -- --------------------------------------------------------
    -- Table: whatsapp_outbox_queue (per tenant)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "whatsapp_outbox_queue" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "recipient_phone" TEXT NOT NULL,
      "recipient_name" TEXT,
      "message_type" TEXT NOT NULL DEFAULT 'CHECKIN_WELCOME',
      "message_content" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'PENDING',
      "retry_count" INTEGER NOT NULL DEFAULT 0,
      "last_error" TEXT,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "processed_at" TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_wa_outbox_status ON "whatsapp_outbox_queue"("status");
    CREATE INDEX IF NOT EXISTS idx_tenant_wa_outbox_created_at ON "whatsapp_outbox_queue"("created_at");
    ALTER TABLE "whatsapp_outbox_queue" ADD COLUMN IF NOT EXISTS "next_attempt_at" TIMESTAMPTZ;

    -- Table: whatsapp_opt_outs (numbers that replied 0 / STOP)
    CREATE TABLE IF NOT EXISTS "whatsapp_opt_outs" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER NOT NULL,
      "phone" TEXT NOT NULL,
      "source" TEXT NOT NULL DEFAULT 'reply',
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_wa_opt_outs_prop_phone ON "whatsapp_opt_outs"("property_id", "phone");

    -- --------------------------------------------------------
    -- Table: room_import_jobs (per tenant)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "room_import_jobs" (
      "id" SERIAL PRIMARY KEY,
      "status" TEXT NOT NULL DEFAULT 'pending',
      "total_rooms" INTEGER NOT NULL DEFAULT 0,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- --------------------------------------------------------
    -- Table: ws_sessions (per tenant)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "ws_sessions" (
      "id" SERIAL PRIMARY KEY,
      "user_id" INTEGER,
      "property_id" INTEGER,
      "session_key" TEXT NOT NULL,
      "connected_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "last_ping_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "server_node" TEXT,
      "is_active" BOOLEAN NOT NULL DEFAULT true
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_ws_sessions_user ON "ws_sessions"("user_id");
    CREATE INDEX IF NOT EXISTS idx_tenant_ws_sessions_prop ON "ws_sessions"("property_id");
    CREATE INDEX IF NOT EXISTS idx_tenant_ws_sessions_active ON "ws_sessions"("is_active");

    -- --------------------------------------------------------
    -- Table: custom_report_templates (per tenant)
    -- --------------------------------------------------------
    CREATE TABLE IF NOT EXISTS "custom_report_templates" (
      "id" SERIAL PRIMARY KEY,
      "property_id" INTEGER,
      "name" TEXT NOT NULL,
      "name_en" TEXT,
      "data_source" TEXT NOT NULL DEFAULT 'in_house',
      "columns" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "filters" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "layout_options" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "created_by" INTEGER,
      "created_at" TIMESTAMPTZ DEFAULT now(),
      "updated_at" TIMESTAMPTZ DEFAULT now()
    );

    -- Clean duplicate/redundant indexes to optimize database performance
    EXECUTE 'DROP INDEX IF EXISTS ' || quote_ident(target_schema) || '.assignments_profile_id_idx';
    EXECUTE 'DROP INDEX IF EXISTS ' || quote_ident(target_schema) || '.idx_assignments_profile';
    EXECUTE 'DROP INDEX IF EXISTS ' || quote_ident(target_schema) || '.assignments_room_id_idx';
    EXECUTE 'DROP INDEX IF EXISTS ' || quote_ident(target_schema) || '.idx_assignments_room';
    EXECUTE 'DROP INDEX IF EXISTS ' || quote_ident(target_schema) || '.idx_rooms_building';
    EXECUTE 'DROP INDEX IF EXISTS ' || quote_ident(target_schema) || '.rooms_building_id_idx';
    EXECUTE 'DROP INDEX IF EXISTS ' || quote_ident(target_schema) || '.profiles_national_id_idx';
    EXECUTE 'DROP INDEX IF EXISTS ' || quote_ident(target_schema) || '.profiles_profile_id_idx';


    -- ========================================================
    -- Front office and ERP modules (rates, folios, end of day, suppliers,
    -- procurement, inventory, club memberships, sports, restaurant, HR,
    -- accounting). Mirrors TENANT_MIGRATIONS in
    -- artifacts/api-server/src/lib/migrations/tenant-migrations.ts.
    -- ========================================================

    -- tenant.rate_plans
    CREATE TABLE IF NOT EXISTS rate_plans (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name_en TEXT NOT NULL,
            name_ar TEXT NOT NULL DEFAULT '',
            currency TEXT NOT NULL DEFAULT 'EGP',
            pricing_mode TEXT NOT NULL DEFAULT 'nightly',
            base_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            tax_percent NUMERIC(6,3) NOT NULL DEFAULT 0,
            included_adults INTEGER NOT NULL DEFAULT 1,
            extra_adult_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            valid_from TEXT NOT NULL DEFAULT '',
            valid_to TEXT NOT NULL DEFAULT '',
            is_active BOOLEAN NOT NULL DEFAULT true,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_rate_plans_code ON rate_plans (code);
          CREATE INDEX IF NOT EXISTS idx_rate_plans_active ON rate_plans (is_active);

    -- tenant.rate_plan_prices
    CREATE TABLE IF NOT EXISTS rate_plan_prices (
            id SERIAL PRIMARY KEY,
            rate_plan_id INTEGER NOT NULL REFERENCES rate_plans(id) ON DELETE CASCADE,
            room_type TEXT NOT NULL,
            amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_rate_plan_prices_type ON rate_plan_prices (rate_plan_id, room_type);

    -- tenant.rate_seasons
    CREATE TABLE IF NOT EXISTS rate_seasons (
            id SERIAL PRIMARY KEY,
            rate_plan_id INTEGER NOT NULL REFERENCES rate_plans(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            multiplier NUMERIC(6,3) NOT NULL DEFAULT 1,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_rate_seasons_plan ON rate_seasons (rate_plan_id);

    -- tenant.folios
    CREATE TABLE IF NOT EXISTS folios (
            id SERIAL PRIMARY KEY,
            stay_type TEXT NOT NULL DEFAULT 'in_house',
            profile_id INTEGER,
            reservation_id INTEGER,
            room_id INTEGER,
            room_type TEXT NOT NULL DEFAULT '',
            guest_name TEXT NOT NULL,
            rate_plan_id INTEGER REFERENCES rate_plans(id) ON DELETE SET NULL,
            check_in_date TEXT NOT NULL,
            check_out_date TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'open',
            currency TEXT NOT NULL DEFAULT 'EGP',
            opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            opened_by TEXT,
            closed_at TIMESTAMPTZ,
            closed_by TEXT,
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_folios_status ON folios (status);
          CREATE INDEX IF NOT EXISTS idx_folios_room ON folios (room_id);
          CREATE INDEX IF NOT EXISTS idx_folios_checkout ON folios (check_out_date);

    -- tenant.folio_postings
    CREATE TABLE IF NOT EXISTS folio_postings (
            id SERIAL PRIMARY KEY,
            folio_id INTEGER NOT NULL REFERENCES folios(id) ON DELETE CASCADE,
            business_date TEXT NOT NULL,
            kind TEXT NOT NULL,
            code TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
            unit_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            amount NUMERIC(12,2) NOT NULL,
            method TEXT,
            reference TEXT,
            source TEXT NOT NULL DEFAULT 'manual',
            voided_at TIMESTAMPTZ,
            voided_by TEXT,
            created_by TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_folio_postings_folio ON folio_postings (folio_id);
          CREATE INDEX IF NOT EXISTS idx_folio_postings_date ON folio_postings (business_date);
          CREATE UNIQUE INDEX IF NOT EXISTS uq_folio_postings_night
            ON folio_postings (folio_id, business_date, code)
            WHERE source IN ('rate','tax') AND voided_at IS NULL;

    -- tenant.business_dates
    CREATE TABLE IF NOT EXISTS business_dates (
            id SERIAL PRIMARY KEY,
            business_date TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'open',
            opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            last_closed_at TIMESTAMPTZ,
            last_closed_by TEXT,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_business_dates_current ON business_dates (business_date);

    -- tenant.end_of_day_runs
    CREATE TABLE IF NOT EXISTS end_of_day_runs (
            id SERIAL PRIMARY KEY,
            business_date TEXT NOT NULL,
            closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            closed_by TEXT,
            revenue NUMERIC(12,2) NOT NULL DEFAULT 0,
            tax NUMERIC(12,2) NOT NULL DEFAULT 0,
            payments NUMERIC(12,2) NOT NULL DEFAULT 0,
            adjustments NUMERIC(12,2) NOT NULL DEFAULT 0,
            totals JSONB NOT NULL DEFAULT '{}'::jsonb,
            exceptions JSONB NOT NULL DEFAULT '[]'::jsonb,
            status TEXT NOT NULL DEFAULT 'closed'
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_end_of_day_runs_date ON end_of_day_runs (business_date);

    -- tenant.erp.cost_centers
    CREATE TABLE IF NOT EXISTS cost_centers (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            name_ar TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'active',
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_cost_centers_code ON cost_centers (code);
          CREATE INDEX IF NOT EXISTS idx_cost_centers_status ON cost_centers (status);

    -- tenant.erp.suppliers
    CREATE TABLE IF NOT EXISTS suppliers (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            name_ar TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'general',
            contact_name TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '',
            tax_id TEXT NOT NULL DEFAULT '',
            currency TEXT NOT NULL DEFAULT 'EGP',
            payment_terms_days INTEGER NOT NULL DEFAULT 30,
            cost_center_id INTEGER REFERENCES cost_centers(id) ON DELETE SET NULL,
            status TEXT NOT NULL DEFAULT 'active',
            notes TEXT NOT NULL DEFAULT '',
            created_by_user_id INTEGER,
            created_by_name TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_suppliers_code ON suppliers (code);
          CREATE INDEX IF NOT EXISTS idx_suppliers_status ON suppliers (status);
          CREATE INDEX IF NOT EXISTS idx_suppliers_category ON suppliers (category);
          CREATE INDEX IF NOT EXISTS idx_suppliers_cost_center ON suppliers (cost_center_id);

    -- tenant.erp.purchase_requests
    CREATE TABLE IF NOT EXISTS purchase_requests (
            id SERIAL PRIMARY KEY,
            request_number TEXT,
            title TEXT NOT NULL,
            department TEXT NOT NULL DEFAULT '',
            cost_center_id INTEGER REFERENCES cost_centers(id) ON DELETE SET NULL,
            status TEXT NOT NULL DEFAULT 'draft',
            priority TEXT NOT NULL DEFAULT 'normal',
            needed_by_date TEXT NOT NULL DEFAULT '',
            currency TEXT NOT NULL DEFAULT 'EGP',
            total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            requested_by_user_id INTEGER,
            requested_by_name TEXT NOT NULL DEFAULT '',
            submitted_at TIMESTAMPTZ,
            approved_at TIMESTAMPTZ,
            approved_by_user_id INTEGER,
            approved_by_name TEXT NOT NULL DEFAULT '',
            rejected_at TIMESTAMPTZ,
            rejected_by_user_id INTEGER,
            rejected_by_name TEXT NOT NULL DEFAULT '',
            rejection_reason TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_purchase_requests_number ON purchase_requests (request_number);
          CREATE INDEX IF NOT EXISTS idx_purchase_requests_status ON purchase_requests (status);
          CREATE INDEX IF NOT EXISTS idx_purchase_requests_cost_center ON purchase_requests (cost_center_id);
          CREATE INDEX IF NOT EXISTS idx_purchase_requests_created ON purchase_requests (created_at);

    -- tenant.erp.purchase_request_items
    CREATE TABLE IF NOT EXISTS purchase_request_items (
            id SERIAL PRIMARY KEY,
            request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
            description TEXT NOT NULL,
            unit TEXT NOT NULL DEFAULT 'pcs',
            quantity NUMERIC(12,2) NOT NULL DEFAULT 1,
            unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
            line_total NUMERIC(12,2) NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            sort_order INTEGER NOT NULL DEFAULT 0
          );
          CREATE INDEX IF NOT EXISTS idx_purchase_request_items_request ON purchase_request_items (request_id);

    -- tenant.erp.purchase_orders
    CREATE TABLE IF NOT EXISTS purchase_orders (
            id SERIAL PRIMARY KEY,
            order_number TEXT,
            request_id INTEGER REFERENCES purchase_requests(id) ON DELETE SET NULL,
            supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
            cost_center_id INTEGER REFERENCES cost_centers(id) ON DELETE SET NULL,
            status TEXT NOT NULL DEFAULT 'draft',
            issue_date TEXT NOT NULL DEFAULT '',
            expected_date TEXT NOT NULL DEFAULT '',
            currency TEXT NOT NULL DEFAULT 'EGP',
            subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
            tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            received_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            created_by_user_id INTEGER,
            created_by_name TEXT NOT NULL DEFAULT '',
            issued_at TIMESTAMPTZ,
            issued_by_user_id INTEGER,
            issued_by_name TEXT NOT NULL DEFAULT '',
            cancelled_at TIMESTAMPTZ,
            cancelled_by_user_id INTEGER,
            cancelled_by_name TEXT NOT NULL DEFAULT '',
            cancel_reason TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_purchase_orders_number ON purchase_orders (order_number);
          CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders (status);
          CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier ON purchase_orders (supplier_id);
          CREATE INDEX IF NOT EXISTS idx_purchase_orders_request ON purchase_orders (request_id);
          CREATE INDEX IF NOT EXISTS idx_purchase_orders_created ON purchase_orders (created_at);

    -- tenant.erp.purchase_order_items
    CREATE TABLE IF NOT EXISTS purchase_order_items (
            id SERIAL PRIMARY KEY,
            order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
            request_item_id INTEGER REFERENCES purchase_request_items(id) ON DELETE SET NULL,
            description TEXT NOT NULL,
            unit TEXT NOT NULL DEFAULT 'pcs',
            quantity NUMERIC(12,2) NOT NULL DEFAULT 1,
            unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
            line_total NUMERIC(12,2) NOT NULL DEFAULT 0,
            received_quantity NUMERIC(12,2) NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0
          );
          CREATE INDEX IF NOT EXISTS idx_purchase_order_items_order ON purchase_order_items (order_id);
          CREATE INDEX IF NOT EXISTS idx_purchase_order_items_request_item ON purchase_order_items (request_item_id);

    -- tenant.erp.goods_receipts
    CREATE TABLE IF NOT EXISTS goods_receipts (
            id SERIAL PRIMARY KEY,
            receipt_number TEXT,
            order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
            received_date TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'posted',
            received_by_user_id INTEGER,
            received_by_name TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_goods_receipts_number ON goods_receipts (receipt_number);
          CREATE INDEX IF NOT EXISTS idx_goods_receipts_order ON goods_receipts (order_id);

    -- tenant.erp.goods_receipt_items
    CREATE TABLE IF NOT EXISTS goods_receipt_items (
            id SERIAL PRIMARY KEY,
            receipt_id INTEGER NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
            order_item_id INTEGER NOT NULL REFERENCES purchase_order_items(id) ON DELETE CASCADE,
            quantity_received NUMERIC(12,2) NOT NULL DEFAULT 0,
            condition TEXT NOT NULL DEFAULT 'good',
            notes TEXT NOT NULL DEFAULT ''
          );
          CREATE INDEX IF NOT EXISTS idx_goods_receipt_items_receipt ON goods_receipt_items (receipt_id);
          CREATE INDEX IF NOT EXISTS idx_goods_receipt_items_order_item ON goods_receipt_items (order_item_id);

    -- tenant.erp.supplier_invoices
    CREATE TABLE IF NOT EXISTS supplier_invoices (
            id SERIAL PRIMARY KEY,
            invoice_number TEXT NOT NULL,
            supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
            order_id INTEGER REFERENCES purchase_orders(id) ON DELETE SET NULL,
            invoice_date TEXT NOT NULL DEFAULT '',
            due_date TEXT NOT NULL DEFAULT '',
            currency TEXT NOT NULL DEFAULT 'EGP',
            subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
            tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'recorded',
            notes TEXT NOT NULL DEFAULT '',
            created_by_user_id INTEGER,
            created_by_name TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_supplier_invoices_supplier ON supplier_invoices (supplier_id);
          CREATE INDEX IF NOT EXISTS idx_supplier_invoices_order ON supplier_invoices (order_id);
          CREATE INDEX IF NOT EXISTS idx_supplier_invoices_status ON supplier_invoices (status);

    -- tenant.erp.supplier_invoice_payments
    CREATE TABLE IF NOT EXISTS supplier_invoice_payments (
            id SERIAL PRIMARY KEY,
            invoice_id INTEGER NOT NULL REFERENCES supplier_invoices(id) ON DELETE CASCADE,
            amount NUMERIC(12,2) NOT NULL,
            method TEXT NOT NULL DEFAULT 'bank_transfer',
            reference TEXT NOT NULL DEFAULT '',
            paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            notes TEXT NOT NULL DEFAULT '',
            paid_by_user_id INTEGER,
            paid_by_name TEXT NOT NULL DEFAULT ''
          );
          CREATE INDEX IF NOT EXISTS idx_supplier_invoice_payments_invoice ON supplier_invoice_payments (invoice_id);

    -- tenant.erp.store_locations
    CREATE TABLE IF NOT EXISTS store_locations (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            name_ar TEXT NOT NULL DEFAULT '',
            kind TEXT NOT NULL DEFAULT 'main',
            department TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'active',
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_store_locations_code ON store_locations (code);
          CREATE INDEX IF NOT EXISTS idx_store_locations_status ON store_locations (status);
          CREATE INDEX IF NOT EXISTS idx_store_locations_kind ON store_locations (kind);

    -- tenant.erp.store_items
    CREATE TABLE IF NOT EXISTS store_items (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            name_ar TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'other',
            unit TEXT NOT NULL DEFAULT 'pcs',
            min_level NUMERIC(12,2) NOT NULL DEFAULT 0,
            max_level NUMERIC(12,2) NOT NULL DEFAULT 0,
            unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
            default_location_id INTEGER REFERENCES store_locations(id) ON DELETE SET NULL,
            cost_center_id INTEGER REFERENCES cost_centers(id) ON DELETE SET NULL,
            status TEXT NOT NULL DEFAULT 'active',
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_store_items_code ON store_items (code);
          CREATE INDEX IF NOT EXISTS idx_store_items_status ON store_items (status);
          CREATE INDEX IF NOT EXISTS idx_store_items_category ON store_items (category);
          CREATE INDEX IF NOT EXISTS idx_store_items_location ON store_items (default_location_id);

    -- tenant.erp.stock_moves
    CREATE TABLE IF NOT EXISTS stock_moves (
            id SERIAL PRIMARY KEY,
            move_number TEXT,
            item_id INTEGER NOT NULL REFERENCES store_items(id) ON DELETE RESTRICT,
            location_id INTEGER NOT NULL REFERENCES store_locations(id) ON DELETE RESTRICT,
            kind TEXT NOT NULL,
            quantity NUMERIC(12,2) NOT NULL,
            unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
            value NUMERIC(12,2) NOT NULL DEFAULT 0,
            balance_after NUMERIC(12,2) NOT NULL DEFAULT 0,
            reference_type TEXT NOT NULL DEFAULT 'manual',
            reference_id INTEGER,
            reference_number TEXT NOT NULL DEFAULT '',
            department TEXT NOT NULL DEFAULT '',
            cost_center_id INTEGER REFERENCES cost_centers(id) ON DELETE SET NULL,
            notes TEXT NOT NULL DEFAULT '',
            moved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_by_user_id INTEGER,
            created_by_name TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_moves_number ON stock_moves (move_number);
          CREATE INDEX IF NOT EXISTS idx_stock_moves_item ON stock_moves (item_id);
          CREATE INDEX IF NOT EXISTS idx_stock_moves_location ON stock_moves (location_id);
          CREATE INDEX IF NOT EXISTS idx_stock_moves_kind ON stock_moves (kind);
          CREATE INDEX IF NOT EXISTS idx_stock_moves_moved_at ON stock_moves (moved_at);
          CREATE INDEX IF NOT EXISTS idx_stock_moves_reference ON stock_moves (reference_type, reference_id);

    -- tenant.erp.purchase_order_items.store_item_id
    ALTER TABLE purchase_order_items
            ADD COLUMN IF NOT EXISTS store_item_id INTEGER REFERENCES store_items(id) ON DELETE SET NULL;

    -- tenant.club.memberships
    CREATE TABLE IF NOT EXISTS membership_tiers (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            description_ar TEXT NOT NULL DEFAULT '',
            description_en TEXT NOT NULL DEFAULT '',
            kind TEXT NOT NULL DEFAULT 'individual',
            price NUMERIC(12,2) NOT NULL DEFAULT 0,
            billing_period TEXT NOT NULL DEFAULT 'annual',
            max_family_members INTEGER NOT NULL DEFAULT 0,
            includes_activities BOOLEAN NOT NULL DEFAULT FALSE,
            discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
            freeze_days_per_year INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_membership_tiers_code ON membership_tiers (code);
          CREATE INDEX IF NOT EXISTS idx_membership_tiers_active ON membership_tiers (is_active);

          CREATE TABLE IF NOT EXISTS members (
            id SERIAL PRIMARY KEY,
            member_number TEXT,
            full_name_ar TEXT NOT NULL,
            full_name_en TEXT NOT NULL DEFAULT '',
            member_kind TEXT NOT NULL DEFAULT 'individual',
            phone TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            national_id TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '',
            company_name TEXT NOT NULL DEFAULT '',
            join_date DATE NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            photo_url TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            resident_profile_id INTEGER,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_members_number ON members (member_number);
          CREATE INDEX IF NOT EXISTS idx_members_status ON members (status);
          CREATE INDEX IF NOT EXISTS idx_members_phone ON members (phone);
          CREATE INDEX IF NOT EXISTS idx_members_name ON members (full_name_en);

          CREATE TABLE IF NOT EXISTS member_family (
            id SERIAL PRIMARY KEY,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            full_name_ar TEXT NOT NULL,
            full_name_en TEXT NOT NULL DEFAULT '',
            relation TEXT NOT NULL DEFAULT 'other',
            birth_date DATE,
            national_id TEXT NOT NULL DEFAULT '',
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_member_family_member ON member_family (member_id);

          CREATE TABLE IF NOT EXISTS member_subscriptions (
            id SERIAL PRIMARY KEY,
            subscription_number TEXT,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
            tier_id INTEGER NOT NULL REFERENCES membership_tiers(id) ON DELETE RESTRICT,
            start_date DATE NOT NULL,
            end_date DATE NOT NULL,
            price NUMERIC(12,2) NOT NULL DEFAULT 0,
            paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'active',
            freeze_start DATE,
            freeze_end DATE,
            freeze_reason TEXT NOT NULL DEFAULT '',
            frozen_days_used INTEGER NOT NULL DEFAULT 0,
            renewed_from_id INTEGER,
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_member_subscriptions_number ON member_subscriptions (subscription_number);
          CREATE INDEX IF NOT EXISTS idx_member_subscriptions_member ON member_subscriptions (member_id);
          CREATE INDEX IF NOT EXISTS idx_member_subscriptions_tier ON member_subscriptions (tier_id);
          CREATE INDEX IF NOT EXISTS idx_member_subscriptions_status ON member_subscriptions (status);
          CREATE INDEX IF NOT EXISTS idx_member_subscriptions_end ON member_subscriptions (end_date);

          CREATE TABLE IF NOT EXISTS membership_cards (
            id SERIAL PRIMARY KEY,
            card_number TEXT NOT NULL,
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            subscription_id INTEGER REFERENCES member_subscriptions(id) ON DELETE SET NULL,
            issued_at DATE NOT NULL,
            expires_at DATE NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            replaced_by_card_id INTEGER,
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_membership_cards_number ON membership_cards (card_number);
          CREATE INDEX IF NOT EXISTS idx_membership_cards_member ON membership_cards (member_id);
          CREATE INDEX IF NOT EXISTS idx_membership_cards_status ON membership_cards (status);

    -- tenant.club.sports
    CREATE TABLE IF NOT EXISTS sport_activities (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            description_ar TEXT NOT NULL DEFAULT '',
            description_en TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'fitness',
            coach_name TEXT NOT NULL DEFAULT '',
            coach_profile_id INTEGER,
            venue TEXT NOT NULL DEFAULT '',
            capacity INTEGER NOT NULL DEFAULT 0,
            duration_minutes INTEGER NOT NULL DEFAULT 60,
            member_price NUMERIC(12,2) NOT NULL DEFAULT 0,
            non_member_price NUMERIC(12,2) NOT NULL DEFAULT 0,
            included_in_tiers BOOLEAN NOT NULL DEFAULT FALSE,
            status TEXT NOT NULL DEFAULT 'planned',
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_sport_activities_code ON sport_activities (code);
          CREATE INDEX IF NOT EXISTS idx_sport_activities_status ON sport_activities (status);
          CREATE INDEX IF NOT EXISTS idx_sport_activities_category ON sport_activities (category);

          CREATE TABLE IF NOT EXISTS sport_sessions (
            id SERIAL PRIMARY KEY,
            activity_id INTEGER NOT NULL REFERENCES sport_activities(id) ON DELETE CASCADE,
            day_of_week INTEGER NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            venue TEXT NOT NULL DEFAULT '',
            coach_name TEXT NOT NULL DEFAULT '',
            capacity INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_sport_sessions_activity ON sport_sessions (activity_id);
          CREATE INDEX IF NOT EXISTS idx_sport_sessions_day ON sport_sessions (day_of_week);

          CREATE TABLE IF NOT EXISTS sport_enrollments (
            id SERIAL PRIMARY KEY,
            activity_id INTEGER NOT NULL REFERENCES sport_activities(id) ON DELETE CASCADE,
            member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
            guest_name TEXT NOT NULL DEFAULT '',
            guest_phone TEXT NOT NULL DEFAULT '',
            participant_kind TEXT NOT NULL DEFAULT 'member',
            status TEXT NOT NULL DEFAULT 'enrolled',
            price NUMERIC(12,2) NOT NULL DEFAULT 0,
            paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            enrolled_at DATE NOT NULL,
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_sport_enrollments_activity ON sport_enrollments (activity_id);
          CREATE INDEX IF NOT EXISTS idx_sport_enrollments_member ON sport_enrollments (member_id);
          CREATE INDEX IF NOT EXISTS idx_sport_enrollments_status ON sport_enrollments (status);

          CREATE TABLE IF NOT EXISTS sport_attendance (
            id SERIAL PRIMARY KEY,
            session_id INTEGER NOT NULL REFERENCES sport_sessions(id) ON DELETE CASCADE,
            enrollment_id INTEGER NOT NULL REFERENCES sport_enrollments(id) ON DELETE CASCADE,
            session_date DATE NOT NULL,
            status TEXT NOT NULL DEFAULT 'present',
            marked_by TEXT NOT NULL DEFAULT '',
            marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_sport_attendance_slot ON sport_attendance (session_id, enrollment_id, session_date);
          CREATE INDEX IF NOT EXISTS idx_sport_attendance_date ON sport_attendance (session_date);

    -- tenant.fnb.restaurant
    CREATE TABLE IF NOT EXISTS restaurant_outlets (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT 'restaurant',
            revenue_centre TEXT NOT NULL DEFAULT 'fnb',
            phone TEXT NOT NULL DEFAULT '',
            opening_time TEXT NOT NULL DEFAULT '',
            closing_time TEXT NOT NULL DEFAULT '',
            service_charge_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
            tax_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_restaurant_outlets_code ON restaurant_outlets (code);
          CREATE INDEX IF NOT EXISTS idx_restaurant_outlets_kind ON restaurant_outlets (kind);

          CREATE TABLE IF NOT EXISTS menu_categories (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES restaurant_outlets(id) ON DELETE CASCADE,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_menu_categories_outlet ON menu_categories (outlet_id);

          CREATE TABLE IF NOT EXISTS menu_items (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES restaurant_outlets(id) ON DELETE CASCADE,
            category_id INTEGER REFERENCES menu_categories(id) ON DELETE SET NULL,
            code TEXT NOT NULL,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            description_ar TEXT NOT NULL DEFAULT '',
            description_en TEXT NOT NULL DEFAULT '',
            price NUMERIC(12,2) NOT NULL DEFAULT 0,
            cost NUMERIC(12,2) NOT NULL DEFAULT 0,
            item_kind TEXT NOT NULL DEFAULT 'food',
            store_item_id INTEGER,
            is_available BOOLEAN NOT NULL DEFAULT TRUE,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_items_code ON menu_items (code);
          CREATE INDEX IF NOT EXISTS idx_menu_items_outlet ON menu_items (outlet_id);
          CREATE INDEX IF NOT EXISTS idx_menu_items_category ON menu_items (category_id);

          CREATE TABLE IF NOT EXISTS restaurant_tables (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES restaurant_outlets(id) ON DELETE CASCADE,
            code TEXT NOT NULL,
            seats INTEGER NOT NULL DEFAULT 2,
            status TEXT NOT NULL DEFAULT 'free',
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_restaurant_tables_code ON restaurant_tables (code);
          CREATE INDEX IF NOT EXISTS idx_restaurant_tables_outlet ON restaurant_tables (outlet_id);
          CREATE INDEX IF NOT EXISTS idx_restaurant_tables_status ON restaurant_tables (status);

          CREATE TABLE IF NOT EXISTS restaurant_checks (
            id SERIAL PRIMARY KEY,
            check_number TEXT,
            outlet_id INTEGER NOT NULL REFERENCES restaurant_outlets(id) ON DELETE RESTRICT,
            table_id INTEGER REFERENCES restaurant_tables(id) ON DELETE SET NULL,
            service_kind TEXT NOT NULL DEFAULT 'dine_in',
            guests INTEGER NOT NULL DEFAULT 1,
            member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
            resident_profile_id INTEGER,
            room_label TEXT NOT NULL DEFAULT '',
            waiter_name TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open',
            subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
            discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            service_charge NUMERIC(12,2) NOT NULL DEFAULT 0,
            tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            total NUMERIC(12,2) NOT NULL DEFAULT 0,
            payment_method TEXT NOT NULL DEFAULT '',
            paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            settled_at TIMESTAMPTZ,
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_restaurant_checks_number ON restaurant_checks (check_number);
          CREATE INDEX IF NOT EXISTS idx_restaurant_checks_outlet ON restaurant_checks (outlet_id);
          CREATE INDEX IF NOT EXISTS idx_restaurant_checks_status ON restaurant_checks (status);
          CREATE INDEX IF NOT EXISTS idx_restaurant_checks_member ON restaurant_checks (member_id);
          CREATE INDEX IF NOT EXISTS idx_restaurant_checks_opened ON restaurant_checks (opened_at);

          CREATE TABLE IF NOT EXISTS restaurant_check_items (
            id SERIAL PRIMARY KEY,
            check_id INTEGER NOT NULL REFERENCES restaurant_checks(id) ON DELETE CASCADE,
            menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            quantity NUMERIC(12,3) NOT NULL DEFAULT 1,
            unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
            line_total NUMERIC(12,2) NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_restaurant_check_items_check ON restaurant_check_items (check_id);
          CREATE INDEX IF NOT EXISTS idx_restaurant_check_items_item ON restaurant_check_items (menu_item_id);

    -- tenant.hr.core
    CREATE TABLE IF NOT EXISTS hr_departments (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL DEFAULT '',
      cost_center TEXT NOT NULL DEFAULT '',
      manager_employee_id INTEGER,
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_departments_code ON hr_departments (code);
    CREATE INDEX IF NOT EXISTS idx_hr_departments_active ON hr_departments (is_active);

    CREATE TABLE IF NOT EXISTS hr_employees (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL,
      full_name_ar TEXT NOT NULL,
      full_name_en TEXT NOT NULL DEFAULT '',
      national_id TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      department_id INTEGER REFERENCES hr_departments(id) ON DELETE SET NULL,
      job_title_ar TEXT NOT NULL DEFAULT '',
      job_title_en TEXT NOT NULL DEFAULT '',
      employment_type TEXT NOT NULL DEFAULT 'full_time',
      hire_date DATE NOT NULL,
      end_date DATE,
      base_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
      housing_allowance NUMERIC(12,2) NOT NULL DEFAULT 0,
      transport_allowance NUMERIC(12,2) NOT NULL DEFAULT 0,
      annual_leave_days INTEGER NOT NULL DEFAULT 21,
      status TEXT NOT NULL DEFAULT 'active',
      profile_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_employees_code ON hr_employees (code);
    CREATE INDEX IF NOT EXISTS idx_hr_employees_department ON hr_employees (department_id);
    CREATE INDEX IF NOT EXISTS idx_hr_employees_status ON hr_employees (status);
    CREATE INDEX IF NOT EXISTS idx_hr_employees_name ON hr_employees (full_name_ar);

    -- the personnel file: everything an institution keeps about a person
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS national_id_expiry DATE;
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS birth_date DATE;
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS nationality TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS marital_status TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS phone_secondary TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS personal_email TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS emergency_contact_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS emergency_contact_phone TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS manager_id INTEGER;
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS contract_start_date DATE;
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS contract_end_date DATE;
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS work_permit_number TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS work_permit_expiry DATE;
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS residency_number TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS residency_expiry DATE;
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS bank_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS bank_account_number TEXT NOT NULL DEFAULT '';
    ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS bank_iban TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS idx_hr_employees_manager ON hr_employees (manager_id);

    CREATE TABLE IF NOT EXISTS hr_member_documents (
      id SERIAL PRIMARY KEY,
      employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'other',
      file_name TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT '',
      byte_size INTEGER NOT NULL DEFAULT 0,
      data_url TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      uploaded_by_name TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_hr_member_documents_employee ON hr_member_documents (employee_id);

    CREATE TABLE IF NOT EXISTS hr_contracts (
      id SERIAL PRIMARY KEY,
      employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
      contract_no TEXT NOT NULL,
      contract_type TEXT NOT NULL DEFAULT 'limited',
      start_date DATE NOT NULL,
      end_date DATE,
      basic_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
      allowances NUMERIC(12,2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_contracts_no ON hr_contracts (contract_no);
    CREATE INDEX IF NOT EXISTS idx_hr_contracts_employee ON hr_contracts (employee_id);
    CREATE INDEX IF NOT EXISTS idx_hr_contracts_status ON hr_contracts (status);

    CREATE TABLE IF NOT EXISTS hr_leave_requests (
      id SERIAL PRIMARY KEY,
      employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
      leave_type TEXT NOT NULL DEFAULT 'annual',
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      days INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      decided_by TEXT NOT NULL DEFAULT '',
      decided_at TIMESTAMPTZ,
      decision_note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_hr_leave_employee ON hr_leave_requests (employee_id);
    CREATE INDEX IF NOT EXISTS idx_hr_leave_status ON hr_leave_requests (status);
    CREATE INDEX IF NOT EXISTS idx_hr_leave_start ON hr_leave_requests (start_date);

    CREATE TABLE IF NOT EXISTS hr_attendance (
      id SERIAL PRIMARY KEY,
      employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
      work_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'present',
      check_in TEXT NOT NULL DEFAULT '',
      check_out TEXT NOT NULL DEFAULT '',
      late_minutes INTEGER NOT NULL DEFAULT 0,
      overtime_minutes INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_attendance_employee_day ON hr_attendance (employee_id, work_date);
    CREATE INDEX IF NOT EXISTS idx_hr_attendance_day ON hr_attendance (work_date);

    CREATE TABLE IF NOT EXISTS hr_payroll_runs (
      id SERIAL PRIMARY KEY,
      period TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      employee_count INTEGER NOT NULL DEFAULT 0,
      total_gross NUMERIC(14,2) NOT NULL DEFAULT 0,
      total_deductions NUMERIC(14,2) NOT NULL DEFAULT 0,
      total_net NUMERIC(14,2) NOT NULL DEFAULT 0,
      approved_by TEXT NOT NULL DEFAULT '',
      approved_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_payroll_period ON hr_payroll_runs (period);

    CREATE TABLE IF NOT EXISTS hr_payroll_lines (
      id SERIAL PRIMARY KEY,
      run_id INTEGER NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE CASCADE,
      employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
      employee_name TEXT NOT NULL DEFAULT '',
      basic_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
      allowances NUMERIC(12,2) NOT NULL DEFAULT 0,
      overtime NUMERIC(12,2) NOT NULL DEFAULT 0,
      deductions NUMERIC(12,2) NOT NULL DEFAULT 0,
      net NUMERIC(12,2) NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_payroll_line ON hr_payroll_lines (run_id, employee_id);
    CREATE INDEX IF NOT EXISTS idx_hr_payroll_lines_run ON hr_payroll_lines (run_id);

    -- tenant.accounting.ledger
    CREATE TABLE IF NOT EXISTS gl_accounts (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL DEFAULT '',
      account_type TEXT NOT NULL,
      parent_id INTEGER,
      is_postable BOOLEAN NOT NULL DEFAULT TRUE,
      normal_balance TEXT NOT NULL DEFAULT 'debit',
      cost_center TEXT NOT NULL DEFAULT '',
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_gl_accounts_code ON gl_accounts (code);
    CREATE INDEX IF NOT EXISTS idx_gl_accounts_type ON gl_accounts (account_type);
    CREATE INDEX IF NOT EXISTS idx_gl_accounts_parent ON gl_accounts (parent_id);
    CREATE INDEX IF NOT EXISTS idx_gl_accounts_active ON gl_accounts (is_active);

    CREATE TABLE IF NOT EXISTS gl_entries (
      id SERIAL PRIMARY KEY,
      entry_no TEXT NOT NULL,
      entry_date DATE NOT NULL,
      period TEXT NOT NULL,
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'manual',
      source_id INTEGER,
      status TEXT NOT NULL DEFAULT 'draft',
      total_debit NUMERIC(14,2) NOT NULL DEFAULT 0,
      total_credit NUMERIC(14,2) NOT NULL DEFAULT 0,
      posted_by TEXT NOT NULL DEFAULT '',
      posted_at TIMESTAMPTZ,
      reversed_by_entry_id INTEGER,
      reverses_entry_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_gl_entries_no ON gl_entries (entry_no);
    CREATE INDEX IF NOT EXISTS idx_gl_entries_period ON gl_entries (period);
    CREATE INDEX IF NOT EXISTS idx_gl_entries_date ON gl_entries (entry_date);
    CREATE INDEX IF NOT EXISTS idx_gl_entries_status ON gl_entries (status);
    CREATE INDEX IF NOT EXISTS idx_gl_entries_source ON gl_entries (source_type, source_id);

    CREATE TABLE IF NOT EXISTS gl_lines (
      id SERIAL PRIMARY KEY,
      entry_id INTEGER NOT NULL REFERENCES gl_entries(id) ON DELETE CASCADE,
      account_id INTEGER NOT NULL REFERENCES gl_accounts(id) ON DELETE RESTRICT,
      account_code TEXT NOT NULL DEFAULT '',
      account_name_ar TEXT NOT NULL DEFAULT '',
      cost_center TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      debit NUMERIC(14,2) NOT NULL DEFAULT 0,
      credit NUMERIC(14,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_gl_lines_entry ON gl_lines (entry_id);
    CREATE INDEX IF NOT EXISTS idx_gl_lines_account ON gl_lines (account_id);
    CREATE INDEX IF NOT EXISTS idx_gl_lines_cost_center ON gl_lines (cost_center);

    -- tenant.accounting.periods
    CREATE TABLE IF NOT EXISTS gl_periods (
      id SERIAL PRIMARY KEY,
      period TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      closed_by TEXT NOT NULL DEFAULT '',
      closed_at TIMESTAMPTZ,
      reopened_by TEXT NOT NULL DEFAULT '',
      reopened_at TIMESTAMPTZ,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_gl_periods_period ON gl_periods (period);

  END LOOP;

  -- Reset search path back to public
  SET search_path TO public;

  -- Users national_id and public assignments
  ALTER TABLE public.users ADD COLUMN IF NOT EXISTS "national_id" TEXT;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'assignments') THEN
    ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS "check_out_reason" TEXT;
  END IF;

  -- User foreign key cascades and set null
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'user_signatures') THEN
    ALTER TABLE public.user_signatures DROP CONSTRAINT IF EXISTS user_signatures_user_id_fkey;
    ALTER TABLE public.user_signatures ADD CONSTRAINT user_signatures_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'hosting_request_approval_steps') THEN
    ALTER TABLE public.hosting_request_approval_steps DROP CONSTRAINT IF EXISTS hosting_request_approval_steps_signed_by_user_id_fkey;
    ALTER TABLE public.hosting_request_approval_steps ADD CONSTRAINT hosting_request_approval_steps_signed_by_user_id_fkey FOREIGN KEY (signed_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'hosting_requests') THEN
    ALTER TABLE public.hosting_requests ALTER COLUMN requester_user_id DROP NOT NULL;
    ALTER TABLE public.hosting_requests DROP CONSTRAINT IF EXISTS hosting_requests_requester_user_id_fkey;
    ALTER TABLE public.hosting_requests ADD CONSTRAINT hosting_requests_requester_user_id_fkey FOREIGN KEY (requester_user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;

  
  -- WhatsApp Integration & Delivery Logs (Public & Tenants)
  CREATE TABLE IF NOT EXISTS public.property_whatsapp_configs (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL UNIQUE REFERENCES public.properties(id) ON DELETE CASCADE,
    phone_number TEXT,
    status TEXT NOT NULL DEFAULT 'disconnected',
    qr_code TEXT,
    is_auto_send_enabled BOOLEAN NOT NULL DEFAULT true,
    welcome_template_ar TEXT NOT NULL DEFAULT 'مرحباً بك أ/ {employee_name} في {property_name} 🌴✨

يسعدنا إبلاغك بأنه تم إتمام إجراءات تسكينك بنجاح:
🏢 المبنى: {building_name} ({floor_name})
🚪 رقم الغرفة: {room_number}
🛏️ السرير: {bed_label}
📅 تاريخ التسكين: {checkin_date}

🌐 رابط بوابة المقيمين:
{portal_url}

🔑 بيانات وطريقة تسجيل الدخول:
• اسم المستخدم: {profile_id} (رقمك الوظيفي)
• كلمة المرور الافتراضية: 1234
*(يرجى استخدام كلمة المرور الشخصية إذا قمت بتعيينها مسبقاً، أو سيطلب منك النظام تعيين كلمة مرور جديدة فور أول تسجيل دخول)*

📲 من خلال البوابة يمكنك:
• تسجيل ومتابعة بلاغات الصيانة والأعطال
• طلب خدمات النظافة والهاوس كيبنج
• التقديم على تصاريح استضافة الأقارب والزيارات
• المحادثة المباشرة مع مشرفي إدارة السكن

نتمنى لك إقامة هانئة ومريحة! ✨',
    welcome_template_en TEXT NOT NULL DEFAULT 'Welcome Mr/Ms {employee_name} to {property_name}! 🌴✨

Your accommodation has been successfully confirmed:
🏢 Building: {building_name} ({floor_name})
🚪 Room: {room_number}
🛏️ Bed: {bed_label}
📅 Check-in Date: {checkin_date}

🌐 Resident Portal Link:
{portal_url}

🔑 Portal Login Instructions:
• Username: {profile_id} (Your Employee ID)
• Default Password: 1234
*(Please use your personal password if already set, or you will be prompted to set a new password upon your first sign-in)*

📲 Through the portal you can:
• Submit and track maintenance tickets
• Request housekeeping & room cleaning
• Apply for guest and visitor hosting permits
• Chat directly with Housing Supervisors

We wish you a pleasant and comfortable stay! ✨',
    supervisor_contact TEXT DEFAULT '',
    is_reservation_send_enabled BOOLEAN NOT NULL DEFAULT true,
    reservation_template_ar TEXT NOT NULL DEFAULT 'مرحباً بك أ/ {guest_name} في {property_name} 🌴✨

يسعدنا تأكيد حجز إقامتك المسبق لدينا:
🔖 رقم الحجز: #{reservation_id}
🏢 المبنى / الغرفة: {room_info}
🛏️ تفاصيل السرير: {bed_info}
📅 تاريخ الوصول المتوقع: {checkin_date}
📅 تاريخ المغادرة المتوقع: {checkout_date}

ℹ️ تنويه: يُرجى التوجه لمكتب الإسكان فور وصولك لاستلام المفتاح وإتمام إجراءات التسكين.

نتمنى لك رحلة موفقة وإقامة سعيدة! ✨',
    reservation_template_en TEXT NOT NULL DEFAULT 'Welcome Mr/Ms {guest_name} to {property_name}! 🌴✨

We are pleased to confirm your upcoming reservation:
🔖 Booking Ref: #{reservation_id}
🏢 Building / Room: {room_info}
🛏️ Bed Info: {bed_info}
📅 Expected Check-in: {checkin_date}
📅 Expected Check-out: {checkout_date}

ℹ️ Note: Please visit the Housing Office upon your arrival to complete check-in and collect your keys.

We wish you a safe trip and a pleasant stay! ✨',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_prop_whatsapp_property_id ON public.property_whatsapp_configs (property_id);

  CREATE TABLE IF NOT EXISTS public.whatsapp_delivery_logs (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL,
    recipient_phone TEXT NOT NULL,
    recipient_name TEXT,
    message_type TEXT NOT NULL DEFAULT 'CHECKIN_WELCOME',
    message_content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'SENT',
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_wa_delivery_logs_property_id ON public.whatsapp_delivery_logs (property_id);
  CREATE INDEX IF NOT EXISTS idx_wa_delivery_logs_created_at ON public.whatsapp_delivery_logs (created_at);

  CREATE TABLE IF NOT EXISTS public.whatsapp_outbox_queue (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL,
    recipient_phone TEXT NOT NULL,
    recipient_name TEXT,
    message_type TEXT NOT NULL DEFAULT 'CHECKIN_WELCOME',
    message_content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    retry_count INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS idx_wa_outbox_property_status ON public.whatsapp_outbox_queue (property_id, status);
  CREATE INDEX IF NOT EXISTS idx_wa_outbox_created_at ON public.whatsapp_outbox_queue (created_at);

  -- --------------------------------------------------------
  -- Table: public.user_password_reset_otps
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.user_password_reset_otps (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    identifier TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    token_hash TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    resend_count INTEGER NOT NULL DEFAULT 0,
    last_resend_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_user_otps_user ON public.user_password_reset_otps(user_id);
  CREATE INDEX IF NOT EXISTS idx_user_otps_identifier ON public.user_password_reset_otps(identifier);
  -- --------------------------------------------------------
  -- Table: public.gate_logs
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.gate_logs (
    id SERIAL PRIMARY KEY,
    property_id INTEGER,
    profile_id INTEGER,
    employee_id VARCHAR(50) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    department VARCHAR(100),
    job_title VARCHAR(100),
    room_number VARCHAR(50),
    building_name VARCHAR(100),
    direction VARCHAR(10) NOT NULL DEFAULT 'IN',
    status VARCHAR(20) NOT NULL DEFAULT 'GRANTED',
    reason TEXT,
    scanned_by VARCHAR(100) NOT NULL DEFAULT 'Security Officer',
    scan_method VARCHAR(50) NOT NULL DEFAULT 'QR_SCAN',
    notes TEXT,
    scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_gate_logs_property_id ON public.gate_logs (property_id);
  CREATE INDEX IF NOT EXISTS idx_gate_logs_profile_id ON public.gate_logs (profile_id);
  CREATE INDEX IF NOT EXISTS idx_gate_logs_employee_id ON public.gate_logs (employee_id);
  CREATE INDEX IF NOT EXISTS idx_gate_logs_direction ON public.gate_logs (direction);
  CREATE INDEX IF NOT EXISTS idx_gate_logs_status ON public.gate_logs (status);
  CREATE INDEX IF NOT EXISTS idx_gate_logs_scanned_at ON public.gate_logs (scanned_at);

  -- --------------------------------------------------------
  -- Table: public.gate_devices
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.gate_devices (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL,
    name VARCHAR(120) NOT NULL,
    device_type VARCHAR(30) NOT NULL DEFAULT 'BIOMETRIC',
    vendor VARCHAR(40) NOT NULL DEFAULT 'GENERIC',
    serial_number VARCHAR(120),
    ip_address VARCHAR(64),
    port INTEGER,
    direction VARCHAR(10) NOT NULL DEFAULT 'IN',
    api_key_hash TEXT NOT NULL,
    api_key_prefix VARCHAR(16),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_seen_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_gate_devices_property_id ON public.gate_devices (property_id);
  CREATE INDEX IF NOT EXISTS idx_gate_devices_serial_number ON public.gate_devices (serial_number);
  CREATE INDEX IF NOT EXISTS idx_gate_devices_enabled ON public.gate_devices (enabled);

  -- --------------------------------------------------------
  -- Table: public.room_import_jobs
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.room_import_jobs (
    id SERIAL PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'pending',
    total_rooms INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  -- --------------------------------------------------------
  -- Table: public.ws_sessions
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.ws_sessions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER,
    property_id INTEGER,
    session_key TEXT NOT NULL,
    connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_ping_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    server_node TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true
  );
  CREATE INDEX IF NOT EXISTS idx_public_ws_sessions_user ON public.ws_sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_public_ws_sessions_prop ON public.ws_sessions(property_id);
  CREATE INDEX IF NOT EXISTS idx_public_ws_sessions_active ON public.ws_sessions(is_active);

  -- --------------------------------------------------------
  -- Table: public.custom_report_templates
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.custom_report_templates (
    id SERIAL PRIMARY KEY,
    property_id INTEGER,
    name TEXT NOT NULL,
    name_en TEXT,
    data_source TEXT NOT NULL DEFAULT 'in_house',
    columns JSONB NOT NULL DEFAULT '[]'::jsonb,
    filters JSONB NOT NULL DEFAULT '{}'::jsonb,
    layout_options JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by INTEGER,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
  );

  -- Add Key HR & Housing Contacts to public.properties
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS hr_contact_1_name TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS hr_contact_1_title TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS hr_contact_1_phone TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS hr_contact_1_email TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS hr_contact_2_name TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS hr_contact_2_title TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS hr_contact_2_phone TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS hr_contact_2_email TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS housing_manager_1_name TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS housing_manager_1_title TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS housing_manager_1_phone TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS housing_manager_1_email TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS housing_manager_2_name TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS housing_manager_2_title TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS housing_manager_2_phone TEXT;
  ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS housing_manager_2_email TEXT;

  -- --------------------------------------------------------
  -- Table: public.property_housing_ratings (Automated 7-Day Pulse)
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.property_housing_ratings (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    profile_id INTEGER NOT NULL,
    rating TEXT NOT NULL,
    score INTEGER NOT NULL,
    comment TEXT,
    category TEXT NOT NULL DEFAULT 'general',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_prop_housing_ratings_cooldown ON public.property_housing_ratings(profile_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_prop_housing_ratings_prop ON public.property_housing_ratings(property_id, created_at DESC);

  -- --------------------------------------------------------
  -- Table: public.property_housing_pulse_config (Housing Pulse Survey Configuration & Trigger)
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.property_housing_pulse_config (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL UNIQUE REFERENCES public.properties(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT true,
    rating_type TEXT NOT NULL DEFAULT 'faces',
    allow_comment BOOLEAN NOT NULL DEFAULT true,
    comment_required BOOLEAN NOT NULL DEFAULT false,
    cooldown_days INTEGER NOT NULL DEFAULT 7,
    title_ar TEXT NOT NULL DEFAULT 'استطلاع جودة السكن الأسبوعي',
    title_en TEXT NOT NULL DEFAULT 'Weekly Housing Quality Pulse',
    question_ar TEXT NOT NULL DEFAULT 'ما مدى رضاك عن مستوى السكن ونظافته وخدماته هذا الأسبوع؟',
    question_en TEXT NOT NULL DEFAULT 'How satisfied are you with housing conditions, cleanliness & services this week?',
    force_prompt_after TIMESTAMPTZ,
    last_pushed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_prop_housing_pulse_prop ON public.property_housing_pulse_config(property_id);

  -- --------------------------------------------------------
  -- Table: public.room_moves (Room & Bed Moves Log / PMS Report)
  -- --------------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.room_moves (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    assignment_id INTEGER,
    profile_id INTEGER NOT NULL,
    employee_id TEXT,
    resident_name TEXT NOT NULL,
    resident_name_en TEXT,
    department TEXT,
    job_title TEXT,
    old_room_id INTEGER,
    old_room_number TEXT NOT NULL,
    old_bed_number INTEGER,
    old_building_name TEXT,
    old_room_type TEXT,
    new_room_id INTEGER NOT NULL,
    new_room_number TEXT NOT NULL,
    new_bed_number INTEGER,
    new_building_name TEXT,
    new_room_type TEXT,
    move_reason TEXT,
    reason_code TEXT DEFAULT 'GENERAL',
    action_by_user_id INTEGER,
    action_by_username TEXT NOT NULL DEFAULT 'System',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_room_moves_prop ON public.room_moves(property_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_room_moves_profile ON public.room_moves(profile_id);
  CREATE INDEX IF NOT EXISTS idx_room_moves_created ON public.room_moves(created_at DESC);

  -- Meta WhatsApp Cloud API columns
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'property_whatsapp_configs') THEN
    ALTER TABLE public.property_whatsapp_configs
      ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'baileys',
      ADD COLUMN IF NOT EXISTS meta_access_token TEXT,
      ADD COLUMN IF NOT EXISTS meta_phone_number_id TEXT,
      ADD COLUMN IF NOT EXISTS meta_waba_id TEXT;
  END IF;

  -- ─── Property licensing / activation (public schema) ───────────────────
  CREATE TABLE IF NOT EXISTS public.property_licenses (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    plan TEXT NOT NULL DEFAULT 'custom',
    starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ends_at TIMESTAMPTZ NOT NULL,
    bed_cap INTEGER NOT NULL,
    issued_by_user_id INTEGER,
    issued_by_username TEXT,
    suspended_at TIMESTAMPTZ,
    suspended_by_user_id INTEGER,
    suspended_by_username TEXT,
    suspend_reason TEXT,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS uq_property_licenses_property ON public.property_licenses (property_id);
  CREATE INDEX IF NOT EXISTS idx_property_licenses_ends_at ON public.property_licenses (ends_at);
  CREATE INDEX IF NOT EXISTS idx_property_licenses_suspended ON public.property_licenses (suspended_at);

  CREATE TABLE IF NOT EXISTS public.property_license_events (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL,
    license_id INTEGER,
    action TEXT NOT NULL,
    plan TEXT,
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    bed_cap INTEGER,
    previous_ends_at TIMESTAMPTZ,
    previous_bed_cap INTEGER,
    actor_user_id INTEGER,
    actor_username TEXT,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_property_license_events_property ON public.property_license_events (property_id, created_at DESC);

  RAISE NOTICE '>>> All schemas, tables, and constraints migrated successfully!';
END $$;
