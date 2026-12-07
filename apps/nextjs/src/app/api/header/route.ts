import { db } from '@stakeout/db';
import { getAuthenticatedUser } from '@/lib/auth';
import { paidLocations } from '@/lib/gbpAccess';
import { clientKey, clientName } from '@stakeout/core/clientNames';
import { clientMerges } from '@stakeout/core/clients';

export const dynamic = 'force-dynamic';

/**
 * GET /api/header: what the signed-in header shows besides its links. The account's clients (the
 * businesses it has scanned, newest first) for the switcher and Jump to, and the alerts feed:
 * listing changes the watchdog found and has not been told about, and scans finished in the last
 * three days. Nothing here is made up: an account with neither gets an empty feed.
 */
export async function GET() {
  try {
    const u = await getAuthenticatedUser();
    const [scans, mine, merges] = await Promise.all([
      db.gridScan.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, take: 600, select: { id: true, targetBusiness: true, keyword: true, city: true, stateCode: true, gridSize: true, status: true, solv: true, createdAt: true, completedAt: true } }),
      u.role === 'ADMIN' ? Promise.resolve(null) : paidLocations(u.id).then((m) => [...m.keys()]).catch(() => [] as string[]),
      clientMerges(u.id),
    ]);
    const clients = new Map<string, { key: string; name: string; place: string; scans: number; last: Date }>();
    for (const s of scans) {
      const name = clientName(s.targetBusiness, merges);
      const key = clientKey(name);
      const c = clients.get(key);
      if (c) c.scans++;
      else clients.set(key, { key, name, place: [s.city, s.stateCode].filter(Boolean).join(', '), scans: 1, last: s.createdAt });
    }
    const drifts = mine && !mine.length ? [] : await db.gbpDrift.findMany({ where: { status: 'OPEN', ...(mine ? { locationId: { in: mine } } : {}) }, orderBy: { foundAt: 'desc' }, take: 8 });
    const since = Date.now() - 3 * 86400000;
    const alerts = [
      ...drifts.map((d) => ({ id: 'c_' + d.id, kind: 'change' as const, client: d.title ?? 'A listing', title: d.label + ' was changed on Google', detail: `Was “${d.was.slice(0, 70)}”, now “${d.now.slice(0, 70)}”.`, at: d.foundAt.toISOString(), href: '/profiles?tab=changes' })),
      ...scans.filter((s) => (s.status === 'COMPLETED' || s.status === 'PARTIAL') && s.completedAt && s.completedAt.getTime() > since).slice(0, 8)
        .map((s) => ({ id: 's_' + s.id, kind: 'scan' as const, client: s.targetBusiness, title: `${s.gridSize}×${s.gridSize} scan finished`, detail: `“${s.keyword}”` + (typeof s.solv === 'number' ? ` · share of local voice ${Math.round(s.solv)}%` : ''), at: s.completedAt!.toISOString(), href: '/scans/' + s.id })),
    ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
    return Response.json({ clients: [...clients.values()].slice(0, 200), alerts });
  } catch {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
}
