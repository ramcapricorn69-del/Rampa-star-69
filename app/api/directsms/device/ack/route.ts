import { NextRequest, NextResponse } from 'next/server';
import { verifyDeviceToken } from '@/lib/directsms-auth';
import { ackDirectSmsMessages, getDirectSmsDevice } from '@/lib/directsms-db';
import { isValidDeviceId, sanitizeText } from '@/lib/directsms-types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const deviceId = (req.headers.get('x-device-id') || '').trim();
    const deviceToken = (req.headers.get('x-device-token') || '').trim();

    if (!isValidDeviceId(deviceId) || !deviceToken) {
      return NextResponse.json(
        { error: 'x-device-id and x-device-token headers are required.' },
        { status: 401 }
      );
    }

    const device = await getDirectSmsDevice(deviceId);
    if (!device || !verifyDeviceToken(deviceToken, device.deviceTokenHash)) {
      return NextResponse.json({ error: 'Unauthorized device.' }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      messageIds?: unknown;
      status?: unknown;
    };
    const rawIds = Array.isArray(body.messageIds) ? body.messageIds : [];
    const messageIds = rawIds
      .map((id) => sanitizeText(id, 128))
      .filter((id) => /^[a-zA-Z0-9_-]{4,128}$/.test(id))
      .slice(0, 100);

    const status = body.status === 'read' ? 'read' : 'delivered';
    const updatedCount = await ackDirectSmsMessages(deviceId, messageIds, status);

    return NextResponse.json(
      { ok: true, updatedCount, status },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to acknowledge messages.' }, { status: 500 });
  }
}
