/**
 * VoidMob's list of phones online in a country, read in one call and kept in memory for 15 minutes (VoidMob
 * refreshes it about that often). When it cannot be read, the last good one is used for up to six
 * hours; with none at all, null, and the older plan is used.
 */
import { parseInventory, type Inventory } from '@stakeout/core/mobileInventory';
import { isUk } from '@stakeout/core/ukPlaces';

const FRESH_MS = 15 * 60_000;
const KEEP_MS = 6 * 3600_000;
const RETRY_MS = 60_000;

export function inventoryReader(request: typeof fetch, now: () => number = Date.now, country: 'us' | 'gb' = 'us') {
  let good: { live: Inventory; at: number; key: string } | null = null;
  let retryAt = 0;
  let reading: Promise<void> | null = null;

  async function read(key: string) {
    let wait = RETRY_MS;
    try {
      const res = await request('https://dashboard.voidmob.com/api/v1/geo/tree?country=' + country, {
        headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000), redirect: 'error',
      });
      if (res.status === 429) wait = Math.max(wait, 1000 * (Number(res.headers.get('retry-after')) || 0));
      const live = res.ok ? parseInventory(await res.json(), country) : null;
      if (live) {
        good = { live, at: now(), key };
        retryAt = 0;
        console.info('[voidmob-live]', ...(country === 'us' ? [] : [country.toUpperCase() + ':']), live.cities.length, 'cities with 5 or more phones in', new Set(live.cities.map((c) => c.state)).size, 'states ·',
          'no position for', live.cities.filter((c) => !c.at).length, '· carriers', live.carriers.map((c) => c.asn + '=' + c.phones).join(',') || 'none', '· counted', live.updatedAt ?? 'unknown');
        return;
      }
      console.warn('[voidmob-live] list not usable: HTTP', res.status);
    } catch (e) {
      // Never the message: it can hold the request.
      console.warn('[voidmob-live] list not read:', e instanceof SyntaxError ? 'invalid JSON' : e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'request failed');
    }
    retryAt = now() + wait;
  }

  return async (key = process.env.VOIDMOB_API_KEY?.trim()): Promise<Inventory | null> => {
    if (!key) return null;
    if (good && good.key !== key) { good = null; retryAt = 0; }
    if (!(good && now() - good.at < FRESH_MS) && now() >= retryAt) await (reading ??= read(key).finally(() => { reading = null; }));
    return good && now() - good.at < KEEP_MS ? good.live : null;
  };
}

const us = inventoryReader((url, init) => fetch(url, init));
const gb = inventoryReader((url, init) => fetch(url, init), Date.now, 'gb');
/** The list for a point's country. */
export const voidmobInventory = (stateCode?: string) => (isUk(stateCode) ? gb() : us());
