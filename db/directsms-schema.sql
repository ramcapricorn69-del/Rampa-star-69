-- DirectSMS Hub — PostgreSQL Schema
-- Run against any PostgreSQL database (Neon, Supabase, Cloud SQL, Railway, Render, etc.)
-- Also auto-initialized lazily by lib/directsms-db.ts when DATABASE_URL / POSTGRES_URL / NEON_DATABASE_URL is set.

CREATE TABLE IF NOT EXISTS directsms_settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  company_name VARCHAR(80) NOT NULL DEFAULT 'RamChat',
  company_name_is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  owner_passcode_hash TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO directsms_settings (id, company_name, company_name_is_custom)
VALUES (1, 'RamChat', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS directsms_devices (
  device_id VARCHAR(128) PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  model VARCHAR(120) NOT NULL DEFAULT 'Android Device',
  android_version VARCHAR(40) NOT NULL DEFAULT 'Android',
  fcm_token TEXT,
  device_token_hash CHAR(64) NOT NULL,
  is_default_sms BOOLEAN NOT NULL DEFAULT FALSE,
  notif_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_directsms_devices_last_seen
  ON directsms_devices (last_seen_at DESC);

CREATE TABLE IF NOT EXISTS directsms_messages (
  id VARCHAR(128) PRIMARY KEY,
  device_id VARCHAR(128) NOT NULL REFERENCES directsms_devices(device_id) ON DELETE CASCADE,
  sender_name VARCHAR(80) NOT NULL,
  body TEXT NOT NULL,
  play_sound BOOLEAN NOT NULL DEFAULT FALSE,
  delivery_target VARCHAR(20) NOT NULL DEFAULT 'phone_sms'
    CHECK (delivery_target IN ('owner_app', 'phone_sms', 'both')),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent_fcm', 'delivered', 'read', 'failed')),
  push_error VARCHAR(240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_directsms_messages_device_created
  ON directsms_messages (device_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_directsms_messages_created
  ON directsms_messages (created_at DESC);
