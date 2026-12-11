// apps/nextjs/src/middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { allowedOnCustomDomain, hostOf, isPrimaryHost } from '@stakeout/core/brandHost';
import { CONVERSATION_SCAN_PATH, CONVERSATION_SCAN_REQUEST_HEADER, requestsConversationScan } from './lib/conversationScanPath';
const PROTECTED_PREFIXES = ['/new-scan', '/scans', '/admin', '/profiles', '/services', '/intelligence-lab/ai-conversations'];
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // A customer's white-label domain: shared reports and what they load, nothing else. No login,
  // dashboard, pricing or account API is reachable there.
  const host = hostOf(req.headers);
  if (host && !isPrimaryHost(host)) {
    return allowedOnCustomDomain(pathname) ? NextResponse.next() : new NextResponse('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  // Allow public client share links (/share/[scanId]) & public APIs
  if (
    pathname.startsWith('/share') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/_next')
  ) {
    return NextResponse.next();
  }
  const isProtected = PROTECTED_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix),
  );
  if (isProtected) {
    const loopLink = pathname === '/intelligence-lab/ai-conversations'
      || (pathname === '/new-scan' && requestsConversationScan(req.nextUrl.searchParams.getAll('surface')));
    const sessionCookie = req.cookies.get('stakeout_uid')?.value;
    if (!sessionCookie || !sessionCookie.includes('.')) {
      const loginUrl = new URL('/login', req.url);
      loginUrl.searchParams.set('next', loopLink ? CONVERSATION_SCAN_PATH : pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (loopLink || req.headers.has(CONVERSATION_SCAN_REQUEST_HEADER)) {
      // A stale session can also be rejected later by the authenticated dashboard layout.
      const headers = new Headers(req.headers);
      if (loopLink) headers.set(CONVERSATION_SCAN_REQUEST_HEADER, '1');
      else headers.delete(CONVERSATION_SCAN_REQUEST_HEADER);
      return NextResponse.next({ request: { headers } });
    }
  }
  return NextResponse.next();
}
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
