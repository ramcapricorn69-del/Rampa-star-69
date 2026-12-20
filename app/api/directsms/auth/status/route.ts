import { NextRequest, NextResponse } from 'next/server';
import { getOwnerAuthState, isOwnerAuthorized } from '@/lib/directsms-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const authState = await getOwnerAuthState();
    const authenticated = isOwnerAuthorized(req);
    return NextResponse.json(
      {
        configured: authState.configured,
        source: authState.source,
        authenticated,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Unable to check auth status' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
