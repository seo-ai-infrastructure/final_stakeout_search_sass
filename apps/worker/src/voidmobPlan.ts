import { db } from '@stakeout/db';
import { closestMobileHubs } from '@stakeout/core/voidmob';
import { mobileTargets, targetStates, type MobilePoint } from '@stakeout/core/mobileTargets';
import { voidmobGeo } from './voidmobGeo';

// The grid is immutable. Share one read across concurrent phone leases and discard old grids.
const grids = new Map<string, { until: number; points: Promise<MobilePoint[]> }>();

function gridMarkets(scanId: string) {
  return db.gridPin.findMany({
    where: { scanId }, select: { lat: true, lng: true, stateCode: true, city: true, zip: true },
  });
}

/** Read-only planning. No device allocation, Flex credentials or search request. */
export function prepareMobileGrid(scanId: string) {
  const now = Date.now();
  for (const [id, entry] of grids) if (entry.until <= now) grids.delete(id);
  const hit = grids.get(scanId);
  if (hit) return hit.points;
  const points = gridMarkets(scanId).catch(() => {
    const entry = grids.get(scanId);
    if (entry) entry.until = Date.now() + 30_000;
    console.warn('[voidmob-geo]', scanId, 'grid unavailable, using the individual pin');
    return [];
  });
  grids.set(scanId, { points, until: now + 300_000 });
  void points.then(async grid => {
    const states = [...new Set(grid.map(p => p.stateCode))].sort().slice(0, 3);
    if (!states.length) return;
    const areas = await voidmobGeo(states);
    const priority = new Map<string, number>();
    for (const pin of grid) {
      const hubs = closestMobileHubs(pin);
      const relevant = targetStates(pin, grid, hubs);
      const first = mobileTargets(pin, grid, areas.filter(a => relevant.includes(a.state)), hubs)[0];
      const key = first?.place ?? 'unavailable';
      priority.set(key, (priority.get(key) ?? 0) + 1);
    }
    console.info('[voidmob-geo]', scanId, 'inventory', areas.map(a =>
      a.state + '=' + (a.cities?.filter(c => c.count > 0).length ?? 'unknown') + ' cities/' + a.nodes + ' nodes').join(',') || 'unknown',
      'grid preview', JSON.stringify(Object.fromEntries([...priority].slice(0, 12))));
  }).catch(() => console.warn('[voidmob-geo]', scanId, 'inventory preview unavailable'));
  return points;
}

export async function chromeMobilePlan(pin: MobilePoint & { scanId: string }) {
  const grid = await prepareMobileGrid(pin.scanId);
  const hubs = closestMobileHubs(pin, { crossState: true });
  const areas = await voidmobGeo(targetStates(pin, grid, hubs));
  return mobileTargets(pin, grid, areas, hubs);
}
