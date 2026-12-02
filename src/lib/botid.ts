import { checkBotId } from 'botid/server';
import { NextResponse } from 'next/server';

/**
 * Verifies the incoming request with Vercel BotID.
 * Returns a 403 NextResponse if automated bot traffic is detected, or null if allowed.
 */
export async function verifyBotId(): Promise<NextResponse | null> {
  try {
    const verification = await checkBotId();
    if (verification.isBot) {
      return NextResponse.json(
        { error: 'Access denied. Automated bot traffic is not permitted.' },
        { status: 403 }
      );
    }
    return null;
  } catch (err) {
    // Fail open when Vercel request context / OIDC token is unavailable (e.g. local production builds)
    console.warn('[BotID] Verification skipped due to runtime context:', err);
    return null;
  }
}
