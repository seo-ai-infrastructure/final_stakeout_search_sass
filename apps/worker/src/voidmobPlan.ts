import { db } from '@stakeout/db';
import { planChromeMarket, withCarrierFallback, type MobilePoint } from '@stakeout/core/mobileTargets';
import { redis } from '@stakeout/core/redis';
import { voidmobGeo } from './voidmobGeo';

const planForPin = (pin: MobilePoint, grid: () => Promise<MobilePoint[]>) =>
  planChromeMarket(pin, grid, voidmobGeo, process.env.MOBILE_CROSS_STATE !== 'false');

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
    if (!grid.length) return;
    const plans = await Promise.all(grid.map(pin => planForPin(pin, () => points)));
    const priority = new Map<string, number>();
    for (const [first] of plans) {
      const key = first ? first.rung + ' ' + first.place : 'unavailable';
      priority.set(key, (priority.get(key) ?? 0) + 1);
    }
    const km = plans.flatMap(([t]) => t?.targetDistanceKm == null ? [] : [t.targetDistanceKm]);
    console.info('[voidmob-geo]', scanId, 'grid preview', km.length ? Math.min(...km) + '-' + Math.max(...km) + ' km' : '',
      JSON.stringify(Object.fromEntries([...priority].slice(0, 12))));
  }).catch(() => console.warn('[voidmob-geo]', scanId, 'inventory preview unavailable'));
  return points;
}

export async function carrierFallbackEnabled(scanId: string) {
  // Only expiring per-scan grants are valid. A missing key or read failure
  // leaves ordinary city routing unchanged.
  const ttl = await redis().ttl('stakeout:voidmob:carrier-fallback:' + scanId).catch(() => -1);
  return ttl > 0 && ttl <= 21600;
}

export async function chromeMobilePlan(pin: MobilePoint & { scanId: string }) {
  const plan = await planForPin(pin, () => prepareMobileGrid(pin.scanId));
  if (!await carrierFallbackEnabled(pin.scanId)) return plan;
  return withCarrierFallback(plan, pin.stateCode, await voidmobGeo.mobileAsns());
}
