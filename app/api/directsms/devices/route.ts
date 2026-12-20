import { NextRequest, NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/directsms-auth';
import {
  deleteDirectSmsDevice,
  listDirectSmsDevices,
  renameDirectSmsDevice,
} from '@/lib/directsms-db';
import { isValidDeviceId, sanitizeText, toPublicDevice } from '@/lib/directsms-types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isOwnerAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const devices = await listDirectSmsDevices();
    return NextResponse.json(
      { devices: devices.map(toPublicDevice) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to load devices' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!isOwnerAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await req.json().catch(() => ({}))) as {
      deviceId?: unknown;
      label?: unknown;
    };
    if (!isValidDeviceId(body.deviceId)) {
      return NextResponse.json({ error: 'Valid deviceId is required.' }, { status: 400 });
    }
    const label = sanitizeText(body.label, 80);
    if (label.length < 1) {
      return NextResponse.json({ error: 'Device label is required.' }, { status: 400 });
    }
    const updated = await renameDirectSmsDevice(body.deviceId.trim(), label);
    if (!updated) {
      return NextResponse.json({ error: 'Device not found.' }, { status: 404 });
    }
    return NextResponse.json(
      { ok: true, device: toPublicDevice(updated) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to update device' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!isOwnerAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(req.url);
    const deviceId = (searchParams.get('deviceId') || '').trim();
    if (!isValidDeviceId(deviceId)) {
      return NextResponse.json({ error: 'Valid deviceId is required.' }, { status: 400 });
    }
    const deleted = await deleteDirectSmsDevice(deviceId);
    if (!deleted) {
      return NextResponse.json({ error: 'Device not found.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, deviceId });
  } catch {
    return NextResponse.json({ error: 'Failed to remove device' }, { status: 500 });
  }
}
