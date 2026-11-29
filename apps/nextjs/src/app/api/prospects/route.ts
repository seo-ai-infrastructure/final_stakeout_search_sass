import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { heldOf, prospectLists, prospectOverview, prospectPacks, prospectScans, prospector, setTag, unlock } from '@/lib/prospects';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** GET /api/prospects: the account's finished scans. GET /api/prospects?scan=<id>: that scan's two lists (free). */
export async function GET(req: Request) {
  try {
    const u = await prospector();
    const scan = new URL(req.url).searchParams.get('scan');
    if (new URL(req.url).searchParams.get('overview')) return Response.json(await prospectOverview(u));
    return Response.json(scan ? await prospectLists(u, scan) : { scans: await prospectScans(u), packs: prospectPacks(), held: await heldOf(u.id), admin: u.role === 'ADMIN' });
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/prospects { scanId, key }: unlocks one prospect (1 Prospect Brief, once). { chain } or { client }: the account's own tags. */
export async function POST(req: Request) {
  try {
    const u = await prospector();
    const b = (await req.json().catch(() => ({}))) as { scanId?: unknown; key?: unknown; chain?: { key?: unknown; on?: unknown }; client?: { scanId?: unknown; on?: unknown } };
    if (b.chain || b.client) { await setTag(u, b); return Response.json({ ok: true }); }
    if (typeof b.scanId !== 'string' || typeof b.key !== 'string') throw new InputError('Say which scan and which business.');
    return Response.json(await unlock(u, b.scanId, b.key));
  } catch (e) {
    return errorResponse(e);
  }
}
