import { db } from '@stakeout/db';
import { carrierFallbackMode, hubCooldownKey, planChromeMarket, skipUnavailableHubs, withCarrierFallback, type MobilePoint } from '@stakeout/core/mobileTargets';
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

// Re-read on each fallback attempt so switching this off needs no deployment.
export async function carrierAccess(pin: Pick<MobilePoint, 'stateCode'> & { scanId: string }) {
  const r = redis();
  try {
    const [ttl, setting] = await Promise.all([
      r.ttl('stakeout:voidmob:carrier-fallback:' + pin.scanId),
      r.get('stakeout:voidmob:verified-us-fallback'),
    ]);
    return carrierFallbackMode(pin.stateCode, ttl, setting);
  } catch {
    return 'off' as const;
  }
}

/** Only called after DuoPlus refuses a hub update and its transport checks.
 * NX prevents competing phones from extending the five-minute window. */
export async function noteHubRefusal(target: {rung:string; place?:string}) {
  const key = hubCooldownKey(target);
  if (key) await redis().set(key, 'unavailable', 'EX', 300, 'NX').catch(() => null);
}

export async function chromeMobilePlan(pin: MobilePoint & { scanId: string }, allowCarrier = true) {
  const plan = await planForPin(pin, () => prepareMobileGrid(pin.scanId));
  if (!allowCarrier) return plan;
  const mode = await carrierAccess(pin);
  if (mode === 'off') return plan;
  const choices = withCarrierFallback(plan, pin.stateCode, await voidmobGeo.mobileAsns(), mode);
  return skipUnavailableHubs(choices, keys => redis().mget(...keys));
}
