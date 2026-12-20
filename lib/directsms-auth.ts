import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { getDirectSmsSettings } from '@/lib/directsms-db';

const EPHEMERAL_SECRET_KEY = '__directsms_session_secret_v1';

function getSessionSecret(): string {
  const fromEnv = process.env.DIRECTSMS_SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  const g = globalThis as unknown as Record<string, string | undefined>;
  if (!g[EPHEMERAL_SECRET_KEY]) {
    g[EPHEMERAL_SECRET_KEY] = crypto.randomBytes(32).toString('hex');
  }
  return g[EPHEMERAL_SECRET_KEY] as string;
}

export function getEnvOwnerPasscode(): string {
  return (process.env.DIRECTSMS_OWNER_PIN || '').trim();
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(passcode, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateDeviceToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashDeviceToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function verifyDeviceToken(rawToken: string, storedHash: string): boolean {
  if (!rawToken || !storedHash) return false;
  const actualHash = hashDeviceToken(rawToken);
  return timingSafeEqualString(actualHash, storedHash);
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
}

export function createOwnerSessionToken(): string {
  const payload = {
    role: 'owner',
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifyOwnerSessionToken(token: string | null | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return false;
  const expectedSig = signPayload(payloadB64);
  if (!timingSafeEqualString(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    if (parsed.role !== 'owner') return false;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function extractBearerToken(req: NextRequest): string {
  const header = req.headers.get('authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

export function isOwnerAuthorized(req: NextRequest): boolean {
  const bearer = extractBearerToken(req);
  return verifyOwnerSessionToken(bearer);
}

export async function getOwnerAuthState(): Promise<{
  configured: boolean;
  source: 'env' | 'setup' | 'none';
}> {
  if (getEnvOwnerPasscode().length > 0) {
    return { configured: true, source: 'env' };
  }
  const settings = await getDirectSmsSettings();
  if (settings.ownerPasscodeHash) {
    return { configured: true, source: 'setup' };
  }
  return { configured: false, source: 'none' };
}

export async function verifyOwnerPasscode(passcode: string): Promise<boolean> {
  const clean = passcode.trim();
  if (!clean) return false;
  const envPass = getEnvOwnerPasscode();
  // Configured env passcode always takes precedence over any claimed setup hash.
  if (envPass.length > 0) {
    return timingSafeEqualString(clean, envPass);
  }
  const settings = await getDirectSmsSettings();
  if (!settings.ownerPasscodeHash) return false;
  return verifyPasscodeHash(clean, settings.ownerPasscodeHash);
}
