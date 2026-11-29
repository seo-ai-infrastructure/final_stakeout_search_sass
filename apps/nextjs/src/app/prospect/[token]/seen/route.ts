import { noteVisit, prospectView } from '@/lib/prospects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/**
 * A one-pixel image on a prospect's brief: at the top it notes the brief was opened, and at the
 * foot (loaded only when scrolled to) that it was read through. The page itself is cached, so this
 * is what tells the account that sent the link.
 */
export async function GET(req: Request, c: { params: Promise<{ token: string }> }) {
  const kind = new URL(req.url).searchParams.get('k') === 'read' ? 'read' : 'open';
  const v = await prospectView((await c.params).token).catch(() => null);
  if (v) await noteVisit({ id: v.id, userId: v.userId }, kind, req);
  return new Response(GIF, { headers: { 'content-type': 'image/gif', 'cache-control': 'private, no-store, max-age=0', 'x-robots-tag': 'noindex' } });
}
