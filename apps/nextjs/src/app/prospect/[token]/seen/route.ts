import { noteVisit, noteWatch, prospectView } from '@/lib/prospects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const quiet = { 'cache-control': 'private, no-store, max-age=0', 'x-robots-tag': 'noindex' };

/**
 * POST, from the brief's own script: the brief was opened (after 2.5 seconds in a visible tab), one
 * of its recordings was played, or how far into it the player got. The page itself is cached, so this is what tells the account
 * that sent the link.
 */
export async function POST(req: Request, c: { params: Promise<{ token: string }> }) {
  const q = new URL(req.url).searchParams, k = q.get('k'), pin = q.get('pin');
  const v = await prospectView((await c.params).token).catch(() => null);
  if (v && k === 'open') await noteVisit({ id: v.id, userId: v.userId }, 'open', req);
  const rec = v && pin ? v.recordings.find((r) => r.pinId === pin) : null;
  if (v && k === 'play' && rec) await noteVisit({ id: v.id, userId: v.userId }, 'play', req, rec.pinId, rec.kind);
  // How far the player got, said when it pauses, ends or the page is left.
  if (v && k === 'watch' && rec) await noteWatch({ id: v.id, userId: v.userId }, rec.pinId, Number(q.get('s')), Number(q.get('d')), req);
  return new Response(null, { status: 204, headers: quiet });
}

/** GET: a one-pixel image at the foot of the brief, loaded only when the page is scrolled to its end ("read"). */
export async function GET(req: Request, c: { params: Promise<{ token: string }> }) {
  const v = await prospectView((await c.params).token).catch(() => null);
  if (v && new URL(req.url).searchParams.get('k') === 'read') await noteVisit({ id: v.id, userId: v.userId }, 'read', req);
  return new Response(GIF, { headers: { 'content-type': 'image/gif', ...quiet } });
}
