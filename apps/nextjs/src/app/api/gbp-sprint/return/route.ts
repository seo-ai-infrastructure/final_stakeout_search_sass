import { NextResponse } from 'next/server';

// Strip the bearer credentials before any page HTML or analytics loads.
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('session_id') ?? '';
  const res = NextResponse.redirect(new URL('/gbp-sprint/intake', req.url), 303);
  res.headers.set('Cache-Control', 'private, no-store');
  res.headers.set('Referrer-Policy', 'no-referrer');
  const valid = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(id);
  res.cookies.set('sp_receipt', valid ? id : '', {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: valid ? 86400 : 0,
  });
  return res;
}
