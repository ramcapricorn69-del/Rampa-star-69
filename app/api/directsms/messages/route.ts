import { NextRequest, NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/directsms-auth';
import { listDirectSmsMessages } from '@/lib/directsms-db';
import { isValidDeviceId } from '@/lib/directsms-types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isOwnerAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(req.url);
    const rawDeviceId = (searchParams.get('deviceId') || '').trim();
    if (rawDeviceId && !isValidDeviceId(rawDeviceId)) {
      return NextResponse.json({ error: 'Invalid deviceId filter.' }, { status: 400 });
    }
    const rawLimit = Number(searchParams.get('limit') || '80');
    const limit = Number.isFinite(rawLimit) ? rawLimit : 80;

    const messages = await listDirectSmsMessages({
      deviceId: rawDeviceId || undefined,
      limit,
    });
    return NextResponse.json(
      { messages },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to load messages' }, { status: 500 });
  }
}
