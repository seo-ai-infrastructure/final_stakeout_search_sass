import { regionMatchesState } from '@stakeout/core/proxySeller';
import type { MobileArea } from '@stakeout/core/mobileTargets';

type GeoNode = { name: string; count: number; id: number | null };
type Entry = { expires: number; result: Promise<GeoNode[] | null> };

/** One country lookup and one per relevant region per five-minute inventory window.
 * null means unknown (use the offline plan). An advertised zero is authoritative. */
export function geoReader(request: typeof fetch) {
  const cache = new Map<string, Entry>();
  let credential = '';
  let backoff = 0;

  function read(key: string, region = ''): Promise<GeoNode[] | null> {
    if (key !== credential) {
      cache.clear();
      credential = key;
      backoff = 0;
    }
    const now = Date.now();
    const hit = cache.get(region);
    if (hit && hit.expires > now) return hit.result;
    if (now < backoff) return Promise.resolve(null);
    const params = new URLSearchParams({ country: 'us' });
    if (region) params.set('region', region);
    const result = (async () => {
      try {
        const res = await request('https://dashboard.voidmob.com/api/v1/geo?' + params, {
          headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(5000), redirect: 'error',
        });
        if (res.status === 429 && key === credential) {
          const seconds = Number(res.headers.get('retry-after'));
          backoff = Date.now() + 1000 * (seconds > 0 && Number.isFinite(seconds) ? seconds : 60);
        }
        if (!res.ok) return null;
        const body = await res.json() as { success?: boolean; data?: { cities?: unknown; regions?: unknown } };
        const rows = region ? body.data?.cities : body.data?.regions;
        if (body.success === false || !Array.isArray(rows)) return null;
        const nodes: GeoNode[] = [];
        for (const row of rows) {
          if (typeof row?.name !== 'string' || !row.name.trim() || !Number.isSafeInteger(row.available_nodes) || row.available_nodes < 0) continue;
          const id = /^\d+$/.test(String(row.sd_id)) ? Number(row.sd_id) : 0;
          nodes.push({ name: row.name.trim(), count: row.available_nodes, id: Number.isSafeInteger(id) && id > 0 ? id : null });
        }
        return rows.length && !nodes.length ? null : nodes;
      } catch { return null; }
    })();
    const entry = { expires: now + 300_000, result };
    cache.set(region, entry);
    void result.then(rows => { if (!rows) entry.expires = Date.now() + 30_000; });
    return result;
  }

  return async (states: string[], key = process.env.VOIDMOB_API_KEY?.trim()): Promise<MobileArea[]> => {
    if (!key) return [];
    const regions = await read(key);
    if (!regions) return [];
    const areas: MobileArea[] = [];
    await Promise.all([...new Set(states)].map(async state => {
      const region = regions.find(r => regionMatchesState(r.name, state));
      if (!region) return;
      const cities = region.count ? await read(key, region.name) : [];
      areas.push({ state, nodes: region.count, sdId: region.id, cities });
    }));
    return areas;
  };
}

export const voidmobGeo = geoReader((url, init) => fetch(url, init));
