import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/directsms-auth';
import {
  getDirectSmsDevice,
  getDirectSmsSettings,
  insertDirectSmsMessage,
} from '@/lib/directsms-db';
import { sendFcmDirectMessage } from '@/lib/directsms-fcm';
import { isValidDeviceId, normalizeDeliveryTarget, sanitizeText } from '@/lib/directsms-types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isOwnerAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await req.json().catch(() => ({}))) as {
      deviceIds?: unknown;
      deviceId?: unknown;
      body?: unknown;
      senderName?: unknown;
      playSound?: unknown;
      deliveryTarget?: unknown;
    };

    const rawList: unknown[] = Array.isArray(body.deviceIds)
      ? body.deviceIds
      : body.deviceId
        ? [body.deviceId]
        : [];
    const deviceIds = Array.from(
      new Set(rawList.filter((id): id is string => isValidDeviceId(id)).map((id) => id.trim()))
    ).slice(0, 50);

    if (deviceIds.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one valid registered device.' },
        { status: 400 }
      );
    }

    const messageText = sanitizeText(body.body, 50000);
    if (!messageText) {
      return NextResponse.json({ error: 'Message body is required.' }, { status: 400 });
    }

    const playSound = body.playSound === true;
    const deliveryTarget = normalizeDeliveryTarget(body.deliveryTarget);
    const isLargePayload = Buffer.byteLength(messageText, 'utf8') > 2500;

    const settings = await getDirectSmsSettings();
    const overrideSender = sanitizeText(body.senderName, 80);
    const senderName = overrideSender || settings.companyName || 'RamChat';

    const results = [];
    for (const deviceId of deviceIds) {
      const device = await getDirectSmsDevice(deviceId);
      if (!device) {
        results.push({ deviceId, ok: false, error: 'Device not found' });
        continue;
      }

      const id = `msg_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      let status: 'pending' | 'sent_fcm' | 'failed' = 'pending';
      let pushError: string | null = null;
      let saved;

      if (isLargePayload) {
        // Persist first so an instant FCM wake-up pull always sees the full message in DB
        saved = await insertDirectSmsMessage({
          id,
          deviceId,
          deviceLabel: device.label,
          senderName,
          body: messageText,
          playSound,
          deliveryTarget,
          status: 'pending',
          pushError: null,
          createdAt: new Date().toISOString(),
          deliveredAt: null,
          readAt: null,
        });
        if (device.fcmToken) {
          const pushRes = await sendFcmDirectMessage({
            fcmToken: device.fcmToken,
            messageId: id,
            senderName,
            body: messageText,
            playSound,
            deliveryTarget,
          });
          if (pushRes.pushed) {
            status = 'sent_fcm';
          } else if (pushRes.error) {
            pushError = pushRes.error;
          }
          saved = { ...saved, status, pushError };
        }
      } else {
        if (device.fcmToken) {
          const pushRes = await sendFcmDirectMessage({
            fcmToken: device.fcmToken,
            messageId: id,
            senderName,
            body: messageText,
            playSound,
            deliveryTarget,
          });
          if (pushRes.pushed) {
            status = 'sent_fcm';
          } else if (pushRes.error) {
            pushError = pushRes.error;
          }
        }

        saved = await insertDirectSmsMessage({
          id,
          deviceId,
          deviceLabel: device.label,
          senderName,
          body: messageText,
          playSound,
          deliveryTarget,
          status,
          pushError,
          createdAt: new Date().toISOString(),
          deliveredAt: null,
          readAt: null,
        });
      }

      results.push({ deviceId, ok: true, message: saved });
    }

    return NextResponse.json(
      { ok: true, senderName, playSound, deliveryTarget, results },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to send message' }, { status: 500 });
  }
}
