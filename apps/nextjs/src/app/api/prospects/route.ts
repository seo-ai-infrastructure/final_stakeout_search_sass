import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { heldOf, prospectLists, prospectOverview, prospectPacks, prospectScans, prospector, setTag, unlock } from '@/lib/prospects';
import { prospectDiscovery } from '@/lib/prospectDiscovery';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** GET /api/prospects: the account's finished scans. GET /api/prospects?scan=<id>: that scan's two lists (free). */
export async function GET(req: Request) {
  try {
    const u = await prospector();
    const params = new URL(req.url).searchParams;
    const scan = params.get('scan');
    if (params.get('discovery')) return Response.json(await prospectDiscovery(u, { range: params.get('range'), start: params.get('start'), end: params.get('end'), keyword: params.get('keyword'), area: params.get('area'), page: params.get('page'), scan }));
    if (params.get('overview')) return Response.json(await prospectOverview(u, { window: params.get('window') ?? 'all', filter: params.get('filter') ?? 'all', query: params.get('query') ?? '', page: params.get('page') ?? '1', pageSize: params.get('pageSize') ?? '10' }));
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
