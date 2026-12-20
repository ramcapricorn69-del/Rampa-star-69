import { NextRequest, NextResponse } from 'next/server';
import {
  createOwnerSessionToken,
  getOwnerAuthState,
  verifyOwnerPasscode,
} from '@/lib/directsms-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const authState = await getOwnerAuthState();
    if (!authState.configured) {
      return NextResponse.json(
        { error: 'Owner passcode is not set up yet.' },
        { status: 409 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as { passcode?: unknown };
    const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
    if (!passcode) {
      return NextResponse.json({ error: 'Passcode is required.' }, { status: 400 });
    }

    const valid = await verifyOwnerPasscode(passcode);
    if (!valid) {
      return NextResponse.json({ error: 'Invalid passcode.' }, { status: 401 });
    }

    const token = createOwnerSessionToken();
    return NextResponse.json(
      { ok: true, token },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Sign in failed.' }, { status: 500 });
  }
}
