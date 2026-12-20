import { NextRequest, NextResponse } from 'next/server';
import {
  generateDeviceToken,
  hashDeviceToken,
  verifyDeviceToken,
} from '@/lib/directsms-auth';
import { getDirectSmsDevice, upsertDirectSmsDevice } from '@/lib/directsms-db';
import {
  isValidDeviceId,
  sanitizeText,
  toPublicDevice,
} from '@/lib/directsms-types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      deviceId?: unknown;
      label?: unknown;
      model?: unknown;
      androidVersion?: unknown;
      fcmToken?: unknown;
      isDefaultSms?: unknown;
      notifEnabled?: unknown;
    };

    const rawId = body.deviceId || req.headers.get('x-device-id') || '';
    if (!isValidDeviceId(rawId)) {
      return NextResponse.json(
        { error: 'Valid deviceId (8-128 chars, alphanumeric/_/-) is required.' },
        { status: 400 }
      );
    }
    const deviceId = rawId.trim();
    const existing = await getDirectSmsDevice(deviceId);
    const providedToken = (req.headers.get('x-device-token') || '').trim();

    let issuedToken: string | null = null;
    let tokenHash: string;

    if (existing) {
      if (!verifyDeviceToken(providedToken, existing.deviceTokenHash)) {
        return NextResponse.json(
          { error: 'Device token mismatch. Use original token or register a new deviceId.' },
          { status: 401 }
        );
      }
      tokenHash = existing.deviceTokenHash;
    } else {
      issuedToken = generateDeviceToken();
      tokenHash = hashDeviceToken(issuedToken);
    }

    const now = new Date().toISOString();
    const model = sanitizeText(body.model, 120) || existing?.model || 'Android Device';
    const label = sanitizeText(body.label, 80) || existing?.label || model;
    const androidVersion =
      sanitizeText(body.androidVersion, 40) || existing?.androidVersion || 'Android';
    const rawFcm = sanitizeText(body.fcmToken, 512);
    const fcmToken = rawFcm || existing?.fcmToken || null;
    const isDefaultSms =
      typeof body.isDefaultSms === 'boolean'
        ? body.isDefaultSms
        : existing?.isDefaultSms ?? false;
    const notifEnabled =
      typeof body.notifEnabled === 'boolean'
        ? body.notifEnabled
        : existing?.notifEnabled ?? true;

    const saved = await upsertDirectSmsDevice({
      deviceId,
      label,
      model,
      androidVersion,
      fcmToken,
      deviceTokenHash: tokenHash,
      isDefaultSms,
      notifEnabled,
      lastSeenAt: now,
      createdAt: existing?.createdAt || now,
    });

    return NextResponse.json(
      {
        ok: true,
        device: toPublicDevice(saved),
        ...(issuedToken ? { deviceToken: issuedToken } : {}),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Device registration failed.' }, { status: 500 });
  }
}
