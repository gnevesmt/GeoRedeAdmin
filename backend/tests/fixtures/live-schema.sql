-- Schema-only fixture captured by read-only catalog queries on 2026-12-15.
-- Auth subset is simulated; no users, passwords, projects or tokens copied.
create schema auth; create schema private;
create role anon; create role authenticated; create role service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'service_role') $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb default '{}',raw_user_meta_data jsonb default '{}',encrypted_password text,created_at timestamptz default now());
create table auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade,not_after timestamptz,created_at timestamptz default now(),updated_at timestamptz default now());
create table auth.refresh_tokens(id bigint generated always as identity primary key,session_id uuid references auth.sessions on delete cascade,user_id text,token text,revoked boolean default false);
create sequence private.sync_revision_seq;
create type "public"."conflict_status" as enum ('pending','resolved_mobile','resolved_desktop','resolved_manual');
create type "public"."device_kind" as enum ('mobile','desktop');
create type "public"."georede_role" as enum ('admin','operator');
create type "public"."project_permission" as enum ('owner','editor','viewer');
create type "public"."sync_entity" as enum ('project','point','photo','member');
create type "public"."sync_operation" as enum ('insert','update','delete');
create table "private"."access_permission_profiles" (
"id" uuid default gen_random_uuid() not null,
"organization_id" uuid not null,
"name" text not null,
"level" integer not null,
"permissions" jsonb default '{}'::jsonb not null,
"active" boolean default true not null
);
create table "private"."access_provisions" (
"id" uuid default gen_random_uuid() not null,
"organization_id" uuid not null,
"actor_id" uuid not null,
"branch_id" uuid,
"username" text not null,
"email" text not null,
"full_name" text not null,
"member_role" text not null,
"expires_at" timestamp with time zone default (now() + '00:10:00'::interval) not null,
"status" text default 'reserved'::text not null,
"user_id" uuid,
"created_at" timestamp with time zone default now() not null,
"mobile_allowed" boolean default true not null,
"desktop_allowed" boolean default false not null,
"permission_profile_id" uuid
);
create table "private"."bootstrap_config" (
"singleton" boolean default true not null,
"first_admin_email" text not null,
"created_at" timestamp with time zone default now() not null
);
create table "private"."georede_user_provision_intents" (
"email" text not null,
"organization_id" uuid not null,
"actor_id" uuid not null,
"nonce" text not null,
"expires_at" timestamp with time zone not null
);
create table "private"."mobile_login_limits" (
"login" text not null,
"failures" integer default 0 not null,
"first_failure" timestamp with time zone default now() not null,
"locked_until" timestamp with time zone
);
create table "public"."change_log" (
"revision" bigint not null,
"project_id" uuid not null,
"entity" sync_entity not null,
"entity_id" uuid not null,
"operation" sync_operation not null,
"changed_by" uuid,
"changed_at" timestamp with time zone default now() not null
);
create table "public"."client_access_rules" (
"organization_id" uuid not null,
"subscription_id" uuid not null,
"enabled" boolean default false not null,
"offline_hours" integer default 72 not null,
"replacement_limit" integer default 2 not null,
"replacement_window_days" integer default 30 not null
);
create table "public"."desktop_admin_branches" (
"organization_id" uuid not null,
"user_id" uuid not null,
"branch_id" uuid not null
);
create table "public"."devices" (
"id" uuid default gen_random_uuid() not null,
"user_id" uuid default auth.uid() not null,
"device_key" text not null,
"kind" device_kind not null,
"display_name" text default ''::text not null,
"app_version" text default ''::text not null,
"platform_version" text default ''::text not null,
"last_seen_at" timestamp with time zone default now() not null,
"created_at" timestamp with time zone default now() not null
);
create table "public"."license_devices" (
"id" uuid default gen_random_uuid() not null,
"organization_id" uuid not null,
"user_id" uuid not null,
"device_key" text not null,
"kind" text not null,
"display_name" text default ''::text not null,
"app_version" text default ''::text not null,
"platform_version" text default ''::text not null,
"status" text default 'pending'::text not null,
"activated_at" timestamp with time zone default now(),
"last_seen_at" timestamp with time zone default now() not null,
"revoked_at" timestamp with time zone,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null,
"requested_at" timestamp with time zone default now() not null,
"approved_by" uuid,
"replaced_device_id" uuid,
"replaced_by_device_id" uuid,
"revocation_reason" text
);
create table "public"."license_events" (
"id" bigint generated always as identity not null,
"organization_id" uuid,
"subscription_id" uuid,
"actor_user_id" uuid,
"event_type" text not null,
"details" jsonb default '{}'::jsonb not null,
"created_at" timestamp with time zone default now() not null
);
create table "public"."license_plans" (
"id" uuid default gen_random_uuid() not null,
"code" text not null,
"name" text not null,
"monthly_price_cents" integer default 0 not null,
"max_desktop_devices" integer default 1 not null,
"max_mobile_devices" integer default 1 not null,
"offline_days" integer default 7 not null,
"default_grace_days" integer default 5 not null,
"active" boolean default true not null,
"environment" text default 'production'::text not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null,
"max_mobile_users" integer,
"max_desktop_users" integer
);
create table "public"."mobile_app_releases" (
"id" uuid default gen_random_uuid() not null,
"actor_id" uuid not null,
"version_code" integer not null,
"version_name" text not null,
"sha256" text not null,
"size_bytes" bigint not null,
"min_sdk" integer not null,
"certificate_sha256" text not null,
"object_path" text not null,
"notes" text default ''::text not null,
"status" text default 'ready'::text not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null,
"expires_at" timestamp with time zone default (now() + '02:00:00'::interval) not null,
"published_at" timestamp with time zone
);
create table "public"."mobile_device_replacements" (
"id" uuid default gen_random_uuid() not null,
"organization_id" uuid not null,
"user_id" uuid not null,
"old_device_id" uuid not null,
"new_device_id" uuid not null,
"approved_by" uuid not null,
"approved_at" timestamp with time zone default now() not null,
"master_override" boolean not null
);
create table "public"."mobile_update_channels" (
"name" text not null,
"latest_version_code" integer default 136 not null,
"publishing_release_id" uuid,
"locked_at" timestamp with time zone
);
create table "public"."organization_branches" (
"id" uuid default gen_random_uuid() not null,
"organization_id" uuid not null,
"name" text not null,
"mobile_limit" integer not null,
"active" boolean default true not null
);
create table "public"."organization_members" (
"organization_id" uuid not null,
"user_id" uuid not null,
"role" text default 'member'::text not null,
"active" boolean default true not null,
"joined_at" timestamp with time zone default now() not null,
"mobile_generation" bigint default 1 not null,
"desktop_generation" bigint default 1 not null,
"mobile_allowed" boolean default true not null,
"desktop_allowed" boolean default true not null,
"branch_id" uuid,
"permission_profile_id" uuid
);
create table "public"."organizations" (
"id" uuid default gen_random_uuid() not null,
"slug" text not null,
"legal_name" text not null,
"trade_name" text default ''::text not null,
"document" text default ''::text not null,
"environment" text default 'production'::text not null,
"active" boolean default true not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null
);
create table "public"."photos" (
"id" uuid default gen_random_uuid() not null,
"project_id" uuid not null,
"point_id" uuid not null,
"external_id" text not null,
"kind" text default ''::text not null,
"title" text default ''::text not null,
"observation" text default ''::text not null,
"required" boolean default false not null,
"status" text default 'pending'::text not null,
"captured_at" text default ''::text not null,
"georeference_stamped" boolean default false not null,
"original_storage_path" text,
"thumbnail_storage_path" text,
"mime_type" text,
"size_bytes" bigint,
"checksum_sha256" text,
"width" integer,
"height" integer,
"native_payload" jsonb default '{}'::jsonb not null,
"created_by" uuid default auth.uid() not null,
"updated_by" uuid default auth.uid() not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null,
"revision" bigint default nextval('private.sync_revision_seq'::regclass) not null,
"deleted_at" timestamp with time zone
);
create table "public"."platform_admins" (
"user_id" uuid not null,
"created_at" timestamp with time zone default now() not null
);
create table "public"."points" (
"id" uuid default gen_random_uuid() not null,
"project_id" uuid not null,
"external_id" text not null,
"point_number" integer not null,
"point_title" text default ''::text not null,
"location_mode" text default ''::text not null,
"latitude" double precision,
"longitude" double precision,
"utm_easting" text default ''::text not null,
"utm_northing" text default ''::text not null,
"utm_zone" text default '21L'::text not null,
"gps_accuracy_meters" real,
"technical_form" jsonb default '{}'::jsonb not null,
"previous_revision" jsonb,
"native_payload" jsonb default '{}'::jsonb not null,
"saved" boolean default false not null,
"client_created_at" text default ''::text not null,
"created_by" uuid default auth.uid() not null,
"updated_by" uuid default auth.uid() not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null,
"revision" bigint default nextval('private.sync_revision_seq'::regclass) not null,
"deleted_at" timestamp with time zone
);
create table "public"."profiles" (
"id" uuid not null,
"username" text not null,
"full_name" text default ''::text not null,
"role" georede_role default 'operator'::georede_role not null,
"active" boolean default false not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null
);
create table "public"."project_members" (
"project_id" uuid not null,
"user_id" uuid not null,
"permission" project_permission default 'viewer'::project_permission not null,
"created_by" uuid default auth.uid() not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null
);
create table "public"."projects" (
"id" uuid default gen_random_uuid() not null,
"external_id" text not null,
"work_number" text default ''::text not null,
"client" text default ''::text not null,
"city" text default ''::text not null,
"crew" text default ''::text not null,
"notes" text default ''::text not null,
"require_photo_book" boolean default true not null,
"finished" boolean default false not null,
"network_voltage" text default '34,5'::text not null,
"network_phase" text default 'Monofásico'::text not null,
"export_utm_zone" text default '21L'::text not null,
"project_latitude" double precision,
"project_longitude" double precision,
"project_location_accuracy_meters" real,
"project_utm_zone" text default '21L'::text not null,
"client_created_at" text default ''::text not null,
"source_app" text default ''::text not null,
"source_version" text default ''::text not null,
"native_payload" jsonb default '{}'::jsonb not null,
"created_by" uuid default auth.uid() not null,
"updated_by" uuid default auth.uid() not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null,
"revision" bigint default nextval('private.sync_revision_seq'::regclass) not null,
"deleted_at" timestamp with time zone,
"created_source_app" text default ''::text not null,
"created_source_version" text default ''::text not null,
"last_source_app" text default ''::text not null,
"last_source_version" text default ''::text not null
);
create table "public"."subscription_payments" (
"id" uuid default gen_random_uuid() not null,
"subscription_id" uuid not null,
"reference" text not null,
"amount_cents" integer default 0 not null,
"status" text default 'pending'::text not null,
"due_at" timestamp with time zone,
"paid_at" timestamp with time zone,
"provider" text default 'manual_test'::text not null,
"provider_payment_id" text,
"is_test" boolean default false not null,
"notes" text default ''::text not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null
);
create table "public"."subscriptions" (
"id" uuid default gen_random_uuid() not null,
"organization_id" uuid not null,
"plan_id" uuid not null,
"status" text default 'trial'::text not null,
"billing_cycle" text default 'monthly'::text not null,
"starts_at" timestamp with time zone default now() not null,
"current_period_end" timestamp with time zone not null,
"grace_until" timestamp with time zone,
"suspended_at" timestamp with time zone,
"notes" text default ''::text not null,
"environment" text default 'production'::text not null,
"created_at" timestamp with time zone default now() not null,
"updated_at" timestamp with time zone default now() not null,
"max_desktop_devices_override" integer,
"max_mobile_devices_override" integer,
"offline_days_override" integer,
"max_mobile_users_override" integer,
"max_desktop_users_override" integer
);
create table "public"."sync_checkpoints" (
"device_id" uuid not null,
"project_id" uuid not null,
"last_pulled_revision" bigint default 0 not null,
"last_pushed_at" timestamp with time zone,
"last_pulled_at" timestamp with time zone,
"updated_at" timestamp with time zone default now() not null
);
create table "public"."sync_conflicts" (
"id" uuid default gen_random_uuid() not null,
"project_id" uuid not null,
"entity" sync_entity not null,
"entity_id" uuid not null,
"base_revision" bigint not null,
"server_revision" bigint not null,
"mobile_payload" jsonb,
"desktop_payload" jsonb,
"status" conflict_status default 'pending'::conflict_status not null,
"detected_by" uuid default auth.uid() not null,
"resolved_by" uuid,
"detected_at" timestamp with time zone default now() not null,
"resolved_at" timestamp with time zone
);
alter table public.change_log add constraint "change_log_pkey" PRIMARY KEY (revision);
alter table public.client_access_rules add constraint "client_access_rules_offline_hours_check" CHECK (((offline_hours >= 1) AND (offline_hours <= 1440)));
alter table public.client_access_rules add constraint "client_access_rules_pkey" PRIMARY KEY (organization_id);
alter table public.client_access_rules add constraint "client_access_rules_replacement_limit_check" CHECK (((replacement_limit >= 0) AND (replacement_limit <= 100)));
alter table public.client_access_rules add constraint "client_access_rules_replacement_window_days_check" CHECK (((replacement_window_days >= 1) AND (replacement_window_days <= 365)));
alter table public.desktop_admin_branches add constraint "desktop_admin_branches_pkey" PRIMARY KEY (user_id, branch_id);
alter table public.devices add constraint "devices_key_not_blank" CHECK ((btrim(device_key) <> ''::text));
alter table public.devices add constraint "devices_pkey" PRIMARY KEY (id);
alter table public.devices add constraint "devices_user_id_device_key_key" UNIQUE (user_id, device_key);
alter table public.license_devices add constraint "license_devices_key_not_blank" CHECK ((btrim(device_key) <> ''::text));
alter table public.license_devices add constraint "license_devices_kind_check" CHECK ((kind = ANY (ARRAY['desktop'::text, 'mobile'::text])));
alter table public.license_devices add constraint "license_devices_organization_id_device_key_kind_key" UNIQUE (organization_id, device_key, kind);
alter table public.license_devices add constraint "license_devices_pkey" PRIMARY KEY (id);
alter table public.license_devices add constraint "license_devices_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'revoked'::text])));
alter table public.license_events add constraint "license_events_pkey" PRIMARY KEY (id);
alter table public.license_events add constraint "license_events_type_not_blank" CHECK ((btrim(event_type) <> ''::text));
alter table public.license_plans add constraint "license_plans_code_format" CHECK ((code ~ '^[a-z0-9][a-z0-9_-]{2,62}$'::text));
alter table public.license_plans add constraint "license_plans_code_key" UNIQUE (code);
alter table public.license_plans add constraint "license_plans_default_grace_days_check" CHECK (((default_grace_days >= 0) AND (default_grace_days <= 60)));
alter table public.license_plans add constraint "license_plans_environment_check" CHECK ((environment = ANY (ARRAY['test'::text, 'production'::text])));
alter table public.license_plans add constraint "license_plans_max_desktop_devices_check" CHECK (((max_desktop_devices >= 0) AND (max_desktop_devices <= 10000)));
alter table public.license_plans add constraint "license_plans_max_desktop_users_check" CHECK ((max_desktop_users >= 0));
alter table public.license_plans add constraint "license_plans_max_mobile_devices_check" CHECK (((max_mobile_devices >= 0) AND (max_mobile_devices <= 10000)));
alter table public.license_plans add constraint "license_plans_max_mobile_users_check" CHECK ((max_mobile_users >= 0));
alter table public.license_plans add constraint "license_plans_monthly_price_cents_check" CHECK ((monthly_price_cents >= 0));
alter table public.license_plans add constraint "license_plans_name_not_blank" CHECK ((btrim(name) <> ''::text));
alter table public.license_plans add constraint "license_plans_offline_days_check" CHECK (((offline_days >= 0) AND (offline_days <= 60)));
alter table public.license_plans add constraint "license_plans_pkey" PRIMARY KEY (id);
alter table public.mobile_app_releases add constraint "mobile_app_releases_notes_check" CHECK ((length(notes) <= 2000));
alter table public.mobile_app_releases add constraint "mobile_app_releases_object_path_key" UNIQUE (object_path);
alter table public.mobile_app_releases add constraint "mobile_app_releases_pkey" PRIMARY KEY (id);
alter table public.mobile_app_releases add constraint "mobile_app_releases_sha256_check" CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text));
alter table public.mobile_app_releases add constraint "mobile_app_releases_size_bytes_check" CHECK (((size_bytes >= 1) AND (size_bytes <= 52428800)));
alter table public.mobile_app_releases add constraint "mobile_app_releases_status_check" CHECK ((status = ANY (ARRAY['ready'::text, 'publishing'::text, 'published'::text, 'cancelled'::text, 'expired'::text])));
alter table public.mobile_app_releases add constraint "mobile_app_releases_version_code_check" CHECK ((version_code > 0));
alter table public.mobile_device_replacements add constraint "mobile_device_replacements_pkey" PRIMARY KEY (id);
alter table public.mobile_update_channels add constraint "mobile_update_channels_name_check" CHECK ((name = 'stable'::text));
alter table public.mobile_update_channels add constraint "mobile_update_channels_pkey" PRIMARY KEY (name);
alter table public.organization_branches add constraint "organization_branches_mobile_limit_check" CHECK (((mobile_limit >= 0) AND (mobile_limit <= 10000)));
alter table public.organization_branches add constraint "organization_branches_name_check" CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120)));
alter table public.organization_branches add constraint "organization_branches_organization_id_id_key" UNIQUE (organization_id, id);
alter table public.organization_branches add constraint "organization_branches_organization_id_name_key" UNIQUE (organization_id, name);
alter table public.organization_branches add constraint "organization_branches_pkey" PRIMARY KEY (id);
alter table public.organization_members add constraint "organization_members_pkey" PRIMARY KEY (organization_id, user_id);
alter table public.organization_members add constraint "organization_members_role_check" CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'member'::text])));
alter table public.organizations add constraint "organizations_environment_check" CHECK ((environment = ANY (ARRAY['test'::text, 'production'::text])));
alter table public.organizations add constraint "organizations_legal_name_not_blank" CHECK ((btrim(legal_name) <> ''::text));
alter table public.organizations add constraint "organizations_pkey" PRIMARY KEY (id);
alter table public.organizations add constraint "organizations_slug_format" CHECK ((slug ~ '^[a-z0-9][a-z0-9-]{2,62}$'::text));
alter table public.organizations add constraint "organizations_slug_key" UNIQUE (slug);
alter table public.photos add constraint "photos_external_id_not_blank" CHECK ((btrim(external_id) <> ''::text));
alter table public.photos add constraint "photos_height_positive" CHECK (((height IS NULL) OR (height > 0)));
alter table public.photos add constraint "photos_pkey" PRIMARY KEY (id);
alter table public.photos add constraint "photos_project_id_external_id_key" UNIQUE (project_id, external_id);
alter table public.photos add constraint "photos_size_nonnegative" CHECK (((size_bytes IS NULL) OR (size_bytes >= 0)));
alter table public.photos add constraint "photos_width_positive" CHECK (((width IS NULL) OR (width > 0)));
alter table public.platform_admins add constraint "platform_admins_pkey" PRIMARY KEY (user_id);
alter table public.points add constraint "points_accuracy_nonnegative" CHECK (((gps_accuracy_meters IS NULL) OR (gps_accuracy_meters >= (0)::double precision)));
alter table public.points add constraint "points_external_id_not_blank" CHECK ((btrim(external_id) <> ''::text));
alter table public.points add constraint "points_latitude_range" CHECK (((latitude IS NULL) OR ((latitude >= ('-90'::integer)::double precision) AND (latitude <= (90)::double precision))));
alter table public.points add constraint "points_longitude_range" CHECK (((longitude IS NULL) OR ((longitude >= ('-180'::integer)::double precision) AND (longitude <= (180)::double precision))));
alter table public.points add constraint "points_number_positive" CHECK ((point_number > 0));
alter table public.points add constraint "points_pkey" PRIMARY KEY (id);
alter table public.points add constraint "points_project_id_external_id_key" UNIQUE (project_id, external_id);
alter table public.points add constraint "points_project_id_id_key" UNIQUE (project_id, id);
alter table private.access_permission_profiles add constraint "access_permission_profiles_level_check" CHECK (((level >= 1) AND (level <= 99)));
alter table private.access_permission_profiles add constraint "access_permission_profiles_name_check" CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)));
alter table private.access_permission_profiles add constraint "access_permission_profiles_organization_id_id_key" UNIQUE (organization_id, id);
alter table private.access_permission_profiles add constraint "access_permission_profiles_organization_id_name_key" UNIQUE (organization_id, name);
alter table private.access_permission_profiles add constraint "access_permission_profiles_pkey" PRIMARY KEY (id);
alter table private.access_provisions add constraint "access_provisions_member_role_check" CHECK ((member_role = ANY (ARRAY['admin'::text, 'member'::text])));
alter table private.access_provisions add constraint "access_provisions_pkey" PRIMARY KEY (id);
alter table private.access_provisions add constraint "access_provisions_status_check" CHECK ((status = ANY (ARRAY['reserved'::text, 'completed'::text, 'canceled'::text])));
alter table private.bootstrap_config add constraint "bootstrap_config_pkey" PRIMARY KEY (singleton);
alter table private.bootstrap_config add constraint "bootstrap_config_singleton_check" CHECK (singleton);
alter table private.georede_user_provision_intents add constraint "georede_user_provision_intents_pkey" PRIMARY KEY (email);
alter table private.mobile_login_limits add constraint "mobile_login_limits_pkey" PRIMARY KEY (login);
alter table public.profiles add constraint "profiles_pkey" PRIMARY KEY (id);
alter table public.profiles add constraint "profiles_username_format" CHECK ((username ~ '^[a-z0-9][a-z0-9._-]{2,63}$'::text));
alter table public.profiles add constraint "profiles_username_not_blank" CHECK ((btrim(username) <> ''::text));
alter table public.project_members add constraint "project_members_pkey" PRIMARY KEY (project_id, user_id);
alter table public.projects add constraint "projects_accuracy_nonnegative" CHECK (((project_location_accuracy_meters IS NULL) OR (project_location_accuracy_meters >= (0)::double precision)));
alter table public.projects add constraint "projects_external_id_not_blank" CHECK ((btrim(external_id) <> ''::text));
alter table public.projects add constraint "projects_latitude_range" CHECK (((project_latitude IS NULL) OR ((project_latitude >= ('-90'::integer)::double precision) AND (project_latitude <= (90)::double precision))));
alter table public.projects add constraint "projects_longitude_range" CHECK (((project_longitude IS NULL) OR ((project_longitude >= ('-180'::integer)::double precision) AND (project_longitude <= (180)::double precision))));
alter table public.projects add constraint "projects_pkey" PRIMARY KEY (id);
alter table public.subscription_payments add constraint "subscription_payments_amount_cents_check" CHECK ((amount_cents >= 0));
alter table public.subscription_payments add constraint "subscription_payments_pkey" PRIMARY KEY (id);
alter table public.subscription_payments add constraint "subscription_payments_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'overdue'::text, 'canceled'::text, 'refunded'::text])));
alter table public.subscription_payments add constraint "subscription_payments_subscription_id_reference_key" UNIQUE (subscription_id, reference);
alter table public.subscriptions add constraint "subscriptions_billing_cycle_check" CHECK ((billing_cycle = ANY (ARRAY['monthly'::text, 'annual'::text, 'test'::text])));
alter table public.subscriptions add constraint "subscriptions_environment_check" CHECK ((environment = ANY (ARRAY['test'::text, 'production'::text])));
alter table public.subscriptions add constraint "subscriptions_grace_valid" CHECK (((grace_until IS NULL) OR (grace_until >= current_period_end)));
alter table public.subscriptions add constraint "subscriptions_max_desktop_override_check" CHECK (((max_desktop_devices_override IS NULL) OR ((max_desktop_devices_override >= 0) AND (max_desktop_devices_override <= 200))));
alter table public.subscriptions add constraint "subscriptions_max_desktop_users_override_check" CHECK ((max_desktop_users_override >= 0));
alter table public.subscriptions add constraint "subscriptions_max_mobile_override_check" CHECK (((max_mobile_devices_override IS NULL) OR ((max_mobile_devices_override >= 0) AND (max_mobile_devices_override <= 500))));
alter table public.subscriptions add constraint "subscriptions_max_mobile_users_override_check" CHECK ((max_mobile_users_override >= 0));
alter table public.subscriptions add constraint "subscriptions_offline_days_override_check" CHECK (((offline_days_override IS NULL) OR ((offline_days_override >= 1) AND (offline_days_override <= 60))));
alter table public.subscriptions add constraint "subscriptions_organization_id_key" UNIQUE (organization_id);
alter table public.subscriptions add constraint "subscriptions_period_valid" CHECK ((current_period_end >= starts_at));
alter table public.subscriptions add constraint "subscriptions_pkey" PRIMARY KEY (id);
alter table public.subscriptions add constraint "subscriptions_status_check" CHECK ((status = ANY (ARRAY['trial'::text, 'active'::text, 'past_due'::text, 'suspended'::text, 'canceled'::text])));
alter table public.sync_checkpoints add constraint "sync_checkpoints_pkey" PRIMARY KEY (device_id, project_id);
alter table public.sync_conflicts add constraint "sync_conflicts_pkey" PRIMARY KEY (id);
alter table public.change_log add constraint "change_log_changed_by_fkey" FOREIGN KEY (changed_by) REFERENCES auth.users(id);
alter table public.change_log add constraint "change_log_project_id_fkey" FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.client_access_rules add constraint "client_access_rules_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id);
alter table public.client_access_rules add constraint "client_access_rules_subscription_id_fkey" FOREIGN KEY (subscription_id) REFERENCES subscriptions(id);
alter table public.desktop_admin_branches add constraint "desktop_admin_branches_organization_id_branch_id_fkey" FOREIGN KEY (organization_id, branch_id) REFERENCES organization_branches(organization_id, id);
alter table public.desktop_admin_branches add constraint "desktop_admin_branches_organization_id_user_id_fkey" FOREIGN KEY (organization_id, user_id) REFERENCES organization_members(organization_id, user_id);
alter table public.devices add constraint "devices_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.license_devices add constraint "license_devices_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.license_devices add constraint "license_devices_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.license_devices add constraint "license_devices_replaced_by_device_id_fkey" FOREIGN KEY (replaced_by_device_id) REFERENCES license_devices(id) ON DELETE SET NULL;
alter table public.license_devices add constraint "license_devices_replaced_device_id_fkey" FOREIGN KEY (replaced_device_id) REFERENCES license_devices(id) ON DELETE SET NULL;
alter table public.license_devices add constraint "license_devices_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.license_events add constraint "license_events_actor_user_id_fkey" FOREIGN KEY (actor_user_id) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.license_events add constraint "license_events_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.license_events add constraint "license_events_subscription_id_fkey" FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE;
alter table public.mobile_device_replacements add constraint "mobile_device_replacements_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES profiles(id);
alter table public.mobile_device_replacements add constraint "mobile_device_replacements_new_device_id_fkey" FOREIGN KEY (new_device_id) REFERENCES license_devices(id);
alter table public.mobile_device_replacements add constraint "mobile_device_replacements_old_device_id_fkey" FOREIGN KEY (old_device_id) REFERENCES license_devices(id);
alter table public.mobile_device_replacements add constraint "mobile_device_replacements_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id);
alter table public.mobile_device_replacements add constraint "mobile_device_replacements_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id);
alter table public.organization_branches add constraint "organization_branches_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id);
alter table public.organization_members add constraint "member_permission_profile_fk" FOREIGN KEY (organization_id, permission_profile_id) REFERENCES private.access_permission_profiles(organization_id, id);
alter table public.organization_members add constraint "organization_member_branch_fk" FOREIGN KEY (organization_id, branch_id) REFERENCES organization_branches(organization_id, id);
alter table public.organization_members add constraint "organization_members_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.organization_members add constraint "organization_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.photos add constraint "photos_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.photos add constraint "photos_point_project_fk" FOREIGN KEY (project_id, point_id) REFERENCES points(project_id, id) ON DELETE CASCADE;
alter table public.photos add constraint "photos_project_id_fkey" FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.photos add constraint "photos_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
alter table public.platform_admins add constraint "platform_admins_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.points add constraint "points_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.points add constraint "points_project_id_fkey" FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.points add constraint "points_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
alter table private.access_permission_profiles add constraint "access_permission_profiles_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id);
alter table private.access_provisions add constraint "access_provisions_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES profiles(id);
alter table private.access_provisions add constraint "access_provisions_branch_id_fkey" FOREIGN KEY (branch_id) REFERENCES organization_branches(id);
alter table private.access_provisions add constraint "access_provisions_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id);
alter table private.access_provisions add constraint "access_provisions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id);
alter table private.access_provisions add constraint "provision_permission_profile_fk" FOREIGN KEY (organization_id, permission_profile_id) REFERENCES private.access_permission_profiles(organization_id, id);
alter table private.georede_user_provision_intents add constraint "georede_user_provision_intents_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table private.georede_user_provision_intents add constraint "georede_user_provision_intents_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.profiles add constraint "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.project_members add constraint "project_members_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.project_members add constraint "project_members_project_id_fkey" FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.project_members add constraint "project_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.projects add constraint "projects_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.projects add constraint "projects_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
alter table public.subscription_payments add constraint "subscription_payments_subscription_id_fkey" FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE;
alter table public.subscriptions add constraint "subscriptions_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.subscriptions add constraint "subscriptions_plan_id_fkey" FOREIGN KEY (plan_id) REFERENCES license_plans(id);
alter table public.sync_checkpoints add constraint "sync_checkpoints_device_id_fkey" FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE;
alter table public.sync_checkpoints add constraint "sync_checkpoints_project_id_fkey" FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.sync_conflicts add constraint "sync_conflicts_detected_by_fkey" FOREIGN KEY (detected_by) REFERENCES auth.users(id);
alter table public.sync_conflicts add constraint "sync_conflicts_project_id_fkey" FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.sync_conflicts add constraint "sync_conflicts_resolved_by_fkey" FOREIGN KEY (resolved_by) REFERENCES auth.users(id);
CREATE UNIQUE INDEX access_provisions_login_reserved ON private.access_provisions USING btree (lower(username)) WHERE (status = 'reserved'::text);
CREATE UNIQUE INDEX license_mobile_one_authorized_device ON public.license_devices USING btree (user_id) WHERE ((kind = 'mobile'::text) AND (status = 'active'::text));
CREATE UNIQUE INDEX mobile_app_releases_published_version ON public.mobile_app_releases USING btree (version_code) WHERE (status = 'published'::text);
CREATE UNIQUE INDEX organization_members_one_active_org_per_user ON public.organization_members USING btree (user_id) WHERE active;
CREATE UNIQUE INDEX profiles_username_lower_key ON public.profiles USING btree (lower(username));
CREATE UNIQUE INDEX projects_external_id_key ON public.projects USING btree (external_id);
set check_function_bodies=off;
CREATE OR REPLACE FUNCTION private.access_admin(p_action text, p_payload jsonb, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare org uuid:=nullif(p_payload->>'organization_id','')::uuid; master boolean:=private.access_master(p_actor_id);
 area text; result jsonb; profile_id uuid; permissions jsonb; entry jsonb; key text; profile_name text; profile_level integer;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null or not exists(select 1 from public.profiles where id=p_actor_id and active) then
  raise exception 'Backend administrativo obrigatório.' using errcode='42501';end if;
 if org is not null then perform 1 from public.organizations where id=org for update;end if;
 area:=case when p_action in ('reserve_user','complete_user','cancel_user','save_user','authorize_password_reset','password_reset_done') then 'users'
 when p_action in ('approve_device','revoke_device') then 'devices'
 when p_action in ('save_branch','set_admin_branches') then 'branches'
 when p_action in ('set_rules','enable_client','set_client_active') then 'rules' end;
 if area is not null and not private.access_can(p_actor_id,org,area,true) then
  raise exception 'Seu perfil não permite editar esta área.' using errcode='42501';end if;
 if p_action='save_permission_profile' then
  if not master then raise exception 'Somente o Master configura perfis e permissões.' using errcode='42501';end if;
  if org is null or not exists(select 1 from public.organizations where id=org) then raise exception 'Cliente inválido.' using errcode='22023';end if;
  profile_id:=nullif(p_payload->>'profile_id','')::uuid;
  profile_name:=btrim(p_payload->>'name');profile_level:=(p_payload->>'level')::integer;permissions:=p_payload->'permissions';
  if profile_name is null or length(profile_name) not between 1 and 80 or profile_level is null or profile_level not between 1 and 99
    or permissions is null or jsonb_typeof(permissions)<>'object' then raise exception 'Nome, nível e permissões obrigatórios.' using errcode='22023';end if;
  if exists(select 1 from jsonb_object_keys(permissions) k where k not in ('users','branches','devices','rules','profiles')) then raise exception 'Área inválida.' using errcode='22023';end if;
  foreach key in array array['users','branches','devices','rules','profiles'] loop
   entry:=permissions->key;
   if entry is null or jsonb_typeof(entry->'view') is distinct from 'boolean' or jsonb_typeof(entry->'edit') is distinct from 'boolean'
     or ((entry->>'edit')::boolean and not (entry->>'view')::boolean) then raise exception 'Editar exige permissão de acesso.' using errcode='22023';end if;
   -- Central license, branch limits and profile definitions remain Master-only.
   if key in ('branches','rules','profiles') and (entry->>'edit')::boolean then raise exception 'Esta edição é exclusiva do Master.' using errcode='42501';end if;
  end loop;
  if profile_id is null then
   insert into private.access_permission_profiles(organization_id,name,level,permissions) values(org,profile_name,profile_level,permissions) returning id into profile_id;
  else
   update private.access_permission_profiles set name=profile_name,level=profile_level,permissions=permissions where id=profile_id and organization_id=org;
   if not found then raise exception 'Perfil de outro cliente ou inexistente.' using errcode='42501';end if;
   perform set_config('georede.access_v2','on',true);
   update public.organization_members set mobile_generation=mobile_generation+1,desktop_generation=desktop_generation+1
    where organization_id=org and permission_profile_id=profile_id;
  end if;
  insert into public.license_events(organization_id,actor_user_id,event_type,details) values(org,p_actor_id,'access_permission_profile_saved',jsonb_build_object('profile_id',profile_id,'name',profile_name,'level',profile_level,'permissions',permissions));
  return jsonb_build_object('ok',true,'profile_id',profile_id);
 end if;
 result:=private.access_admin_base(p_action,p_payload,p_actor_id);
 if p_action='create_client' then perform private.access_seed_profiles((result->>'organization_id')::uuid);end if;
 if p_action='dashboard' then
  result:=result||jsonb_build_object('permissions',private.access_permissions(p_actor_id,org),
    'permission_profiles',coalesce((select jsonb_agg(to_jsonb(p) order by level,name) from private.access_permission_profiles p where p.organization_id=org and (master or private.access_can(p_actor_id,org,'profiles',false))),'[]'::jsonb));
  if not private.access_can(p_actor_id,org,'users',false) then result:=result||'{"users":[],"assignments":[]}';end if;
  if not private.access_can(p_actor_id,org,'devices',false) then result:=result||'{"devices":[],"replacements":[]}';end if;
  -- Branch names are required to edit scoped users and devices. Full branch administration is separately gated.
  if not private.access_can(p_actor_id,org,'branches',false) and not private.access_can(p_actor_id,org,'users',false) and not private.access_can(p_actor_id,org,'devices',false) then result:=result||'{"branches":[]}';end if;
  if not private.access_can(p_actor_id,org,'rules',false) then result:=result||'{"rules":{},"license":{}}';end if;
 end if;
 return result;
end;$function$
;
CREATE OR REPLACE FUNCTION private.access_admin_base(p_action text, p_payload jsonb, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
 master boolean:=private.access_master(p_actor_id);
 org uuid:=nullif(p_payload->>'organization_id','')::uuid;
 branch uuid:=nullif(p_payload->>'branch_id','')::uuid;
 target uuid:=nullif(p_payload->>'user_id','')::uuid;
 requested_role text:=coalesce(p_payload->>'member_role','member');
 m public.organization_members%rowtype; b public.organization_branches%rowtype;
 r public.client_access_rules%rowtype; d public.license_devices%rowtype; old public.license_devices%rowtype;
 provision private.access_provisions%rowtype; new_id uuid; total integer; lim integer; is_active boolean;
 mobile boolean; desktop boolean; profile_id uuid;
 result jsonb; items jsonb; event text:=p_action; sub uuid; expiry timestamptz;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Backend administrativo obrigatório.' using errcode='42501';end if;
 perform set_config('georede.access_v2','on',true);
 if p_actor_id is null or not exists(select 1 from public.profiles where id=p_actor_id and active) then
  raise exception 'Sessão administrativa inválida.' using errcode='42501'; end if;
 if p_action='create_client' then
  if not master then raise exception 'Somente o Master cadastra clientes.' using errcode='42501'; end if;
  if length(btrim(coalesce(p_payload->>'legal_name','')))=0 then raise exception 'Informe o nome do cliente.' using errcode='22023'; end if;
  expiry:=(p_payload->>'expires_at')::timestamptz;
  if expiry is null or expiry<=now() then raise exception 'Vencimento inválido.' using errcode='22023';end if;
  if not exists(select 1 from public.license_plans where id=(p_payload->>'plan_id')::uuid and active) then raise exception 'Plano inválido.';end if;
  insert into public.organizations(slug,legal_name,trade_name,document,environment)
  values('cliente-'||gen_random_uuid(),p_payload->>'legal_name',coalesce(p_payload->>'trade_name',''),coalesce(p_payload->>'document',''),'test') returning id into org;
  insert into public.subscriptions(organization_id,plan_id,status,billing_cycle,starts_at,current_period_end,environment)
  values(org,(p_payload->>'plan_id')::uuid,'trial','test',now(),expiry,'test') returning id into sub;
  insert into public.client_access_rules(organization_id,subscription_id,enabled) values(org,sub,true);
  result:=jsonb_build_object('organization_id',org);
 else
  if org is null then raise exception 'Cliente obrigatório.' using errcode='22023';end if;
  -- The same lock serializes provisioning, transfers, activation and approval.
  perform 1 from public.organizations where id=org for update;
  if not found then raise exception 'Cliente não encontrado.' using errcode='22023';end if;
  select * into r from public.client_access_rules where organization_id=org;
  if not master and (not private.access_client_valid(org) or not exists(
   select 1 from public.organization_members where organization_id=org and user_id=p_actor_id
    and active and desktop_allowed and role in ('admin','owner'))) then
    raise exception 'Cliente ou administrador sem autorização.' using errcode='42501';end if;
  if p_action='dashboard' then
   return jsonb_build_object('ok',true,'role',case when master then 'master' else 'client_admin' end,
    'organization',(select to_jsonb(o) from public.organizations o where id=org),
    'rules',to_jsonb(r),'license',(select to_jsonb(s) from public.subscriptions s where id=r.subscription_id),
    'branches',coalesce((select jsonb_agg(to_jsonb(q)) from (select b.*,private.access_seats(org,b.id) as used
       from public.organization_branches b where b.organization_id=org and private.access_branch_admin(p_actor_id,org,b.id) order by b.name) q),'[]'),
    'assignments',coalesce((select jsonb_agg(to_jsonb(a)) from public.desktop_admin_branches a where organization_id=org and (master or user_id=p_actor_id)),'[]'),
    'users',coalesce((select jsonb_agg(to_jsonb(q)) from (select m.*,p.username,p.full_name,p.active as profile_active
      from public.organization_members m join public.profiles p on p.id=m.user_id
      where m.organization_id=org and (master or (m.role='member' and private.access_branch_admin(p_actor_id,org,m.branch_id)))) q),'[]'),
    'devices',coalesce((select jsonb_agg(to_jsonb(d)) from public.license_devices d join public.organization_members m on m.user_id=d.user_id and m.organization_id=d.organization_id
      where d.organization_id=org and (master or (d.kind='mobile' and m.role='member' and private.access_branch_admin(p_actor_id,org,m.branch_id)))),'[]'),
    'replacements',coalesce((select jsonb_agg(to_jsonb(c)) from public.mobile_device_replacements c join public.organization_members m on m.user_id=c.user_id and m.organization_id=c.organization_id
      where c.organization_id=org and c.approved_at>now()-make_interval(days=>r.replacement_window_days)
      and (master or private.access_branch_admin(p_actor_id,org,m.branch_id))),'[]'));
  elsif p_action in ('save_branch','set_rules','set_admin_branches','enable_client','set_client_active') then
   if not master then raise exception 'Somente o Master altera filiais, permissões e limites.' using errcode='42501';end if;
   if p_action='save_branch' then
    lim:=(p_payload->>'mobile_limit')::integer;
    if lim is null or lim<0 or lim>10000 then raise exception 'Limite inválido.';end if;
    if branch is null then
     insert into public.organization_branches(organization_id,name,mobile_limit) values(org,p_payload->>'name',lim) returning id into branch;
    else
     if not exists(select 1 from public.organization_branches where id=branch and organization_id=org) then raise exception 'Filial inválida.';end if;
     if lim<private.access_seats(org,branch) then raise exception 'Limite inferior aos operadores e reservas atuais.' using errcode='23514';end if;
     update public.organization_branches set name=p_payload->>'name',mobile_limit=lim,active=coalesce((p_payload->>'active')::boolean,true) where id=branch;
    end if;
    result:=jsonb_build_object('branch_id',branch);
   elsif p_action='set_rules' then
    update public.client_access_rules set offline_hours=coalesce((p_payload->>'offline_hours')::integer,offline_hours),
     replacement_limit=coalesce((p_payload->>'replacement_limit')::integer,replacement_limit),
     replacement_window_days=coalesce((p_payload->>'replacement_window_days')::integer,replacement_window_days) where organization_id=org;
    if p_payload ? 'expires_at' then
     expiry:=(p_payload->>'expires_at')::timestamptz;
     if expiry is null then raise exception 'Vencimento inválido.';end if;
     update public.subscriptions set current_period_end=expiry where id=r.subscription_id and organization_id=org;
    end if;
   elsif p_action='set_client_active' then
    update public.organizations set active=(p_payload->>'active')::boolean where id=org;
   elsif p_action='set_admin_branches' then
    if not exists(select 1 from public.organization_members where organization_id=org and user_id=target and role in ('admin','owner') and desktop_allowed) then raise exception 'Administrador Desktop inválido.';end if;
    if jsonb_typeof(p_payload->'branch_ids')<>'array' then raise exception 'Lista de filiais obrigatória.';end if;
    if exists(select 1 from jsonb_array_elements_text(p_payload->'branch_ids') x where not exists(select 1 from public.organization_branches where id=x.value::uuid and organization_id=org)) then raise exception 'Filial de outro cliente.' using errcode='42501';end if;
    -- Only permissions are replaced; no users, projects or collections are removed.
    delete from public.desktop_admin_branches where organization_id=org and user_id=target;
    insert into public.desktop_admin_branches select org,target,value::uuid from jsonb_array_elements_text(p_payload->'branch_ids') on conflict do nothing;
   else
    if exists(select 1 from public.organization_members m where organization_id=org and active and mobile_allowed and (branch_id is null)) then raise exception 'Mapeie todos os operadores para filiais antes de ativar.';end if;
    update public.client_access_rules set enabled=true where organization_id=org;
   end if;
  elsif p_action='reserve_user' then
   if requested_role not in ('admin','member') or (requested_role='admin' and not master) then raise exception 'Perfil protegido.' using errcode='42501';end if;
   if coalesce(p_payload->>'username','') !~ '^[a-z0-9._-]{3,60}$' or length(btrim(coalesce(p_payload->>'full_name','')))=0 then raise exception 'Login ou nome inválido.' using errcode='22023';end if;
   if exists(select 1 from public.profiles where lower(username)=p_payload->>'username') then raise exception 'Login já cadastrado.' using errcode='23505';end if;
   mobile:=coalesce((p_payload->>'mobile_allowed')::boolean,requested_role='member');
   desktop:=coalesce((p_payload->>'desktop_allowed')::boolean,requested_role='admin');
   if not mobile and not desktop then raise exception 'Selecione Mobile, Desktop ou ambos.' using errcode='22023';end if;
   profile_id:=private.access_select_profile(org,p_payload,requested_role,master,null);
   if mobile or requested_role='member' then
    select * into b from public.organization_branches where id=branch and organization_id=org and active;
    if b.id is null or not private.access_branch_admin(p_actor_id,org,branch) then raise exception 'Filial não autorizada.' using errcode='42501';end if;
    if mobile and private.access_seats(org,branch)>=b.mobile_limit then raise exception 'Limite de operadores da filial atingido.' using errcode='23514';end if;
   else branch:=null;end if;
   update private.access_provisions set status='canceled' where status='reserved' and expires_at<=now();
   delete from private.georede_user_provision_intents where expires_at<=now();
   insert into private.access_provisions(organization_id,actor_id,branch_id,username,email,full_name,member_role,mobile_allowed,desktop_allowed,permission_profile_id)
    values(org,p_actor_id,branch,p_payload->>'username',p_payload->>'email',p_payload->>'full_name',requested_role,mobile,desktop,profile_id) returning * into provision;
   insert into private.georede_user_provision_intents(email,actor_id,organization_id,nonce,expires_at)
    values(lower(provision.email),p_actor_id,org,provision.id::text,provision.expires_at);
   result:=jsonb_build_object('reservation_id',provision.id);
  elsif p_action in ('complete_user','cancel_user') then
   select * into provision from private.access_provisions where id=(p_payload->>'reservation_id')::uuid and organization_id=org and actor_id=p_actor_id for update;
   if provision.id is null or provision.status<>'reserved' then raise exception 'Reserva inválida.';end if;
   delete from private.georede_user_provision_intents where nonce=provision.id::text and actor_id=p_actor_id;
   if p_action='cancel_user' then update private.access_provisions set status='canceled' where id=provision.id;
   else
    if provision.expires_at<=now() then raise exception 'Reserva expirada.';end if;
    if (provision.mobile_allowed or provision.member_role='member') and not private.access_branch_admin(p_actor_id,org,provision.branch_id) then raise exception 'Permissão de filial revogada.' using errcode='42501';end if;
    if not exists(select 1 from auth.users u where u.id=target and lower(u.email)=lower(provision.email) and u.raw_app_meta_data->>'access_provision_id'=provision.id::text) then raise exception 'Identidade não corresponde à reserva.';end if;
    if exists(select 1 from public.organization_members where user_id=target) then raise exception 'Usuário já vinculado.';end if;
    if provision.mobile_allowed and private.access_seats(org,provision.branch_id,null,provision.id)>=(select mobile_limit from public.organization_branches where id=provision.branch_id and active) then raise exception 'Limite da filial atingido.';end if;
    update public.profiles set full_name=provision.full_name,username=provision.username,active=true where id=target;
    insert into public.organization_members(organization_id,user_id,role,active,mobile_allowed,desktop_allowed,branch_id,permission_profile_id)
      values(org,target,provision.member_role,true,provision.mobile_allowed,provision.desktop_allowed,provision.branch_id,provision.permission_profile_id);
    update private.access_provisions set status='completed',user_id=target where id=provision.id;
   end if;
  elsif p_action in ('save_user','authorize_password_reset','password_reset_done') then
   select * into m from public.organization_members where organization_id=org and user_id=target for update;
   if m.user_id is null or exists(select 1 from public.platform_admins where user_id=target) or (target=p_actor_id and p_action='save_user') then raise exception 'Perfil protegido ou usuário inválido.' using errcode='42501';end if;
   if not master and (m.role<>'member' or not private.access_branch_admin(p_actor_id,org,m.branch_id)) then raise exception 'Usuário de filial não autorizada.' using errcode='42501';end if;
   if p_action='save_user' then
    branch:=coalesce(branch,m.branch_id);is_active:=coalesce((p_payload->>'active')::boolean,m.active);
    requested_role:=case when master then coalesce(p_payload->>'member_role',m.role) else m.role end;
    if requested_role not in ('member','admin','owner') or (m.role='owner' and requested_role<>'owner') then raise exception 'Perfil protegido.' using errcode='42501';end if;
    mobile:=coalesce((p_payload->>'mobile_allowed')::boolean,m.mobile_allowed);
    desktop:=coalesce((p_payload->>'desktop_allowed')::boolean,m.desktop_allowed);
    if not mobile and not desktop then raise exception 'Selecione Mobile, Desktop ou ambos.' using errcode='22023';end if;
    profile_id:=private.access_select_profile(org,p_payload,requested_role,master,m.permission_profile_id);
    if mobile or requested_role='member' then
     select * into b from public.organization_branches where id=branch and organization_id=org and active;
     if b.id is null or not private.access_branch_admin(p_actor_id,org,branch) then raise exception 'Filial de destino não autorizada.' using errcode='42501';end if;
     if is_active and mobile and private.access_seats(org,branch,target)>=b.mobile_limit then raise exception 'Limite de operadores da filial atingido.' using errcode='23514';end if;
    end if;
    if p_payload ? 'username' and coalesce(p_payload->>'username','') !~ '^[a-z0-9._-]{3,60}$' then raise exception 'Login inválido.';end if;
    if p_payload ? 'full_name' and length(btrim(coalesce(p_payload->>'full_name','')))=0 then raise exception 'Nome obrigatório.';end if;
    update public.profiles set full_name=coalesce(p_payload->>'full_name',full_name),username=coalesce(p_payload->>'username',username) where id=target;
    update public.organization_members set branch_id=branch,active=is_active,role=requested_role,mobile_allowed=mobile,desktop_allowed=desktop,permission_profile_id=profile_id,
      mobile_generation=mobile_generation+1,desktop_generation=desktop_generation+1 where organization_id=org and user_id=target;
   elsif p_action='password_reset_done' then
    update public.organization_members set mobile_generation=mobile_generation+1,desktop_generation=desktop_generation+1 where organization_id=org and user_id=target;
   end if;
  elsif p_action in ('approve_device','revoke_device') then
   select * into d from public.license_devices where id=(p_payload->>'device_id')::uuid and organization_id=org for update;
   select * into m from public.organization_members where organization_id=org and user_id=d.user_id for update;
   if d.id is null or not m.active or not exists(select 1 from public.profiles where id=d.user_id and active)
     or (d.kind='mobile' and (not m.mobile_allowed or not exists(select 1 from public.organization_branches where id=m.branch_id and active))) or (d.kind='desktop' and not m.desktop_allowed)
     or (not master and (d.kind<>'mobile' or m.role<>'member' or not private.access_branch_admin(p_actor_id,org,m.branch_id))) then
    raise exception 'Dispositivo sem autorização.' using errcode='42501';end if;
   if p_action='revoke_device' then
    update public.license_devices set status='revoked',revoked_at=now(),revocation_reason='admin_revoked' where id=d.id;
   elsif d.status='active' then return jsonb_build_object('ok',true,'message','Dispositivo já autorizado.');
   else
    if not private.access_client_valid(org) then raise exception 'Licença vencida ou bloqueada.';end if;
    if d.kind='mobile' then
     -- Reusing a handset must not bypass the former operator's branch scope.
     if exists(select 1 from public.license_devices other
       join public.organization_members owner on owner.organization_id=other.organization_id and owner.user_id=other.user_id
       where other.organization_id=org and other.kind='mobile' and other.status='active' and other.user_id<>d.user_id
       and regexp_replace(other.device_key,'^[0-9a-f-]{36}:','')=regexp_replace(d.device_key,'^[0-9a-f-]{36}:','')
       and not private.access_branch_admin(p_actor_id,org,owner.branch_id)) then
      raise exception 'Aparelho vinculado a outra filial não autorizada. Solicite o Master.' using errcode='42501';
     end if;
     with displaced as (
      update public.license_devices other set status='revoked',revoked_at=now(),revocation_reason='reassigned_to_operator',replaced_by_device_id=d.id
       where other.organization_id=org and other.kind='mobile' and other.status='active' and other.user_id<>d.user_id
       and regexp_replace(other.device_key,'^[0-9a-f-]{36}:','')=regexp_replace(d.device_key,'^[0-9a-f-]{36}:','')
       returning other.user_id,other.id
     ), audited as (
      insert into public.license_events(organization_id,actor_user_id,event_type,details)
       select org,p_actor_id,'access_v2_device_reassigned',jsonb_build_object('old_user_id',user_id,'old_device_id',id,'new_user_id',d.user_id,'new_device_id',d.id) from displaced
     )
     update public.organization_members set mobile_generation=mobile_generation+1 where organization_id=org and user_id in (select user_id from displaced);
    end if;
    select * into old from public.license_devices where user_id=d.user_id and kind=d.kind and activated_at is not null order by activated_at desc,id limit 1;
    if old.id is not null and old.id<>d.id and d.kind='mobile' then
     select count(*) into total from public.mobile_device_replacements where user_id=d.user_id and approved_at>now()-make_interval(days=>r.replacement_window_days);
     if total>=r.replacement_limit and not master then raise exception 'Limite de substituições atingido. Aprovação exclusiva do Master.' using errcode='42501';end if;
     insert into public.mobile_device_replacements(organization_id,user_id,old_device_id,new_device_id,approved_by,master_override)
       values(org,d.user_id,old.id,d.id,p_actor_id,total>=r.replacement_limit);
    end if;
    update public.license_devices set status='revoked',revoked_at=now(),revocation_reason='replaced_by_new_device',replaced_by_device_id=d.id
      where user_id=d.user_id and kind='mobile' and d.kind='mobile' and status='active' and id<>d.id;
    update public.license_devices set status='active',activated_at=now(),revoked_at=null,approved_by=p_actor_id,replaced_device_id=case when old.id<>d.id then old.id else d.replaced_device_id end,revocation_reason=null where id=d.id;
   end if;
   update public.organization_members set mobile_generation=mobile_generation+case when d.kind='mobile' then 1 else 0 end,
    desktop_generation=desktop_generation+case when d.kind='desktop' then 1 else 0 end where organization_id=org and user_id=d.user_id;
  else raise exception 'Ação desconhecida.' using errcode='22023';end if;
 end if;
 insert into public.license_events(organization_id,actor_user_id,event_type,details)
 values(org,p_actor_id,'access_v2_'||event,jsonb_build_object('user_id',target,'branch_id',branch,'device_id',p_payload->>'device_id','mobile_allowed',mobile,'desktop_allowed',desktop,'permission_profile_id',profile_id));
 return coalesce(result,'{}')||jsonb_build_object('ok',true);
end;
$function$
;
CREATE OR REPLACE FUNCTION private.access_branch_admin(actor uuid, org uuid, branch uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select private.access_master(actor) or exists(
 select 1 from public.organization_members m join public.profiles p on p.id=m.user_id
 join public.desktop_admin_branches b on b.user_id=m.user_id and b.organization_id=m.organization_id
 where m.user_id=actor and m.organization_id=org and b.branch_id=branch
 and m.active and m.desktop_allowed and m.role in ('admin','owner') and p.active)
$function$
;
CREATE OR REPLACE FUNCTION private.access_can(actor uuid, org uuid, area text, editing boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select private.access_master(actor) or coalesce((private.access_permissions(actor,org)->area->>'view')::boolean,false)
 and (not editing or coalesce((private.access_permissions(actor,org)->area->>'edit')::boolean,false));
$function$
;
CREATE OR REPLACE FUNCTION private.access_client_valid(org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(select 1 from public.client_access_rules r
 join public.organizations o on o.id=r.organization_id
 join public.subscriptions s on s.id=r.subscription_id and s.organization_id=r.organization_id
 join public.license_plans p on p.id=s.plan_id
 where r.organization_id=org and r.enabled and o.active and p.active
 and s.status in ('active','trial') and s.suspended_at is null and s.starts_at<=now() and s.current_period_end>now())
$function$
;
CREATE OR REPLACE FUNCTION private.access_guard_legacy_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare org uuid; enabled boolean;
begin
 if current_setting('georede.access_v2',true)='on' then return new;end if;
 if tg_table_name='profiles' then
  select exists(select 1 from public.organization_members m join public.client_access_rules r on r.organization_id=m.organization_id where m.user_id=new.id and r.enabled) into enabled;
 else
  org:=new.organization_id;
  select r.enabled into enabled from public.client_access_rules r where r.organization_id=org;
 end if;
 if coalesce(enabled,false) then raise exception 'Utilize a administração de filiais v2.' using errcode='42501';end if;
 return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.access_lease(p_device_key text, p_kind text, p_display_name text, p_app_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 uid uuid:=auth.uid(); m public.organization_members%rowtype; r public.client_access_rules%rowtype;
 s public.subscriptions%rowtype; d public.license_devices%rowtype; until_at timestamptz; generation bigint; storage_key text;
begin
 perform set_config('georede.access_v2','on',true);
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='28000';end if;
 if p_kind not in ('mobile','desktop') or length(p_device_key) not between 16 and 256 then raise exception 'Identificação de aparelho inválida.';end if;
 select om.* into m from public.organization_members om join public.profiles p on p.id=om.user_id where om.user_id=uid and om.active and p.active;
 if m.user_id is null or not private.access_client_valid(m.organization_id) then return jsonb_build_object('allowed',false,'mode','blocked','reason','Cliente, usuário ou licença bloqueada.');end if;
 if (p_kind='mobile' and (not m.mobile_allowed or not exists(select 1 from public.organization_branches where id=m.branch_id and active)))
  or (p_kind='desktop' and (not m.desktop_allowed)) then
  return jsonb_build_object('allowed',false,'mode','product_not_authorized','reason','Perfil sem autorização para este aplicativo.');end if;
 select * into r from public.client_access_rules where organization_id=m.organization_id;
 select * into s from public.subscriptions where id=r.subscription_id;
 -- Keep past ownership records while permitting scoped reassignment of a handset
 -- and separate authorization for Desktop administrators sharing a workstation.
 storage_key:=uid::text||':'||p_device_key;
 select ld.* into d from public.license_devices ld where ld.organization_id=m.organization_id and ld.user_id=uid and ld.kind=p_kind and ld.device_key in (p_device_key,storage_key);
 if d.id is null then
  insert into public.license_devices(organization_id,user_id,device_key,kind,display_name,app_version,status,activated_at)
    values(m.organization_id,uid,storage_key,p_kind,left(p_display_name,180),left(p_app_version,40),
      case when p_kind='desktop' then 'active' else 'pending' end,
      case when p_kind='desktop' then now() else null end)
    on conflict(organization_id,device_key,kind) do nothing returning * into d;
  if d.id is not null and p_kind='desktop' then
   insert into public.license_events(organization_id,actor_user_id,event_type,details)
   values(m.organization_id,uid,'access_v2_desktop_registered',jsonb_build_object('device_id',d.id));
  end if;
 end if;
 if d.id is null or d.status<>'active' then return jsonb_build_object('allowed',false,'mode','device_pending','reason','Aparelho aguardando autorização do administrador.');end if;
 update public.license_devices set last_seen_at=now() where id=d.id;
 until_at:=least(now()+make_interval(hours=>r.offline_hours),s.current_period_end);
 generation:=case when p_kind='mobile' then m.mobile_generation else m.desktop_generation end;
 return jsonb_build_object('allowed',true,'customer_allowed',true,'mode','active','reason','Acesso autorizado.',
  'user_id',uid,'organization_id',m.organization_id,'branch_id',m.branch_id,'device_id',d.id,'device_key',p_device_key,'device_kind',p_kind,
  'access_generation',generation,'server_time',now(),'offline_valid_until',until_at,'current_period_end',s.current_period_end,
  'offline_hours',r.offline_hours,'member_role',m.role,
  'username',(select username from public.profiles where id=uid),
  'full_name',(select full_name from public.profiles where id=uid),
  'organization_name',(select legal_name from public.organizations where id=m.organization_id),
  'subscription_id',s.id,'panel_permissions',private.access_permissions(uid,m.organization_id),'permission_profile_id',m.permission_profile_id);
end;
$function$
;
CREATE OR REPLACE FUNCTION private.access_master(actor uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(select 1 from public.platform_admins a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.active)
$function$
;
CREATE OR REPLACE FUNCTION private.access_permissions(actor uuid, org uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce((select p.permissions from public.organization_members m join public.profiles u on u.id=m.user_id
 join private.access_permission_profiles p on p.id=m.permission_profile_id and p.organization_id=m.organization_id
 where m.user_id=actor and m.organization_id=org and m.active and u.active and p.active),'{}'::jsonb);
$function$
;
CREATE OR REPLACE FUNCTION private.access_seats(org uuid, branch uuid, exclude_user uuid DEFAULT NULL::uuid, exclude_reservation uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select (select count(*) from public.organization_members m where m.organization_id=org and m.branch_id=branch
 and m.active and m.mobile_allowed and (exclude_user is null or m.user_id<>exclude_user))::integer
 + (select count(*) from private.access_provisions p where p.organization_id=org and p.branch_id=branch and p.mobile_allowed
 and p.status='reserved' and p.expires_at>now() and (exclude_reservation is null or p.id<>exclude_reservation))::integer
$function$
;
CREATE OR REPLACE FUNCTION private.access_seed_profiles(org uuid)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 insert into private.access_permission_profiles(organization_id,name,level,permissions) values
 (org,'Operador',1,'{"users":{"view":false,"edit":false},"branches":{"view":false,"edit":false},"devices":{"view":false,"edit":false},"rules":{"view":false,"edit":false},"profiles":{"view":false,"edit":false}}'),
 (org,'Consulta',2,'{"users":{"view":true,"edit":false},"branches":{"view":true,"edit":false},"devices":{"view":true,"edit":false},"rules":{"view":true,"edit":false},"profiles":{"view":false,"edit":false}}'),
 (org,'Administrador',3,'{"users":{"view":true,"edit":true},"branches":{"view":true,"edit":false},"devices":{"view":true,"edit":true},"rules":{"view":true,"edit":false},"profiles":{"view":false,"edit":false}}')
 on conflict(organization_id,name) do nothing;
$function$
;
CREATE OR REPLACE FUNCTION private.access_select_profile(org uuid, payload jsonb, member_role text, master boolean, current_profile uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare profile_id uuid;
begin
 if not master and payload ? 'permission_profile_id' and nullif(payload->>'permission_profile_id','')::uuid is distinct from current_profile then
  raise exception 'Somente o Master atribui perfis de permissões.' using errcode='42501';end if;
 if master and payload ? 'permission_profile_id' then profile_id:=nullif(payload->>'permission_profile_id','')::uuid;
 else profile_id:=current_profile;end if;
 if profile_id is null then select id into profile_id from private.access_permission_profiles where organization_id=org and name=case when member_role='member' then 'Operador' else 'Administrador' end;end if;
 if not exists(select 1 from private.access_permission_profiles where id=profile_id and organization_id=org and active) then
  raise exception 'Perfil de permissões inválido ou inativo.' using errcode='22023';end if;
 return profile_id;
end;$function$
;
CREATE OR REPLACE FUNCTION private.access_session_valid(p_user_id uuid, p_session_id uuid)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.role()='service_role' and exists(select 1 from auth.sessions s join public.profiles p on p.id=s.user_id
 where s.id=p_session_id and s.user_id=p_user_id and p.active and (s.not_after is null or s.not_after>now()))
$function$
;
CREATE OR REPLACE FUNCTION private.access_verify_password(p_login text, p_password text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_login text := pg_catalog.lower(pg_catalog.btrim(p_login));
  v_limit private.mobile_login_limits%rowtype;
  v_user_id uuid;
  v_hash text;
begin
  -- This pre-login function is restricted by REVOKE and GRANT EXECUTE to service_role.
  if v_login !~ '^[a-z0-9._-]{3,60}$' or p_password is null
     or pg_catalog.length(p_password) < 8 or pg_catalog.length(p_password) > 512 then
    return null;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_login, 0));
  select * into v_limit from private.mobile_login_limits where login = v_login for update;
  if v_limit.locked_until > pg_catalog.now() then return null; end if;

  select u.id, u.encrypted_password into v_user_id, v_hash
    from public.profiles p join auth.users u on u.id = p.id
   where pg_catalog.lower(p.username) = v_login and p.active
     and (
       exists (select 1 from public.organization_members m
                where m.user_id = p.id and m.active and (m.mobile_allowed or m.desktop_allowed))
       or exists (select 1 from public.platform_admins a where a.user_id = p.id)
     );

  if v_hash is not null and v_hash <> '' and
     v_hash = extensions.crypt(p_password, v_hash) then
    delete from private.mobile_login_limits where login = v_login;
    return v_user_id;
  end if;
  -- Keep missing and existing users at a comparable password-hashing cost.
  if v_hash is null or v_hash = '' then
    perform extensions.crypt(p_password, extensions.gen_salt('bf', 10));
  end if;
  insert into private.mobile_login_limits(login, failures, first_failure, locked_until)
    values (v_login, 1, pg_catalog.now(), null)
  on conflict (login) do update set
    failures = case when private.mobile_login_limits.first_failure < pg_catalog.now() - interval '15 minutes'
                    then 1 else private.mobile_login_limits.failures + 1 end,
    first_failure = case when private.mobile_login_limits.first_failure < pg_catalog.now() - interval '15 minutes'
                         then pg_catalog.now() else private.mobile_login_limits.first_failure end,
    locked_until = case when private.mobile_login_limits.first_failure >= pg_catalog.now() - interval '15 minutes'
                            and private.mobile_login_limits.failures + 1 >= 5
                        then pg_catalog.now() + interval '15 minutes' else null end;
  return null;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.actor_can_manage_user(actor_id uuid, requested_organization_id uuid, target_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.actor_is_platform_admin(actor_id)
      or exists(
        select 1
        from public.organization_members om
        join public.profiles p on p.id=om.user_id
        where om.organization_id=requested_organization_id
          and om.user_id=actor_id
          and om.active
          and p.active
          and om.role in ('owner','admin')
      );
$function$
;
CREATE OR REPLACE FUNCTION private.actor_is_platform_admin(actor_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(
    select 1
    from public.platform_admins pa
    join public.profiles p on p.id=pa.user_id
    where pa.user_id=actor_id and p.active
  );
$function$
;
CREATE OR REPLACE FUNCTION private.actor_manages_organization(actor_id uuid, requested_organization_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.actor_is_platform_admin(actor_id)
      or exists(
        select 1
        from public.organization_members om
        join public.profiles p on p.id=om.user_id
        where om.organization_id=requested_organization_id
          and om.user_id=actor_id
          and om.active
          and p.active
          and om.role in ('owner','admin')
      );
$function$
;
CREATE OR REPLACE FUNCTION private.add_project_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    insert into public.project_members(project_id, user_id, permission, created_by)
    values (
        new.id,
        new.created_by,
        'owner'::public.project_permission,
        new.created_by
    )
    on conflict (project_id, user_id) do update
        set permission = 'owner'::public.project_permission,
            updated_at = now();
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.can_access_project(requested_project_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select private.current_user_has_service_access()
       and (
            private.current_user_is_admin()
            or exists (
                select 1
                from public.projects p
                where p.id = requested_project_id
                  and p.created_by = (select auth.uid())
            )
            or exists (
                select 1
                from public.project_members pm
                where pm.project_id = requested_project_id
                  and pm.user_id = (select auth.uid())
            )
       );
$function$
;
CREATE OR REPLACE FUNCTION private.can_edit_project(requested_project_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select private.current_user_has_service_access()
       and (
            private.current_user_is_admin()
            or exists (
                select 1
                from public.projects p
                where p.id = requested_project_id
                  and p.created_by = (select auth.uid())
            )
            or exists (
                select 1
                from public.project_members pm
                where pm.project_id = requested_project_id
                  and pm.user_id = (select auth.uid())
                  and pm.permission in (
                      'owner'::public.project_permission,
                      'editor'::public.project_permission
                  )
            )
       );
$function$
;
CREATE OR REPLACE FUNCTION private.can_manage_project(requested_project_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select private.current_user_has_service_access()
       and (
            private.current_user_is_admin()
            or exists (
                select 1
                from public.project_members pm
                where pm.project_id = requested_project_id
                  and pm.user_id = (select auth.uid())
                  and pm.permission = 'owner'::public.project_permission
            )
       );
$function$
;
CREATE OR REPLACE FUNCTION private.cascade_project_soft_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    update public.photos
       set deleted_at = new.deleted_at,
           updated_by = new.updated_by
     where project_id = new.id
       and deleted_at is null;

    update public.points
       set deleted_at = new.deleted_at,
           updated_by = new.updated_by
     where project_id = new.id
       and deleted_at is null;
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.current_user_belongs_to_organization(requested_organization_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select exists (
        select 1
        from public.organization_members om
        join public.profiles p on p.id = om.user_id
        where om.organization_id = requested_organization_id
          and om.user_id = (select auth.uid())
          and om.active
          and p.active
    );
$function$
;
CREATE OR REPLACE FUNCTION private.current_user_can_read_profile(target_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select target_user_id=(select auth.uid())
      or private.current_user_is_platform_admin()
      or exists(
        select 1
        from public.organization_members target_m
        where target_m.user_id=target_user_id
          and private.current_user_manages_organization(target_m.organization_id)
      );
$function$
;
CREATE OR REPLACE FUNCTION private.current_user_has_service_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(
    select 1
    from public.organization_members om
    join public.organizations o on o.id=om.organization_id
    join public.profiles p on p.id=om.user_id
    join public.subscriptions s on s.organization_id=o.id
    join public.license_plans lp on lp.id=s.plan_id
    where om.user_id=(select auth.uid())
      and om.active
      and p.active
      and o.active
      and lp.active
      and s.status not in ('suspended','canceled')
      and (
        (s.status in ('trial','active') and now() <= s.current_period_end)
        or (
          (s.status='past_due' or now() > s.current_period_end)
          and s.grace_until is not null
          and now() <= s.grace_until
        )
      )
  );
$function$
;
CREATE OR REPLACE FUNCTION private.current_user_is_active()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select exists (
        select 1
        from public.profiles p
        where p.id = (select auth.uid())
          and p.active
    );
$function$
;
CREATE OR REPLACE FUNCTION private.current_user_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select exists (
        select 1
        from public.profiles p
        where p.id = (select auth.uid())
          and p.active
          and p.role = 'admin'::public.georede_role
    );
$function$
;
CREATE OR REPLACE FUNCTION private.current_user_is_platform_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select exists (
        select 1
        from public.platform_admins pa
        join public.profiles p on p.id = pa.user_id
        where pa.user_id = (select auth.uid())
          and p.active
    );
$function$
;
CREATE OR REPLACE FUNCTION private.current_user_manages_organization(requested_organization_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is not null and (private.current_user_is_platform_admin() or exists(
 select 1 from public.organization_members om join public.profiles p on p.id=om.user_id
 where om.organization_id=requested_organization_id and om.user_id=auth.uid() and om.active and p.active
 and om.desktop_allowed and om.role in ('owner','admin')
 and not exists(select 1 from public.client_access_rules r where r.organization_id=om.organization_id and r.enabled)))
$function$
;
CREATE OR REPLACE FUNCTION private.enforce_license_device_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  allowed_limit integer;
  current_active integer;
begin
  if new.status <> 'active' then
    return new;
  end if;

  if new.kind='desktop' and exists(select 1 from public.client_access_rules r where r.organization_id=new.organization_id and r.enabled) then
    if not private.access_client_valid(new.organization_id) or not exists(
      select 1 from public.organization_members m join public.profiles p on p.id=m.user_id
      where m.organization_id=new.organization_id and m.user_id=new.user_id and m.active and p.active
      and m.desktop_allowed
    ) then raise exception 'Usuário Desktop ou licença sem autorização.';end if;
    return new;
  end if;
  if new.kind='mobile' and exists(select 1 from public.client_access_rules r where r.organization_id=new.organization_id and r.enabled) then
    if not private.access_client_valid(new.organization_id) or not exists(
      select 1 from public.organization_members m join public.organization_branches b on b.id=m.branch_id
      where m.user_id=new.user_id and m.organization_id=new.organization_id 
      and m.active and m.mobile_allowed and b.active and private.access_seats(m.organization_id,b.id)<=b.mobile_limit
    ) then raise exception 'Filial, operador ou licença sem autorização.';end if;
    return new;
  end if;

  -- Preserve the old one-Desktop-device behavior for clients not migrated to v2.
  -- Lock the organization so concurrent legacy registrations cannot bypass it.
  perform 1 from public.organizations where id=new.organization_id for update;
  if new.kind='desktop' and exists(select 1 from public.license_devices
    where organization_id=new.organization_id and user_id=new.user_id and kind='desktop'
      and status='active' and id<>new.id) then
    raise exception 'Cliente legado: um Desktop ativo por usuário.' using errcode='23505';
  end if;
  select case
           when new.kind = 'desktop' then coalesce(s.max_desktop_devices_override, lp.max_desktop_devices)
           when new.kind = 'mobile' then coalesce(s.max_mobile_devices_override, lp.max_mobile_devices)
           else 0
         end
    into allowed_limit
  from public.subscriptions s
  join public.license_plans lp on lp.id = s.plan_id
  where s.organization_id = new.organization_id
    and lp.active
    and s.status not in ('suspended','canceled')
    and (
      (s.status in ('trial','active') and now() <= s.current_period_end)
      or (
        (s.status = 'past_due' or now() > s.current_period_end)
        and s.grace_until is not null
        and now() <= s.grace_until
      )
    )
  order by s.created_at desc
  limit 1;

  if allowed_limit is null or allowed_limit <= 0 then
    raise exception 'No valid license is available for this device type';
  end if;

  select count(*)::integer into current_active
  from public.license_devices ld
  where ld.organization_id = new.organization_id
    and ld.kind = new.kind
    and ld.status = 'active'
    and ld.id <> new.id;

  if current_active >= allowed_limit then
    raise exception 'Device limit reached for % (% active of % allowed)',
      new.kind, current_active, allowed_limit;
  end if;

  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.georede_require_admin_provisioning()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_found text;
begin
  if coalesce(new.raw_app_meta_data ->> 'georede_role','') in ('admin','operator')
     and coalesce(new.raw_app_meta_data ->> 'georede_active','') = 'true'
     then return new;
  end if;
  delete from private.georede_user_provision_intents
   where email = pg_catalog.lower(pg_catalog.btrim(new.email))
     and nonce = new.raw_user_meta_data ->> 'georede_provision_token'
     and expires_at > pg_catalog.now()
   returning nonce into v_found;
  if v_found is null then
    raise exception 'Cadastre usuários pelo Administrador do Cliente ou Master.'
      using errcode = '42501';
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    candidate text;
    trusted_role public.georede_role;
    trusted_active boolean;
begin
    candidate := lower(
        regexp_replace(
            coalesce(
                nullif(new.raw_user_meta_data ->> 'username', ''),
                nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                'usuario'
            ),
            '[^a-zA-Z0-9._-]+',
            '-',
            'g'
        )
    );
    candidate := trim(both '-._' from candidate);
    if length(candidate) < 3 then
        candidate := 'usuario';
    end if;
    candidate := left(candidate, 54);

    trusted_role := case
        when new.raw_app_meta_data ->> 'georede_role' = 'admin'
            then 'admin'::public.georede_role
        else 'operator'::public.georede_role
    end;
    trusted_active := coalesce((new.raw_app_meta_data ->> 'georede_active')::boolean, false);

    begin
        insert into public.profiles(id, username, full_name, role, active)
        values (
            new.id,
            candidate,
            coalesce(new.raw_user_meta_data ->> 'full_name', ''),
            trusted_role,
            trusted_active
        );
    exception when unique_violation then
        insert into public.profiles(id, username, full_name, role, active)
        values (
            new.id,
            left(candidate, 54) || '-' || left(new.id::text, 8),
            coalesce(new.raw_user_meta_data ->> 'full_name', ''),
            trusted_role,
            trusted_active
        );
    end;
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.log_photo_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    insert into public.change_log(revision, project_id, entity, entity_id, operation, changed_by)
    values (
        new.revision,
        new.project_id,
        'photo'::public.sync_entity,
        new.id,
        case
            when tg_op = 'INSERT' then 'insert'::public.sync_operation
            when new.deleted_at is not null and old.deleted_at is null then 'delete'::public.sync_operation
            else 'update'::public.sync_operation
        end,
        new.updated_by
    );
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.log_point_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    insert into public.change_log(revision, project_id, entity, entity_id, operation, changed_by)
    values (
        new.revision,
        new.project_id,
        'point'::public.sync_entity,
        new.id,
        case
            when tg_op = 'INSERT' then 'insert'::public.sync_operation
            when new.deleted_at is not null and old.deleted_at is null then 'delete'::public.sync_operation
            else 'update'::public.sync_operation
        end,
        new.updated_by
    );
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.log_project_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    insert into public.change_log(revision, project_id, entity, entity_id, operation, changed_by)
    values (
        new.revision,
        new.id,
        'project'::public.sync_entity,
        new.id,
        case when new.deleted_at is not null and old.deleted_at is null
            then 'delete'::public.sync_operation
            else 'update'::public.sync_operation
        end,
        new.updated_by
    );
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.log_project_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    insert into public.change_log(revision, project_id, entity, entity_id, operation, changed_by)
    values (
        new.revision,
        new.id,
        'project'::public.sync_entity,
        new.id,
        'insert'::public.sync_operation,
        new.updated_by
    );
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.log_subscription_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if old.status is distinct from new.status
       or old.plan_id is distinct from new.plan_id
       or old.current_period_end is distinct from new.current_period_end
       or old.grace_until is distinct from new.grace_until then
        insert into public.license_events (
            organization_id,
            subscription_id,
            actor_user_id,
            event_type,
            details
        ) values (
            new.organization_id,
            new.id,
            (select auth.uid()),
            'subscription_changed',
            jsonb_build_object(
                'old_status', old.status,
                'new_status', new.status,
                'old_plan_id', old.plan_id,
                'new_plan_id', new.plan_id,
                'old_period_end', old.current_period_end,
                'new_period_end', new.current_period_end,
                'old_grace_until', old.grace_until,
                'new_grace_until', new.grace_until
            )
        );
    end if;
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.set_photo_sync_metadata()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
    if tg_op = 'UPDATE' then
        new.id := old.id;
        new.project_id := old.project_id;
        new.point_id := old.point_id;
        new.external_id := old.external_id;
        new.created_by := old.created_by;
        new.created_at := old.created_at;
    end if;
    new.updated_by := coalesce((select auth.uid()), new.updated_by, new.created_by);
    new.updated_at := now();
    new.revision := nextval('private.sync_revision_seq');
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.set_point_sync_metadata()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
    if tg_op = 'UPDATE' then
        new.id := old.id;
        new.project_id := old.project_id;
        new.external_id := old.external_id;
        new.created_by := old.created_by;
        new.created_at := old.created_at;
    end if;
    new.updated_by := coalesce((select auth.uid()), new.updated_by, new.created_by);
    new.updated_at := now();
    new.revision := nextval('private.sync_revision_seq');
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.set_project_source_metadata()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if nullif(btrim(new.created_source_app), '') is null then
    if tg_op = 'UPDATE' then
      new.created_source_app := old.created_source_app;
    else
      new.created_source_app := coalesce(new.source_app, '');
    end if;
  end if;

  if nullif(btrim(new.created_source_version), '') is null then
    if tg_op = 'UPDATE' then
      new.created_source_version := old.created_source_version;
    else
      new.created_source_version := coalesce(new.source_version, '');
    end if;
  end if;

  new.last_source_app := coalesce(new.source_app, '');
  new.last_source_version := coalesce(new.source_version, '');
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.set_project_sync_metadata()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
    if tg_op = 'UPDATE' then
        new.id := old.id;
        new.external_id := old.external_id;
        new.created_by := old.created_by;
        new.created_at := old.created_at;
    end if;
    new.updated_by := coalesce((select auth.uid()), new.updated_by, new.created_by);
    new.updated_at := now();
    new.revision := nextval('private.sync_revision_seq');
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.storage_project_id(object_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
    first_folder text;
begin
    first_folder := (storage.foldername(object_name))[1];
    return first_folder::uuid;
exception when others then
    return null;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_access_admin(p_action text, p_payload jsonb, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select private.access_admin(p_action,p_payload,p_actor_id) $function$
;
CREATE OR REPLACE FUNCTION public.georede_access_lease(p_device_key text, p_kind text, p_display_name text DEFAULT ''::text, p_app_version text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select private.access_lease(p_device_key,p_kind,p_display_name,p_app_version) $function$
;
CREATE OR REPLACE FUNCTION public.georede_access_session_valid(p_user_id uuid, p_session_id uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.access_session_valid(p_user_id,p_session_id)$function$
;
CREATE OR REPLACE FUNCTION public.georede_access_verify_password(p_login text, p_password text)
 RETURNS uuid
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.access_verify_password(p_login,p_password)$function$
;
CREATE OR REPLACE FUNCTION public.georede_admin_approve_device(p_device_id uuid, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_target public.license_devices%rowtype;
  v_old public.license_devices%rowtype;
  v_member public.organization_members%rowtype;
  v_generation bigint;
begin
  select * into v_target
  from public.license_devices
  where id=p_device_id
  for update;

  if v_target.id is null then
    raise exception 'Device not found';
  end if;

  if not private.actor_can_manage_user(p_actor_id,v_target.organization_id,v_target.user_id) then
    raise exception 'Administrator permission required';
  end if;

  select * into v_member
  from public.organization_members
  where organization_id=v_target.organization_id and user_id=v_target.user_id
  for update;

  if v_member.user_id is null or not v_member.active then
    raise exception 'User membership is inactive';
  end if;

  if v_target.kind='mobile' and not v_member.mobile_allowed then
    raise exception 'Mobile access is not enabled for this user';
  end if;
  if v_target.kind='desktop' and not v_member.desktop_allowed then
    raise exception 'Desktop access is not enabled for this user';
  end if;

  if v_target.status='active' then
    return jsonb_build_object(
      'ok',true,'device_id',v_target.id,'status','active',
      'replaced_device_id',v_target.replaced_device_id,
      'message','Dispositivo já estava autorizado.'
    );
  end if;

  select * into v_old
  from public.license_devices
  where organization_id=v_target.organization_id
    and user_id=v_target.user_id
    and kind=v_target.kind
    and status='active'
    and id<>v_target.id
  order by last_seen_at desc nulls last, created_at desc
  limit 1
  for update;

  if v_old.id is not null then
    update public.license_devices
    set status='revoked',
        revoked_at=now(),
        revocation_reason='replaced_by_new_device',
        replaced_by_device_id=v_target.id,
        updated_at=now()
    where id=v_old.id;
  end if;

  update public.license_devices
  set status='active',
      activated_at=now(),
      revoked_at=null,
      revocation_reason=null,
      approved_by=p_actor_id,
      replaced_device_id=v_old.id,
      updated_at=now()
  where id=v_target.id;

  if v_target.kind='mobile' then
    update public.organization_members
    set mobile_generation=mobile_generation+1
    where organization_id=v_target.organization_id and user_id=v_target.user_id
    returning mobile_generation into v_generation;
  else
    update public.organization_members
    set desktop_generation=desktop_generation+1
    where organization_id=v_target.organization_id and user_id=v_target.user_id
    returning desktop_generation into v_generation;
  end if;

  insert into public.license_events (
    organization_id,actor_user_id,event_type,details
  ) values (
    v_target.organization_id,p_actor_id,
    case when v_old.id is null then 'device_approved' else 'device_replaced' end,
    jsonb_build_object(
      'new_device_id',v_target.id,
      'old_device_id',v_old.id,
      'user_id',v_target.user_id,
      'kind',v_target.kind,
      'generation',v_generation
    )
  );

  return jsonb_build_object(
    'ok',true,
    'device_id',v_target.id,
    'status','active',
    'replaced_device_id',v_old.id,
    'generation',v_generation,
    'message',case
      when v_old.id is null then 'Dispositivo autorizado.'
      else 'Dispositivo anterior substituído e revogado.'
    end
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_admin_release_user(p_email text, p_actor_id uuid, p_nonce text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from private.georede_user_provision_intents
   where email = pg_catalog.lower(pg_catalog.btrim(p_email))
     and actor_id = p_actor_id and nonce = p_nonce;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_admin_reserve_user(p_email text, p_organization_id uuid, p_actor_id uuid, p_nonce text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_email text := pg_catalog.lower(pg_catalog.btrim(p_email));
begin
  if pg_catalog.length(v_email) < 6 or pg_catalog.strpos(v_email, '@') < 2
     or pg_catalog.length(p_nonce) < 32 then
    raise exception 'Dados incompletos para criar usuário.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations o
                   where o.id = p_organization_id and o.active)
     or not exists (select 1 from public.profiles p
                     where p.id = p_actor_id and p.active)
     or not (
       exists(select 1 from public.platform_admins a where a.user_id = p_actor_id)
       or exists(select 1 from public.organization_members m
                 where m.organization_id = p_organization_id
                   and m.user_id = p_actor_id and m.active
                   and m.role in ('owner','admin'))
     ) then
    raise exception 'Cadastro administrativo não autorizado.' using errcode = '42501';
  end if;
  delete from private.georede_user_provision_intents
    where expires_at < pg_catalog.now();
  insert into private.georede_user_provision_intents
    (email,organization_id,actor_id,nonce,expires_at)
  values(v_email,p_organization_id,p_actor_id,p_nonce,
         pg_catalog.now()+interval '2 minutes')
  on conflict (email) do update set
    organization_id = excluded.organization_id,
    actor_id = excluded.actor_id,
    nonce = excluded.nonce,
    expires_at = excluded.expires_at
  where private.georede_user_provision_intents.expires_at <= pg_catalog.now();
  if not found then
    raise exception 'O cadastro deste e-mail já está em andamento.' using errcode = '23505';
  end if;
  return true;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_admin_revoke_device(p_device_id uuid, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_device public.license_devices%rowtype;
  v_generation bigint;
begin
  select * into v_device
  from public.license_devices
  where id=p_device_id
  for update;

  if v_device.id is null then
    raise exception 'Device not found';
  end if;

  if not private.actor_can_manage_user(p_actor_id,v_device.organization_id,v_device.user_id) then
    raise exception 'Administrator permission required';
  end if;

  update public.license_devices
  set status='revoked',
      revoked_at=now(),
      revocation_reason='revoked_by_admin',
      updated_at=now()
  where id=v_device.id;

  if v_device.kind='mobile' then
    update public.organization_members
    set mobile_generation=mobile_generation+1
    where organization_id=v_device.organization_id and user_id=v_device.user_id
    returning mobile_generation into v_generation;
  else
    update public.organization_members
    set desktop_generation=desktop_generation+1
    where organization_id=v_device.organization_id and user_id=v_device.user_id
    returning desktop_generation into v_generation;
  end if;

  insert into public.license_events (
    organization_id,actor_user_id,event_type,details
  ) values (
    v_device.organization_id,p_actor_id,'device_revoked',
    jsonb_build_object(
      'device_id',v_device.id,
      'user_id',v_device.user_id,
      'kind',v_device.kind,
      'generation',v_generation
    )
  );

  return jsonb_build_object(
    'ok',true,
    'device_id',v_device.id,
    'generation',v_generation,
    'message','Dispositivo revogado.'
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_admin_set_profile_access(p_user_id uuid, p_role text, p_active boolean)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_profile public.profiles%rowtype;
begin
    if not private.current_user_is_platform_admin() then
        raise exception 'Platform administrator required' using errcode = '42501';
    end if;
    if p_role not in ('admin', 'operator') then
        raise exception 'Invalid GeoRede role' using errcode = '22023';
    end if;

    update public.profiles
       set role = p_role::public.georede_role,
           active = p_active
     where id = p_user_id
     returning * into v_profile;

    if v_profile.id is null then
        raise exception 'Profile not found' using errcode = 'P0002';
    end if;
    return v_profile;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_admin_set_user_active(p_organization_id uuid, p_user_id uuid, p_active boolean, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_target public.organization_members%rowtype;
    v_profile_active boolean;
begin
    if p_organization_id is null or p_user_id is null or p_actor_id is null then
        raise exception 'Dados do usuário incompletos.';
    end if;

    if not private.actor_can_manage_user(p_actor_id, p_organization_id, p_user_id) then
        raise exception 'Você não pode alterar este usuário.';
    end if;

    if p_user_id = p_actor_id and not p_active then
        raise exception 'Você não pode bloquear o próprio acesso administrativo.';
    end if;

    select *
      into v_target
      from public.organization_members
     where organization_id = p_organization_id
       and user_id = p_user_id
     for update;

    if not found then
        raise exception 'Usuário não encontrado.';
    end if;

    update public.organization_members
       set active = p_active,
           mobile_generation = coalesce(v_target.mobile_generation, 1) + 1,
           desktop_generation = coalesce(v_target.desktop_generation, 1) + 1
     where organization_id = p_organization_id
       and user_id = p_user_id;

    update public.profiles
       set active = p_active
     where id = p_user_id
     returning active into v_profile_active;

    if not found or v_profile_active is distinct from p_active then
        raise exception 'Não foi possível atualizar o perfil do usuário.';
    end if;

    insert into public.license_events(
        organization_id,
        actor_user_id,
        event_type,
        details
    )
    values (
        p_organization_id,
        p_actor_id,
        case when p_active then 'user_activated' else 'user_blocked' end,
        jsonb_build_object('user_id', p_user_id)
    );

    return jsonb_build_object(
        'ok', true,
        'active', p_active,
        'user_id', p_user_id,
        'message', case when p_active then 'Usuário liberado.' else 'Usuário bloqueado.' end
    );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_client_approve_device(p_device_id uuid, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_device public.license_devices%rowtype;
  v_member public.organization_members%rowtype;
  v_sub public.subscriptions%rowtype;
  v_limit integer;
  v_count integer;
  v_old_count integer;
begin
  select * into v_device from public.license_devices where id=p_device_id;
  if v_device.id is null or v_device.status <> 'pending' then
    raise exception 'Dispositivo não está pendente de autorização.';
  end if;
  if not exists (
    select 1 from public.organization_members actor
    join public.profiles profile on profile.id=actor.user_id
    where actor.user_id=p_actor_id and actor.organization_id=v_device.organization_id
      and actor.active and profile.active and actor.role in ('owner','admin')
  ) then
    raise exception 'Administrador da empresa necessário.' using errcode='42501';
  end if;
  perform 1 from public.organizations where id=v_device.organization_id and active for update;
  if not found then raise exception 'Empresa bloqueada.'; end if;
  select * into v_device from public.license_devices where id=p_device_id for update;
  select * into v_member from public.organization_members
    where organization_id=v_device.organization_id and user_id=v_device.user_id;
  if v_member.user_id is null or not v_member.active
     or (v_member.role <> 'member' and v_device.user_id <> p_actor_id)
     or not exists(select 1 from public.profiles p
                   where p.id=v_device.user_id and p.active)
     or (v_device.kind='mobile' and not v_member.mobile_allowed)
     or (v_device.kind='desktop' and not v_member.desktop_allowed) then
    raise exception 'Usuário ou plataforma sem autorização.';
  end if;
  select * into v_sub from public.subscriptions
    where organization_id=v_device.organization_id order by created_at desc limit 1;
  if v_sub.id is null or v_sub.suspended_at is not null or not (
    v_sub.status in ('active','trial') and v_sub.current_period_end >= now()
    or v_sub.status in ('active','trial','past_due') and v_sub.grace_until >= now()
  ) then raise exception 'Licença vencida ou bloqueada.'; end if;
  select case when v_device.kind='mobile' then
           coalesce(v_sub.max_mobile_devices_override,p.max_mobile_devices)
         else coalesce(v_sub.max_desktop_devices_override,p.max_desktop_devices) end
    into v_limit from public.license_plans p where p.id=v_sub.plan_id and p.active;
  if not found then raise exception 'Plano inativo.'; end if;
  select count(*), count(*) filter(where user_id=v_device.user_id)
    into v_count,v_old_count from public.license_devices
    where organization_id=v_device.organization_id and kind=v_device.kind
      and status='active' and id<>p_device_id;
  if v_count - least(v_old_count,1) >= v_limit then
    raise exception 'Limite de dispositivos % atingido.',v_device.kind;
  end if;
  return public.georede_admin_approve_device(p_device_id,p_actor_id);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_client_save_member(p_organization_id uuid, p_user_id uuid, p_actor_id uuid, p_active boolean, p_mobile_allowed boolean, p_desktop_allowed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org public.organizations%rowtype;
  v_member public.organization_members%rowtype;
  v_profile public.profiles%rowtype;
  v_sub public.subscriptions%rowtype;
  v_mobile_limit integer;
  v_desktop_limit integer;
  v_mobile_count integer;
  v_desktop_count integer;
begin
  if p_organization_id is null or p_user_id is null or p_actor_id is null
     or (not p_mobile_allowed and not p_desktop_allowed) then
    raise exception 'Dados de acesso incompletos.';
  end if;
  if not exists (
    select 1 from public.organization_members m
    join public.profiles actor on actor.id=m.user_id
    where m.organization_id=p_organization_id and m.user_id=p_actor_id
      and m.active and actor.active and m.role in ('owner','admin')
  ) then
    raise exception 'Somente o administrador da própria empresa pode gerenciar usuários.' using errcode='42501';
  end if;
  select * into v_org from public.organizations where id=p_organization_id for update;
  if v_org.id is null or not v_org.active then
    raise exception 'Empresa indisponível ou bloqueada.';
  end if;
  select * into v_sub from public.subscriptions
   where organization_id=p_organization_id
   order by created_at desc limit 1;
  if v_sub.id is null or not (
    v_sub.status in ('active','trial') and v_sub.current_period_end >= now()
    or v_sub.status in ('active','trial','past_due') and v_sub.grace_until >= now()
  ) or v_sub.suspended_at is not null then
    raise exception 'A licença não permite alterações de usuários.';
  end if;
  select * into v_profile from public.profiles where id=p_user_id;
  if v_profile.id is null or not v_profile.active or v_profile.role::text <> 'operator'
     or exists(select 1 from public.platform_admins where user_id=p_user_id) then
    raise exception 'Perfil protegido ou bloqueado pela Administração Central.';
  end if;
  select * into v_member from public.organization_members
   where organization_id=p_organization_id and user_id=p_user_id for update;
  if v_member.user_id is not null and (v_member.role<>'member' or p_user_id=p_actor_id) then
    raise exception 'Perfil administrativo protegido.';
  end if;
  if exists(select 1 from public.organization_members where user_id=p_user_id
       and organization_id<>p_organization_id) then
    raise exception 'Usuário vinculado a outra empresa.';
  end if;
  select coalesce(v_sub.max_mobile_users_override,p.max_mobile_users),
         coalesce(v_sub.max_desktop_users_override,p.max_desktop_users)
    into v_mobile_limit,v_desktop_limit
    from public.license_plans p where p.id=v_sub.plan_id and p.active;
  if not found then
    raise exception 'Plano inativo ou indisponível.';
  end if;
  select count(*) filter(where m.mobile_allowed),count(*) filter(where m.desktop_allowed)
    into v_mobile_count,v_desktop_count
    from public.organization_members m
    join public.profiles prof on prof.id=m.user_id and prof.active
   where m.organization_id=p_organization_id and m.active and m.user_id<>p_user_id;
  if p_active and p_mobile_allowed and v_mobile_limit is not null
     and v_mobile_count>=v_mobile_limit then
    raise exception 'Limite de usuários Mobile atingido.';
  end if;
  if p_active and p_desktop_allowed and v_desktop_limit is not null
     and v_desktop_count>=v_desktop_limit then
    raise exception 'Limite de usuários Desktop atingido.';
  end if;

  insert into public.organization_members
    (organization_id,user_id,role,active,mobile_allowed,desktop_allowed)
  values(p_organization_id,p_user_id,'member',p_active,p_mobile_allowed,p_desktop_allowed)
  on conflict (organization_id,user_id) do update set
    active=excluded.active,
    mobile_allowed=excluded.mobile_allowed,
    desktop_allowed=excluded.desktop_allowed,
    mobile_generation=public.organization_members.mobile_generation +
      case when public.organization_members.active is distinct from excluded.active
             or public.organization_members.mobile_allowed is distinct from excluded.mobile_allowed then 1 else 0 end,
    desktop_generation=public.organization_members.desktop_generation +
      case when public.organization_members.active is distinct from excluded.active
             or public.organization_members.desktop_allowed is distinct from excluded.desktop_allowed then 1 else 0 end;

  insert into public.license_events(organization_id,subscription_id,actor_user_id,event_type,details)
  values(p_organization_id,v_sub.id,p_actor_id,'client_member_access_changed',
    jsonb_build_object('user_id',p_user_id,
      'before',case when v_member.user_id is null then null else
        jsonb_build_object('active',v_member.active,'mobile_allowed',v_member.mobile_allowed,
                           'desktop_allowed',v_member.desktop_allowed) end,
      'after',jsonb_build_object('active',p_active,'mobile_allowed',p_mobile_allowed,
                                'desktop_allowed',p_desktop_allowed)));
  return jsonb_build_object('ok',true,'user_id',p_user_id);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_license_status(p_device_key text, p_kind text, p_display_name text DEFAULT ''::text, p_app_version text DEFAULT ''::text, p_platform_version text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := (select auth.uid());
  v_membership public.organization_members%rowtype;
  v_organization public.organizations%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_plan public.license_plans%rowtype;
  v_device public.license_devices%rowtype;
  v_platform_admin boolean := false;
  v_customer_allowed boolean := false;
  v_effective_allowed boolean := false;
  v_product_allowed boolean := false;
  v_mode text := 'unlicensed';
  v_reason text := 'Nenhuma licença foi vinculada a este usuário.';
  v_limit integer := 0;
  v_active_devices integer := 0;
  v_access_generation bigint := 1;
  v_offline_days integer := 7;
  v_cutoff timestamptz := now();
  v_offline_valid_until timestamptz := now();
  v_request_created boolean := false;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;
  if btrim(coalesce(p_device_key,''))='' then
    raise exception 'Device key is required' using errcode='22023';
  end if;
  if p_kind not in ('desktop','mobile') then
    raise exception 'Invalid device kind' using errcode='22023';
  end if;

  v_platform_admin := private.current_user_is_platform_admin();

  select om.* into v_membership
  from public.organization_members om
  join public.profiles p on p.id=om.user_id
  where om.user_id=v_user_id
    and om.active
    and p.active
  order by (om.role='owner') desc, om.joined_at asc
  limit 1;

  if v_membership.user_id is not null then
    select * into v_organization
    from public.organizations
    where id=v_membership.organization_id;

    v_access_generation := case p_kind
      when 'mobile' then v_membership.mobile_generation
      else v_membership.desktop_generation
    end;

    v_product_allowed := case p_kind
      when 'mobile' then v_membership.mobile_allowed
      else v_membership.desktop_allowed
    end;

    select * into v_subscription
    from public.subscriptions
    where organization_id=v_organization.id
    order by created_at desc
    limit 1;

    if v_subscription.id is not null then
      select * into v_plan
      from public.license_plans
      where id=v_subscription.plan_id;
    end if;
  end if;

  if v_organization.id is null then
    v_mode:='unlicensed';
  elsif not v_organization.active then
    v_mode:='blocked'; v_reason:='A empresa está desativada.';
  elsif v_subscription.id is null or v_plan.id is null or not v_plan.active then
    v_mode:='unlicensed'; v_reason:='A empresa não possui um plano ativo.';
  elsif v_subscription.status in ('suspended','canceled') then
    v_mode:='blocked';
    v_reason:=case v_subscription.status
      when 'suspended' then 'Assinatura suspensa pelo administrador.'
      else 'Assinatura cancelada.' end;
  elsif v_subscription.status='past_due' or now()>v_subscription.current_period_end then
    if v_subscription.grace_until is not null and now()<=v_subscription.grace_until then
      v_customer_allowed:=true;
      v_mode:='grace';
      v_reason:='Licença dentro do período de tolerância.';
    else
      v_mode:='blocked';
      v_reason:='Licença vencida.';
    end if;
  else
    v_customer_allowed:=true;
    v_mode:=case when v_subscription.status='trial' then 'trial' else 'active' end;
    v_reason:=case when v_subscription.status='trial'
      then 'Licença de teste ativa.' else 'Licença ativa.' end;
  end if;

  if v_customer_allowed and not v_product_allowed then
    v_customer_allowed:=false;
    v_mode:='product_not_authorized';
    v_reason:=case p_kind
      when 'mobile' then 'Este usuário não possui permissão para o GeoRede Mobile.'
      else 'Este usuário não possui permissão para o GeoRede Desktop.'
    end;
  end if;

  if v_customer_allowed then
    v_limit:=case p_kind
      when 'desktop' then coalesce(v_subscription.max_desktop_devices_override,v_plan.max_desktop_devices)
      else coalesce(v_subscription.max_mobile_devices_override,v_plan.max_mobile_devices)
    end;
    v_offline_days:=coalesce(v_subscription.offline_days_override,v_plan.offline_days);

    select count(*)::integer into v_active_devices
    from public.license_devices ld
    where ld.organization_id=v_organization.id
      and ld.kind=p_kind
      and ld.status='active';

    select ld.* into v_device
    from public.license_devices ld
    where ld.organization_id=v_organization.id
      and ld.user_id=v_user_id
      and ld.device_key=p_device_key
      and ld.kind=p_kind
    limit 1;

    if v_device.id is null then
      insert into public.license_devices(
        organization_id,user_id,device_key,kind,display_name,
        app_version,platform_version,status,activated_at,last_seen_at,requested_at
      ) values (
        v_organization.id,v_user_id,p_device_key,p_kind,
        left(coalesce(p_display_name,''),180),
        left(coalesce(p_app_version,''),40),
        left(coalesce(p_platform_version,''),180),
        'pending',null,now(),now()
      )
      on conflict (organization_id,device_key,kind) do nothing;

      get diagnostics v_request_created=row_count;

      select ld.* into v_device
      from public.license_devices ld
      where ld.organization_id=v_organization.id
        and ld.user_id=v_user_id
        and ld.device_key=p_device_key
        and ld.kind=p_kind
      limit 1;
    else
      update public.license_devices
      set display_name=left(coalesce(p_display_name,''),180),
          app_version=left(coalesce(p_app_version,''),40),
          platform_version=left(coalesce(p_platform_version,''),180),
          last_seen_at=now(),
          updated_at=now()
      where id=v_device.id;
    end if;

    if v_device.id is null then
      v_customer_allowed:=false;
      v_mode:='device_not_authorized';
      v_reason:='Este dispositivo não está autorizado para este usuário.';
    elsif v_device.status='pending' then
      v_customer_allowed:=false;
      v_mode:='device_pending';
      v_reason:='Novo dispositivo aguardando autorização ou substituição pelo administrador.';
    elsif v_device.status='revoked' then
      v_customer_allowed:=false;
      v_mode:='device_revoked';
      v_reason:='Este dispositivo foi revogado ou substituído.';
    elsif v_device.status='active' then
      v_reason:=v_reason || ' Dispositivo autorizado.';
    else
      v_customer_allowed:=false;
      v_mode:='device_not_authorized';
      v_reason:='Situação do dispositivo não autorizada.';
    end if;
  end if;

  v_effective_allowed:=v_customer_allowed;

  if v_customer_allowed then
    v_cutoff:=coalesce(
      v_subscription.grace_until,
      v_subscription.current_period_end + make_interval(days=>v_plan.default_grace_days)
    );
    v_offline_valid_until:=least(
      now()+make_interval(days=>v_offline_days),
      v_cutoff
    );
  end if;

  return jsonb_build_object(
    'allowed',v_effective_allowed,
    'customer_allowed',v_customer_allowed,
    'product_allowed',v_product_allowed,
    'platform_admin',v_platform_admin,
    'mode',v_mode,
    'reason',v_reason,
    'server_time',now(),
    'offline_valid_until',v_offline_valid_until,
    'organization_id',v_organization.id,
    'organization_name',coalesce(nullif(v_organization.trade_name,''),v_organization.legal_name),
    'member_role',v_membership.role,
    'plan_name',v_plan.name,
    'subscription_id',v_subscription.id,
    'subscription_status',v_subscription.status,
    'current_period_end',v_subscription.current_period_end,
    'device_id',v_device.id,
    'device_status',v_device.status,
    'device_kind',p_kind,
    'device_limit',v_limit,
    'active_devices',v_active_devices,
    'access_generation',coalesce(v_access_generation,1),
    'offline_days',v_offline_days,
    'request_created',v_request_created
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.georede_mobile_verify_password(p_login text, p_password text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_login text := pg_catalog.lower(pg_catalog.btrim(p_login));
  v_limit private.mobile_login_limits%rowtype;
  v_user_id uuid;
  v_hash text;
begin
  -- This pre-login function is restricted by REVOKE and GRANT EXECUTE to service_role.
  if v_login !~ '^[a-z0-9._-]{3,60}$' or p_password is null
     or pg_catalog.length(p_password) < 8 or pg_catalog.length(p_password) > 512 then
    return null;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_login, 0));
  select * into v_limit from private.mobile_login_limits where login = v_login for update;
  if v_limit.locked_until > pg_catalog.now() then return null; end if;

  select u.id, u.encrypted_password into v_user_id, v_hash
    from public.profiles p join auth.users u on u.id = p.id
   where pg_catalog.lower(p.username) = v_login and p.active
     and (
       exists (select 1 from public.organization_members m
                where m.user_id = p.id and m.active and m.mobile_allowed)
       or exists (select 1 from public.platform_admins a where a.user_id = p.id)
     );

  if v_hash is not null and v_hash <> '' and
     v_hash = extensions.crypt(p_password, v_hash) then
    delete from private.mobile_login_limits where login = v_login;
    return v_user_id;
  end if;
  -- Keep missing and existing users at a comparable password-hashing cost.
  if v_hash is null or v_hash = '' then
    perform extensions.crypt(p_password, extensions.gen_salt('bf', 10));
  end if;
  insert into private.mobile_login_limits(login, failures, first_failure, locked_until)
    values (v_login, 1, pg_catalog.now(), null)
  on conflict (login) do update set
    failures = case when private.mobile_login_limits.first_failure < pg_catalog.now() - interval '15 minutes'
                    then 1 else private.mobile_login_limits.failures + 1 end,
    first_failure = case when private.mobile_login_limits.first_failure < pg_catalog.now() - interval '15 minutes'
                         then pg_catalog.now() else private.mobile_login_limits.first_failure end,
    locked_until = case when private.mobile_login_limits.first_failure >= pg_catalog.now() - interval '15 minutes'
                            and private.mobile_login_limits.failures + 1 >= 5
                        then pg_catalog.now() + interval '15 minutes' else null end;
  return null;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.pontogeo_release_begin(p_release_id uuid, p_actor_id uuid, p_notes text, p_observed_code integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.mobile_app_releases; c public.mobile_update_channels;
begin
 if not exists(select 1 from public.platform_admins a join public.profiles p on p.id=a.user_id
   where a.user_id=p_actor_id and p.active) then raise exception 'Master ativo necessário.' using errcode='42501';end if;
 select * into r from public.mobile_app_releases where id=p_release_id and actor_id=p_actor_id for update;
 if not found then raise exception 'Preparação não encontrada.' using errcode='22023';end if;
 if r.status='published' then return jsonb_build_object('done',true,'release',to_jsonb(r));end if;
 if r.status not in ('ready','publishing') or (r.status='ready' and r.expires_at<=now())
   then raise exception 'Preparação expirada. Selecione novamente o APK.' using errcode='22023';end if;
 if length(trim(p_notes))<1 or length(p_notes)>2000 then raise exception 'Descreva as melhorias (até 2000 caracteres).' using errcode='22023';end if;
 select * into c from public.mobile_update_channels where name='stable' for update;
 if c.publishing_release_id is not null and c.publishing_release_id<>r.id
   then raise exception 'Outra publicação está em andamento.' using errcode='40001';end if;
 if r.status='publishing' and r.updated_at>now()-interval '5 minutes'
   then raise exception 'Publicação em andamento. Aguarde e atualize o histórico.' using errcode='40001';end if;
 if r.version_code<=greatest(c.latest_version_code,p_observed_code)
   then raise exception 'A versão deve ser superior à versão já publicada.' using errcode='23514';end if;
 update public.mobile_update_channels set publishing_release_id=r.id,locked_at=now(),
   latest_version_code=greatest(latest_version_code,p_observed_code) where name='stable';
 update public.mobile_app_releases set status='publishing',notes=trim(p_notes),updated_at=now()
   where id=r.id returning * into r;
 return jsonb_build_object('done',false,'release',to_jsonb(r));
end $function$
;
CREATE OR REPLACE FUNCTION public.pontogeo_release_finish(p_release_id uuid, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.mobile_app_releases; c public.mobile_update_channels;
begin
 select * into r from public.mobile_app_releases where id=p_release_id and actor_id=p_actor_id for update;
 if not found then raise exception 'Preparação não encontrada.' using errcode='22023';end if;
 if r.status='published' then return to_jsonb(r);end if;
 select * into c from public.mobile_update_channels where name='stable' for update;
 if c.publishing_release_id is distinct from r.id or r.status<>'publishing'
   then raise exception 'Publicação sem reserva ativa.' using errcode='40001';end if;
 update public.mobile_app_releases set status='published',published_at=now(),updated_at=now()
   where id=r.id returning * into r;
 update public.mobile_update_channels set latest_version_code=greatest(latest_version_code,r.version_code),
   publishing_release_id=null,locked_at=null where name='stable';
 return to_jsonb(r);
end $function$
;
create function private.touch_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now(); return new;end;$$;
create function private.touch_profile() returns trigger language plpgsql as $$begin new.updated_at=now(); return new;end;$$;
CREATE TRIGGER before_auth_user_created_require_admin BEFORE INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION private.georede_require_admin_provisioning();
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION private.handle_new_auth_user();
CREATE TRIGGER access_v2_devices_guard BEFORE INSERT OR UPDATE ON public.license_devices FOR EACH ROW EXECUTE FUNCTION private.access_guard_legacy_write();
CREATE TRIGGER license_devices_enforce_limit BEFORE INSERT OR UPDATE OF status, kind, organization_id ON public.license_devices FOR EACH ROW EXECUTE FUNCTION private.enforce_license_device_limit();
CREATE TRIGGER license_devices_touch_updated_at BEFORE UPDATE ON public.license_devices FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER license_plans_touch_updated_at BEFORE UPDATE ON public.license_plans FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER access_v2_members_guard BEFORE INSERT OR UPDATE ON public.organization_members FOR EACH ROW EXECUTE FUNCTION private.access_guard_legacy_write();
CREATE TRIGGER organizations_touch_updated_at BEFORE UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER photos_log_after_write AFTER INSERT OR UPDATE ON public.photos FOR EACH ROW EXECUTE FUNCTION private.log_photo_change();
CREATE TRIGGER photos_sync_metadata_before_write BEFORE INSERT OR UPDATE ON public.photos FOR EACH ROW EXECUTE FUNCTION private.set_photo_sync_metadata();
CREATE TRIGGER points_log_after_write AFTER INSERT OR UPDATE ON public.points FOR EACH ROW EXECUTE FUNCTION private.log_point_change();
CREATE TRIGGER points_sync_metadata_before_write BEFORE INSERT OR UPDATE ON public.points FOR EACH ROW EXECUTE FUNCTION private.set_point_sync_metadata();
CREATE TRIGGER access_v2_profiles_guard BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.access_guard_legacy_write();
CREATE TRIGGER profiles_touch_before_update BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.touch_profile();
CREATE TRIGGER projects_add_owner_after_insert AFTER INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION private.add_project_owner();
CREATE TRIGGER projects_cascade_soft_delete_after_update AFTER UPDATE OF deleted_at ON public.projects FOR EACH ROW EXECUTE FUNCTION private.cascade_project_soft_delete();
CREATE TRIGGER projects_log_after_insert AFTER INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION private.log_project_insert();
CREATE TRIGGER projects_log_after_update AFTER UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION private.log_project_change();
CREATE TRIGGER projects_source_metadata_before_write BEFORE INSERT OR UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION private.set_project_source_metadata();
CREATE TRIGGER projects_sync_metadata_before_write BEFORE INSERT OR UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION private.set_project_sync_metadata();
CREATE TRIGGER subscription_payments_touch_updated_at BEFORE UPDATE ON public.subscription_payments FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER access_v2_subscriptions_guard BEFORE UPDATE ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION private.access_guard_legacy_write();
CREATE TRIGGER subscriptions_log_after_update AFTER UPDATE ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION private.log_subscription_change();
CREATE TRIGGER subscriptions_touch_updated_at BEFORE UPDATE ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
set check_function_bodies=on;

