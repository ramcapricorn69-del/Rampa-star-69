import { NextRequest, NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/directsms-auth';
import {
  getDirectSmsSettings,
  resetDirectSmsCompanyNameToEnv,
  saveDirectSmsCompanyName,
} from '@/lib/directsms-db';
import { sanitizeText } from '@/lib/directsms-types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isOwnerAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const settings = await getDirectSmsSettings();
    return NextResponse.json(
      {
        companyName: settings.companyName,
        companyNameSource: settings.companyNameSource,
        hasEnvDefault: settings.hasEnvDefault,
        updatedAt: settings.updatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to load settings' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  if (!isOwnerAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await req.json().catch(() => ({}))) as {
      companyName?: unknown;
      resetToEnv?: unknown;
    };

    if (body.resetToEnv === true) {
      const reset = await resetDirectSmsCompanyNameToEnv();
      return NextResponse.json(
        {
          ok: true,
          companyName: reset.companyName,
          companyNameSource: reset.companyNameSource,
          hasEnvDefault: reset.hasEnvDefault,
          updatedAt: reset.updatedAt,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const companyName = sanitizeText(body.companyName, 80);
    if (companyName.length < 2) {
      return NextResponse.json(
        { error: 'Company name must be at least 2 characters.' },
        { status: 400 }
      );
    }
    const saved = await saveDirectSmsCompanyName(companyName);
    return NextResponse.json(
      {
        ok: true,
        companyName: saved.companyName,
        companyNameSource: saved.companyNameSource,
        hasEnvDefault: saved.hasEnvDefault,
        updatedAt: saved.updatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Failed to save company name' }, { status: 500 });
  }
}
