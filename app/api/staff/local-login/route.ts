import { NextResponse } from 'next/server';
import { createLocalStaffSession } from '@/lib/localStaffAuth';
import { STAFF_ACCESS_COOKIE, STAFF_LOCAL_SESSION_COOKIE } from '@/lib/staffSession';
import { createHash } from 'node:crypto';
import { sharedRateLimit } from '@/lib/ratelimit';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase().replace(/\s+/g, '') : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!username || username.length > 200 || !password || password.length > 1024) {
    return NextResponse.json({ ok: false, error: 'Invalid username or password.' }, { status: 400 });
  }
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
  try {
    // Hash account identifiers so rate-limit records do not contain usernames.
    const account = createHash('sha256').update(username).digest('hex');
    const ipLimit = await sharedRateLimit(ip, 'staff-login-ip', 100, 15 * 60_000, true);
    const accountLimit = ipLimit.allowed
      ? await sharedRateLimit(account, 'staff-login-account', 15, 15 * 60_000, true)
      : ipLimit;
    if (!ipLimit.allowed || !accountLimit.allowed) {
      const retryAfter = Math.max(1, Math.ceil((accountLimit.resetAt - Date.now()) / 1000));
      return NextResponse.json({ ok: false, error: 'Too many sign-in attempts. Please wait and try again.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } });
    }
  } catch {
    return NextResponse.json({ ok: false, error: 'Sign-in is temporarily unavailable. Please try again shortly.' }, { status: 503 });
  }
  try {
    const result = await createLocalStaffSession({
      username,
      password,
    });
    const res = NextResponse.json({ ok: true, session: result.session });
    res.cookies.set(STAFF_LOCAL_SESSION_COOKIE, result.sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 14,
    });
    res.cookies.delete(STAFF_ACCESS_COOKIE);
    return res;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid username or password.' }, { status: 400 });
  }
}
