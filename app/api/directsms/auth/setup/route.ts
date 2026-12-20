import { NextRequest, NextResponse } from 'next/server';
import {
  createOwnerSessionToken,
  getEnvOwnerPasscode,
  hashPasscode,
} from '@/lib/directsms-auth';
import { claimInitialOwnerPasscodeHash } from '@/lib/directsms-db';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    if (getEnvOwnerPasscode().length > 0) {
      return NextResponse.json(
        { error: 'Owner passcode is already configured via environment secret.' },
        { status: 409 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as { passcode?: unknown };
    const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 64) {
      return NextResponse.json(
        { error: 'Passcode must be between 4 and 64 characters.' },
        { status: 400 }
      );
    }

    const hash = hashPasscode(passcode);
    const claimed = await claimInitialOwnerPasscodeHash(hash);
    if (!claimed) {
      return NextResponse.json(
        { error: 'Owner passcode has already been claimed. Please sign in.' },
        { status: 409 }
      );
    }

    const token = createOwnerSessionToken();
    return NextResponse.json(
      { ok: true, token },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Setup failed. Please try again.' },
      { status: 500 }
    );
  }
}
