import { readNavigation } from '@/lib/navigationServer';

export const dynamic = 'force-dynamic';

const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  Vary: 'Cookie',
};

/** Minimal verified header context. Visiting public content must not run billing catch-up. */
export async function GET() {
  try {
    return Response.json({ navigation: await readNavigation() }, { headers });
  } catch {
    return Response.json({ navigation: null, error: 'Navigation is temporarily unavailable.' }, { status: 503, headers });
  }
}
