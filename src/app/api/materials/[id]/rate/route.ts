import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { applyRateLimit, rateLimiter } from '@/lib/rate-limit';
import { verifyBotId } from '@/lib/botid';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const botBlocked = await verifyBotId();
    if (botBlocked) return botBlocked;

    // Rate limit: 20 rating submissions per minute per IP
    const rateLimited = await applyRateLimit(rateLimiter, request);
    if (rateLimited) return rateLimited;

    const { id: materialId } = await params;
    let stars = 0;
    try {
      const body = await request.json();
      stars = Number(body?.stars);
    } catch {
      try {
        const text = await request.text();
        const match = text.match(/"?stars"?\s*[:=]\s*(\d+)/i);
        if (match) stars = parseInt(match[1], 10);
      } catch {
        stars = 0;
      }
    }

    if (!stars || stars < 1 || stars > 5) {
      return NextResponse.json(
        { error: 'Stars must be an integer between 1 and 5' },
        { status: 400 }
      );
    }

    // Verify Supabase auth session
    const supabase = await createClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in to rate materials.' }, { status: 401 });
    }

    // Upsert rating in ratings table
    const { error: upsertErr } = await supabase
      .from('ratings')
      .upsert(
        {
          material_id: materialId,
          user_id: user.id,
          stars,
        },
        { onConflict: 'material_id,user_id' }
      );

    if (upsertErr) {
      console.error('[Rate API] Database error:', upsertErr);
      return NextResponse.json({ error: 'Failed to save rating to database.' }, { status: 500 });
    }

    revalidatePath('/notes', 'layout');
    revalidatePath('/pyq', 'layout');
    revalidatePath('/', 'layout');

    return NextResponse.json({
      success: true,
      materialId,
      stars,
      message: 'Rating successfully recorded.',
    });
  } catch (err) {
    console.error('[Rate API] Error:', err);
    return NextResponse.json(
      { error: 'Failed to process rating' },
      { status: 500 }
    );
  }
}
