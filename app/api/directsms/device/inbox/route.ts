import { NextRequest, NextResponse } from 'next/server';
import { verifyDeviceToken } from '@/lib/directsms-auth';
import { getDirectSmsDevice, listDirectSmsMessages } from '@/lib/directsms-db';
import { isValidDeviceId } from '@/lib/directsms-types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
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

    const messages = await listDirectSmsMessages({ deviceId, limit: 80 });
    return NextResponse.json(
      {
        ok: true,
        deviceId,
        messages: messages.map((m) => ({
          id: m.id,
          senderName: m.senderName,
          body: m.body,
          playSound: m.playSound,
          deliveryTarget: m.deliveryTarget,
          status: m.status,
          createdAt: m.createdAt,
          deliveredAt: m.deliveredAt,
          readAt: m.readAt,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to fetch device inbox.' }, { status: 500 });
  }
}
