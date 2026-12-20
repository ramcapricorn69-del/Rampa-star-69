import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import { Pool } from 'pg';
import {
  normalizeDeliveryTarget,
  type DirectSmsDeviceRecord,
  type DirectSmsMessageRecord,
  type DirectSmsMessageStatus,
  type DirectSmsSettings,
} from '@/lib/directsms-types';

function getPostgresUrl(): string {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.NEON_DATABASE_URL,
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (trimmed && /^postgres(ql)?:\/\//i.test(trimmed)) {
      return trimmed;
    }
  }
  return '';
}

function isNeonHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.neon.tech') || host.includes('.neon.');
  } catch {
    return false;
  }
}

function isLocalPg(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      url.toLowerCase().includes('sslmode=disable')
    );
  } catch {
    return false;
  }
}

let cachedUrl = '';
let cachedNeon: NeonQueryFunction<false, false> | null = null;
let cachedPool: Pool | null = null;
let schemaPromise: Promise<boolean> | null = null;

function getPgClients(): {
  neonSql: NeonQueryFunction<false, false> | null;
  pgPool: Pool | null;
} {
  const url = getPostgresUrl();
  if (!url) return { neonSql: null, pgPool: null };
  if (cachedUrl === url && (cachedNeon || cachedPool)) {
    return { neonSql: cachedNeon, pgPool: cachedPool };
  }
  cachedUrl = url;
  schemaPromise = null;
  if (cachedPool) {
    void cachedPool.end().catch(() => {});
    cachedPool = null;
  }
  cachedNeon = null;
  if (isNeonHost(url)) {
    cachedNeon = neon(url);
  } else {
    const pool = new Pool({
      connectionString: url,
      max: 4,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 8_000,
      ssl: isLocalPg(url) ? false : { rejectUnauthorized: false },
    });
    pool.on('error', () => {
      // Ignore idle client disconnect errors
    });
    cachedPool = pool;
  }
  return { neonSql: cachedNeon, pgPool: cachedPool };
}

async function queryPg(
  sql: string,
  params: unknown[] = []
): Promise<Record<string, unknown>[]> {
  const { neonSql, pgPool } = getPgClients();
  if (neonSql) {
    const rows = await neonSql.query(sql, params, { fetchOptions: { cache: 'no-store' } });
    return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
  }
  if (pgPool) {
    const res = await pgPool.query(sql, params);
    return Array.isArray(res.rows) ? (res.rows as Record<string, unknown>[]) : [];
  }
  throw new Error('Postgres client unavailable');
}

async function ensurePgSchema(): Promise<boolean> {
  if (!getPostgresUrl()) return false;
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    try {
      await queryPg(`
        CREATE TABLE IF NOT EXISTS directsms_settings (
          id SMALLINT PRIMARY KEY CHECK (id = 1),
          company_name VARCHAR(80) NOT NULL DEFAULT 'RamChat',
          company_name_is_custom BOOLEAN NOT NULL DEFAULT FALSE,
          owner_passcode_hash TEXT,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await queryPg(`
        ALTER TABLE directsms_settings
        ADD COLUMN IF NOT EXISTS company_name_is_custom BOOLEAN NOT NULL DEFAULT FALSE
      `);
      await queryPg(`
        INSERT INTO directsms_settings (id, company_name, company_name_is_custom)
        VALUES (1, 'RamChat', FALSE)
        ON CONFLICT (id) DO NOTHING
      `);
      await queryPg(`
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
        )
      `);
      await queryPg(`
        CREATE TABLE IF NOT EXISTS directsms_messages (
          id VARCHAR(128) PRIMARY KEY,
          device_id VARCHAR(128) NOT NULL REFERENCES directsms_devices(device_id) ON DELETE CASCADE,
          sender_name VARCHAR(80) NOT NULL,
          body TEXT NOT NULL,
          play_sound BOOLEAN NOT NULL DEFAULT FALSE,
          delivery_target VARCHAR(20) NOT NULL DEFAULT 'phone_sms',
          status VARCHAR(20) NOT NULL DEFAULT 'pending',
          push_error VARCHAR(240),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          delivered_at TIMESTAMPTZ,
          read_at TIMESTAMPTZ
        )
      `);
      await queryPg(`
        ALTER TABLE directsms_messages
        ADD COLUMN IF NOT EXISTS play_sound BOOLEAN NOT NULL DEFAULT FALSE
      `);
      await queryPg(`
        ALTER TABLE directsms_messages
        ADD COLUMN IF NOT EXISTS delivery_target VARCHAR(20) NOT NULL DEFAULT 'phone_sms'
      `);
      await queryPg(`
        CREATE INDEX IF NOT EXISTS idx_directsms_messages_device_created
        ON directsms_messages (device_id, created_at DESC)
      `);
      return true;
    } catch (err) {
      console.error('[directsms-db] schema initialization failed:', err);
      schemaPromise = null;
      return false;
    }
  })();
  return schemaPromise;
}

interface MemoryStore {
  settings: DirectSmsSettings;
  companyNameIsCustom: boolean;
  devices: Map<string, DirectSmsDeviceRecord>;
  messages: Map<string, DirectSmsMessageRecord>;
}

const MEM_KEY = '__directsms_mem_store_v1';

function getMemoryStore(): MemoryStore {
  const g = globalThis as unknown as Record<string, MemoryStore | undefined>;
  if (!g[MEM_KEY]) {
    g[MEM_KEY] = {
      settings: {
        companyName: 'RamChat',
        ownerPasscodeHash: null,
        updatedAt: new Date().toISOString(),
      },
      companyNameIsCustom: false,
      devices: new Map(),
      messages: new Map(),
    };
  }
  return g[MEM_KEY] as MemoryStore;
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.trim()) return value;
  return new Date().toISOString();
}

function toIsoNullable(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.trim()) return value;
  return null;
}

function mapDeviceRow(row: Record<string, unknown>): DirectSmsDeviceRecord {
  return {
    deviceId: String(row.device_id || ''),
    label: String(row.label || 'Android Device'),
    model: String(row.model || 'Android Device'),
    androidVersion: String(row.android_version || 'Android'),
    fcmToken: row.fcm_token ? String(row.fcm_token) : null,
    deviceTokenHash: String(row.device_token_hash || '').trim(),
    isDefaultSms: Boolean(row.is_default_sms),
    notifEnabled: row.notif_enabled !== false,
    lastSeenAt: toIso(row.last_seen_at),
    createdAt: toIso(row.created_at),
  };
}

function mapMessageRow(row: Record<string, unknown>): DirectSmsMessageRecord {
  return {
    id: String(row.id || ''),
    deviceId: String(row.device_id || ''),
    deviceLabel: row.device_label ? String(row.device_label) : undefined,
    senderName: String(row.sender_name || 'RamChat'),
    body: String(row.body || ''),
    playSound: Boolean(row.play_sound),
    deliveryTarget: normalizeDeliveryTarget(row.delivery_target),
    status: String(row.status || 'pending') as DirectSmsMessageStatus,
    pushError: row.push_error ? String(row.push_error) : null,
    createdAt: toIso(row.created_at),
    deliveredAt: toIsoNullable(row.delivered_at),
    readAt: toIsoNullable(row.read_at),
  };
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function getDirectSmsSettings(): Promise<
  DirectSmsSettings & { companyNameSource: 'env' | 'db' | 'default'; hasEnvDefault: boolean }
> {
  const envCompany = (process.env.DIRECTSMS_COMPANY_NAME || '').trim().slice(0, 80);
  const hasEnvDefault = Boolean(envCompany);

  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = await queryPg(
          `SELECT company_name, company_name_is_custom, owner_passcode_hash, updated_at
           FROM directsms_settings WHERE id = 1 LIMIT 1`
        );
        const r = rows[0];
        if (r) {
          const isCustom = Boolean(r.company_name_is_custom);
          const dbName = String(r.company_name || '').trim();
          const resolvedName = isCustom && dbName ? dbName : envCompany || dbName || 'RamChat';
          const source: 'env' | 'db' | 'default' =
            isCustom && dbName ? 'db' : hasEnvDefault ? 'env' : 'default';
          return {
            companyName: resolvedName,
            ownerPasscodeHash: r.owner_passcode_hash ? String(r.owner_passcode_hash) : null,
            updatedAt: toIso(r.updated_at),
            companyNameSource: source,
            hasEnvDefault,
          };
        }
      } catch (err) {
        console.error('[directsms-db] getDirectSmsSettings pg error:', err);
      }
    }
  }

  const store = getMemoryStore();
  const isCustom = Boolean(store.companyNameIsCustom);
  const memName = (store.settings.companyName || '').trim();
  const resolvedName = isCustom && memName ? memName : envCompany || memName || 'RamChat';
  const source: 'env' | 'db' | 'default' =
    isCustom && memName ? 'db' : hasEnvDefault ? 'env' : 'default';
  return {
    ...store.settings,
    companyName: resolvedName,
    companyNameSource: source,
    hasEnvDefault,
  };
}

export async function saveDirectSmsCompanyName(
  companyName: string
): Promise<DirectSmsSettings & { companyNameSource: 'env' | 'db' | 'default'; hasEnvDefault: boolean }> {
  const now = new Date().toISOString();
  const current = await getDirectSmsSettings();
  const hasEnvDefault = Boolean((process.env.DIRECTSMS_COMPANY_NAME || '').trim());
  const next = {
    companyName,
    ownerPasscodeHash: current.ownerPasscodeHash,
    updatedAt: now,
    companyNameSource: 'db' as const,
    hasEnvDefault,
  };

  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        await queryPg(
          `INSERT INTO directsms_settings (id, company_name, company_name_is_custom, owner_passcode_hash, updated_at)
           VALUES (1, $1, TRUE, $2, NOW())
           ON CONFLICT (id) DO UPDATE SET
             company_name = EXCLUDED.company_name,
             company_name_is_custom = TRUE,
             updated_at = NOW()`,
          [companyName, current.ownerPasscodeHash]
        );
        return next;
      } catch (err) {
        console.error('[directsms-db] saveDirectSmsCompanyName pg error:', err);
        throw new Error('Failed to save settings', { cause: err });
      }
    }
  }

  const store = getMemoryStore();
  store.companyNameIsCustom = true;
  store.settings = {
    companyName: next.companyName,
    ownerPasscodeHash: next.ownerPasscodeHash,
    updatedAt: next.updatedAt,
  };
  return next;
}

export async function resetDirectSmsCompanyNameToEnv(): Promise<
  DirectSmsSettings & { companyNameSource: 'env' | 'db' | 'default'; hasEnvDefault: boolean }
> {
  const envCompany = (process.env.DIRECTSMS_COMPANY_NAME || '').trim().slice(0, 80);
  const fallbackName = envCompany || 'RamChat';
  const now = new Date().toISOString();

  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        await queryPg(
          `UPDATE directsms_settings
           SET company_name = $1,
               company_name_is_custom = FALSE,
               updated_at = NOW()
           WHERE id = 1`,
          [fallbackName]
        );
        return getDirectSmsSettings();
      } catch (err) {
        console.error('[directsms-db] resetDirectSmsCompanyNameToEnv pg error:', err);
        throw new Error('Failed to reset company name', { cause: err });
      }
    }
  }

  const store = getMemoryStore();
  store.companyNameIsCustom = false;
  store.settings = {
    ...store.settings,
    companyName: fallbackName,
    updatedAt: now,
  };
  return getDirectSmsSettings();
}

export async function claimInitialOwnerPasscodeHash(hash: string): Promise<boolean> {
  const now = new Date().toISOString();

  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = await queryPg(
          `UPDATE directsms_settings
           SET owner_passcode_hash = $1, updated_at = NOW()
           WHERE id = 1 AND owner_passcode_hash IS NULL
           RETURNING id`,
          [hash]
        );
        return rows.length > 0;
      } catch (err) {
        console.error('[directsms-db] claimInitialOwnerPasscodeHash pg error:', err);
        throw new Error('Failed to save owner passcode', { cause: err });
      }
    }
  }

  const current = await getDirectSmsSettings();
  if (current.ownerPasscodeHash) return false;
  getMemoryStore().settings = { ...current, ownerPasscodeHash: hash, updatedAt: now };
  return true;
}

// ---------------------------------------------------------------------------
// Devices
// ---------------------------------------------------------------------------

export async function getDirectSmsDevice(deviceId: string): Promise<DirectSmsDeviceRecord | null> {
  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = await queryPg(
          `SELECT device_id, label, model, android_version, fcm_token,
                  device_token_hash, is_default_sms, notif_enabled, last_seen_at, created_at
           FROM directsms_devices WHERE device_id = $1 LIMIT 1`,
          [deviceId]
        );
        return rows[0] ? mapDeviceRow(rows[0]) : null;
      } catch (err) {
        console.error('[directsms-db] getDirectSmsDevice pg error:', err);
        throw new Error('Failed to read device', { cause: err });
      }
    }
  }

  return getMemoryStore().devices.get(deviceId) || null;
}

export async function upsertDirectSmsDevice(
  record: DirectSmsDeviceRecord
): Promise<DirectSmsDeviceRecord> {
  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = await queryPg(
          `INSERT INTO directsms_devices (
             device_id, label, model, android_version, fcm_token,
             device_token_hash, is_default_sms, notif_enabled, last_seen_at, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
           ON CONFLICT (device_id) DO UPDATE SET
             label = EXCLUDED.label,
             model = EXCLUDED.model,
             android_version = EXCLUDED.android_version,
             fcm_token = COALESCE(EXCLUDED.fcm_token, directsms_devices.fcm_token),
             is_default_sms = EXCLUDED.is_default_sms,
             notif_enabled = EXCLUDED.notif_enabled,
             last_seen_at = NOW()
           RETURNING device_id, label, model, android_version, fcm_token,
                     device_token_hash, is_default_sms, notif_enabled, last_seen_at, created_at`,
          [
            record.deviceId,
            record.label,
            record.model,
            record.androidVersion,
            record.fcmToken,
            record.deviceTokenHash,
            record.isDefaultSms,
            record.notifEnabled,
          ]
        );
        return rows[0] ? mapDeviceRow(rows[0]) : record;
      } catch (err) {
        console.error('[directsms-db] upsertDirectSmsDevice pg error:', err);
        throw new Error('Failed to register device', { cause: err });
      }
    }
  }

  getMemoryStore().devices.set(record.deviceId, record);
  return record;
}

export async function listDirectSmsDevices(): Promise<DirectSmsDeviceRecord[]> {
  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = await queryPg(
          `SELECT device_id, label, model, android_version, fcm_token,
                  device_token_hash, is_default_sms, notif_enabled, last_seen_at, created_at
           FROM directsms_devices
           ORDER BY last_seen_at DESC
           LIMIT 200`
        );
        return rows.map(mapDeviceRow);
      } catch (err) {
        console.error('[directsms-db] listDirectSmsDevices pg error:', err);
        throw new Error('Failed to list devices', { cause: err });
      }
    }
  }

  return Array.from(getMemoryStore().devices.values()).sort(
    (a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt)
  );
}

export async function renameDirectSmsDevice(
  deviceId: string,
  label: string
): Promise<DirectSmsDeviceRecord | null> {
  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = await queryPg(
          `UPDATE directsms_devices
           SET label = $2
           WHERE device_id = $1
           RETURNING device_id, label, model, android_version, fcm_token,
                     device_token_hash, is_default_sms, notif_enabled, last_seen_at, created_at`,
          [deviceId, label]
        );
        return rows[0] ? mapDeviceRow(rows[0]) : null;
      } catch (err) {
        console.error('[directsms-db] renameDirectSmsDevice pg error:', err);
        throw new Error('Failed to rename device', { cause: err });
      }
    }
  }

  const existing = await getDirectSmsDevice(deviceId);
  if (!existing) return null;
  const updated: DirectSmsDeviceRecord = { ...existing, label };
  getMemoryStore().devices.set(deviceId, updated);
  return updated;
}

export async function deleteDirectSmsDevice(deviceId: string): Promise<boolean> {
  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = await queryPg(
          `DELETE FROM directsms_devices WHERE device_id = $1 RETURNING device_id`,
          [deviceId]
        );
        return rows.length > 0;
      } catch (err) {
        console.error('[directsms-db] deleteDirectSmsDevice pg error:', err);
        throw new Error('Failed to delete device', { cause: err });
      }
    }
  }

  const mem = getMemoryStore();
  const existed = mem.devices.delete(deviceId);
  for (const [msgId, msg] of mem.messages.entries()) {
    if (msg.deviceId === deviceId) {
      mem.messages.delete(msgId);
    }
  }
  return existed;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export async function insertDirectSmsMessage(
  msg: DirectSmsMessageRecord
): Promise<DirectSmsMessageRecord> {
  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = await queryPg(
          `INSERT INTO directsms_messages (
             id, device_id, sender_name, body, play_sound, delivery_target, status, push_error, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
           RETURNING id, device_id, sender_name, body, play_sound, delivery_target, status, push_error, created_at, delivered_at, read_at`,
          [
            msg.id,
            msg.deviceId,
            msg.senderName,
            msg.body,
            msg.playSound,
            msg.deliveryTarget,
            msg.status,
            msg.pushError,
          ]
        );
        return rows[0] ? { ...mapMessageRow(rows[0]), deviceLabel: msg.deviceLabel } : msg;
      } catch (err) {
        console.error('[directsms-db] insertDirectSmsMessage pg error:', err);
        throw new Error('Failed to store message', { cause: err });
      }
    }
  }

  getMemoryStore().messages.set(msg.id, msg);
  return msg;
}

export async function listDirectSmsMessages(options?: {
  deviceId?: string;
  limit?: number;
}): Promise<DirectSmsMessageRecord[]> {
  const limit = Math.max(1, Math.min(200, Math.round(options?.limit || 80)));
  const deviceId = options?.deviceId?.trim() || '';

  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows = deviceId
          ? await queryPg(
              `SELECT m.id, m.device_id, d.label AS device_label, m.sender_name, m.body,
                      m.play_sound, m.delivery_target,
                      m.status, m.push_error, m.created_at, m.delivered_at, m.read_at
               FROM directsms_messages m
               LEFT JOIN directsms_devices d ON d.device_id = m.device_id
               WHERE m.device_id = $1
               ORDER BY m.created_at DESC
               LIMIT $2`,
              [deviceId, limit]
            )
          : await queryPg(
              `SELECT m.id, m.device_id, d.label AS device_label, m.sender_name, m.body,
                      m.play_sound, m.delivery_target,
                      m.status, m.push_error, m.created_at, m.delivered_at, m.read_at
               FROM directsms_messages m
               LEFT JOIN directsms_devices d ON d.device_id = m.device_id
               ORDER BY m.created_at DESC
               LIMIT $1`,
              [limit]
            );
        return rows.map(mapMessageRow);
      } catch (err) {
        console.error('[directsms-db] listDirectSmsMessages pg error:', err);
        throw new Error('Failed to list messages', { cause: err });
      }
    }
  }

  let items = Array.from(getMemoryStore().messages.values());
  if (deviceId) {
    items = items.filter((m) => m.deviceId === deviceId);
  }
  const devices = await listDirectSmsDevices().catch(() => []);
  const labelMap = new Map(devices.map((d) => [d.deviceId, d.label]));

  return items
    .map((m) => ({ ...m, deviceLabel: m.deviceLabel || labelMap.get(m.deviceId) }))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, limit);
}

export async function ackDirectSmsMessages(
  deviceId: string,
  messageIds: string[],
  status: 'delivered' | 'read'
): Promise<number> {
  if (messageIds.length === 0) return 0;
  const uniqueIds = Array.from(new Set(messageIds)).slice(0, 100);
  const now = new Date().toISOString();

  if (getPostgresUrl()) {
    const ready = await ensurePgSchema();
    if (ready) {
      try {
        const rows =
          status === 'read'
            ? await queryPg(
                `UPDATE directsms_messages
                 SET status = 'read',
                     delivered_at = COALESCE(delivered_at, NOW()),
                     read_at = COALESCE(read_at, NOW())
                 WHERE device_id = $1 AND id = ANY($2::text[])
                 RETURNING id`,
                [deviceId, uniqueIds]
              )
            : await queryPg(
                `UPDATE directsms_messages
                 SET status = CASE WHEN status = 'read' THEN 'read' ELSE 'delivered' END,
                     delivered_at = COALESCE(delivered_at, NOW())
                 WHERE device_id = $1 AND id = ANY($2::text[])
                 RETURNING id`,
                [deviceId, uniqueIds]
              );
        return rows.length;
      } catch (err) {
        console.error('[directsms-db] ackDirectSmsMessages pg error:', err);
        throw new Error('Failed to acknowledge messages', { cause: err });
      }
    }
  }

  let updated = 0;
  const mem = getMemoryStore();
  for (const id of uniqueIds) {
    const msg = mem.messages.get(id);
    if (!msg || msg.deviceId !== deviceId) continue;
    mem.messages.set(id, {
      ...msg,
      status: status === 'read' || msg.status === 'read' ? 'read' : 'delivered',
      deliveredAt: msg.deliveredAt || now,
      readAt: status === 'read' ? msg.readAt || now : msg.readAt,
    });
    updated += 1;
  }
  return updated;
}
