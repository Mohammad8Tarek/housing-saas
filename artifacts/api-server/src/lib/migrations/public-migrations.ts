/**
 * Public-schema migrations. Idempotent (IF NOT EXISTS / DO $$ ... $$) and run
 * once on startup against the `public` schema. See AGENTS.md Rule 1.
 */
import {
  exportAndAssignUpgradeSql,
  permissionSplitUpgradeSql,
} from "../permission-splits.js";

export interface Migration {
  name: string;
  q: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: "public.app_config_table",
    q: `CREATE TABLE IF NOT EXISTS public.app_config (
      "key" text PRIMARY KEY,
      "value" jsonb NOT NULL DEFAULT '{}'::jsonb,
      "updated_at" timestamptz NOT NULL DEFAULT now()
    )`,
  },
  {
    name: "public.user_sessions_table",
    q: `CREATE TABLE IF NOT EXISTS public.user_sessions (
      "sid" varchar NOT NULL COLLATE "default",
      "sess" json NOT NULL,
      "expire" timestamp(6) NOT NULL
    )`,
  },
  {
    name: "public.user_sessions_pkey",
    q: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE contype = 'p' AND conrelid = 'public.user_sessions'::regclass) THEN ALTER TABLE public.user_sessions ADD CONSTRAINT user_sessions_pkey PRIMARY KEY ("sid"); END IF; END $$`,
  },
  {
    name: "public.user_sessions_expire_index",
    q: `CREATE INDEX IF NOT EXISTS idx_public_user_sessions_expire ON public.user_sessions ("expire")`,
  },
  {
    name: "user_signatures.on_delete_cascade",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'user_signatures') THEN
        ALTER TABLE public.user_signatures DROP CONSTRAINT IF EXISTS user_signatures_user_id_fkey;
        ALTER TABLE public.user_signatures ADD CONSTRAINT user_signatures_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
      END IF;
    END $$;`,
  },
  {
    name: "hosting_request_approval_steps.signed_by_user_id_set_null",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'hosting_request_approval_steps') THEN
        ALTER TABLE public.hosting_request_approval_steps DROP CONSTRAINT IF EXISTS hosting_request_approval_steps_signed_by_user_id_fkey;
        ALTER TABLE public.hosting_request_approval_steps ADD CONSTRAINT hosting_request_approval_steps_signed_by_user_id_fkey FOREIGN KEY (signed_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;
      END IF;
    END $$;`,
  },
  {
    name: "hosting_requests.requester_user_id_set_null",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'hosting_requests') THEN
        ALTER TABLE public.hosting_requests ALTER COLUMN requester_user_id DROP NOT NULL;
        ALTER TABLE public.hosting_requests DROP CONSTRAINT IF EXISTS hosting_requests_requester_user_id_fkey;
        ALTER TABLE public.hosting_requests ADD CONSTRAINT hosting_requests_requester_user_id_fkey FOREIGN KEY (requester_user_id) REFERENCES public.users(id) ON DELETE SET NULL;
      END IF;
    END $$;`,
  },
  {
    name: "public.hr_sync_config.auto_checkout_on_departure",
    q: `ALTER TABLE public.hr_sync_config ADD COLUMN IF NOT EXISTS "auto_checkout_on_departure" BOOLEAN DEFAULT true;`,
  },
  {
    name: "public.hr_sync_config.auto_vacation_sync",
    q: `ALTER TABLE public.hr_sync_config ADD COLUMN IF NOT EXISTS "auto_vacation_sync" BOOLEAN DEFAULT true;`,
  },
  {
    name: "public.hr_sync_config.target_property_ids",
    q: `ALTER TABLE public.hr_sync_config ADD COLUMN IF NOT EXISTS "target_property_ids" JSONB DEFAULT '[]'::jsonb;`,
  },
  {
    name: "public.hr_sync_config.sources",
    q: `ALTER TABLE public.hr_sync_config ADD COLUMN IF NOT EXISTS "sources" JSONB DEFAULT '[]'::jsonb;`,
  },
  {
    name: "public.hr_sync_config.esign_config",
    q: `ALTER TABLE public.hr_sync_config ADD COLUMN IF NOT EXISTS "esign_config" JSONB DEFAULT '{}'::jsonb;`,
  },
  {
    name: "public.hr_sync_config.esign_configs",
    q: `ALTER TABLE public.hr_sync_config ADD COLUMN IF NOT EXISTS "esign_configs" JSONB DEFAULT '[]'::jsonb;`,
  },
  {
    name: "public.custom_report_templates",
    q: `CREATE TABLE IF NOT EXISTS public.custom_report_templates (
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
    name: "public.property_housing_ratings",
    q: `CREATE TABLE IF NOT EXISTS public.property_housing_ratings (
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
    CREATE INDEX IF NOT EXISTS idx_prop_housing_ratings_prop ON public.property_housing_ratings(property_id, created_at DESC);`,
  },
  {
    name: "public.property_housing_pulse_config",
    q: `CREATE TABLE IF NOT EXISTS public.property_housing_pulse_config (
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
    CREATE INDEX IF NOT EXISTS idx_prop_housing_pulse_prop ON public.property_housing_pulse_config(property_id);`,
  },
  {
    name: "public.room_moves",
    q: `CREATE TABLE IF NOT EXISTS public.room_moves (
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
    CREATE INDEX IF NOT EXISTS idx_room_moves_created ON public.room_moves(created_at DESC);`,
  },
  // Existing column additions
  {
    name: "profiles.photo_url",
    q: "ALTER TABLE profiles    ADD COLUMN IF NOT EXISTS photo_url     TEXT",
  },
  {
    name: "profiles.first_name_ar",
    q: "ALTER TABLE profiles    ADD COLUMN IF NOT EXISTS first_name_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.last_name_ar",
    q: "ALTER TABLE profiles    ADD COLUMN IF NOT EXISTS last_name_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.third_name_ar",
    q: "ALTER TABLE profiles    ADD COLUMN IF NOT EXISTS third_name_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.fourth_name_ar",
    q: "ALTER TABLE profiles    ADD COLUMN IF NOT EXISTS fourth_name_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.job_title_ar",
    q: "ALTER TABLE profiles    ADD COLUMN IF NOT EXISTS job_title_ar TEXT DEFAULT ''",
  },
  {
    name: "profiles.department_ar",
    q: "ALTER TABLE profiles    ADD COLUMN IF NOT EXISTS department_ar TEXT DEFAULT ''",
  },
  {
    name: "lookup_values.value_ar",
    q: "ALTER TABLE lookup_values ADD COLUMN IF NOT EXISTS value_ar TEXT DEFAULT ''",
  },
  {
    name: "maintenance.started_at",
    q: "ALTER TABLE maintenance  ADD COLUMN IF NOT EXISTS started_at   TIMESTAMPTZ",
  },
  {
    name: "maintenance.resolved_at",
    q: "ALTER TABLE maintenance  ADD COLUMN IF NOT EXISTS resolved_at  TIMESTAMPTZ",
  },
  {
    name: "maintenance.notes",
    q: "ALTER TABLE maintenance  ADD COLUMN IF NOT EXISTS notes        TEXT",
  },
  {
    name: "maintenance.reported_by",
    q: "ALTER TABLE maintenance  ADD COLUMN IF NOT EXISTS reported_by  TEXT",
  },
  {
    name: "maintenance.assigned_to",
    q: "ALTER TABLE maintenance  ADD COLUMN IF NOT EXISTS assigned_to  INTEGER",
  },
  {
    name: "maintenance.category",
    q: "ALTER TABLE maintenance  ADD COLUMN IF NOT EXISTS category     TEXT NOT NULL DEFAULT 'maintenance'",
  },
  {
    name: "reservations.nationality",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS nationality   TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "reservations.gender",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS gender        TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "reservations.profile_code",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS profile_code TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "reservations.level",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS level         TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "users.property_ids",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS property_ids integer[] NOT NULL DEFAULT '{}'",
  },
  {
    name: "users.denied_permissions",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS denied_permissions text[] NOT NULL DEFAULT '{}'",
  },
  {
    name: "users.permission_scopes",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS permission_scopes jsonb NOT NULL DEFAULT '{}'::jsonb",
  },
  {
    name: "users.email",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT",
  },
  {
    name: "users.phone",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT",
  },
  {
    name: "users.last_property_id",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_property_id INTEGER",
  },
  {
    name: "activity_logs.ip_address",
    q: "ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS ip_address TEXT",
  },
  {
    name: "activity_logs.user_agent",
    q: "ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS user_agent TEXT",
  },
  {
    name: "activity_logs.details",
    q: "ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS details     TEXT",
  },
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

  // ===== Create public template tables needed for CREATE TABLE ... LIKE when creating properties =====
  // Some tables (portal_documents, activities) were created by tenant migrations but not in public
  {
    name: "public.portal_documents",
    q: "CREATE TABLE IF NOT EXISTS public.portal_documents (id SERIAL PRIMARY KEY, title_ar TEXT NOT NULL, title_en TEXT, file_name TEXT NOT NULL, file_type TEXT NOT NULL, file_data TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'policy', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  },
  {
    name: "public.activities",
    q: "CREATE TABLE IF NOT EXISTS public.activities (id SERIAL PRIMARY KEY, title_ar TEXT NOT NULL, title_en TEXT NOT NULL, description_ar TEXT, description_en TEXT, category TEXT NOT NULL DEFAULT 'general', location_ar TEXT, location_en TEXT, start_date DATE NOT NULL, end_date DATE, start_time TEXT, max_participants INTEGER, status TEXT NOT NULL DEFAULT 'planned', expires_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  },
  {
    name: "public.hr_sync_config",
    q: "CREATE TABLE IF NOT EXISTS public.hr_sync_config (id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE, api_url TEXT NOT NULL DEFAULT '', api_key TEXT NOT NULL DEFAULT '', field_mapping JSONB NOT NULL DEFAULT '{}', is_active BOOLEAN NOT NULL DEFAULT false, last_sync_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  },
  {
    name: "public.hr_sync_log",
    q: "CREATE TABLE IF NOT EXISTS public.hr_sync_log (id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE, sync_type TEXT NOT NULL DEFAULT 'manual', status TEXT NOT NULL DEFAULT 'pending', records_processed INTEGER NOT NULL DEFAULT 0, records_created INTEGER NOT NULL DEFAULT 0, records_updated INTEGER NOT NULL DEFAULT 0, errors TEXT, started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), completed_at TIMESTAMPTZ)",
  },

  // ===== Activity Registrations =====
  {
    name: "public.activity_registrations",
    q: "CREATE TABLE IF NOT EXISTS public.activity_registrations (id SERIAL PRIMARY KEY, profile_id INTEGER NOT NULL, activity_id INTEGER NOT NULL, badge_number TEXT, status TEXT NOT NULL DEFAULT 'joined', attended BOOLEAN NOT NULL DEFAULT false, attended_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  },
  {
    name: "public.portal_contacts",
    q: `CREATE TABLE IF NOT EXISTS public.portal_contacts (
    id SERIAL PRIMARY KEY, property_id INTEGER, name_ar TEXT NOT NULL, name_en TEXT NOT NULL,
    role_ar TEXT, role_en TEXT, email TEXT, phone TEXT, extension TEXT,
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
  {
    name: "evaluations.expires_at",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ",
  },

  // ===== Public template tables for new property provisioning =====
  {
    name: "public.evaluations",
    q: `CREATE TABLE IF NOT EXISTS public.evaluations (
    id SERIAL PRIMARY KEY, profile_id INTEGER, profile_response TEXT, profile_rating REAL,
    category TEXT NOT NULL DEFAULT 'general', title_ar TEXT, title_en TEXT,
    description_ar TEXT, description_en TEXT, department TEXT, survey_template_id INTEGER,
    status TEXT NOT NULL DEFAULT 'pending', submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.evaluations.status",
    q: "ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending'",
  },
  {
    name: "public.survey_items",
    q: `CREATE TABLE IF NOT EXISTS public.survey_items (
    id SERIAL PRIMARY KEY, template_id INTEGER NOT NULL, title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'rating',
    required BOOLEAN NOT NULL DEFAULT true, order_index INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.survey_item_responses",
    q: `CREATE TABLE IF NOT EXISTS public.survey_item_responses (
    id SERIAL PRIMARY KEY, template_id INTEGER NOT NULL, profile_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL, rating_value REAL, text_value TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.evaluations.public_share",
    q: `ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS public_token TEXT;
        ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS opens_at TIMESTAMPTZ;`,
  },
  {
    name: "public.survey_items.sections",
    q: `ALTER TABLE public.survey_items ADD COLUMN IF NOT EXISTS section_ar TEXT;
        ALTER TABLE public.survey_items ADD COLUMN IF NOT EXISTS section_en TEXT;
        ALTER TABLE public.survey_items ADD COLUMN IF NOT EXISTS allow_na BOOLEAN NOT NULL DEFAULT false;`,
  },
  {
    name: "public.survey_item_responses.public_fields",
    q: `ALTER TABLE public.survey_item_responses ALTER COLUMN profile_id DROP NOT NULL;
        ALTER TABLE public.survey_item_responses ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'portal';
        ALTER TABLE public.survey_item_responses ADD COLUMN IF NOT EXISTS department TEXT;
        ALTER TABLE public.survey_item_responses ADD COLUMN IF NOT EXISTS respondent_key TEXT;
        ALTER TABLE public.survey_item_responses ADD COLUMN IF NOT EXISTS na BOOLEAN NOT NULL DEFAULT false;`,
  },
  {
    name: "public.room_locks",
    q: `CREATE TABLE IF NOT EXISTS public.room_locks (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, room_id INTEGER NOT NULL,
    lock_number TEXT NOT NULL, protocol TEXT NOT NULL DEFAULT 'mifare',
    status TEXT NOT NULL DEFAULT 'active', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.room_keys",
    q: `CREATE TABLE IF NOT EXISTS public.room_keys (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, assignment_id INTEGER,
    room_id INTEGER NOT NULL, lock_id INTEGER, profile_id INTEGER,
    card_number TEXT, card_type TEXT NOT NULL DEFAULT 'guest', issued_by INTEGER,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ, revoked_by INTEGER, status TEXT NOT NULL DEFAULT 'active',
    notes TEXT
  )`,
  },
  {
    name: "public.key_audit_log",
    q: `CREATE TABLE IF NOT EXISTS public.key_audit_log (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, key_id INTEGER,
    action TEXT NOT NULL, performed_by INTEGER, card_number TEXT,
    room_number TEXT, details JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.property_hotek_servers",
    q: `CREATE TABLE IF NOT EXISTS public.property_hotek_servers (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    protocol TEXT NOT NULL DEFAULT 'fidelio',
    workstation TEXT NOT NULL DEFAULT 'WS1',
    server_code TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_default BOOLEAN NOT NULL DEFAULT false,
    last_seen_at TIMESTAMPTZ,
    last_success_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.property_hotek_encoders",
    q: `CREATE TABLE IF NOT EXISTS public.property_hotek_encoders (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    server_id INTEGER NOT NULL REFERENCES public.property_hotek_servers(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    encoder_code TEXT NOT NULL,
    desk_name TEXT,
    ip_address TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_default BOOLEAN NOT NULL DEFAULT false,
    last_seen_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "idx_property_hotek_servers_property",
    q: "CREATE INDEX IF NOT EXISTS idx_property_hotek_servers_property ON public.property_hotek_servers(property_id)",
  },
  {
    name: "idx_property_hotek_servers_active",
    q: "CREATE INDEX IF NOT EXISTS idx_property_hotek_servers_active ON public.property_hotek_servers(property_id, is_active)",
  },
  {
    name: "idx_property_hotek_encoders_property",
    q: "CREATE INDEX IF NOT EXISTS idx_property_hotek_encoders_property ON public.property_hotek_encoders(property_id)",
  },
  {
    name: "idx_property_hotek_encoders_server",
    q: "CREATE INDEX IF NOT EXISTS idx_property_hotek_encoders_server ON public.property_hotek_encoders(server_id)",
  },
  {
    name: "idx_property_hotek_encoders_active",
    q: "CREATE INDEX IF NOT EXISTS idx_property_hotek_encoders_active ON public.property_hotek_encoders(property_id, is_active)",
  },
  {
    name: "public.portal_notifications",
    q: `CREATE TABLE IF NOT EXISTS public.portal_notifications (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, title TEXT NOT NULL,
    title_ar TEXT, message TEXT NOT NULL, message_ar TEXT,
    type TEXT NOT NULL DEFAULT 'announcement', priority TEXT NOT NULL DEFAULT 'medium',
    target_all BOOLEAN NOT NULL DEFAULT true, department TEXT,
    created_by INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ
  )`,
  },
  {
    name: "public.portal_notification_reads",
    q: `CREATE TABLE IF NOT EXISTS public.portal_notification_reads (
    id SERIAL PRIMARY KEY, notification_id INTEGER NOT NULL,
    profile_id INTEGER NOT NULL, read_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.push_subscriptions",
    q: `CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id SERIAL PRIMARY KEY, profile_id INTEGER NOT NULL, property_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL, p256dh_key TEXT NOT NULL, auth_key TEXT NOT NULL,
    user_agent TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_used_at TIMESTAMPTZ
  )`,
  },
  {
    name: "public.device_tokens",
    q: `CREATE TABLE IF NOT EXISTS public.device_tokens (
    id SERIAL PRIMARY KEY, profile_id INTEGER NOT NULL, property_id INTEGER NOT NULL,
    token TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'android', device_name TEXT, user_agent TEXT,
    failure_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_used_at TIMESTAMPTZ
  )`,
  },
  {
    name: "public.device_tokens_unique",
    q: "CREATE UNIQUE INDEX IF NOT EXISTS uq_device_tokens_token ON public.device_tokens (token)",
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

  // ===== PERFORMANCE INDEXES =====
  {
    name: "idx_profiles_profile_id",
    q: "CREATE INDEX IF NOT EXISTS idx_profiles_profile_id ON profiles(profile_id)",
  },
  {
    name: "idx_profiles_status",
    q: "CREATE INDEX IF NOT EXISTS idx_profiles_status ON profiles(status)",
  },
  {
    name: "idx_assignments_profile_status",
    q: "CREATE INDEX IF NOT EXISTS idx_assignments_profile_status ON assignments(profile_id, status)",
  },
  {
    name: "idx_assignments_checkout_date",
    q: "CREATE INDEX IF NOT EXISTS idx_assignments_checkout_date ON assignments(status, expected_check_out_date)",
  },
  {
    name: "idx_rooms_building_floor",
    q: "CREATE INDEX IF NOT EXISTS idx_rooms_building_floor ON rooms(building_id, floor_id)",
  },
  {
    name: "idx_rooms_occupancy",
    q: "CREATE INDEX IF NOT EXISTS idx_rooms_occupancy ON rooms(current_occupancy, capacity)",
  },
  {
    name: "idx_maintenance_status_priority",
    q: "CREATE INDEX IF NOT EXISTS idx_maintenance_status_priority ON maintenance(status, priority)",
  },
  {
    name: "idx_maintenance_room",
    q: "CREATE INDEX IF NOT EXISTS idx_maintenance_room ON maintenance(room_id)",
  },
  {
    name: "idx_reservations_status_date",
    q: "CREATE INDEX IF NOT EXISTS idx_reservations_status_date ON reservations(status, check_in_date)",
  },
  {
    name: "idx_activity_logs_timestamp",
    q: "CREATE INDEX IF NOT EXISTS idx_activity_logs_timestamp ON activity_logs(timestamp DESC)",
  },
  {
    name: "idx_activity_logs_module",
    q: "CREATE INDEX IF NOT EXISTS idx_activity_logs_module ON activity_logs(module)",
  },
  {
    name: "evaluations.survey_template_id",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS survey_template_id INTEGER",
  },
  {
    name: "idx_evaluations_survey",
    q: "CREATE INDEX IF NOT EXISTS idx_evaluations_survey ON evaluations(survey_template_id)",
  },
  {
    name: "idx_evaluations_expires",
    q: "CREATE INDEX IF NOT EXISTS idx_evaluations_expires ON evaluations(expires_at)",
  },

  // ─── Password Policy & Account Lockout Columns (Public Schema) ───────
  {
    name: "users.failed_login_attempts",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0",
  },
  {
    name: "users.locked_until",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ",
  },
  {
    name: "users.password_changed_at",
    q: "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ",
  },
  {
    name: "public.password_history",
    q: `CREATE TABLE IF NOT EXISTS password_history (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.portal_food_menu",
    q: `CREATE TABLE IF NOT EXISTS public.portal_food_menu (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, name TEXT NOT NULL,
    name_ar TEXT, description TEXT, description_ar TEXT, price TEXT DEFAULT '0',
    meal_type TEXT NOT NULL DEFAULT 'daily', category TEXT NOT NULL DEFAULT 'main',
    date DATE, available BOOLEAN NOT NULL DEFAULT true, image_url TEXT,
    created_by INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.portal_meal_orders",
    q: `CREATE TABLE IF NOT EXISTS public.portal_meal_orders (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, profile_id INTEGER NOT NULL,
    menu_item_id INTEGER NOT NULL, quantity INTEGER NOT NULL DEFAULT 1,
    order_date DATE NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed',
    notes TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.portal_transport_schedules",
    q: `CREATE TABLE IF NOT EXISTS public.portal_transport_schedules (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, route TEXT NOT NULL,
    route_ar TEXT, location TEXT, location_ar TEXT, departure TEXT NOT NULL,
    arrival TEXT, days TEXT NOT NULL DEFAULT 'daily', custom_days TEXT,
    capacity INTEGER NOT NULL DEFAULT 20, notes TEXT, notes_ar TEXT,
    active BOOLEAN NOT NULL DEFAULT true, created_by INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.portal_transport_bookings",
    q: `CREATE TABLE IF NOT EXISTS public.portal_transport_bookings (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, profile_id INTEGER NOT NULL,
    schedule_id INTEGER NOT NULL, booking_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.portal_conversations",
    q: `CREATE TABLE IF NOT EXISTS public.portal_conversations (
    id SERIAL PRIMARY KEY, property_id INTEGER NOT NULL, subject TEXT,
    is_group BOOLEAN NOT NULL DEFAULT false, created_by INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.portal_conversation_participants",
    q: `CREATE TABLE IF NOT EXISTS public.portal_conversation_participants (
    id SERIAL PRIMARY KEY, conversation_id INTEGER NOT NULL,
    profile_id INTEGER NOT NULL, joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_read_at TIMESTAMPTZ
  )`,
  },
  {
    name: "public.portal_messages",
    q: `CREATE TABLE IF NOT EXISTS public.portal_messages (
    id SERIAL PRIMARY KEY, conversation_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL, content TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT 'text', is_edited BOOLEAN NOT NULL DEFAULT false,
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ
  )`,
  },
  {
    name: "public.portal_message_reads",
    q: `CREATE TABLE IF NOT EXISTS public.portal_message_reads (
    id SERIAL PRIMARY KEY, message_id INTEGER NOT NULL,
    profile_id INTEGER NOT NULL, read_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.user_signatures",
    q: `CREATE TABLE IF NOT EXISTS public.user_signatures (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES public.users(id),
    signature_image_url VARCHAR(500) NOT NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.rename_family_visit_requests",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'family_visit_requests' AND relnamespace = 'public'::regnamespace) THEN
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'hosting_requests' AND relnamespace = 'public'::regnamespace) THEN
          ALTER TABLE public.family_visit_requests RENAME TO hosting_requests;
        ELSIF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'family_visit_requests_deprecated' AND relnamespace = 'public'::regnamespace) THEN
          -- Zero-loss: park the legacy table instead of dropping rows.
          ALTER TABLE public.family_visit_requests RENAME TO family_visit_requests_deprecated;
        END IF;
      END IF;
    END $$`,
  },
  {
    name: "public.rename_family_visit_approval_steps",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'family_visit_approval_steps' AND relnamespace = 'public'::regnamespace) THEN
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'hosting_request_approval_steps' AND relnamespace = 'public'::regnamespace) THEN
          ALTER TABLE public.family_visit_approval_steps RENAME TO hosting_request_approval_steps;
        ELSIF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'family_visit_approval_steps_deprecated' AND relnamespace = 'public'::regnamespace) THEN
          -- Zero-loss: park the legacy table instead of dropping rows.
          ALTER TABLE public.family_visit_approval_steps RENAME TO family_visit_approval_steps_deprecated;
        END IF;
      END IF;
    END $$`,
  },
  {
    name: "public.rename_fvr_request_number_key",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'family_visit_requests_request_number_key') THEN
        EXECUTE 'ALTER INDEX family_visit_requests_request_number_key RENAME TO hosting_requests_request_number_key';
      END IF;
    END $$`,
  },
  {
    name: "public.hosting_requests",
    q: `CREATE TABLE IF NOT EXISTS public.hosting_requests (
    id SERIAL PRIMARY KEY,
    request_number VARCHAR(20) NOT NULL UNIQUE,
    property_id INTEGER NOT NULL REFERENCES public.properties(id),
    hotel_id INTEGER,
    visit_hotel_id INTEGER,
    requester_user_id INTEGER NOT NULL REFERENCES public.users(id),
    profile_name VARCHAR(200) NOT NULL,
    clock_number VARCHAR(50) NOT NULL,
    department VARCHAR(150) NOT NULL,
    position VARCHAR(150) NOT NULL,
    number_of_rooms INTEGER NOT NULL,
    assigned_room_id INTEGER,
    family_members_count INTEGER NOT NULL,
    family_members_included VARCHAR(100),
    from_date DATE NOT NULL,
    to_date DATE NOT NULL,
    consumed_days INTEGER NOT NULL,
    remarks TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'in_signing',
    current_step_order INTEGER NOT NULL DEFAULT 1,
    rejected_at_step INTEGER,
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.idx_fvr_status",
    q: "CREATE INDEX IF NOT EXISTS idx_fvr_status ON public.hosting_requests(status)",
  },
  {
    name: "public.idx_fvr_property_id",
    q: "CREATE INDEX IF NOT EXISTS idx_fvr_property_id ON public.hosting_requests(property_id)",
  },
  {
    name: "hosting_requests.guest_hosting_id",
    q: "ALTER TABLE public.hosting_requests ADD COLUMN IF NOT EXISTS guest_hosting_id INTEGER",
  },
  {
    name: "hosting_requests.assigned_room_id",
    q: "ALTER TABLE public.hosting_requests ADD COLUMN IF NOT EXISTS assigned_room_id INTEGER",
  },
  {
    name: "hosting_requests.guest_hosting_status",
    q: "ALTER TABLE public.hosting_requests ADD COLUMN IF NOT EXISTS guest_hosting_status VARCHAR(30)",
  },
  {
    name: "public.hosting_request_approval_steps",
    q: `CREATE TABLE IF NOT EXISTS public.hosting_request_approval_steps (
    id SERIAL PRIMARY KEY,
    request_id INTEGER NOT NULL REFERENCES public.hosting_requests(id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL,
    role_required VARCHAR(50) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    signed_by_user_id INTEGER REFERENCES public.users(id),
    signed_at TIMESTAMPTZ,
    signature_image_url_snapshot VARCHAR(500),
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  },
  {
    name: "public.idx_fvas_request_id",
    q: "CREATE INDEX IF NOT EXISTS idx_fvas_request_id ON public.hosting_request_approval_steps(request_id)",
  },
  {
    name: "public.idx_fvas_status",
    q: "CREATE INDEX IF NOT EXISTS idx_fvas_status ON public.hosting_request_approval_steps(status)",
  },
  {
    name: "public.room_import_history",
    q: `CREATE TABLE IF NOT EXISTS public.room_import_history (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL,
      building_id INTEGER,
      file_name TEXT NOT NULL,
      uploaded_by INTEGER,
      uploaded_by_name TEXT,
      upload_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      import_mode TEXT NOT NULL DEFAULT 'create_update',
      total_rows INTEGER NOT NULL DEFAULT 0,
      created_rows INTEGER NOT NULL DEFAULT 0,
      updated_rows INTEGER NOT NULL DEFAULT 0,
      failed_rows INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      errors JSONB DEFAULT '[]',
      warnings JSONB DEFAULT '[]',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: "public.room_import_templates",
    q: `CREATE TABLE IF NOT EXISTS public.room_import_templates (
      id SERIAL PRIMARY KEY,
      property_id INTEGER,
      name TEXT NOT NULL,
      description TEXT,
      column_mapping JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: "public.room_beds",
    q: `CREATE TABLE IF NOT EXISTS public.room_beds (
      id SERIAL PRIMARY KEY,
      room_id INTEGER NOT NULL,
      bed_number INTEGER NOT NULL,
      bed_type TEXT,
      status TEXT NOT NULL DEFAULT 'AVAILABLE',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: "public.assignments.is_entire_room",
    q: "ALTER TABLE assignments ADD COLUMN IF NOT EXISTS is_entire_room BOOLEAN NOT NULL DEFAULT FALSE",
  },
  {
    name: "public.reservations.bed_number",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS bed_number TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "public.profiles.vacation_start_date",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS vacation_start_date TEXT",
  },
  {
    name: "public.profiles.vacation_end_date",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS vacation_end_date TEXT",
  },
  {
    name: "public.profiles.vacation_notes",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS vacation_notes TEXT DEFAULT ''",
  },
  {
    name: "public.lookup_values.extra_value",
    q: "ALTER TABLE lookup_values ADD COLUMN IF NOT EXISTS extra_value TEXT",
  },
  {
    name: "public.profiles.id_image",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS id_image TEXT",
  },
  {
    name: "public.profiles.employment_type",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT 'INTERNAL'",
  },
  {
    name: "public.profiles.company_name",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS company_name TEXT DEFAULT ''",
  },
  {
    name: "public.profiles.contract_end_date",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS contract_end_date TEXT",
  },
  {
    name: "public.profiles.id_documents",
    q: "ALTER TABLE profiles ADD COLUMN IF NOT EXISTS id_documents JSONB DEFAULT '[]'::jsonb",
  },
  {
    name: "public.reservations.bed_number",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS bed_number TEXT NOT NULL DEFAULT ''",
  },
  {
    name: "public.reservations.employment_type",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT 'INTERNAL'",
  },
  {
    name: "public.reservations.company_name",
    q: "ALTER TABLE reservations ADD COLUMN IF NOT EXISTS company_name TEXT DEFAULT ''",
  },
  {
    name: "public.assignments.is_entire_room",
    q: "ALTER TABLE assignments ADD COLUMN IF NOT EXISTS is_entire_room BOOLEAN NOT NULL DEFAULT FALSE",
  },
  {
    name: "public.assignments.bed_number",
    q: "ALTER TABLE assignments ADD COLUMN IF NOT EXISTS bed_number INTEGER",
  },
  {
    name: "public.rooms.classification",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS classification TEXT",
  },
  {
    name: "public.rooms.separator_door",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS separator_door BOOLEAN NOT NULL DEFAULT FALSE",
  },
  {
    name: "public.rooms.bed_type",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS bed_type TEXT",
  },
  {
    name: "public.rooms.view",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS view TEXT",
  },
  {
    name: "public.rooms.size",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS size TEXT",
  },
  {
    name: "public.rooms.size_sqm",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS size_sqm NUMERIC",
  },
  {
    name: "public.rooms.features",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS features TEXT",
  },
  {
    name: "public.rooms.features_list",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS features_list TEXT[]",
  },
  {
    name: "public.rooms.notes",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS notes TEXT",
  },
  {
    name: "public.rooms.is_active",
    q: "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE",
  },
  {
    name: "public.maintenance.parent_id",
    q: "ALTER TABLE maintenance ADD COLUMN IF NOT EXISTS parent_id INTEGER",
  },
  {
    name: "public.settings.system_name",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS system_name TEXT DEFAULT 'Staff Housing'",
  },
  {
    name: "public.settings.system_logo",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS system_logo TEXT",
  },
  {
    name: "public.settings.default_language",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS default_language TEXT DEFAULT 'en'",
  },
  {
    name: "public.settings.primary_color",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS primary_color TEXT DEFAULT '#0F2A44'",
  },
  {
    name: "public.settings.sidebar_color",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS sidebar_color TEXT",
  },
  {
    name: "public.settings.button_color",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS button_color TEXT DEFAULT '#C9A24D'",
  },
  {
    name: "public.settings.departure_alerts_enabled",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS departure_alerts_enabled BOOLEAN DEFAULT TRUE",
  },
  {
    name: "public.settings.departure_alert_threshold",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS departure_alert_threshold INTEGER DEFAULT 3",
  },
  {
    name: "public.settings.report_footer",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS report_footer TEXT DEFAULT ''",
  },
  {
    name: "public.settings.password_min_length",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_min_length INTEGER DEFAULT 8",
  },
  {
    name: "public.settings.password_require_uppercase",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_require_uppercase BOOLEAN DEFAULT TRUE",
  },
  {
    name: "public.settings.password_require_lowercase",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_require_lowercase BOOLEAN DEFAULT TRUE",
  },
  {
    name: "public.settings.password_require_number",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_require_number BOOLEAN DEFAULT TRUE",
  },
  {
    name: "public.settings.password_require_symbol",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_require_symbol BOOLEAN DEFAULT FALSE",
  },
  {
    name: "public.settings.password_expiry_days",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_expiry_days INTEGER DEFAULT 90",
  },
  {
    name: "public.settings.password_history_count",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS password_history_count INTEGER DEFAULT 5",
  },
  {
    name: "public.settings.lockout_threshold",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS lockout_threshold INTEGER DEFAULT 5",
  },
  {
    name: "public.settings.lockout_duration_minutes",
    q: "ALTER TABLE settings ADD COLUMN IF NOT EXISTS lockout_duration_minutes INTEGER DEFAULT 15",
  },
  {
    name: "public.evaluations.survey_template_id",
    q: "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS survey_template_id INTEGER",
  },
  {
    name: "public.activity_registrations.badge_number",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS badge_number TEXT",
  },
  {
    name: "public.activity_registrations.attended",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS attended BOOLEAN NOT NULL DEFAULT FALSE",
  },
  {
    name: "public.activity_registrations.attended_at",
    q: "ALTER TABLE activity_registrations ADD COLUMN IF NOT EXISTS attended_at TIMESTAMPTZ",
  },
  {
    name: "public.password_reset_tokens",
    q: `CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
      id SERIAL PRIMARY KEY,
      profile_id INTEGER NOT NULL,
      property_id INTEGER,
      token_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: "public.password_reset_tokens.profile_id_text",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'password_reset_tokens' AND column_name = 'profile_id' AND data_type = 'integer') THEN
        ALTER TABLE public.password_reset_tokens ALTER COLUMN profile_id TYPE TEXT USING profile_id::text;
      END IF;
    END $$;`,
  },
  {
    name: "public.settings.password_policy",
    q: `DO $$ BEGIN
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS password_min_length INTEGER NOT NULL DEFAULT 8;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS password_require_uppercase BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS password_require_lowercase BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS password_require_number BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS password_require_symbol BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS password_expiry_days INTEGER NOT NULL DEFAULT 90;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS password_history_count INTEGER NOT NULL DEFAULT 5;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS lockout_threshold INTEGER NOT NULL DEFAULT 5;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS lockout_duration_minutes INTEGER NOT NULL DEFAULT 15;
    END $$;`,
  },
  {
    name: "public.maintenance.parent_id",
    q: "ALTER TABLE public.maintenance ADD COLUMN IF NOT EXISTS parent_id INTEGER",
  },
  {
    name: "public.activity_registrations.attendance",
    q: `DO $$ BEGIN
      ALTER TABLE public.activity_registrations ADD COLUMN IF NOT EXISTS badge_number TEXT;
      ALTER TABLE public.activity_registrations ADD COLUMN IF NOT EXISTS attended BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE public.activity_registrations ADD COLUMN IF NOT EXISTS attended_at TIMESTAMPTZ;
    END $$;`,
  },
  {
    name: "public.rooms.extras",
    q: `DO $$ BEGIN
      ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS size_sqm NUMERIC;
      ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS features_list TEXT[];
      ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
    END $$;`,
  },
  {
    name: "public.profile_portal_accounts.last_login_at",
    q: "ALTER TABLE public.profile_portal_accounts ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ",
  },
  {
    name: "public.room_inventory",
    q: `CREATE TABLE IF NOT EXISTS public.room_inventory (
      id SERIAL PRIMARY KEY,
      room_id INTEGER NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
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
    name: "public.property_whatsapp_configs",
    q: `CREATE TABLE IF NOT EXISTS public.property_whatsapp_configs (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL UNIQUE REFERENCES public.properties(id) ON DELETE CASCADE,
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
    CREATE INDEX IF NOT EXISTS idx_prop_whatsapp_property_id ON public.property_whatsapp_configs (property_id);`,
  },
  {
    name: "public.property_whatsapp_configs.reservation_fields",
    q: `ALTER TABLE public.property_whatsapp_configs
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
    name: "public.whatsapp_delivery_logs",
    q: `CREATE TABLE IF NOT EXISTS public.whatsapp_delivery_logs (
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
    CREATE INDEX IF NOT EXISTS idx_wa_delivery_logs_created_at ON public.whatsapp_delivery_logs (created_at);`,
  },
  {
    name: "public.workers_table",
    q: `CREATE TABLE IF NOT EXISTS public.workers (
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
    CREATE INDEX IF NOT EXISTS idx_public_workers_specialty ON public.workers (specialty);
    CREATE INDEX IF NOT EXISTS idx_public_workers_status ON public.workers (status);
    CREATE INDEX IF NOT EXISTS idx_public_workers_type ON public.workers (worker_type);
    CREATE INDEX IF NOT EXISTS idx_public_workers_profile_id ON public.workers (profile_id);`,
  },
  {
    name: "public.maintenance.worker_id",
    q: `ALTER TABLE public.maintenance ADD COLUMN IF NOT EXISTS worker_id INTEGER;
    CREATE INDEX IF NOT EXISTS idx_public_maintenance_worker_id ON public.maintenance (worker_id);`,
  },
  {
    name: "public.user_password_reset_otps",
    q: `CREATE TABLE IF NOT EXISTS public.user_password_reset_otps (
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
    CREATE INDEX IF NOT EXISTS idx_user_otps_expires ON public.user_password_reset_otps(expires_at);`,
  },
  {
    name: "public.activity_logs.property_id_and_indexes",
    q: `ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS property_id INTEGER;
    CREATE INDEX IF NOT EXISTS idx_activity_logs_property_id ON public.activity_logs (property_id);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_severity ON public.activity_logs (severity);`,
  },
  {
    name: "public.settings.smtp_columns",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'settings') THEN
        ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS smtp_host TEXT;
        ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS smtp_port INTEGER NOT NULL DEFAULT 587;
        ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS smtp_secure BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS smtp_user TEXT;
        ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS smtp_pass TEXT;
        ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS smtp_from TEXT;
      END IF;
    END $$;`,
  },
  {
    name: "public.gate_logs",
    q: `CREATE TABLE IF NOT EXISTS public.gate_logs (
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
    CREATE INDEX IF NOT EXISTS idx_gate_logs_scanned_at ON public.gate_logs (scanned_at);`,
  },
  {
    name: "public.gate_devices",
    q: `CREATE TABLE IF NOT EXISTS public.gate_devices (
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
    CREATE INDEX IF NOT EXISTS idx_gate_devices_enabled ON public.gate_devices (enabled);`,
  },
  {
    name: "public.profile_documents",
    q: `CREATE TABLE IF NOT EXISTS public.profile_documents (
      id SERIAL PRIMARY KEY,
      profile_id INTEGER,
      file_name TEXT,
      file_type TEXT,
      file_data TEXT,
      uploaded_at TIMESTAMPTZ DEFAULT now()
    );
    ALTER TABLE public.profile_documents ADD COLUMN IF NOT EXISTS profile_id INTEGER;
    ALTER TABLE public.profile_documents ADD COLUMN IF NOT EXISTS file_name TEXT;
    ALTER TABLE public.profile_documents ADD COLUMN IF NOT EXISTS file_type TEXT;
    ALTER TABLE public.profile_documents ADD COLUMN IF NOT EXISTS file_data TEXT;
    ALTER TABLE public.profile_documents ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ DEFAULT now();
    CREATE INDEX IF NOT EXISTS idx_public_profile_documents_profile_id ON public.profile_documents (profile_id);`,
  },
  {
    name: "public.profile_vacations",
    q: `CREATE TABLE IF NOT EXISTS public.profile_vacations (
      id SERIAL PRIMARY KEY,
      profile_id INTEGER,
      start_date TEXT,
      end_date TEXT,
      actual_return_date TEXT,
      notes TEXT DEFAULT ''::text,
      status TEXT DEFAULT 'ACTIVE'::text,
      created_at TIMESTAMPTZ DEFAULT now()
    );
    ALTER TABLE public.profile_vacations ADD COLUMN IF NOT EXISTS profile_id INTEGER;
    ALTER TABLE public.profile_vacations ADD COLUMN IF NOT EXISTS start_date TEXT;
    ALTER TABLE public.profile_vacations ADD COLUMN IF NOT EXISTS end_date TEXT;
    ALTER TABLE public.profile_vacations ADD COLUMN IF NOT EXISTS actual_return_date TEXT;
    ALTER TABLE public.profile_vacations ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT ''::text;
    ALTER TABLE public.profile_vacations ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'ACTIVE'::text;
    ALTER TABLE public.profile_vacations ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
    CREATE INDEX IF NOT EXISTS idx_public_profile_vacations_profile_id ON public.profile_vacations (profile_id);`,
  },
  {
    name: "public.room_locks_extra_columns",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'room_locks') THEN
        ALTER TABLE public.room_locks ADD COLUMN IF NOT EXISTS lock_model TEXT;
        ALTER TABLE public.room_locks ADD COLUMN IF NOT EXISTS encoder_id INTEGER;
        ALTER TABLE public.room_locks ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
      END IF;
    END $$;`,
  },
  {
    name: "public.reservations_employee_code",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'reservations') THEN
        ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS employee_code TEXT NOT NULL DEFAULT '';
      END IF;
    END $$;`,
  },
  {
    name: "public.evaluations_employee_fields",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'evaluations') THEN
        ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS employee_rating REAL;
        ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS employee_response TEXT;
      END IF;
    END $$;`,
  },
  {
    name: "public.maintenance.rating_columns",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'maintenance') THEN
        ALTER TABLE public.maintenance ADD COLUMN IF NOT EXISTS rating INTEGER;
        ALTER TABLE public.maintenance ADD COLUMN IF NOT EXISTS rating_comment TEXT;
        ALTER TABLE public.maintenance ADD COLUMN IF NOT EXISTS rated_at TIMESTAMPTZ;
        ALTER TABLE public.maintenance ADD COLUMN IF NOT EXISTS rated_by_profile_id INTEGER;
        CREATE INDEX IF NOT EXISTS idx_public_maintenance_rating ON public.maintenance(rating);
        CREATE INDEX IF NOT EXISTS idx_public_maintenance_rated_at ON public.maintenance(rated_at);
      END IF;
    END $$;`,
  },
  {
    name: "public.whatsapp_outbox_queue",
    q: `CREATE TABLE IF NOT EXISTS public.whatsapp_outbox_queue (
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
    CREATE INDEX IF NOT EXISTS idx_public_wa_outbox_prop_status ON public.whatsapp_outbox_queue (property_id, status);
    CREATE INDEX IF NOT EXISTS idx_public_wa_outbox_created_at ON public.whatsapp_outbox_queue (created_at);`,
  },
  {
    name: "public.room_import_jobs",
    q: `CREATE TABLE IF NOT EXISTS public.room_import_jobs (
      id SERIAL PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'pending',
      total_rooms INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  },
  {
    name: "public.ws_sessions",
    q: `CREATE TABLE IF NOT EXISTS public.ws_sessions (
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
    CREATE INDEX IF NOT EXISTS idx_public_ws_sessions_active ON public.ws_sessions(is_active);`,
  },
  {
    name: "public.users.national_id",
    q: "ALTER TABLE public.users ADD COLUMN IF NOT EXISTS national_id TEXT",
  },
  {
    name: "public.assignments.check_out_reason",
    q: "ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS check_out_reason TEXT",
  },
  {
    name: "public.properties.hr_and_housing_contacts",
    q: `
      ALTER TABLE public.properties
        ADD COLUMN IF NOT EXISTS hr_contact_1_name TEXT,
        ADD COLUMN IF NOT EXISTS hr_contact_1_title TEXT,
        ADD COLUMN IF NOT EXISTS hr_contact_1_phone TEXT,
        ADD COLUMN IF NOT EXISTS hr_contact_1_email TEXT,
        ADD COLUMN IF NOT EXISTS hr_contact_2_name TEXT,
        ADD COLUMN IF NOT EXISTS hr_contact_2_title TEXT,
        ADD COLUMN IF NOT EXISTS hr_contact_2_phone TEXT,
        ADD COLUMN IF NOT EXISTS hr_contact_2_email TEXT,
        ADD COLUMN IF NOT EXISTS housing_manager_1_name TEXT,
        ADD COLUMN IF NOT EXISTS housing_manager_1_title TEXT,
        ADD COLUMN IF NOT EXISTS housing_manager_1_phone TEXT,
        ADD COLUMN IF NOT EXISTS housing_manager_1_email TEXT,
        ADD COLUMN IF NOT EXISTS housing_manager_2_name TEXT,
        ADD COLUMN IF NOT EXISTS housing_manager_2_title TEXT,
        ADD COLUMN IF NOT EXISTS housing_manager_2_phone TEXT,
        ADD COLUMN IF NOT EXISTS housing_manager_2_email TEXT
    `,
  },
  {
    name: "public.settings.policy_level_0",
    q: `
      ALTER TABLE public.settings
        ADD COLUMN IF NOT EXISTS policy_level_0_capacity INTEGER NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS policy_level_0_allow_entire BOOLEAN NOT NULL DEFAULT true;
    `,
  },
  {
    name: "public.settings.policy_levels_5_6_and_custom",
    q: `
      ALTER TABLE public.settings
        ADD COLUMN IF NOT EXISTS policy_level_5_capacity INTEGER NOT NULL DEFAULT 5,
        ADD COLUMN IF NOT EXISTS policy_level_6_capacity INTEGER NOT NULL DEFAULT 6,
        ADD COLUMN IF NOT EXISTS policy_level_5_allow_entire BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS policy_level_6_allow_entire BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS custom_level_rules JSONB DEFAULT '[]'::jsonb;
    `,
  },
  {
    name: "public.hosting_request_approval_steps.labels_and_policy",
    q: `
      ALTER TABLE public.hosting_request_approval_steps ADD COLUMN IF NOT EXISTS label_en TEXT;
      ALTER TABLE public.hosting_request_approval_steps ADD COLUMN IF NOT EXISTS label_ar TEXT;
      ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS hosting_request_signature_policy JSONB DEFAULT '[]'::jsonb;
    `,
  },
  {
    name: "public.settings.job_level_policies",
    q: `ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS job_level_policies JSONB DEFAULT '[]'::jsonb;`,
  },
  {
    name: "public.property_whatsapp_configs.meta_cloud_fields",
    q: `
      ALTER TABLE public.property_whatsapp_configs
        ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'baileys',
        ADD COLUMN IF NOT EXISTS meta_access_token TEXT,
        ADD COLUMN IF NOT EXISTS meta_phone_number_id TEXT,
        ADD COLUMN IF NOT EXISTS meta_waba_id TEXT;
    `,
  },
  {
    name: "public.property_whatsapp_configs.ultramsg_fields",
    q: `
      ALTER TABLE public.property_whatsapp_configs
        ADD COLUMN IF NOT EXISTS ultramsg_instance_id TEXT,
        ADD COLUMN IF NOT EXISTS ultramsg_token TEXT;
    `,
  },
  {
    name: "public.property_whatsapp_configs.custom_gateway_fields",
    q: `
      ALTER TABLE public.property_whatsapp_configs
        ADD COLUMN IF NOT EXISTS custom_gateway_url TEXT,
        ADD COLUMN IF NOT EXISTS custom_gateway_token TEXT,
        ADD COLUMN IF NOT EXISTS custom_gateway_method TEXT DEFAULT 'POST',
        ADD COLUMN IF NOT EXISTS custom_gateway_payload_type TEXT DEFAULT 'json',
        ADD COLUMN IF NOT EXISTS custom_gateway_phone_field TEXT DEFAULT 'to',
        ADD COLUMN IF NOT EXISTS custom_gateway_message_field TEXT DEFAULT 'body',
        ADD COLUMN IF NOT EXISTS custom_gateway_headers TEXT;
    `,
  },
  {
    name: "public.activity_logs.property_id_nullable",
    q: `
      ALTER TABLE public.activity_logs ALTER COLUMN property_id DROP NOT NULL;
    `,
  },
  {
    name: "public.clean_duplicate_indexes",
    q: `
      DROP INDEX IF EXISTS public.assignments_profile_id_idx;
      DROP INDEX IF EXISTS public.idx_assignments_profile;
      DROP INDEX IF EXISTS public.assignments_room_id_idx;
      DROP INDEX IF EXISTS public.idx_assignments_room;
      DROP INDEX IF EXISTS public.idx_rooms_building;
      DROP INDEX IF EXISTS public.rooms_building_id_idx;
      DROP INDEX IF EXISTS public.profiles_national_id_idx;
      DROP INDEX IF EXISTS public.profiles_profile_id_idx;
    `,
  },
  {
    name: "public.rooms.chk_status_inspected",
    q: `DO $$ BEGIN
      ALTER TABLE public.rooms DROP CONSTRAINT IF EXISTS chk_rooms_status;
      ALTER TABLE public.rooms ADD CONSTRAINT chk_rooms_status
        CHECK (status IN ('available', 'occupied', 'dirty', 'occupied_dirty', 'occupied_vacation', 'out_of_service', 'out_of_order', 'room_vacant', 'bed_vacant', 'room_and_bed_vacant', 'inspected', 'in_cleaning'));
    END $$`,
  },
  {
    name: "public.whatsapp_anti_ban_v2",
    q: `
      ALTER TABLE public.whatsapp_outbox_queue ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;
      CREATE TABLE IF NOT EXISTS public.whatsapp_opt_outs (
        id SERIAL PRIMARY KEY,
        property_id INTEGER NOT NULL,
        phone TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'reply',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_public_wa_opt_outs_prop_phone ON public.whatsapp_opt_outs (property_id, phone);
      CREATE INDEX IF NOT EXISTS idx_public_wa_delivery_prop_status_created ON public.whatsapp_delivery_logs (property_id, status, created_at);
    `,
  },
  {
    name: "public.maintenance.ticket_system_v1",
    q: `DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'maintenance') THEN
        ALTER TABLE public.maintenance ADD COLUMN IF NOT EXISTS source TEXT;
        ALTER TABLE public.maintenance ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
      END IF;
    END $$;`,
  },
  {
    name: "public.settings.maintenance_report",
    q: `ALTER TABLE settings ADD COLUMN IF NOT EXISTS maintenance_report_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE settings ADD COLUMN IF NOT EXISTS maintenance_report_emails TEXT;`,
  },
  {
    name: "public.role_templates",
    q: `CREATE TABLE IF NOT EXISTS public.role_templates (
        id SERIAL PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        name_ar TEXT NOT NULL,
        name_en TEXT NOT NULL,
        permissions TEXT[] NOT NULL DEFAULT '{}',
        is_system BOOLEAN NOT NULL DEFAULT false,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE public.users ADD COLUMN IF NOT EXISTS role_template_id INTEGER;
      CREATE INDEX IF NOT EXISTS idx_users_role_template_id ON public.users (role_template_id);`,
  },
  {
    // New accommodation permissions (policy exceptions, vacation substitutes):
    // users already trusted with the single-occupancy override get them, so
    // nobody loses the ability to approve an exception on deploy. Idempotent.
    name: "users.grant_policy_exception_permissions",
    q: `UPDATE public.users
        SET permissions = array_append(permissions, 'accommodation.approve_policy_exception')
        WHERE ('accommodation.override_single_occupancy' = ANY(permissions)
               OR 'reservations.override_single_occupancy' = ANY(permissions))
          AND NOT ('accommodation.approve_policy_exception' = ANY(permissions));
      UPDATE public.users
        SET permissions = array_append(permissions, 'accommodation.override_vacation')
        WHERE ('accommodation.override_single_occupancy' = ANY(permissions)
               OR 'reservations.override_single_occupancy' = ANY(permissions)
               OR 'accommodation.edit' = ANY(permissions))
          AND NOT ('accommodation.override_vacation' = ANY(permissions));`,
  },
  {
    // Property licensing / activation. Public schema: a license is issued by
    // the platform owner for a hotel, and it must be readable before the
    // tenant schema is touched. One row per property = the CURRENT license;
    // status is derived from ends_at / suspended_at, never stored.
    name: "public.property_licenses",
    q: `CREATE TABLE IF NOT EXISTS public.property_licenses (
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
      CREATE INDEX IF NOT EXISTS idx_property_licenses_suspended ON public.property_licenses (suspended_at);`,
  },
  {
    // Append-only audit of every issue / extend / suspend / resume, so the
    // owner can always see who gave a property how many beds and when.
    name: "public.property_license_events",
    q: `CREATE TABLE IF NOT EXISTS public.property_license_events (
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
      CREATE INDEX IF NOT EXISTS idx_property_license_events_property ON public.property_license_events (property_id, created_at DESC);`,
  },
  {
    // Grandfather every property that predates licensing (and every property
    // the seeder created) with a license valid until 2099 and a bed cap of its
    // current beds + 25% headroom, so no install is ever locked out by the
    // feature that protects it. Idempotent: skips properties that have a row.
    name: "public.property_licenses_backfill_legacy",
    q: `DO $$
      DECLARE p RECORD; beds INTEGER; cap INTEGER;
      BEGIN
        FOR p IN
          SELECT pr.id, pr.schema_name
            FROM public.properties pr
            LEFT JOIN public.property_licenses l ON l.property_id = pr.id
           WHERE l.id IS NULL
        LOOP
          beds := 0;
          IF p.schema_name IS NOT NULL AND p.schema_name <> '' THEN
            BEGIN
              EXECUTE format('SELECT COALESCE(SUM(capacity), 0)::int FROM %I.rooms WHERE is_active = true', p.schema_name) INTO beds;
            EXCEPTION WHEN undefined_table OR invalid_schema_name THEN beds := 0;
            END;
          END IF;
          cap := GREATEST(1, CEIL(beds * 1.25)::int);
          INSERT INTO public.property_licenses
            (property_id, plan, starts_at, ends_at, bed_cap, issued_by_username, note)
          VALUES (p.id, 'legacy', now(), '2099-12-31T23:59:59Z', cap, 'system',
                  'Auto-issued for a property that predates licensing')
          ON CONFLICT (property_id) DO NOTHING;
          INSERT INTO public.property_license_events
            (property_id, license_id, action, plan, starts_at, ends_at, bed_cap, actor_username, note)
          SELECT p.id, l.id, 'backfilled', 'legacy', l.starts_at, l.ends_at, l.bed_cap,
                 'system', 'Auto-issued for a property that predates licensing'
            FROM public.property_licenses l WHERE l.property_id = p.id;
        END LOOP;
      END $$;`,
  },
  {
    // Two-step verification (TOTP) per user; secrets encrypted, recovery
    // codes hashed. Separate table so user rows never carry them.
    name: "public.user_mfa",
    q: `CREATE TABLE IF NOT EXISTS public.user_mfa (
        user_id INTEGER PRIMARY KEY,
        secret_enc TEXT,
        pending_secret_enc TEXT,
        enabled BOOLEAN NOT NULL DEFAULT false,
        recovery_hashes TEXT[] NOT NULL DEFAULT '{}',
        last_used_step BIGINT,
        enabled_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
  },
  {
    name: "public.bridge_credentials",
    q: `CREATE TABLE IF NOT EXISTS public.bridge_credentials (
        id SERIAL PRIMARY KEY,
        property_id INTEGER NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
        label TEXT NOT NULL DEFAULT 'default',
        secret_hash TEXT NOT NULL,
        secret_prefix TEXT NOT NULL DEFAULT '',
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_used_at TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_bridge_credentials_property ON public.bridge_credentials (property_id);
      CREATE INDEX IF NOT EXISTS idx_bridge_credentials_live ON public.bridge_credentials (property_id, revoked_at);`,
  },

  // === Missing foreign-key indexes (perf audit) ===
  {
    name: "public.users.property_id_index",
    q: "CREATE INDEX IF NOT EXISTS idx_users_property ON public.users (property_id)",
  },
  {
    name: "public.property_housing_pulse_config.property_id_index",
    q: "CREATE INDEX IF NOT EXISTS idx_property_housing_pulse_config_property ON public.property_housing_pulse_config (property_id)",
  },

  // One permission per button. Last, so users and role templates exist.
  {
    name: "public.permission_upgrades.split_per_button",
    q: permissionSplitUpgradeSql(),
  },
  // Three buttons the roles screen offered but the server never checked: the
  // users export, the accommodation exports and assigning a maintenance ticket.
  // Each is its own permission now, granted to everyone who held the permission
  // it used to sit behind, so nobody loses an export or an assign on the day
  // this ships.
  {
    name: "public.permission_upgrades.export_and_assign",
    q: exportAndAssignUpgradeSql(),
  },
];
