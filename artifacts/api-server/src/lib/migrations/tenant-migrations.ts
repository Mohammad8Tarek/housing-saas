/**
 * Tenant-schema migrations. Idempotent and run against every property schema
 * (taal_housing, el_waha_new, elwaha_old, ...) plus newly provisioned ones.
 */
import type { Migration } from "./public-migrations.js";

export const TENANT_MIGRATIONS: Migration[] = [
  // === Assignments: Check-out reason ===
  {
    name: "tenant.assignments.check_out_reason",
    q: "ALTER TABLE assignments ADD COLUMN IF NOT EXISTS check_out_reason TEXT",
  },
  {
    name: "tenant.profiles.previous_profile_id",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS previous_profile_id TEXT DEFAULT '';",
  },

  // === Settings: Policies, Rules & Contacts ===
  {
    name: "tenant.settings.policy_and_contacts",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_0_capacity INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_0_allow_entire BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_1_capacity INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_2_capacity INTEGER NOT NULL DEFAULT 2;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_3_capacity INTEGER NOT NULL DEFAULT 3;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_4_capacity INTEGER NOT NULL DEFAULT 4;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_5_capacity INTEGER NOT NULL DEFAULT 5;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_6_capacity INTEGER NOT NULL DEFAULT 6;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_1_allow_entire BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_2_allow_entire BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_5_allow_entire BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_6_allow_entire BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS custom_level_rules JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_1_allow_entire BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_level_2_allow_entire BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_department_clustering BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_strict_department_segregation BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS visit_max_nights INTEGER NOT NULL DEFAULT 7;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS visit_max_visits_per_year INTEGER NOT NULL DEFAULT 2;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS visit_min_service_months INTEGER NOT NULL DEFAULT 6;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS visit_cooldown_days INTEGER NOT NULL DEFAULT 90;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS visit_require_national_id BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS curfew_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS curfew_time TEXT NOT NULL DEFAULT '23:00';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_rules_text TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS family_visit_policy_text TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_policy_text TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS hr_contact_1_name TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS hr_contact_1_title TEXT DEFAULT 'HR Manager';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS hr_contact_1_phone TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS hr_contact_1_email TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS hr_contact_2_name TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS hr_contact_2_title TEXT DEFAULT 'Assistant HR Manager';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS hr_contact_2_phone TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS hr_contact_2_email TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_manager_1_name TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_manager_1_title TEXT DEFAULT 'Housing Manager';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_manager_1_phone TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_manager_1_email TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_manager_2_name TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_manager_2_title TEXT DEFAULT 'Assistant Housing Manager';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_manager_2_phone TEXT DEFAULT '';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_manager_2_email TEXT DEFAULT '';`,
  },
  // === Settings ===
  {
    name: "settings.portal_contact_email",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS portal_contact_email TEXT",
  },
  {
    name: "settings.portal_contact_phone",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS portal_contact_phone TEXT",
  },
  {
    name: "settings.portal_contact_ext",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS portal_contact_ext TEXT",
  },
  {
    name: "profiles.photo_url",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS photo_url TEXT",
  },
  {
    name: "profiles.email",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email TEXT DEFAULT '' NOT NULL",
  },
  {
    name: "profiles.emergency_contact",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS emergency_contact TEXT DEFAULT '' NOT NULL",
  },
  {
    name: "profiles.third_name",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS third_name TEXT DEFAULT '' NOT NULL",
  },
  {
    name: "profiles.fourth_name",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS fourth_name TEXT DEFAULT '' NOT NULL",
  },
  {
    name: "profiles.first_name_ar",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS first_name_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.last_name_ar",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_name_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.third_name_ar",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS third_name_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.fourth_name_ar",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS fourth_name_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.job_title_ar",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS job_title_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.department_ar",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS department_ar TEXT DEFAULT ''",
  },
  {
    name: "lookup_values.value_ar",
    q: "ALTER TABLE lookup_values ADD COLUMN IF NOT EXISTS value_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.date_of_birth",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS date_of_birth TEXT DEFAULT '' NOT NULL",
  },
  {
    name: "maintenance.started_at",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ",
  },
  {
    name: "maintenance.resolved_at",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ",
  },
  {
    name: "maintenance.notes",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS notes TEXT",
  },
  {
    name: "maintenance.reported_by",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS reported_by TEXT",
  },
  {
    name: "maintenance.assigned_to",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS assigned_to INTEGER",
  },
  {
    name: "maintenance.category",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'maintenance'",
  },
  {
    name: "reservations.nationality",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS nationality TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "reservations.gender",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "reservations.profile_code",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS profile_code TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "reservations.level",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS level TEXT NOT NULL DEFAULT ''",
  },

  // ─── Password Policy Columns (Tenant Settings) ──────────────────────
  {
    name: "settings.password_min_length",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_min_length INTEGER NOT NULL DEFAULT 8",
  },
  {
    name: "settings.password_require_uppercase",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_require_uppercase BOOLEAN NOT NULL DEFAULT TRUE",
  },
  {
    name: "settings.password_require_lowercase",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_require_lowercase BOOLEAN NOT NULL DEFAULT TRUE",
  },
  {
    name: "settings.password_require_number",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_require_number BOOLEAN NOT NULL DEFAULT TRUE",
  },
  {
    name: "settings.password_require_symbol",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_require_symbol BOOLEAN NOT NULL DEFAULT FALSE",
  },
  {
    name: "settings.password_expiry_days",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_expiry_days INTEGER NOT NULL DEFAULT 90",
  },
  {
    name: "settings.password_history_count",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_history_count INTEGER NOT NULL DEFAULT 5",
  },
  {
    name: "settings.lockout_threshold",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS lockout_threshold INTEGER NOT NULL DEFAULT 5",
  },
  {
    name: "settings.lockout_duration_minutes",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS lockout_duration_minutes INTEGER NOT NULL DEFAULT 15",
  },
  {
    name: "settings.require_two_factor_roles",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS require_two_factor_roles TEXT NOT NULL DEFAULT ''",
  },

  // === Maintenance ===
  {
    name: "maintenance.assigned_to",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS assigned_to INTEGER",
  },
  {
    name: "maintenance.category",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'maintenance'",
  },

  // === Evaluations (create if not exists with latest schema, then add columns) ===
  {
    name: "evaluations",
    q: `CREATE TABLE IF NOT EXISTS evaluations (
    id SERIAL PRIMARY KEY, profile_id INTEGER, rating REAL,
    comment TEXT, profile_response TEXT, profile_rating REAL,
    category TEXT NOT NULL DEFAULT 'general',
    title_ar TEXT, title_en TEXT, description_ar TEXT, description_en TEXT,
    department TEXT,
    expires_at TIMESTAMPTZ,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "evaluations.title_ar",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS title_ar TEXT",
  },
  {
    name: "evaluations.title_en",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS title_en TEXT",
  },
  {
    name: "evaluations.description_ar",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS description_ar TEXT",
  },
  {
    name: "evaluations.description_en",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS description_en TEXT",
  },
  {
    name: "evaluations.department",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS department TEXT",
  },
  {
    name: "evaluations.profile_rating",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS profile_rating REAL",
  },
  {
    name: "evaluations.profile_response",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS profile_response TEXT",
  },
  {
    name: "evaluations.expires_at",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ",
  },
  {
    name: "evaluations.make_profile_id_nullable",
    q: "ALTER TABLE evaluations ALTER COLUMN profile_id DROP NOT NULL",
  },
  {
    name: "evaluations.make_rating_nullable",
    q: "ALTER TABLE evaluations ALTER COLUMN rating DROP NOT NULL",
  },
  {
    name: "evaluations.survey_template_id",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS survey_template_id INTEGER",
  },
  {
    name: "evaluations.status",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending'",
  },

  // === Portal Documents (create if not exists with title_en nullable) ===
  {
    name: "portal_documents",
    q: `CREATE TABLE IF NOT EXISTS portal_documents (
    id SERIAL PRIMARY KEY, title_ar TEXT NOT NULL, title_en TEXT,
    file_name TEXT NOT NULL, file_type TEXT NOT NULL, file_data TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'policy', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "portal_documents.make_title_en_nullable",
    q: "ALTER TABLE portal_documents ALTER COLUMN title_en DROP NOT NULL",
  },

  // === Activities ===
  {
    name: "activities",
    q: `CREATE TABLE IF NOT EXISTS activities (
    id SERIAL PRIMARY KEY, title_ar TEXT NOT NULL, title_en TEXT NOT NULL,
    description_ar TEXT, description_en TEXT, category TEXT NOT NULL DEFAULT 'general',
    location_ar TEXT, location_en TEXT, start_date DATE NOT NULL, end_date DATE,
    start_time TEXT, max_participants INTEGER, status TEXT NOT NULL DEFAULT 'planned',
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },

  // === Activity Cover Image ===
  {
    name: "activities.cover_image",
    q: "ALTER TABLE activities ADD COLUMN IF NOT EXISTS cover_image TEXT",
  },
  {
    name: "activities.is_published",
    q: "ALTER TABLE activities ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT false",
  },
  {
    name: "activities.target_departments",
    q: "ALTER TABLE activities ADD COLUMN IF NOT EXISTS target_departments TEXT[] NOT NULL DEFAULT '{}'",
  },
  {
    name: "activities.expires_at",
    q: "ALTER TABLE activities ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ",
  },

  // === Maintenance Photo ===
  {
    name: "maintenance.photo_url",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS photo_url TEXT",
  },
  {
    name: "maintenance.photo_urls",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS photo_urls JSONB",
  },
  {
    name: "maintenance.escalation",
    q: `ALTER TABLE maintenance
          ADD COLUMN IF NOT EXISTS escalation_level INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE maintenance
          ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ;`,
  },
  {
    name: "settings.maintenance_escalation",
    q: `ALTER TABLE settings
          ADD COLUMN IF NOT EXISTS maintenance_escalation_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings
          ADD COLUMN IF NOT EXISTS maintenance_escalation_hours INTEGER NOT NULL DEFAULT 12;`,
  },
  {
    name: "settings.whatsapp_safety_level",
    q: `ALTER TABLE settings
          ADD COLUMN IF NOT EXISTS whatsapp_safety_level TEXT NOT NULL DEFAULT 'balanced';`,
  },

  // === Maintenance Parent (Sub-tickets) ===
  {
    name: "maintenance.parent_id",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES maintenance(id) ON DELETE CASCADE",
  },

  // === Guest Hosting Companion Documents ===
  {
    name: "hosting_companions.document_type",
    q: "ALTER TABLE hosting_companions ADD COLUMN IF NOT EXISTS document_type TEXT",
  },
  {
    name: "hosting_companions.document_image",
    q: "ALTER TABLE hosting_companions ADD COLUMN IF NOT EXISTS document_image TEXT",
  },
  {
    name: "hosting_companions.document_file_name",
    q: "ALTER TABLE hosting_companions ADD COLUMN IF NOT EXISTS document_file_name TEXT",
  },

  // === Surveys (new table) ===
  // surveys and survey_responses tables removed — replaced by evaluations table with surveyTemplateId pattern

  // === Activity Registrations ===
  {
    name: "activity_registrations",
    q: `CREATE TABLE IF NOT EXISTS activity_registrations (
    id SERIAL PRIMARY KEY, profile_id INTEGER NOT NULL, activity_id INTEGER NOT NULL,
    badge_number TEXT,
    status TEXT NOT NULL DEFAULT 'joined',
    attended BOOLEAN NOT NULL DEFAULT false,
    attended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },

  // === Portal contacts (per-tenant) ===
  {
    name: "portal_contacts",
    q: `CREATE TABLE IF NOT EXISTS portal_contacts (
    id SERIAL PRIMARY KEY, property_id INTEGER, name_ar TEXT NOT NULL, name_en TEXT NOT NULL,
    role_ar TEXT, role_en TEXT, email TEXT, phone TEXT, extension TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },

  // === Document Versioning Columns ===
  // is_latest and version_group_id columns removed — versioning feature not implemented

  // HR sync tables are PUBLIC only (with property_id FK), not per-tenant

  // === Smart Lock / Key Card System ===
  {
    name: "room_locks",
    q: `CREATE TABLE IF NOT EXISTS room_locks (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    lock_number TEXT NOT NULL,
    protocol TEXT NOT NULL DEFAULT 'mifare',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "room_keys",
    q: `CREATE TABLE IF NOT EXISTS room_keys (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL,
    assignment_id INTEGER REFERENCES assignments(id) ON DELETE SET NULL,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    lock_id INTEGER REFERENCES room_locks(id) ON DELETE SET NULL,
    profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
    card_number TEXT,
    card_type TEXT NOT NULL DEFAULT 'guest',
    issued_by INTEGER,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoked_by INTEGER,
    status TEXT NOT NULL DEFAULT 'active',
    notes TEXT
  )`,
  },
  {
    name: "key_audit_log",
    q: `CREATE TABLE IF NOT EXISTS key_audit_log (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL,
    key_id INTEGER REFERENCES room_keys(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    performed_by INTEGER,
    card_number TEXT,
    room_number TEXT,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "idx_room_locks_room",
    q: "CREATE INDEX IF NOT EXISTS idx_room_locks_room ON room_locks(room_id)",
  },
  {
    name: "idx_room_keys_room",
    q: "CREATE INDEX IF NOT EXISTS idx_room_keys_room ON room_keys(room_id)",
  },
  {
    name: "idx_room_keys_assignment",
    q: "CREATE INDEX IF NOT EXISTS idx_room_keys_assignment ON room_keys(assignment_id)",
  },
  {
    name: "idx_room_keys_status",
    q: "CREATE INDEX IF NOT EXISTS idx_room_keys_status ON room_keys(status)",
  },
  {
    name: "idx_key_audit_log_key",
    q: "CREATE INDEX IF NOT EXISTS idx_key_audit_log_key ON key_audit_log(key_id)",
  },
  {
    name: "idx_key_audit_log_property",
    q: "CREATE INDEX IF NOT EXISTS idx_key_audit_log_property ON key_audit_log(property_id)",
  },

  // === Fix duplicate active assignments: checkout the older one for profile 10575 ===
  {
    name: "fix.duplicate_assignment_10575",
    q: "UPDATE assignments SET status = 'CHECKED_OUT', check_out_date = NOW()::text WHERE profile_id = '10575' AND status = 'ACTIVE' AND id < (SELECT id FROM assignments WHERE profile_id = '10575' AND status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1)",
  },

  // === Survey Items (multi-question surveys) ===
  {
    name: "survey_items",
    q: `CREATE TABLE IF NOT EXISTS survey_items (
    id SERIAL PRIMARY KEY,
    template_id INTEGER NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'rating',
    required BOOLEAN NOT NULL DEFAULT true,
    order_index INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "survey_item_responses",
    q: `CREATE TABLE IF NOT EXISTS survey_item_responses (
    id SERIAL PRIMARY KEY,
    template_id INTEGER NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
    profile_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL REFERENCES survey_items(id) ON DELETE CASCADE,
    rating_value REAL,
    text_value TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "idx_survey_items_template",
    q: "CREATE INDEX IF NOT EXISTS idx_survey_items_template ON survey_items(template_id)",
  },
  {
    name: "idx_survey_item_responses_template",
    q: "CREATE INDEX IF NOT EXISTS idx_survey_item_responses_template ON survey_item_responses(template_id)",
  },
  {
    name: "idx_survey_item_responses_profile",
    q: "CREATE INDEX IF NOT EXISTS idx_survey_item_responses_profile ON survey_item_responses(profile_id)",
  },
  {
    name: "idx_survey_item_responses_item",
    q: "CREATE INDEX IF NOT EXISTS idx_survey_item_responses_item ON survey_item_responses(item_id)",
  },

  // === Public shareable surveys (link / QR, anonymous) ===
  {
    name: "evaluations.public_share",
    q: `ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS public_token TEXT;
        ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS opens_at TIMESTAMPTZ;`,
  },
  {
    name: "evaluations.public_token_unique_idx",
    q: "CREATE UNIQUE INDEX IF NOT EXISTS uq_evaluations_public_token ON evaluations(public_token) WHERE public_token IS NOT NULL",
  },
  {
    name: "survey_items.sections",
    q: `ALTER TABLE survey_items ADD COLUMN IF NOT EXISTS section_ar TEXT;
        ALTER TABLE survey_items ADD COLUMN IF NOT EXISTS section_en TEXT;
        ALTER TABLE survey_items ADD COLUMN IF NOT EXISTS allow_na BOOLEAN NOT NULL DEFAULT false;`,
  },
  {
    name: "survey_item_responses.public_fields",
    q: `ALTER TABLE survey_item_responses ALTER COLUMN profile_id DROP NOT NULL;
        ALTER TABLE survey_item_responses ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'portal';
        ALTER TABLE survey_item_responses ADD COLUMN IF NOT EXISTS department TEXT;
        ALTER TABLE survey_item_responses ADD COLUMN IF NOT EXISTS respondent_key TEXT;
        ALTER TABLE survey_item_responses ADD COLUMN IF NOT EXISTS na BOOLEAN NOT NULL DEFAULT false;`,
  },

  // === Portal Notifications (per-tenant) ===
  {
    name: "portal_notifications",
    q: `CREATE TABLE IF NOT EXISTS portal_notifications (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    title_ar TEXT,
    message TEXT NOT NULL,
    message_ar TEXT,
    type TEXT NOT NULL DEFAULT 'announcement',
    priority TEXT NOT NULL DEFAULT 'medium',
    target_all BOOLEAN NOT NULL DEFAULT true,
    department TEXT,
    created_by INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ
  )`,
  },
  {
    name: "portal_notification_reads",
    q: `CREATE TABLE IF NOT EXISTS portal_notification_reads (
    id SERIAL PRIMARY KEY,
    notification_id INTEGER NOT NULL,
    profile_id INTEGER NOT NULL,
    read_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "portal_notification_reads_unique",
    q: "CREATE UNIQUE INDEX IF NOT EXISTS uq_portal_notification_reads ON portal_notification_reads (notification_id, profile_id)",
  },

  // === Activity Registration: badge number + attendance ===
  {
    name: "activity_registrations.badge_number",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS badge_number TEXT",
  },
  {
    name: "activity_registrations.attended",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS attended BOOLEAN NOT NULL DEFAULT false",
  },
  {
    name: "activity_registrations.attended_at",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS attended_at TIMESTAMPTZ",
  },

  // === Push Subscriptions for Web Push Notifications ===
  {
    name: "push_subscriptions",
    q: `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id SERIAL PRIMARY KEY,
    profile_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh_key TEXT NOT NULL,
    auth_key TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ
  )`,
  },
  {
    name: "push_subscriptions_unique",
    q: "CREATE UNIQUE INDEX IF NOT EXISTS uq_push_subscriptions ON push_subscriptions (endpoint)",
  },
  {
    name: "push_subscriptions_profile",
    q: "CREATE INDEX IF NOT EXISTS idx_push_subscriptions_profile ON push_subscriptions (profile_id)",
  },

  // === Device Tokens for native FCM push (Capacitor Android/iOS) ===
  {
    name: "device_tokens",
    q: `CREATE TABLE IF NOT EXISTS device_tokens (
    id SERIAL PRIMARY KEY,
    profile_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    token TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT 'android',
    device_name TEXT,
    user_agent TEXT,
    failure_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ
  )`,
  },
  {
    name: "device_tokens_unique",
    q: "CREATE UNIQUE INDEX IF NOT EXISTS uq_device_tokens_token ON device_tokens (token)",
  },
  {
    name: "device_tokens_profile",
    q: "CREATE INDEX IF NOT EXISTS idx_device_tokens_profile_id ON device_tokens (profile_id)",
  },
  {
    name: "device_tokens_property",
    q: "CREATE INDEX IF NOT EXISTS idx_device_tokens_property_id ON device_tokens (property_id)",
  },

  // === User Sessions for connect-pg-simple ===
  {
    name: "user_sessions_table",
    q: `CREATE TABLE IF NOT EXISTS user_sessions (
      "sid" varchar NOT NULL COLLATE "default",
      "sess" json NOT NULL,
      "expire" timestamp(6) NOT NULL
    )`,
  },
  {
    name: "user_sessions_pkey",
    q: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_sessions_pkey') THEN ALTER TABLE user_sessions ADD CONSTRAINT user_sessions_pkey PRIMARY KEY ("sid"); END IF; END $$`,
  },
  {
    name: "user_sessions_expire_index",
    q: `CREATE INDEX IF NOT EXISTS idx_user_sessions_expire ON user_sessions ("expire")`,
  },
  // === Fix existing duplicate portal accounts (keep most recent per profile_id) ===
  {
    name: "profile_portal_accounts.dedup_keep_latest",
    q: `DELETE FROM profile_portal_accounts
    WHERE id NOT IN (
      SELECT DISTINCT ON (profile_id) id
      FROM profile_portal_accounts
      ORDER BY profile_id, id DESC
    )`,
  },
  // === Add unique constraint on profile_portal_accounts.profile_id ===
  {
    name: "profile_portal_accounts.unique_profile_id",
    q: "CREATE UNIQUE INDEX IF NOT EXISTS uq_portal_accounts_profile_id ON profile_portal_accounts (profile_id)",
  },
  // === Fix CHECK constraints to include CHECKED_OUT, LEFT, and occupied_vacation ===
  {
    name: "fix_chk_assignments_status",
    q: `DO $$ BEGIN
      ALTER TABLE assignments DROP CONSTRAINT IF EXISTS chk_assignments_status;
      ALTER TABLE assignments ADD CONSTRAINT chk_assignments_status
        CHECK (status IN ('ACTIVE', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED', 'TRANSFERRED', 'MOVED', 'LEFT'));
    END $$`,
  },
  {
    name: "fix_chk_profiles_status",
    q: `DO $$ BEGIN
      ALTER TABLE profiles DROP CONSTRAINT IF EXISTS chk_profiles_status;
      ALTER TABLE profiles ADD CONSTRAINT chk_profiles_status
        CHECK (status IN ('UNASSIGNED', 'IN_HOUSE', 'CHECKED_OUT', 'VACATION', 'ACTIVE', 'INACTIVE', 'TERMINATED', 'PENDING', 'LEFT', 'TRANSFERRED', 'DEPARTED'));
    END $$`,
  },
  {
    name: "fix_chk_profiles_gender",
    q: `DO $$ BEGIN
      ALTER TABLE profiles ALTER COLUMN gender SET DEFAULT 'M';
      ALTER TABLE profiles DROP CONSTRAINT IF EXISTS chk_profiles_gender;
      ALTER TABLE profiles ADD CONSTRAINT chk_profiles_gender
        CHECK (gender IN ('M', 'F', 'OTHER', 'male', 'female', 'other') OR gender IS NULL);
    END $$`,
  },
  {
    name: "fix_chk_rooms_status",
    q: `DO $$ BEGIN
      ALTER TABLE rooms DROP CONSTRAINT IF EXISTS chk_rooms_status;
      ALTER TABLE rooms ADD CONSTRAINT chk_rooms_status
        CHECK (status IN ('available', 'occupied', 'dirty', 'occupied_dirty', 'occupied_vacation', 'out_of_service', 'out_of_order', 'room_vacant', 'bed_vacant', 'room_and_bed_vacant', 'inspected', 'in_cleaning'));
    END $$`,
  },
  {
    name: "assignments.is_entire_room",
    q: "ALTER TABLE assignments ADD COLUMN IF NOT EXISTS is_entire_room BOOLEAN NOT NULL DEFAULT FALSE",
  },
  {
    name: "fix_chk_maintenance_status",
    q: `DO $$ BEGIN
      ALTER TABLE maintenance DROP CONSTRAINT IF EXISTS chk_maintenance_status;
      ALTER TABLE maintenance ADD CONSTRAINT chk_maintenance_status
        CHECK (status IN ('open', 'pending', 'in_progress', 'resolved', 'completed', 'cancelled', 'escalated', 'closed'));
    END $$`,
  },
  {
    name: "fix_chk_maintenance_priority",
    q: `DO $$ BEGIN
      ALTER TABLE maintenance DROP CONSTRAINT IF EXISTS chk_maintenance_priority;
      ALTER TABLE maintenance ADD CONSTRAINT chk_maintenance_priority
        CHECK (priority IN ('low', 'normal', 'medium', 'high', 'urgent', 'emergency', 'LOW', 'MEDIUM', 'HIGH', 'URGENT'));
    END $$`,
  },
  {
    name: "profiles.vacation_start_date",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS vacation_start_date TEXT",
  },
  {
    name: "profiles.vacation_end_date",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS vacation_end_date TEXT",
  },
  {
    name: "profiles.vacation_notes",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS vacation_notes TEXT DEFAULT ''",
  },
  {
    name: "reservations.bed_number",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS bed_number TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "lookup_values.extra_value",
    q: "ALTER TABLE lookup_values ADD COLUMN IF NOT EXISTS extra_value TEXT",
  },
  {
    name: "profiles.id_image",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS id_image TEXT",
  },
  {
    name: "profiles.employment_type",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT 'INTERNAL'",
  },
  {
    name: "profiles.company_name",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS company_name TEXT DEFAULT ''",
  },
  {
    name: "profiles.contract_end_date",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS contract_end_date TEXT",
  },
  {
    name: "profiles.id_documents",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS id_documents JSONB DEFAULT '[]'::jsonb",
  },
  {
    name: "reservations.employment_type",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT 'INTERNAL'",
  },
  {
    name: "reservations.company_name",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS company_name TEXT DEFAULT ''",
  },
  {
    name: "rooms.size_sqm",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS size_sqm NUMERIC",
  },
  {
    name: "rooms.features_list",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS features_list TEXT[]",
  },
  {
    name: "rooms.is_active",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE",
  },
  {
    name: "maintenance.parent_id",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS parent_id INTEGER",
  },
  {
    name: "evaluations.survey_template_id",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS survey_template_id INTEGER",
  },
  {
    name: "activity_registrations.badge_number",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS badge_number TEXT",
  },
  {
    name: "activity_registrations.attended",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS attended BOOLEAN NOT NULL DEFAULT FALSE",
  },
  {
    name: "activity_registrations.attended_at",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS attended_at TIMESTAMPTZ",
  },
  {
    name: "rooms.classification",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS classification TEXT",
  },
  {
    name: "profile_portal_accounts.last_login_at",
    q: "ALTER TABLE profile_portal_accounts ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ",
  },
  {
    name: "password_reset_tokens",
    q: `CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id SERIAL PRIMARY KEY,
      profile_id TEXT NOT NULL,
      property_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: "password_reset_tokens.columns",
    q: `DO $$ BEGIN
      ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS profile_id TEXT NOT NULL;
      ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS property_id INTEGER NOT NULL;
      ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS token_hash TEXT NOT NULL;
      ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL;
      ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;
      ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    END $$;`,
  },
  {
    name: "password_reset_tokens.indexes",
    q: `CREATE INDEX IF NOT EXISTS idx_reset_tokens_profile_id ON password_reset_tokens (profile_id);
       CREATE INDEX IF NOT EXISTS idx_reset_tokens_token_hash ON password_reset_tokens (token_hash);
       CREATE INDEX IF NOT EXISTS idx_reset_tokens_expires_at ON password_reset_tokens (expires_at);`,
  },
  {
    name: "room_inventory.table",
    q: `CREATE TABLE IF NOT EXISTS room_inventory (
      id SERIAL PRIMARY KEY,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      item_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'electronics',
      quantity INTEGER NOT NULL DEFAULT 1,
      condition TEXT NOT NULL DEFAULT 'good',
      barcode TEXT,
      serial_number TEXT,
      model_number TEXT,
      last_inspected_at TIMESTAMPTZ,
      inspected_by TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: "room_inventory.indexes",
    q: `CREATE INDEX IF NOT EXISTS idx_room_inventory_room_id ON room_inventory (room_id);
       CREATE INDEX IF NOT EXISTS idx_room_inventory_condition ON room_inventory (condition);
       CREATE INDEX IF NOT EXISTS idx_room_inventory_category ON room_inventory (category);
       CREATE INDEX IF NOT EXISTS idx_room_inventory_room_category ON room_inventory (room_id, category);`,
  },
  {
    name: "property_whatsapp_configs.tenant_table",
    q: `CREATE TABLE IF NOT EXISTS property_whatsapp_configs (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL,
      phone_number TEXT,
      status TEXT NOT NULL DEFAULT 'disconnected',
      qr_code TEXT,
      is_auto_send_enabled BOOLEAN NOT NULL DEFAULT true,
      welcome_template_ar TEXT NOT NULL DEFAULT 'مرحباً بك أ/ {employee_name} في {property_name} 🌴✨\n\nيسعدنا إبلاغك بأنه تم إتمام إجراءات تسكينك بنجاح:\n🏢 المبنى: {building_name} ({floor_name})\n🚪 رقم الغرفة: {room_number}\n🛏️ السرير: {bed_label}\n📅 تاريخ التسكين: {checkin_date}\n\n🌐 رابط بوابة المقيمين:\n{portal_url}\n\n🔑 بيانات وطريقة تسجيل الدخول:\n• اسم المستخدم: {profile_id} (رقمك الوظيفي)\n• كلمة المرور الافتراضية: 1234\n*(يرجى استخدام كلمة المرور الشخصية إذا قمت بتعيينها مسبقاً، أو سيطلب منك النظام تعيين كلمة مرور جديدة فور أول تسجيل دخول)*\n\n📲 من خلال البوابة يمكنك:\n• تسجيل ومتابعة بلاغات الصيانة والأعطال\n• طلب خدمات النظافة والهاوس كيبنج\n• التقديم على تصاريح استضافة الأقارب والزيارات\n• المحادثة المباشرة مع مشرفي إدارة السكن\n\nنتمنى لك إقامة هانئة ومريحة! ✨',
      welcome_template_en TEXT NOT NULL DEFAULT 'Welcome Mr/Ms {employee_name} to {property_name}! 🌴✨\n\nYour accommodation has been successfully confirmed:\n🏢 Building: {building_name} ({floor_name})\n🚪 Room: {room_number}\n🛏️ Bed: {bed_label}\n📅 Check-in Date: {checkin_date}\n\n🌐 Resident Portal Link:\n{portal_url}\n\n🔑 Portal Login Instructions:\n• Username: {profile_id} (Your Employee ID)\n• Default Password: 1234\n*(Please use your personal password if already set, or you will be prompted to set a new password upon your first sign-in)*\n\n📲 Through the portal you can:\n• Submit and track maintenance tickets\n• Request housekeeping & room cleaning\n• Apply for guest and visitor hosting permits\n• Chat directly with Housing Supervisors\n\nWe wish you a pleasant and comfortable stay! ✨',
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
    CREATE INDEX IF NOT EXISTS idx_tenant_prop_whatsapp_property_id ON property_whatsapp_configs (property_id);`,
  },
  {
    name: "property_whatsapp_configs.reservation_fields",
    q: `ALTER TABLE property_whatsapp_configs
        ADD COLUMN IF NOT EXISTS is_reservation_send_enabled BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS reservation_template_ar TEXT NOT NULL DEFAULT 'مرحباً بك أ/ {guest_name} في {property_name} 🌴✨

يسعدنا تأكيد حجز إقامتك المسبق لدينا:
🔖 رقم الحجز: #{reservation_id}
🏢 المبنى / الغرفة: {room_info}
🛏️ تفاصيل السرير: {bed_info}
📅 تاريخ الوصول المتوقع: {checkin_date}
📅 تاريخ المغادرة المتوقع: {checkout_date}

ℹ️ تنويه: يُرجى التوجه لمكتب الإسكان فور وصولك لاستلام المفتاح وإتمام إجراءات التسكين.

نتمنى لك رحلة موفقة وإقامة سعيدة! ✨',
        ADD COLUMN IF NOT EXISTS reservation_template_en TEXT NOT NULL DEFAULT 'Welcome Mr/Ms {guest_name} to {property_name}! 🌴✨

We are pleased to confirm your upcoming reservation:
🔖 Booking Ref: #{reservation_id}
🏢 Building / Room: {room_info}
🛏️ Bed Info: {bed_info}
📅 Expected Check-in: {checkin_date}
📅 Expected Check-out: {checkout_date}

ℹ️ Note: Please visit the Housing Office upon your arrival to complete check-in and collect your keys.

We wish you a safe trip and a pleasant stay! ✨';`,
  },
  {
    name: "whatsapp_delivery_logs.tenant_table",
    q: `CREATE TABLE IF NOT EXISTS whatsapp_delivery_logs (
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
    CREATE INDEX IF NOT EXISTS idx_tenant_wa_delivery_logs_property_id ON whatsapp_delivery_logs (property_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_wa_delivery_logs_created_at ON whatsapp_delivery_logs (created_at);`,
  },
  {
    name: "allow_transferred_and_departed_in_chk_profiles_status",
    q: `DO $$ BEGIN
      ALTER TABLE profiles DROP CONSTRAINT IF EXISTS chk_profiles_status;
      ALTER TABLE profiles ADD CONSTRAINT chk_profiles_status
        CHECK (status IN ('UNASSIGNED', 'IN_HOUSE', 'CHECKED_OUT', 'VACATION', 'ACTIVE', 'INACTIVE', 'TERMINATED', 'PENDING', 'LEFT', 'TRANSFERRED', 'DEPARTED'));
    END $$;`,
  },
  {
    name: "workers.tenant_table",
    q: `CREATE TABLE IF NOT EXISTS workers (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      national_id TEXT DEFAULT '',
      specialty TEXT NOT NULL DEFAULT 'general',
      status TEXT NOT NULL DEFAULT 'available',
      worker_type TEXT NOT NULL DEFAULT 'internal',
      company_name TEXT DEFAULT '',
      daily_rate INTEGER DEFAULT 0,
      notes TEXT DEFAULT '',
      profile_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS name TEXT;
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS national_id TEXT DEFAULT '';
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS specialty TEXT DEFAULT 'general';
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'available';
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS worker_type TEXT DEFAULT 'internal';
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS company_name TEXT DEFAULT '';
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS daily_rate INTEGER DEFAULT 0;
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT '';
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS profile_id INTEGER;
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE workers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
    CREATE INDEX IF NOT EXISTS idx_workers_specialty ON workers (specialty);
    CREATE INDEX IF NOT EXISTS idx_workers_status ON workers (status);
    CREATE INDEX IF NOT EXISTS idx_workers_type ON workers (worker_type);
    CREATE INDEX IF NOT EXISTS idx_workers_profile_id ON workers (profile_id);`,
  },
  {
    name: "maintenance.worker_id",
    q: `ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS worker_id INTEGER;
    CREATE INDEX IF NOT EXISTS idx_maintenance_worker_id ON maintenance (worker_id);`,
  },
  {
    name: "activity_logs.property_id_and_indexes",
    q: `ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS property_id INTEGER;
    CREATE INDEX IF NOT EXISTS idx_tenant_activity_logs_property_id ON activity_logs (property_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_activity_logs_severity ON activity_logs (severity);`,
  },
  {
    name: "settings.smtp_columns",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_host TEXT;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_port INTEGER NOT NULL DEFAULT 587;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_secure BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_user TEXT;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_pass TEXT;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS smtp_from TEXT;`,
  },
  {
    name: "tenant.gate_logs",
    q: `CREATE TABLE IF NOT EXISTS gate_logs (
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
    CREATE INDEX IF NOT EXISTS idx_tenant_gate_logs_property_id ON gate_logs (property_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_gate_logs_employee_id ON gate_logs (employee_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_gate_logs_direction ON gate_logs (direction);
    CREATE INDEX IF NOT EXISTS idx_tenant_gate_logs_status ON gate_logs (status);
    CREATE INDEX IF NOT EXISTS idx_tenant_gate_logs_scanned_at ON gate_logs (scanned_at);`,
  },

  {
    name: "tenant.gate_devices",
    q: `CREATE TABLE IF NOT EXISTS gate_devices (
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
    CREATE INDEX IF NOT EXISTS idx_tenant_gate_devices_property_id ON gate_devices (property_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_gate_devices_serial_number ON gate_devices (serial_number);
    CREATE INDEX IF NOT EXISTS idx_tenant_gate_devices_enabled ON gate_devices (enabled);`,
  },

  // ── profile_documents ──────────────────────────────────────
  {
    name: "create_profile_documents_table",
    q: `
    CREATE TABLE IF NOT EXISTS "profile_documents" (
      "id" SERIAL PRIMARY KEY,
      "profile_id" INTEGER,
      "file_name" TEXT,
      "file_type" TEXT,
      "file_data" TEXT,
      "uploaded_at" TIMESTAMPTZ DEFAULT now()
    );
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "file_name" TEXT;
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "file_type" TEXT;
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "file_data" TEXT;
    ALTER TABLE "profile_documents" ADD COLUMN IF NOT EXISTS "uploaded_at" TIMESTAMPTZ DEFAULT now();
    CREATE INDEX IF NOT EXISTS idx_profile_documents_profile_id ON profile_documents (profile_id);`,
  },

  // ── profile_vacations ──────────────────────────────────────
  {
    name: "create_profile_vacations_table",
    q: `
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
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "profile_id" INTEGER;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "start_date" TEXT;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "end_date" TEXT;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "actual_return_date" TEXT;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "notes" TEXT DEFAULT ''::text;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'ACTIVE'::text;
    ALTER TABLE "profile_vacations" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ DEFAULT now();
    CREATE INDEX IF NOT EXISTS idx_profile_vacations_profile_id ON profile_vacations (profile_id);`,
  },
  {
    name: "room_locks.extra_columns",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema AND table_name = 'room_locks') THEN
        ALTER TABLE room_locks ADD COLUMN IF NOT EXISTS lock_model TEXT;
        ALTER TABLE room_locks ADD COLUMN IF NOT EXISTS encoder_id INTEGER;
        ALTER TABLE room_locks ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
      END IF;
    END $$;`,
  },
  {
    name: "maintenance.rating_columns",
    q: `ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS rating INTEGER;
    ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS rating_comment TEXT;
    ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS rated_at TIMESTAMPTZ;
    ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS rated_by_profile_id INTEGER;
    CREATE INDEX IF NOT EXISTS idx_maintenance_rating ON maintenance(rating);
    CREATE INDEX IF NOT EXISTS idx_maintenance_rated_at ON maintenance(rated_at);`,
  },
  {
    name: "property_whatsapp_configs.portal_login_instructions",
    q: `DO $$
    DECLARE
      schema_record RECORD;
    BEGIN
      -- 1. Update public schema
      UPDATE public.property_whatsapp_configs
      SET welcome_template_ar = 'مرحباً بك أ/ {employee_name} في {property_name} 🌴✨\n\nيسعدنا إبلاغك بأنه تم إتمام إجراءات تسكينك بنجاح:\n🏢 المبنى: {building_name} ({floor_name})\n🚪 رقم الغرفة: {room_number}\n🛏️ السرير: {bed_label}\n📅 تاريخ التسكين: {checkin_date}\n\n🌐 رابط بوابة المقيمين:\n{portal_url}\n\n🔑 بيانات وطريقة تسجيل الدخول:\n• اسم المستخدم: {profile_id} (رقمك الوظيفي)\n• كلمة المرور الافتراضية: 1234\n*(يرجى استخدام كلمة المرور الشخصية إذا قمت بتعيينها مسبقاً، أو سيطلب منك النظام تعيين كلمة مرور جديدة فور أول تسجيل دخول)*\n\n📲 من خلال البوابة يمكنك:\n• تسجيل ومتابعة بلاغات الصيانة والأعطال\n• طلب خدمات النظافة والهاوس كيبنج\n• التقديم على تصاريح استضافة الأقارب والزيارات\n• المحادثة المباشرة مع مشرفي إدارة السكن\n\nنتمنى لك إقامة هانئة ومريحة! ✨',
          welcome_template_en = 'Welcome Mr/Ms {employee_name} to {property_name}! 🌴✨\n\nYour accommodation has been successfully confirmed:\n🏢 Building: {building_name} ({floor_name})\n🚪 Room: {room_number}\n🛏️ Bed: {bed_label}\n📅 Check-in Date: {checkin_date}\n\n🌐 Resident Portal Link:\n{portal_url}\n\n🔑 Portal Login Instructions:\n• Username: {profile_id} (Your Employee ID)\n• Default Password: 1234\n*(Please use your personal password if already set, or you will be prompted to set a new password upon your first sign-in)*\n\n📲 Through the portal you can:\n• Submit and track maintenance tickets\n• Request housekeeping & room cleaning\n• Apply for guest and visitor hosting permits\n• Chat directly with Housing Supervisors\n\nWe wish you a pleasant and comfortable stay! ✨'
      WHERE welcome_template_ar NOT LIKE '%بيانات وطريقة تسجيل الدخول%';

      -- 2. Update tenant schemas
      FOR schema_record IN 
        SELECT schema_name FROM public.properties WHERE schema_name IS NOT NULL
      LOOP
        IF EXISTS (
          SELECT 1 FROM information_schema.tables 
          WHERE table_schema = schema_record.schema_name AND table_name = 'property_whatsapp_configs'
        ) THEN
          EXECUTE format('
            UPDATE %I.property_whatsapp_configs
            SET welcome_template_ar = %L,
                welcome_template_en = %L
            WHERE welcome_template_ar NOT LIKE ''%%بيانات وطريقة تسجيل الدخول%%''',
            schema_record.schema_name,
            'مرحباً بك أ/ {employee_name} في {property_name} 🌴✨\n\nيسعدنا إبلاغك بأنه تم إتمام إجراءات تسكينك بنجاح:\n🏢 المبنى: {building_name} ({floor_name})\n🚪 رقم الغرفة: {room_number}\n🛏️ السرير: {bed_label}\n📅 تاريخ التسكين: {checkin_date}\n\n🌐 رابط بوابة المقيمين:\n{portal_url}\n\n🔑 بيانات وطريقة تسجيل الدخول:\n• اسم المستخدم: {profile_id} (رقمك الوظيفي)\n• كلمة المرور الافتراضية: 1234\n*(يرجى استخدام كلمة المرور الشخصية إذا قمت بتعيينها مسبقاً، أو سيطلب منك النظام تعيين كلمة مرور جديدة فور أول تسجيل دخول)*\n\n📲 من خلال البوابة يمكنك:\n• تسجيل ومتابعة بلاغات الصيانة والأعطال\n• طلب خدمات النظافة والهاوس كيبنج\n• التقديم على تصاريح استضافة الأقارب والزيارات\n• المحادثة المباشرة مع مشرفي إدارة السكن\n\nنتمنى لك إقامة هانئة ومريحة! ✨',
            'Welcome Mr/Ms {employee_name} to {property_name}! 🌴✨\n\nYour accommodation has been successfully confirmed:\n🏢 Building: {building_name} ({floor_name})\n🚪 Room: {room_number}\n🛏️ Bed: {bed_label}\n📅 Check-in Date: {checkin_date}\n\n🌐 Resident Portal Link:\n{portal_url}\n\n🔑 Portal Login Instructions:\n• Username: {profile_id} (Your Employee ID)\n• Default Password: 1234\n*(Please use your personal password if already set, or you will be prompted to set a new password upon your first sign-in)*\n\n📲 Through the portal you can:\n• Submit and track maintenance tickets\n• Request housekeeping & room cleaning\n• Apply for guest and visitor hosting permits\n• Chat directly with Housing Supervisors\n\nWe wish you a pleasant and comfortable stay! ✨'
          );
        END IF;
      END LOOP;
    END $$;`,
  },
  {
    name: "whatsapp_outbox_queue",
    q: `CREATE TABLE IF NOT EXISTS "whatsapp_outbox_queue" (
      id SERIAL PRIMARY KEY,
      property_id INTEGER,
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
    CREATE INDEX IF NOT EXISTS idx_tenant_wa_outbox_status ON whatsapp_outbox_queue (status);
    CREATE INDEX IF NOT EXISTS idx_tenant_wa_outbox_created_at ON whatsapp_outbox_queue (created_at);`,
  },
  {
    name: "rooms.separator_door_bed_type_view",
    q: `ALTER TABLE rooms ADD COLUMN IF NOT EXISTS separator_door BOOLEAN DEFAULT false;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS bed_type TEXT DEFAULT 'SINGLE';
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS view TEXT DEFAULT 'STANDARD';`,
  },
  {
    name: "settings.branding_and_departure_alert_columns",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS system_name TEXT;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS system_logo TEXT;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS default_language TEXT DEFAULT 'ar';
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS primary_color TEXT;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS sidebar_color TEXT;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS button_color TEXT;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS departure_alerts_enabled BOOLEAN DEFAULT true;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS departure_alert_threshold INTEGER DEFAULT 3;
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS report_footer TEXT;`,
  },
  {
    name: "reservations.employee_code",
    q: `ALTER TABLE reservations ADD COLUMN IF NOT EXISTS employee_code TEXT NOT NULL DEFAULT '';`,
  },
  {
    name: "evaluations.employee_rating_and_response",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'evaluations') THEN
        ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS employee_rating REAL;
        ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS employee_response TEXT;
      END IF;
    END $$;`,
  },
  {
    name: "property_whatsapp_configs",
    q: `CREATE TABLE IF NOT EXISTS property_whatsapp_configs (
      id SERIAL PRIMARY KEY,
      property_id INTEGER,
      phone_number TEXT,
      status TEXT NOT NULL DEFAULT 'disconnected',
      qr_code TEXT,
      is_auto_send_enabled BOOLEAN NOT NULL DEFAULT true,
      welcome_template_ar TEXT NOT NULL DEFAULT '',
      welcome_template_en TEXT NOT NULL DEFAULT '',
      supervisor_contact TEXT DEFAULT '',
      is_reservation_send_enabled BOOLEAN NOT NULL DEFAULT true,
      reservation_template_ar TEXT NOT NULL DEFAULT '',
      reservation_template_en TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_prop_wa_config_prop ON property_whatsapp_configs(property_id);`,
  },
  {
    name: "whatsapp_delivery_logs",
    q: `CREATE TABLE IF NOT EXISTS whatsapp_delivery_logs (
      id SERIAL PRIMARY KEY,
      property_id INTEGER,
      recipient_phone TEXT NOT NULL,
      recipient_name TEXT,
      message_type TEXT NOT NULL DEFAULT 'CHECKIN_WELCOME',
      message_content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'SENT',
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_wa_del_logs_created ON whatsapp_delivery_logs (created_at);`,
  },
  {
    name: "room_import_jobs",
    q: `CREATE TABLE IF NOT EXISTS room_import_jobs (
      id SERIAL PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'pending',
      total_rooms INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  },
  {
    name: "ws_sessions",
    q: `CREATE TABLE IF NOT EXISTS ws_sessions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER,
      property_id INTEGER,
      session_key TEXT NOT NULL,
      connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_ping_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      server_node TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_ws_sessions_user ON ws_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_ws_sessions_prop ON ws_sessions(property_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_ws_sessions_active ON ws_sessions(is_active);`,
  },
  {
    name: "tenant.policy_exceptions_and_advanced_policies",
    q: `ALTER TABLE assignments ADD COLUMN IF NOT EXISTS has_policy_exception BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE assignments ADD COLUMN IF NOT EXISTS policy_exception_reason TEXT;
        ALTER TABLE assignments ADD COLUMN IF NOT EXISTS policy_approved_by TEXT;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_strict_gender_segregation BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_strict_family_segregation BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_adaptive_learning BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_require_exception_approval BOOLEAN NOT NULL DEFAULT true;`,
  },
  {
    name: "tenant.composite_performance_indexes",
    q: `CREATE INDEX IF NOT EXISTS idx_assignments_room_status ON assignments(room_id, status);
        CREATE INDEX IF NOT EXISTS idx_assignments_profile_status ON assignments(profile_id, status);
        CREATE INDEX IF NOT EXISTS idx_rooms_building_status ON rooms(building_id, status);
        CREATE INDEX IF NOT EXISTS idx_reservations_room_status ON reservations(room_id, status);
        CREATE INDEX IF NOT EXISTS idx_assignments_policy_exception ON assignments(has_policy_exception);`,
  },
  {
    name: "tenant.settings.hosting_request_signature_policy",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS hosting_request_signature_policy JSONB DEFAULT '[]'::jsonb;`,
  },
  {
    name: "tenant.settings.job_level_policies",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS job_level_policies JSONB DEFAULT '[]'::jsonb;`,
  },
  {
    name: "tenant.profiles.previous_profile_id",
    q: `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS previous_profile_id TEXT DEFAULT '';`,
  },
  {
    name: "tenant.custom_report_templates",
    q: `CREATE TABLE IF NOT EXISTS custom_report_templates (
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
    );`,
  },
  {
    name: "tenant.assignments.profile_status_active_index",
    q: `CREATE INDEX IF NOT EXISTS idx_assignments_profile_status_active ON assignments(profile_id, status) WHERE status = 'ACTIVE';`,
  },
  {
    name: "tenant.reservations.checkin_status_index",
    q: `CREATE INDEX IF NOT EXISTS idx_reservations_checkin_status ON reservations(check_in_date, status);`,
  },
  {
    name: "tenant.activity_logs.property_timestamp_index",
    q: `CREATE INDEX IF NOT EXISTS idx_activity_logs_property_timestamp ON activity_logs(property_id, "timestamp" DESC);`,
  },
  {
    name: "tenant.profiles.national_id_btree_index",
    q: `CREATE INDEX IF NOT EXISTS idx_profiles_national_id_btree ON profiles(national_id) WHERE national_id IS NOT NULL AND national_id != '';`,
  },
  {
    name: "tenant.property_whatsapp_configs.meta_cloud_fields",
    q: `
      ALTER TABLE property_whatsapp_configs
        ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'baileys',
        ADD COLUMN IF NOT EXISTS meta_access_token TEXT,
        ADD COLUMN IF NOT EXISTS meta_phone_number_id TEXT,
        ADD COLUMN IF NOT EXISTS meta_waba_id TEXT;
    `,
  },
  {
    name: "tenant.clean_duplicate_indexes",
    q: `
      DROP INDEX IF EXISTS assignments_profile_id_idx;
      DROP INDEX IF EXISTS idx_assignments_profile;
      DROP INDEX IF EXISTS assignments_room_id_idx;
      DROP INDEX IF EXISTS idx_assignments_room;
      DROP INDEX IF EXISTS idx_rooms_building;
      DROP INDEX IF EXISTS rooms_building_id_idx;
      DROP INDEX IF EXISTS profiles_national_id_idx;
      DROP INDEX IF EXISTS profiles_profile_id_idx;
    `,
  },
  {
    name: "tenant.rooms.chk_status_inspected",
    q: `DO $$ BEGIN
      ALTER TABLE rooms DROP CONSTRAINT IF EXISTS chk_rooms_status;
      ALTER TABLE rooms ADD CONSTRAINT chk_rooms_status
        CHECK (status IN ('available', 'occupied', 'dirty', 'occupied_dirty', 'occupied_vacation', 'out_of_service', 'out_of_order', 'room_vacant', 'bed_vacant', 'room_and_bed_vacant', 'inspected', 'in_cleaning'));
    END $$`,
  },
  {
    name: "whatsapp_anti_ban_v2",
    q: `
      ALTER TABLE IF EXISTS whatsapp_outbox_queue ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;
      CREATE TABLE IF NOT EXISTS whatsapp_opt_outs (
        id SERIAL PRIMARY KEY,
        property_id INTEGER NOT NULL,
        phone TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'reply',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_wa_opt_outs_prop_phone ON whatsapp_opt_outs (property_id, phone);
    `,
  },
  {
    name: "maintenance.ticket_system_v1",
    q: `
      ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS source TEXT;
      ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
      CREATE TABLE IF NOT EXISTS maintenance_events (
        id SERIAL PRIMARY KEY,
        ticket_id INTEGER NOT NULL REFERENCES maintenance(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        from_value TEXT,
        to_value TEXT,
        comment TEXT,
        actor_name TEXT,
        actor_user_id INTEGER,
        actor_profile_id INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_maintenance_events_ticket ON maintenance_events (ticket_id, created_at);
    `,
  },
  {
    name: "settings.maintenance_report",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS maintenance_report_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS maintenance_report_emails TEXT;`,
  },
  {
    name: "settings.housing_report",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_report_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_report_emails TEXT;`,
  },
  {
    name: "settings.report_language_and_time",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS maintenance_report_lang TEXT NOT NULL DEFAULT 'en';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS maintenance_report_hour INTEGER NOT NULL DEFAULT 22;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS maintenance_report_minute INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS maintenance_report_last_sent TEXT;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_report_lang TEXT NOT NULL DEFAULT 'en';
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_report_hour INTEGER NOT NULL DEFAULT 21;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_report_minute INTEGER NOT NULL DEFAULT 30;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS housing_report_last_sent TEXT;`,
  },
  {
    name: "maintenance_services.catalogue",
    q: `CREATE TABLE IF NOT EXISTS maintenance_services (
        id SERIAL PRIMARY KEY,
        category TEXT NOT NULL DEFAULT 'maintenance',
        key TEXT NOT NULL,
        label_ar TEXT NOT NULL,
        label_en TEXT NOT NULL,
        target_minutes INTEGER NOT NULL DEFAULT 240,
        active BOOLEAN NOT NULL DEFAULT true,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_maintenance_services_category_key ON maintenance_services (category, key);`,
  },
  {
    name: "report_schedules.create",
    q: `CREATE TABLE IF NOT EXISTS report_schedules (
        id SERIAL PRIMARY KEY,
        report_key TEXT NOT NULL,
        frequency TEXT NOT NULL DEFAULT 'daily',
        day_of_week INTEGER,
        day_of_month INTEGER,
        hour INTEGER NOT NULL DEFAULT 8,
        recipients TEXT NOT NULL,
        lang TEXT NOT NULL DEFAULT 'ar',
        filters JSONB NOT NULL DEFAULT '{}'::jsonb,
        enabled BOOLEAN NOT NULL DEFAULT true,
        created_by INTEGER NOT NULL,
        created_by_name TEXT,
        last_run_at TIMESTAMPTZ,
        last_status TEXT,
        last_error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
  },
  {
    // One ACTIVE stay per person, enforced by the database (only when the
    // existing data allows it; otherwise skipped with a notice and retried
    // on the next start once the duplicates are cleaned up).
    name: "assignments.one_active_per_profile",
    q: `DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM assignments WHERE status = 'ACTIVE'
          GROUP BY profile_id HAVING count(*) > 1
        ) THEN
          CREATE UNIQUE INDEX IF NOT EXISTS uq_assignments_one_active_per_profile
            ON assignments (profile_id) WHERE status = 'ACTIVE';
        ELSE
          RAISE NOTICE 'uq_assignments_one_active_per_profile skipped: some profiles have more than one ACTIVE stay';
        END IF;
      END $$;`,
  },
  {
    // Users and role templates live in the public schema; nothing per tenant.
    name: "role_templates.public_only",
    q: `SELECT 1`,
  },
  // === Front office core: rates, folios, business date (Opera-shaped) ===
  {
    name: "tenant.rate_plans",
    q: `CREATE TABLE IF NOT EXISTS rate_plans (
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
      CREATE INDEX IF NOT EXISTS idx_rate_plans_active ON rate_plans (is_active);`,
  },
  {
    name: "tenant.rate_plan_prices",
    q: `CREATE TABLE IF NOT EXISTS rate_plan_prices (
        id SERIAL PRIMARY KEY,
        rate_plan_id INTEGER NOT NULL REFERENCES rate_plans(id) ON DELETE CASCADE,
        room_type TEXT NOT NULL,
        amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_rate_plan_prices_type ON rate_plan_prices (rate_plan_id, room_type);`,
  },
  {
    name: "tenant.rate_seasons",
    q: `CREATE TABLE IF NOT EXISTS rate_seasons (
        id SERIAL PRIMARY KEY,
        rate_plan_id INTEGER NOT NULL REFERENCES rate_plans(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        multiplier NUMERIC(6,3) NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_rate_seasons_plan ON rate_seasons (rate_plan_id);`,
  },
  {
    name: "tenant.folios",
    q: `CREATE TABLE IF NOT EXISTS folios (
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
      CREATE INDEX IF NOT EXISTS idx_folios_checkout ON folios (check_out_date);`,
  },
  {
    name: "tenant.folio_postings",
    q: `CREATE TABLE IF NOT EXISTS folio_postings (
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
        WHERE source IN ('rate','tax') AND voided_at IS NULL;`,
  },
  {
    name: "tenant.room_dimensions_and_night_audit",
    q: `ALTER TABLE rooms ADD COLUMN IF NOT EXISTS cost_center TEXT NOT NULL DEFAULT '';
      ALTER TABLE rooms ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT '';
      ALTER TABLE folio_postings ADD COLUMN IF NOT EXISTS cost_center TEXT NOT NULL DEFAULT '';
      ALTER TABLE folio_postings ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT '';
      CREATE TABLE IF NOT EXISTS night_audit_runs (
        id SERIAL PRIMARY KEY,
        business_date TEXT NOT NULL,
        posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        posted_by TEXT,
        folios INTEGER NOT NULL DEFAULT 0,
        room_charges NUMERIC(12,2) NOT NULL DEFAULT 0,
        taxes NUMERIC(12,2) NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'EGP'
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_night_audit_runs_date
        ON night_audit_runs (business_date);`,
  },
  {
    name: "tenant.purchase_request_item_store_item",
    q: `ALTER TABLE purchase_request_items
          ADD COLUMN IF NOT EXISTS store_item_id INTEGER;
      CREATE INDEX IF NOT EXISTS idx_purchase_request_items_store_item
        ON purchase_request_items (store_item_id);`,
  },
  {
    name: "tenant.end_of_day_reopen",
    q: `ALTER TABLE end_of_day_runs
          ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ;
      ALTER TABLE end_of_day_runs
          ADD COLUMN IF NOT EXISTS reopened_by TEXT;
      ALTER TABLE end_of_day_runs
          ADD COLUMN IF NOT EXISTS reopen_reason TEXT NOT NULL DEFAULT '';`,
  },
  {
    name: "tenant.night_audit_exceptions",
    q: `ALTER TABLE night_audit_runs
          ADD COLUMN IF NOT EXISTS exceptions JSONB NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE night_audit_runs
          ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
  },
  {
    name: "tenant.business_dates",
    q: `CREATE TABLE IF NOT EXISTS business_dates (
        id SERIAL PRIMARY KEY,
        business_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_closed_at TIMESTAMPTZ,
        last_closed_by TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_business_dates_current ON business_dates (business_date);`,
  },
  {
    name: "tenant.end_of_day_runs",
    q: `CREATE TABLE IF NOT EXISTS end_of_day_runs (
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
      CREATE UNIQUE INDEX IF NOT EXISTS uq_end_of_day_runs_date ON end_of_day_runs (business_date);`,
  },
  {
    name: "reservations.audit_created_by",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS created_by TEXT",
  },
  {
    name: "reservations.audit_cancelled_at",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ",
  },
  {
    name: "reservations.audit_cancelled_by",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS cancelled_by TEXT",
  },
  {
    name: "tenant.end_of_day_reports",
    q: `CREATE TABLE IF NOT EXISTS end_of_day_reports (
        id SERIAL PRIMARY KEY,
        business_date TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'not_processed',
        data JSONB NOT NULL DEFAULT '{}'::jsonb,
        generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        generated_by TEXT,
        filed_at TIMESTAMPTZ,
        filed_by TEXT,
        sent_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_eod_reports_date_kind ON end_of_day_reports (business_date, kind);`,
  },

  // === Missing foreign-key indexes (perf audit) ===
  // Every FK gets an index so joins and cascade checks do not scan the table.
  {
    name: "tenant.folios.rate_plan_id_index",
    q: "CREATE INDEX IF NOT EXISTS idx_folios_rate_plan ON folios (rate_plan_id)",
  },
  {
    name: "tenant.room_keys.lock_id_index",
    q: "CREATE INDEX IF NOT EXISTS idx_room_keys_lock ON room_keys (lock_id)",
  },
  {
    name: "tenant.survey_item_responses.item_id_index",
    q: "CREATE INDEX IF NOT EXISTS idx_survey_item_responses_item ON survey_item_responses (item_id)",
  },
  {
    name: "tenant.survey_item_responses.template_id_index",
    q: "CREATE INDEX IF NOT EXISTS idx_survey_item_responses_template ON survey_item_responses (template_id)",
  },

  // === ERP · suppliers module (supplier master + cost-centre dimension) ===
  // Idempotent like every tenant migration: safe to run on every boot, and it
  // lands in every property schema including newly provisioned ones.
  {
    name: "tenant.erp.cost_centers",
    q: `CREATE TABLE IF NOT EXISTS cost_centers (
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
      CREATE INDEX IF NOT EXISTS idx_cost_centers_status ON cost_centers (status);`,
  },
  {
    name: "tenant.erp.suppliers",
    q: `CREATE TABLE IF NOT EXISTS suppliers (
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
      CREATE INDEX IF NOT EXISTS idx_suppliers_cost_center ON suppliers (cost_center_id);`,
  },

  // === ERP · procurement module (request -> order -> receipt -> invoice -> payment) ===
  {
    name: "tenant.erp.purchase_requests",
    q: `CREATE TABLE IF NOT EXISTS purchase_requests (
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
      CREATE INDEX IF NOT EXISTS idx_purchase_requests_created ON purchase_requests (created_at);`,
  },
  {
    name: "tenant.erp.purchase_request_items",
    q: `CREATE TABLE IF NOT EXISTS purchase_request_items (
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
      CREATE INDEX IF NOT EXISTS idx_purchase_request_items_request ON purchase_request_items (request_id);`,
  },
  {
    name: "tenant.erp.purchase_orders",
    q: `CREATE TABLE IF NOT EXISTS purchase_orders (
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
      CREATE INDEX IF NOT EXISTS idx_purchase_orders_created ON purchase_orders (created_at);`,
  },
  {
    name: "tenant.erp.purchase_order_items",
    q: `CREATE TABLE IF NOT EXISTS purchase_order_items (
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
      CREATE INDEX IF NOT EXISTS idx_purchase_order_items_request_item ON purchase_order_items (request_item_id);`,
  },
  {
    name: "tenant.erp.goods_receipts",
    q: `CREATE TABLE IF NOT EXISTS goods_receipts (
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
      CREATE INDEX IF NOT EXISTS idx_goods_receipts_order ON goods_receipts (order_id);`,
  },
  {
    name: "tenant.erp.goods_receipt_items",
    q: `CREATE TABLE IF NOT EXISTS goods_receipt_items (
        id SERIAL PRIMARY KEY,
        receipt_id INTEGER NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
        order_item_id INTEGER NOT NULL REFERENCES purchase_order_items(id) ON DELETE CASCADE,
        quantity_received NUMERIC(12,2) NOT NULL DEFAULT 0,
        condition TEXT NOT NULL DEFAULT 'good',
        notes TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_goods_receipt_items_receipt ON goods_receipt_items (receipt_id);
      CREATE INDEX IF NOT EXISTS idx_goods_receipt_items_order_item ON goods_receipt_items (order_item_id);`,
  },
  {
    name: "tenant.erp.supplier_invoices",
    q: `CREATE TABLE IF NOT EXISTS supplier_invoices (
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
      CREATE INDEX IF NOT EXISTS idx_supplier_invoices_status ON supplier_invoices (status);`,
  },
  {
    // The dimensions the invoice's cost belongs to. Additive: an invoice that
    // predates them keeps an empty department and a null cost centre.
    // The approval trail for a purchase request: one row per step taken, so
    // who approved what and when survives the request's own status field.
    // The store requisition: a department asks, someone approves, and only an
    // approved requisition may issue the stock.
    name: "tenant.erp.store_requisitions",
    q: `CREATE TABLE IF NOT EXISTS store_requisitions (
        id SERIAL PRIMARY KEY,
        requisition_number TEXT,
        department TEXT NOT NULL DEFAULT '',
        cost_center_id INTEGER,
        status TEXT NOT NULL DEFAULT 'draft',
        notes TEXT NOT NULL DEFAULT '',
        requested_by_user_id INTEGER,
        requested_by_name TEXT NOT NULL DEFAULT '',
        submitted_at TIMESTAMPTZ,
        approved_at TIMESTAMPTZ,
        approved_by_user_id INTEGER,
        approved_by_name TEXT NOT NULL DEFAULT '',
        rejected_at TIMESTAMPTZ,
        rejected_by_name TEXT NOT NULL DEFAULT '',
        rejection_reason TEXT NOT NULL DEFAULT '',
        issued_at TIMESTAMPTZ,
        issued_by_name TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_store_requisitions_status ON store_requisitions (status);
      CREATE INDEX IF NOT EXISTS idx_store_requisitions_department ON store_requisitions (department);

      CREATE TABLE IF NOT EXISTS store_requisition_items (
        id SERIAL PRIMARY KEY,
        requisition_id INTEGER NOT NULL REFERENCES store_requisitions(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES store_items(id) ON DELETE RESTRICT,
        location_id INTEGER NOT NULL REFERENCES store_locations(id) ON DELETE RESTRICT,
        quantity NUMERIC(12,2) NOT NULL DEFAULT 0,
        issued_quantity NUMERIC(12,2) NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_store_requisition_items_request ON store_requisition_items (requisition_id);

      CREATE TABLE IF NOT EXISTS store_requisition_approvals (
        id SERIAL PRIMARY KEY,
        requisition_id INTEGER NOT NULL REFERENCES store_requisitions(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        actor_user_id INTEGER,
        actor_name TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_store_requisition_approvals_request ON store_requisition_approvals (requisition_id);`,
  },
  {
    // An expense account on the order line, so one order can mix food and
    // maintenance and still land each line where it belongs.
    name: "tenant.erp.purchase_order_items.expense_account",
    q: `ALTER TABLE purchase_order_items
        ADD COLUMN IF NOT EXISTS expense_account_code TEXT NOT NULL DEFAULT '';`,
  },
  {
    name: "tenant.erp.purchase_request_approvals",
    q: `CREATE TABLE IF NOT EXISTS purchase_request_approvals (
        id SERIAL PRIMARY KEY,
        request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        actor_user_id INTEGER,
        actor_name TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_purchase_request_approvals_request
        ON purchase_request_approvals (request_id);`,
  },
  {
    name: "tenant.erp.supplier_invoices.dimensions",
    q: `ALTER TABLE supplier_invoices
        ADD COLUMN IF NOT EXISTS cost_center_id INTEGER,
        ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT '';
      ALTER TABLE gl_lines
        ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT '';
      CREATE INDEX IF NOT EXISTS idx_gl_lines_department ON gl_lines (department);`,
  },
  {
    name: "tenant.erp.supplier_invoice_payments",
    q: `CREATE TABLE IF NOT EXISTS supplier_invoice_payments (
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
      CREATE INDEX IF NOT EXISTS idx_supplier_invoice_payments_invoice ON supplier_invoice_payments (invoice_id);`,
  },
  // === ERP · inventory module (hotel store: locations, item master, ledger) ===
  // The store is a ledger, not a quantity column: every movement is one row in
  // stock_moves and the balance is the sum of them. Receipts from procurement
  // post into it, so purchase_order_items carries the store item it feeds.
  {
    name: "tenant.erp.store_locations",
    q: `CREATE TABLE IF NOT EXISTS store_locations (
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
      CREATE INDEX IF NOT EXISTS idx_store_locations_kind ON store_locations (kind);`,
  },
  {
    name: "tenant.erp.store_items",
    q: `CREATE TABLE IF NOT EXISTS store_items (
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
      CREATE INDEX IF NOT EXISTS idx_store_items_location ON store_items (default_location_id);`,
  },
  {
    name: "tenant.erp.stock_moves",
    q: `CREATE TABLE IF NOT EXISTS stock_moves (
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
      CREATE INDEX IF NOT EXISTS idx_stock_moves_reference ON stock_moves (reference_type, reference_id);`,
  },
  {
    // Which store item a purchase order line feeds, so a goods receipt can post
    // into the ledger without anyone re-keying the item. Existing orders stay
    // valid: the column is nullable and lines without it simply do not post.
    name: "tenant.erp.purchase_order_items.store_item_id",
    q: `ALTER TABLE purchase_order_items
        ADD COLUMN IF NOT EXISTS store_item_id INTEGER REFERENCES store_items(id) ON DELETE SET NULL;`,
  },
  {
    // Memberships: the hotel's own club. Tiers carry the price and the billing
    // period; a member holds one subscription at a time; a card is issued
    // against a subscription, not against the person, so a lost card is
    // replaced rather than re-issued by hand. Freezes store both dates so the
    // end date can be extended by the frozen days when the freeze is lifted.
    name: "tenant.club.memberships",
    q: `CREATE TABLE IF NOT EXISTS membership_tiers (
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
      CREATE INDEX IF NOT EXISTS idx_membership_cards_status ON membership_cards (status);`,
  },
  {
    // Sports activities: the class, the weekly slots it runs in, who is booked
    // into it, and attendance per occurrence. Members and walk-ins are both
    // participants; a walk-in carries their own name and phone instead of a
    // member id, so the hotel can sell a class without inventing a membership.
    name: "tenant.club.sports",
    q: `CREATE TABLE IF NOT EXISTS sport_activities (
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
      CREATE INDEX IF NOT EXISTS idx_sport_attendance_date ON sport_attendance (session_date);`,
  },
  {
    // Restaurant and POS: outlets, their menus, their tables and the checks
    // that run through them. A check copies the name and price of each line,
    // so a bill reprinted next month reads exactly as it did the night it was
    // opened, and the totals live on the check rather than being recomputed.
    name: "tenant.fnb.restaurant",
    q: `CREATE TABLE IF NOT EXISTS restaurant_outlets (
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
      CREATE INDEX IF NOT EXISTS idx_restaurant_check_items_item ON restaurant_check_items (menu_item_id);`,
  },
  {
    // Human resources: the employment record behind a person, separate from the
    // maintenance roster in `workers`. Departments hold the cost centre, an
    // employee carries the salary the payroll run reads, a contract is what was
    // signed, leave is what was asked for and decided, attendance is the day,
    // and a payroll run keeps its own totals so it can refuse to post a month
    // whose lines do not add up.
    name: "tenant.hr.core",
    q: `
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
      CREATE INDEX IF NOT EXISTS idx_hr_payroll_lines_run ON hr_payroll_lines (run_id);`,
  },
  {
    // Accounting: the general ledger. Accounts carry a type and a normal
    // balance; an entry is a draft until it is posted, and only a balanced one
    // may post; a posted entry is corrected by a reversing entry rather than an
    // edit, so the ledger keeps its history.
    name: "tenant.accounting.ledger",
    q: `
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
      CREATE INDEX IF NOT EXISTS idx_gl_lines_cost_center ON gl_lines (cost_center);`,
  },
  {
    // Accounting periods: a closed month refuses new entries and refuses to post
    // a draft, so "November is final" is a fact the database enforces rather
    // than a note in someone's head.
    name: "tenant.accounting.periods",
    q: `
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
      CREATE UNIQUE INDEX IF NOT EXISTS uq_gl_periods_period ON gl_periods (period);`,
  },
  {
    // provisionTenantSchema copies these tables from public and then dropped
    // property_id, but their Drizzle definitions select it, so a newly
    // provisioned property failed with "column property_id does not exist"
    // (GET /portal-contacts returned 500, and the portal feed with it). The
    // column is put back here for every tenant, old and new.
    name: "tenant.portal_tables.property_id",
    q: `
      ALTER TABLE IF EXISTS hosting_requests ADD COLUMN IF NOT EXISTS property_id INTEGER;
      ALTER TABLE IF EXISTS portal_contacts ADD COLUMN IF NOT EXISTS property_id INTEGER;
      ALTER TABLE IF EXISTS portal_conversations ADD COLUMN IF NOT EXISTS property_id INTEGER;
      ALTER TABLE IF EXISTS portal_food_menu ADD COLUMN IF NOT EXISTS property_id INTEGER;
      ALTER TABLE IF EXISTS portal_meal_orders ADD COLUMN IF NOT EXISTS property_id INTEGER;
      ALTER TABLE IF EXISTS portal_notifications ADD COLUMN IF NOT EXISTS property_id INTEGER;
      ALTER TABLE IF EXISTS portal_transport_bookings ADD COLUMN IF NOT EXISTS property_id INTEGER;
      ALTER TABLE IF EXISTS portal_transport_schedules ADD COLUMN IF NOT EXISTS property_id INTEGER;`,
  },
  {
    // The expense account a supplier invoice posted to was taken from the
    // request and never stored, so a refused invoice had no record of where it
    // was meant to land and could not be reposted without guessing. The column
    // is additive and the backfill reads the truth from the ledger itself: the
    // debit line of the invoice's own entry that is neither input VAT (1070)
    // nor the payable (2010). Invoices with no such line keep '' and stay
    // unrepostable. The UPDATE only touches rows where the code is still empty,
    // so running it again on every boot changes nothing.
    name: "tenant.supplier_invoices.expense_account_code",
    q: `
      ALTER TABLE IF EXISTS supplier_invoices ADD COLUMN IF NOT EXISTS expense_account_code TEXT NOT NULL DEFAULT '';
      UPDATE supplier_invoices si
         SET expense_account_code = (
           SELECT l.account_code
             FROM gl_entries e
             JOIN gl_lines l ON l.entry_id = e.id
            WHERE e.source_type = 'procurement'
              AND e.source_id = si.id
              AND l.debit > 0
              AND l.account_code NOT IN ('1070', '2010')
            ORDER BY e.id
            LIMIT 1)
       WHERE si.expense_account_code = '';`,
  },

  // === Cost centres: the database refuses a delete, not only the route ===
  // Every cost_center_id foreign key was ON DELETE SET NULL, so a delete that
  // got past the route blanked the reference on items, movements, suppliers,
  // requests and orders. The route now counts references, but app code is
  // bypassed by a script, an import or a direct query. The database is not.
  // RESTRICT makes that blanking impossible rather than unlikely.
  {
    name: "tenant.cost_centers.delete_restrict",
    q: `
      ALTER TABLE IF EXISTS store_items DROP CONSTRAINT IF EXISTS store_items_cost_center_id_fkey;
      ALTER TABLE IF EXISTS store_items DROP CONSTRAINT IF EXISTS store_items_cost_center_fk;
      ALTER TABLE IF EXISTS store_items ADD CONSTRAINT store_items_cost_center_fk FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS stock_moves DROP CONSTRAINT IF EXISTS stock_moves_cost_center_id_fkey;
      ALTER TABLE IF EXISTS stock_moves DROP CONSTRAINT IF EXISTS stock_moves_cost_center_fk;
      ALTER TABLE IF EXISTS stock_moves ADD CONSTRAINT stock_moves_cost_center_fk FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS suppliers DROP CONSTRAINT IF EXISTS suppliers_cost_center_id_fkey;
      ALTER TABLE IF EXISTS suppliers DROP CONSTRAINT IF EXISTS suppliers_cost_center_fk;
      ALTER TABLE IF EXISTS suppliers ADD CONSTRAINT suppliers_cost_center_fk FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_cost_center_id_fkey;
      ALTER TABLE IF EXISTS purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_cost_center_fk;
      ALTER TABLE IF EXISTS purchase_requests ADD CONSTRAINT purchase_requests_cost_center_fk FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_cost_center_id_fkey;
      ALTER TABLE IF EXISTS purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_cost_center_fk;
      ALTER TABLE IF EXISTS purchase_orders ADD CONSTRAINT purchase_orders_cost_center_fk FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id) ON DELETE RESTRICT;`,
  },

  // === HR employees: history is not deleted with the person ===
  // Four employee references were ON DELETE CASCADE, so deleting an employee
  // silently took their contracts, leave requests, attendance and documents
  // with them, while payroll lines already refused. History that disappears
  // without a trace is worse than a delete that says no.
  {
    name: "tenant.hr_employees.delete_restrict",
    q: `
      ALTER TABLE IF EXISTS hr_contracts DROP CONSTRAINT IF EXISTS hr_contracts_employee_id_fkey;
      ALTER TABLE IF EXISTS hr_contracts DROP CONSTRAINT IF EXISTS hr_contracts_employee_fk;
      ALTER TABLE IF EXISTS hr_contracts ADD CONSTRAINT hr_contracts_employee_fk FOREIGN KEY (employee_id) REFERENCES hr_employees(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS hr_leave_requests DROP CONSTRAINT IF EXISTS hr_leave_requests_employee_id_fkey;
      ALTER TABLE IF EXISTS hr_leave_requests DROP CONSTRAINT IF EXISTS hr_leave_requests_employee_fk;
      ALTER TABLE IF EXISTS hr_leave_requests ADD CONSTRAINT hr_leave_requests_employee_fk FOREIGN KEY (employee_id) REFERENCES hr_employees(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS hr_attendance DROP CONSTRAINT IF EXISTS hr_attendance_employee_id_fkey;
      ALTER TABLE IF EXISTS hr_attendance DROP CONSTRAINT IF EXISTS hr_attendance_employee_fk;
      ALTER TABLE IF EXISTS hr_attendance ADD CONSTRAINT hr_attendance_employee_fk FOREIGN KEY (employee_id) REFERENCES hr_employees(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS hr_member_documents DROP CONSTRAINT IF EXISTS hr_member_documents_employee_id_fkey;
      ALTER TABLE IF EXISTS hr_member_documents DROP CONSTRAINT IF EXISTS hr_member_documents_employee_fk;
      ALTER TABLE IF EXISTS hr_member_documents ADD CONSTRAINT hr_member_documents_employee_fk FOREIGN KEY (employee_id) REFERENCES hr_employees(id) ON DELETE RESTRICT;`,
  },

  // === Sports sessions: attendance is not deleted with the timetable ===
  {
    name: "tenant.sport_attendance.session_restrict",
    q: `
      ALTER TABLE IF EXISTS sport_attendance DROP CONSTRAINT IF EXISTS sport_attendance_session_id_fkey;
      ALTER TABLE IF EXISTS sport_attendance DROP CONSTRAINT IF EXISTS sport_attendance_session_fk;
      ALTER TABLE IF EXISTS sport_attendance ADD CONSTRAINT sport_attendance_session_fk FOREIGN KEY (session_id) REFERENCES sport_sessions(id) ON DELETE RESTRICT;`,
  },

  // === Rooms: a room that people lived in is never deleted with its history ===
  // These five references were ON DELETE CASCADE, and the delete route also
  // deleted the rows outright inside try/catch blocks. Either way, deleting a
  // room erased its past residents, reservations, hostings, tickets and
  // inventory. RESTRICT makes that impossible at the database level.
  {
    name: "tenant.rooms.history_restrict",
    q: `
      ALTER TABLE IF EXISTS assignments DROP CONSTRAINT IF EXISTS assignments_room_id_fkey;
      ALTER TABLE IF EXISTS assignments DROP CONSTRAINT IF EXISTS assignments_room_fk;
      ALTER TABLE IF EXISTS assignments ADD CONSTRAINT assignments_room_fk FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS reservations DROP CONSTRAINT IF EXISTS reservations_room_id_fkey;
      ALTER TABLE IF EXISTS reservations DROP CONSTRAINT IF EXISTS reservations_room_fk;
      ALTER TABLE IF EXISTS reservations ADD CONSTRAINT reservations_room_fk FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS hostings DROP CONSTRAINT IF EXISTS hostings_room_id_fkey;
      ALTER TABLE IF EXISTS hostings DROP CONSTRAINT IF EXISTS hostings_room_fk;
      ALTER TABLE IF EXISTS hostings ADD CONSTRAINT hostings_room_fk FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS maintenance DROP CONSTRAINT IF EXISTS maintenance_room_id_fkey;
      ALTER TABLE IF EXISTS maintenance DROP CONSTRAINT IF EXISTS maintenance_room_fk;
      ALTER TABLE IF EXISTS maintenance ADD CONSTRAINT maintenance_room_fk FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS room_inventory DROP CONSTRAINT IF EXISTS room_inventory_room_id_fkey;
      ALTER TABLE IF EXISTS room_inventory DROP CONSTRAINT IF EXISTS room_inventory_room_fk;
      ALTER TABLE IF EXISTS room_inventory ADD CONSTRAINT room_inventory_room_fk FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT;`,
  },

  // === Residents: a profile that has a history is archived, never deleted ===
  // Four profile references were ON DELETE CASCADE - assignments, hostings,
  // documents and vacations - so deleting a former resident erased where they
  // lived and what they filed. RESTRICT makes the database refuse.
  {
    name: "tenant.profiles.history_restrict",
    q: `
      ALTER TABLE IF EXISTS assignments DROP CONSTRAINT IF EXISTS assignments_profile_id_fkey;
      ALTER TABLE IF EXISTS assignments DROP CONSTRAINT IF EXISTS assignments_profile_fk;
      ALTER TABLE IF EXISTS assignments ADD CONSTRAINT assignments_profile_fk FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS hostings DROP CONSTRAINT IF EXISTS hostings_profile_id_fkey;
      ALTER TABLE IF EXISTS hostings DROP CONSTRAINT IF EXISTS hostings_profile_fk;
      ALTER TABLE IF EXISTS hostings ADD CONSTRAINT hostings_profile_fk FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS profile_documents DROP CONSTRAINT IF EXISTS profile_documents_profile_id_fkey;
      ALTER TABLE IF EXISTS profile_documents DROP CONSTRAINT IF EXISTS profile_documents_profile_fk;
      ALTER TABLE IF EXISTS profile_documents ADD CONSTRAINT profile_documents_profile_fk FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE RESTRICT;
      ALTER TABLE IF EXISTS profile_vacations DROP CONSTRAINT IF EXISTS profile_vacations_profile_id_fkey;
      ALTER TABLE IF EXISTS profile_vacations DROP CONSTRAINT IF EXISTS profile_vacations_profile_fk;
      ALTER TABLE IF EXISTS profile_vacations ADD CONSTRAINT profile_vacations_profile_fk FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE RESTRICT;`,
  },
  {
    name: "tenant.activity_registrations.activity_fk",
    q: `
      -- Registrations were written without any reference to the activity they
      -- belong to, so a deleted activity left them pointing at nothing. Add the
      -- constraint where the existing data can satisfy it; pre-existing orphans
      -- are left alone rather than deleted by a migration.
      DO $$
      BEGIN
        -- Only in a schema that has both tables: a tenant schema without them
        -- must not fail the migration, and a missing referenced table would.
        IF to_regclass('activity_registrations') IS NOT NULL
           AND to_regclass('activities') IS NOT NULL THEN
          IF NOT EXISTS (
            SELECT 1 FROM activity_registrations r
            LEFT JOIN activities a ON a.id = r.activity_id
            WHERE a.id IS NULL
          ) THEN
            ALTER TABLE activity_registrations DROP CONSTRAINT IF EXISTS activity_registrations_activity_id_fkey;
            ALTER TABLE activity_registrations DROP CONSTRAINT IF EXISTS activity_registrations_activity_fk;
            ALTER TABLE activity_registrations ADD CONSTRAINT activity_registrations_activity_fk FOREIGN KEY (activity_id) REFERENCES activities(id) ON DELETE RESTRICT;
          END IF;
        END IF;
      END $$;`,
  },
  {
    name: "tenant.purchase_orders.source_ref",
    q: `
      DO $$
      BEGIN
        IF to_regclass('purchase_orders') IS NOT NULL THEN
          ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS source_ref text;
        END IF;
      END $$;`,
  },
  {
    name: "tenant.portal_documents.uploaded_by",
    q: `
      DO $$
      BEGIN
        IF to_regclass('portal_documents') IS NOT NULL THEN
          ALTER TABLE portal_documents ADD COLUMN IF NOT EXISTS uploaded_by text;
        END IF;
      END $$;`,
  },
  {
    name: "tenant.portal_notifications.related_activity",
    q: `
      DO $$
      BEGIN
        IF to_regclass('portal_notifications') IS NOT NULL THEN
          ALTER TABLE portal_notifications ADD COLUMN IF NOT EXISTS related_activity_id integer;
        END IF;
      END $$;`,
  },
  {
    name: "tenant.hosting_companions.history_restrict",
    q: `
      ALTER TABLE IF EXISTS hosting_companions DROP CONSTRAINT IF EXISTS hosting_companions_hosting_id_fkey;
      ALTER TABLE IF EXISTS hosting_companions DROP CONSTRAINT IF EXISTS hosting_companions_hosting_fk;
      ALTER TABLE IF EXISTS hosting_companions ADD CONSTRAINT hosting_companions_hosting_fk FOREIGN KEY (hosting_id) REFERENCES hostings(id) ON DELETE RESTRICT;`,
  },
  {
    // Stock reaches the books. Everything here happens once, on the boot that
    // adds the column: the moves already written are marked as older than the
    // ledger, and a property that has a chart gets the three accounts stock
    // needs. A code the hotel already uses for something of its own is left as
    // it is.
    name: "tenant.erp.stock_ledger_accounts",
    q: `
      ALTER TABLE IF EXISTS supplier_invoices
        ADD COLUMN IF NOT EXISTS allocations JSONB NOT NULL DEFAULT '[]'::jsonb;
      DO $$
      BEGIN
        IF to_regclass(current_schema() || '.stock_moves') IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema()
                AND table_name = 'stock_moves'
                AND column_name = 'before_ledger'
           ) THEN
          ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS gl_entry_id INTEGER;
          ALTER TABLE stock_moves ADD COLUMN before_ledger BOOLEAN NOT NULL DEFAULT false;
          UPDATE stock_moves SET before_ledger = true;
          CREATE INDEX IF NOT EXISTS idx_stock_moves_gl_entry ON stock_moves (gl_entry_id);
          INSERT INTO gl_accounts
            (code, name_ar, name_en, account_type, parent_id, is_postable, normal_balance)
          SELECT v.code, v.name_ar, v.name_en, v.account_type, p.id, true, v.normal_balance
            FROM (VALUES
              ('2050', 'بضاعة مستلمة لم تصل فاتورتها', 'Goods received, not invoiced', 'liability', 'credit', '2000'),
              ('3030', 'أرصدة افتتاحية', 'Opening balances', 'equity', 'credit', '3000'),
              ('5090', 'فروق جرد المخزون', 'Stock count differences', 'expense', 'debit', '5000')
            ) AS v(code, name_ar, name_en, account_type, normal_balance, parent)
            JOIN gl_accounts p ON p.code = v.parent
          ON CONFLICT (code) DO NOTHING;
        END IF;
      END $$;`,
  },
  {
    name: "tenant.settings.company_profile",
    q: `ALTER TABLE IF EXISTS settings
          ADD COLUMN IF NOT EXISTS company_profile JSONB NOT NULL DEFAULT '{}'::jsonb;`,
  },
  {
    // Cash drawers and the checks a hotel can turn on. Nothing is refused until
    // someone turns a check on. The account for drawer differences is added
    // once, on the boot that creates the tables, to a hotel that has a chart.
    name: "tenant.erp.cash_controls",
    q: `
      ALTER TABLE IF EXISTS settings
        ADD COLUMN IF NOT EXISTS controls JSONB NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE IF EXISTS gl_entries
        ADD COLUMN IF NOT EXISTS created_by_user_id INTEGER,
        ADD COLUMN IF NOT EXISTS created_by_name TEXT NOT NULL DEFAULT '';
      DO $$
      BEGIN
        IF to_regclass(current_schema() || '.cash_shifts') IS NULL THEN
          IF to_regclass(current_schema() || '.gl_accounts') IS NOT NULL THEN
            INSERT INTO gl_accounts
              (code, name_ar, name_en, account_type, parent_id, is_postable, normal_balance)
            SELECT '5100', 'عجز وزيادة الخزينة', 'Cash over and short', 'expense', p.id, true, 'debit'
              FROM gl_accounts p WHERE p.code = '5000'
            ON CONFLICT (code) DO NOTHING;
          END IF;
          CREATE TABLE IF NOT EXISTS cash_shifts (
            id SERIAL PRIMARY KEY,
            shift_number TEXT NOT NULL DEFAULT '',
            user_id INTEGER NOT NULL,
            user_name TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open',
            opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            opening_float NUMERIC(14,2) NOT NULL DEFAULT 0,
            closed_at TIMESTAMPTZ,
            closed_by_name TEXT NOT NULL DEFAULT '',
            expected_cash NUMERIC(14,2),
            counted_cash NUMERIC(14,2),
            note TEXT NOT NULL DEFAULT ''
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_shifts_one_open ON cash_shifts (user_id) WHERE status = 'open';
          CREATE INDEX IF NOT EXISTS idx_cash_shifts_opened ON cash_shifts (opened_at);
          CREATE TABLE IF NOT EXISTS cash_movements (
            id SERIAL PRIMARY KEY,
            shift_id INTEGER REFERENCES cash_shifts(id) ON DELETE RESTRICT,
            user_id INTEGER,
            user_name TEXT NOT NULL DEFAULT '',
            method TEXT NOT NULL DEFAULT 'cash',
            amount NUMERIC(14,2) NOT NULL,
            currency TEXT NOT NULL DEFAULT 'EGP',
            source_type TEXT NOT NULL,
            source_id INTEGER,
            note TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_cash_movements_shift ON cash_movements (shift_id);
          CREATE INDEX IF NOT EXISTS idx_cash_movements_created ON cash_movements (created_at);
        END IF;
      END $$;`,
  },
  {
    // Companies and agents that pay their guests' bills later. Their debt has
    // an account of its own, added once with the tables to a hotel that has a
    // chart; a code already in use is left as it is.
    name: "tenant.erp.client_accounts",
    q: `
      DO $$
      BEGIN
        IF to_regclass(current_schema() || '.client_accounts') IS NULL THEN
          IF to_regclass(current_schema() || '.gl_accounts') IS NOT NULL THEN
            INSERT INTO gl_accounts
              (code, name_ar, name_en, account_type, parent_id, is_postable, normal_balance)
            SELECT '1080', 'مدينون - شركات ووكلاء', 'Company receivables', 'asset', p.id, true, 'debit'
              FROM gl_accounts p WHERE p.code = '1000'
            ON CONFLICT (code) DO NOTHING;
          END IF;
          CREATE TABLE IF NOT EXISTS client_accounts (
            id SERIAL PRIMARY KEY,
            code TEXT NOT NULL,
            name_ar TEXT NOT NULL DEFAULT '',
            name_en TEXT NOT NULL DEFAULT '',
            kind TEXT NOT NULL DEFAULT 'company',
            tax_id TEXT NOT NULL DEFAULT '',
            contact_name TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '',
            credit_limit NUMERIC(14,2),
            payment_days INTEGER NOT NULL DEFAULT 30,
            status TEXT NOT NULL DEFAULT 'active',
            notes TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_client_accounts_code ON client_accounts (code);
          CREATE TABLE IF NOT EXISTS client_lines (
            id SERIAL PRIMARY KEY,
            client_id INTEGER NOT NULL REFERENCES client_accounts(id) ON DELETE RESTRICT,
            kind TEXT NOT NULL,
            line_date DATE NOT NULL,
            due_date DATE NOT NULL,
            amount NUMERIC(14,2) NOT NULL,
            folio_id INTEGER,
            folio_posting_id INTEGER,
            method TEXT NOT NULL DEFAULT '',
            reference TEXT NOT NULL DEFAULT '',
            note TEXT NOT NULL DEFAULT '',
            created_by TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            voided_at TIMESTAMPTZ,
            voided_by TEXT NOT NULL DEFAULT ''
          );
          CREATE INDEX IF NOT EXISTS idx_client_lines_client ON client_lines (client_id, line_date);
          CREATE UNIQUE INDEX IF NOT EXISTS uq_client_lines_folio_posting ON client_lines (folio_posting_id) WHERE folio_posting_id IS NOT NULL;
        END IF;
      END $$;`,
  },
  {
    // Absence, social insurance and tax in payroll. Every rule starts off, so a
    // run built after this is what it was before until a hotel sets its rules.
    // The three accounts are added once, with the columns, to a hotel that has
    // a chart; a code already in use is left as it is.
    name: "tenant.hr.pay_rules",
    q: `
      ALTER TABLE IF EXISTS settings
        ADD COLUMN IF NOT EXISTS pay_rules JSONB NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE IF EXISTS hr_employees
        ADD COLUMN IF NOT EXISTS insured BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS insurable_wage NUMERIC(12,2);
      ALTER TABLE IF EXISTS hr_payroll_lines
        ADD COLUMN IF NOT EXISTS absence NUMERIC(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS insurance NUMERIC(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS tax NUMERIC(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS employer_insurance NUMERIC(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS insurable_wage NUMERIC(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS unpaid_days NUMERIC(5,2) NOT NULL DEFAULT 0;
      DO $$
      BEGIN
        IF to_regclass(current_schema() || '.hr_payroll_runs') IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema()
                AND table_name = 'hr_payroll_runs'
                AND column_name = 'rules'
           ) THEN
          IF to_regclass(current_schema() || '.gl_accounts') IS NOT NULL THEN
            INSERT INTO gl_accounts
              (code, name_ar, name_en, account_type, parent_id, is_postable, normal_balance)
            SELECT v.code, v.name_ar, v.name_en, v.account_type, p.id, true, v.normal_balance
              FROM (VALUES
                ('2060', 'تأمينات اجتماعية مستحقة', 'Social insurance payable', 'liability', 'credit', '2000'),
                ('2070', 'ضريبة كسب العمل المستحقة', 'Salary tax payable', 'liability', 'credit', '2000'),
                ('5110', 'حصة الشركة في التأمينات', 'Employer social insurance', 'expense', 'debit', '5000')
              ) AS v(code, name_ar, name_en, account_type, normal_balance, parent)
              JOIN gl_accounts p ON p.code = v.parent
            ON CONFLICT (code) DO NOTHING;
          END IF;
          ALTER TABLE hr_payroll_runs
            ADD COLUMN IF NOT EXISTS total_absence NUMERIC(14,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS total_insurance NUMERIC(14,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS total_tax NUMERIC(14,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS total_employer_insurance NUMERIC(14,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS rules JSONB NOT NULL DEFAULT '{}'::jsonb;
        END IF;
      END $$;`,
  },
  {
    // Recipes: what a sold portion takes from the store. An outlet takes from
    // no store until one is chosen, so nothing moves by itself.
    name: "tenant.erp.menu_recipes",
    q: `
      ALTER TABLE IF EXISTS restaurant_outlets
        ADD COLUMN IF NOT EXISTS store_location_id INTEGER;
      DO $$
      BEGIN
        IF to_regclass(current_schema() || '.menu_items') IS NOT NULL THEN
          CREATE TABLE IF NOT EXISTS menu_recipe_lines (
            id SERIAL PRIMARY KEY,
            menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
            store_item_id INTEGER NOT NULL,
            quantity NUMERIC(14,4) NOT NULL
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_recipe_lines ON menu_recipe_lines (menu_item_id, store_item_id);
          CREATE TABLE IF NOT EXISTS menu_consumption (
            id SERIAL PRIMARY KEY,
            check_id INTEGER NOT NULL,
            store_item_id INTEGER NOT NULL,
            location_id INTEGER NOT NULL,
            quantity NUMERIC(16,4) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_menu_consumption_check ON menu_consumption (check_id);
          CREATE INDEX IF NOT EXISTS idx_menu_consumption_stock ON menu_consumption (store_item_id, location_id);
        END IF;
      END $$;`,
  },
  {
    // The bank's own statement beside the books. New tables only.
    name: "tenant.erp.bank_reconciliation",
    q: `
      DO $$
      BEGIN
        IF to_regclass(current_schema() || '.gl_lines') IS NOT NULL THEN
          CREATE TABLE IF NOT EXISTS bank_matches (
            id SERIAL PRIMARY KEY,
            account_id INTEGER NOT NULL REFERENCES gl_accounts(id) ON DELETE RESTRICT,
            settled_on DATE NOT NULL,
            created_by TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_bank_matches_account ON bank_matches (account_id);
          CREATE TABLE IF NOT EXISTS bank_lines (
            id SERIAL PRIMARY KEY,
            account_id INTEGER NOT NULL REFERENCES gl_accounts(id) ON DELETE RESTRICT,
            line_date DATE NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            reference TEXT NOT NULL DEFAULT '',
            amount NUMERIC(14,2) NOT NULL,
            match_id INTEGER REFERENCES bank_matches(id) ON DELETE SET NULL,
            created_by TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_bank_lines_account ON bank_lines (account_id, line_date);
          CREATE INDEX IF NOT EXISTS idx_bank_lines_match ON bank_lines (match_id);
          CREATE TABLE IF NOT EXISTS bank_match_lines (
            gl_line_id INTEGER PRIMARY KEY REFERENCES gl_lines(id) ON DELETE RESTRICT,
            match_id INTEGER NOT NULL REFERENCES bank_matches(id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_bank_match_lines_match ON bank_match_lines (match_id);
          CREATE TABLE IF NOT EXISTS bank_reconciliations (
            id SERIAL PRIMARY KEY,
            account_id INTEGER NOT NULL REFERENCES gl_accounts(id) ON DELETE RESTRICT,
            statement_date DATE NOT NULL,
            statement_balance NUMERIC(14,2) NOT NULL,
            book_balance NUMERIC(14,2) NOT NULL,
            open_items JSONB NOT NULL DEFAULT '{"books":[],"bank":[]}'::jsonb,
            created_by TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_reconciliations ON bank_reconciliations (account_id, statement_date);
        END IF;
      END $$;`,
  },
  {
    // Exchange rates, and what a foreign record was in its own currency. The
    // new columns are empty on every row that is already there.
    name: "tenant.erp.exchange_rates",
    q: `
      DO $$
      BEGIN
        IF to_regclass(current_schema() || '.exchange_rates') IS NULL
          AND to_regclass(current_schema() || '.gl_accounts') IS NOT NULL THEN
          INSERT INTO gl_accounts
            (code, name_ar, name_en, account_type, parent_id, is_postable, normal_balance)
          SELECT '5120', 'فروق أسعار العملات', 'Exchange differences', 'expense', p.id, true, 'debit'
            FROM gl_accounts p WHERE p.code = '5000'
          ON CONFLICT (code) DO NOTHING;
        END IF;
      END $$;
      CREATE TABLE IF NOT EXISTS exchange_rates (
        id SERIAL PRIMARY KEY,
        currency TEXT NOT NULL,
        rate_date DATE NOT NULL,
        rate NUMERIC(16,6) NOT NULL,
        created_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_exchange_rates_day ON exchange_rates (currency, rate_date);
      ALTER TABLE IF EXISTS gl_entries
        ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EGP',
        ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(16,6);
      ALTER TABLE IF EXISTS gl_lines
        ADD COLUMN IF NOT EXISTS source_debit NUMERIC(14,2),
        ADD COLUMN IF NOT EXISTS source_credit NUMERIC(14,2);
      ALTER TABLE IF EXISTS goods_receipts
        ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(16,6);
      ALTER TABLE IF EXISTS folio_postings
        ADD COLUMN IF NOT EXISTS tendered_currency TEXT,
        ADD COLUMN IF NOT EXISTS tendered_amount NUMERIC(14,2);`,
  },
];
