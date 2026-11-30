import { NextResponse } from 'next/server';
import { runAiCitationChecks } from '@/lib/seo/ai-citation-checks';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: 'CRON_SECRET is not configured.' }, { status: 503 });
  }

  if (request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  try {
    const result = await runAiCitationChecks();
    if (result.failedChecks > 0) {
      return NextResponse.json(result, { status: 502 });
    }
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'AI citation checks failed.';
    console.error('[AI Citation Cron] Check run failed:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
