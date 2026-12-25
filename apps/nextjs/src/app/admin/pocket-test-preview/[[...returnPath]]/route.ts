import { createDecipheriv, randomBytes } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';
import { cookies } from 'next/headers';
import { db } from '@stakeout/db';
import { packRankReading } from '@stakeout/core/localRank';
import { pinAi } from '@stakeout/core/aiFlags';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { errorResponse } from '@/lib/api';
import { privateHeaders, privateReportConfiguration, studioDocumentHeaders } from '@/lib/privateReportAccess';
import { startPocket } from '@/lib/pocket';
import { checkPocketInput, POCKET_COOKIE, pocketTimes } from '@/lib/pocketInput';
import { clientKey, limit, limitIp } from '@/lib/limits';
import { catalogFor } from '@/lib/billing';
import { CLOSER, POCKET } from '@/lib/pricing';
import draft from './draft.json';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const path = '/admin/pocket-test-preview';
const deny = () => new Response('Not found', { status: 404, headers: privateHeaders() });
function result(data: unknown, status = 200) {
  const h = privateHeaders();
  h.set('Content-Type', 'application/json; charset=utf-8');
  return Response.json(data, { status, headers: h });
}

// Use the same individual account as the private reporting workspace, never a team or agent.
async function owner() {
  const config = privateReportConfiguration();
  if (!config || isAgent() || !process.env.POCKET_LANDING_PREVIEW_KEY) return null;
  const user = await getSignedInUser();
  return !user.teamOf && user.role !== 'BLOCKED' && user.id === config.ownerId ? user : null;
}

// The source repository is public. Keep the entire unpublished document in a
// sealed server-only export. Decrypt only after authorization, never at build time.
function render(nonce: string) {
  const key = Buffer.from(process.env.POCKET_LANDING_PREVIEW_KEY!, 'base64');
  const open = createDecipheriv('aes-256-gcm', key, Buffer.from(draft.iv, 'base64'));
  open.setAuthTag(Buffer.from(draft.tag, 'base64'));
  const bytes = Buffer.concat([open.update(Buffer.from(draft.body, 'base64')), open.final()]);
  return brotliDecompressSync(bytes, { maxOutputLength: 2097152 }).toString('utf8')
    .replace('<script>', '<script nonce="' + nonce + '">');
}

export async function GET(req: Request) {
  const suffix = new URL(req.url).pathname.slice(path.length);
  if (suffix && !/^\/pocket-test(\/[A-Za-z0-9_-]{20,64})?$/.test(suffix)) return deny();
  try {
    if (!await owner()) return deny();
    const nonce = randomBytes(24).toString('base64');
    const headers = studioDocumentHeaders(nonce);
    headers.set('Content-Security-Policy', [
      "default-src 'none'", "script-src 'nonce-" + nonce + "'", "style-src 'unsafe-inline'",
      "img-src 'self' data: https://tile.openstreetmap.org", "font-src data:",
      "media-src 'self' https://*.r2.cloudflarestorage.com", "connect-src 'self' https://photon.komoot.io",
      "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'", "object-src 'none'"
    ].join('; '));
    headers.set('Referrer-Policy', 'no-referrer');
    return new Response(render(nonce), { headers });
  } catch (error) {
    const headers = privateHeaders();
    if (error instanceof Error && error.message === 'UNAUTHORIZED') {
      headers.set('Location', '/login?next=' + encodeURIComponent(path));
      return new Response(null, { status: 307, headers });
    }
    return new Response('Preview temporarily unavailable', { status: 503, headers });
  }
}

// Simulation never calls this handler. Live mode uses the existing payment,
// fulfillment and scan services, with the return URLs nested under this private route.
export async function POST(req: Request) {
  const url = new URL(req.url);
  if (url.pathname !== path || req.headers.get('origin') !== url.origin ||
      !req.headers.get('content-type')?.startsWith('application/json') ||
      req.headers.get('x-pocket-review') !== 'owner') return deny();
  try {
    const u = await owner();
    if (!u) return deny();
    const body = await req.json() as Record<string, unknown>;
    if (body.action === 'account') {
      const tests = await db.pocketTest.findMany({
        where: { userId: u.id, paidAt: { not: null }, refundedAt: null },
        select: { token: true, keyword: true, paidAt: true }, orderBy: { paidAt: 'desc' }, take: 5
      });
      return result({ email: u.email, tests });
    }
    if (body.action === 'checkout' && body.confirm === 'USD1' && POCKET.cents === 100) {
      const input = checkPocketInput({ ...body, email: u.email });
      if ('error' in input) return result(input, 400);
      await limitIp(req, 'pocket-start', 12, 3600);
      await limit('pocket-start-email', input.email, 6, 3600);
      const had = pocketTimes((await cookies()).get(POCKET_COOKIE)?.value).length;
      return result(await startPocket(input, url.origin + path, clientKey(req), had));
    }
    if (body.action === 'pack') {
      const allowed = (await catalogFor(u)).some(p => p.key === CLOSER.key && p.cents === 1900 && p.credits === 50);
      return result({ allowed });
    }
    if (body.action === 'order' && typeof body.session === 'string') {
      const order = await db.paymentOrder.findFirst({
        where: { id: body.session, userId: u.id, item: CLOSER.key }, select: { id: true }
      });
      return order ? result({ ok: true }) : deny();
    }
    if (typeof body.token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(body.token)) return deny();
    const row = await db.pocketTest.findUnique({ where: { token: body.token },
      select: { userId: true, email: true, scanId: true, paidAt: true, checkoutId: true } });
    if (!row || (row.userId ? row.userId !== u.id : row.email !== u.email.toLowerCase())) return deny();
    if (body.action === 'return' && typeof body.session === 'string' && body.session === row.checkoutId)
      return result({ ok: true });
    if (body.action !== 'facts' || !row.paidAt || !row.scanId || row.userId !== u.id) return deny();
    const pin = await db.gridPin.findFirst({
      where: { scanId: row.scanId, scan: { userId: u.id } },
      select: { status: true, rankFound: true, proxyMeta: true, topCompetitors: true, insights: true,
        hasAiOverview: true, targetCitedInAi: true, scan: { select: { targetBusiness: true } } }
    });
    if (!pin || pin.status !== 'COMPLETED') return result({ pending: true });
    const ai = pinAi(pin);
    const insights = pin.insights as { ads?: unknown; adsAboveYou?: unknown } | null;
    const adsAbove = typeof insights?.adsAboveYou === 'number' ? insights.adsAboveYou : null;
    return result({ pack: packRankReading(pin, pin.scan.targetBusiness), featured: !!ai.featured,
      included: ai.visible, adsAbove, ads: Array.isArray(insights?.ads) ? insights.ads.length : null });
  } catch (e) {
    const safe = errorResponse(e);
    return result(await safe.json(), safe.status);
  }
}
