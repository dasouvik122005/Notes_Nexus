import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAiCitationChecks, runAiCitationChecks } from '@/lib/seo/ai-citation-checks';
import { verifyBotId } from '@/lib/botid';

export const dynamic = 'force-dynamic';

async function authorizeAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return NextResponse.json({ error: 'Sign in with an admin account.' }, { status: 401 });
  }

  const adminEmails = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

  if (!user.email || !adminEmails.includes(user.email.toLowerCase())) {
    return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
  }

  return null;
}

export async function GET() {
  const authorizationError = await authorizeAdmin();
  if (authorizationError) return authorizationError;

  try {
    const { checks, configuredProviders, setupRequired } = await getAiCitationChecks();
    return NextResponse.json({ checks, configuredProviders, setupRequired });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load citation checks.';
    console.error('[AI Citation Admin] Failed to load checks:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST() {
  const botBlocked = await verifyBotId();
  if (botBlocked) return botBlocked;

  const authorizationError = await authorizeAdmin();
  if (authorizationError) return authorizationError;

  try {
    const result = await runAiCitationChecks();
    return NextResponse.json(result, { status: result.failedChecks > 0 ? 502 : 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to run citation checks.';
    console.error('[AI Citation Admin] Check run failed:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
