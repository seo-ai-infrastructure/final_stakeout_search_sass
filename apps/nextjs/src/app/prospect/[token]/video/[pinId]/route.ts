import { signedRead } from '@stakeout/core/r2';
import { noteVisit, recordingKey } from '@/lib/prospects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * One of the screen recordings chosen for a prospect's brief, played with the brief's own link:
 * only those points, never the rest of the scan. The play is noted for the account that sent it.
 */
export async function GET(req: Request, c: { params: Promise<{ token: string; pinId: string }> }) {
  const { token, pinId } = await c.params;
  const got = await recordingKey(token, pinId).catch(() => null);
  if (!got) return new Response('Not available.', { status: 404, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  await noteVisit({ id: got.view.id, userId: got.view.userId }, 'play', req, pinId, got.view.recordings.find((r) => r.pinId === pinId)?.kind ?? null);
  return new Response(null, { status: 307, headers: { Location: await signedRead(got.key), 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'x-robots-tag': 'noindex' } });
}
