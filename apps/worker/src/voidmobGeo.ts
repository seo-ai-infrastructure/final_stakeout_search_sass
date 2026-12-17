import { regionMatchesState, US_STATE_NAMES } from '@stakeout/core/proxySeller';
import type { MobileArea } from '@stakeout/core/mobileTargets';

type GeoNode = { name: string; count: number | null; id: number | null };
type Entry = { expires: number; result: Promise<GeoNode[] | null> };

function integer(value: unknown) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** Keep diagnostics independent of the response body. No auth headers or raw provider
 * values are logged. Accept the geo envelope, or an array of rows under data. */
function parseGeo(body: unknown, kind: 'countries' | 'regions' | 'cities') {
  const envelope = body as { success?: boolean; data?: unknown } | null;
  const data = envelope?.data ?? body;
  const rows = Array.isArray(data) ? data : (data as Record<string, unknown> | null)?.[kind];
  if (envelope?.success === false || !Array.isArray(rows)) {
    console.warn('[voidmob-geo]', kind, 'unexpected response', typeof data);
    return null;
  }
  const nodes: GeoNode[] = [];
  for (const row of rows) {
    const name = kind === 'countries' ? row?.code : row?.name ?? row?.[kind === 'cities' ? 'city' : 'region'];
    if (typeof name !== 'string' || !name.trim()) continue;
    const count = integer(row.available_nodes);
    // A region name or subdivision ID can still support a city lookup.
    // Only explicit positive counts qualify a city for routing.
    if (kind === 'cities' && count === null) continue;
    nodes.push({ name: name.trim(), count, id: integer(row.sd_id) || null });
  }
  if (rows.length && !nodes.length) {
    console.warn('[voidmob-geo]', kind, 'no readable rows', rows.length,
      'name type', typeof rows[0]?.name, 'count type', typeof rows[0]?.available_nodes);
    return null;
  }
  return nodes;
}

/** One country lookup and one per relevant region per five-minute inventory window.
 * null means unknown (use the offline plan). An advertised zero is authoritative. */
export function geoReader(request: typeof fetch) {
  const cache = new Map<string, Entry>();
  let credential = '';
  let backoff = 0;

  function read(key: string, country: 'us' | 'US' | '', region = ''): Promise<GeoNode[] | null> {
    if (key !== credential) {
      cache.clear();
      credential = key;
      backoff = 0;
    }
    const now = Date.now();
    const lookup = country + ':' + region;
    const hit = cache.get(lookup);
    if (hit && hit.expires > now) return hit.result;
    if (now < backoff) return Promise.resolve(null);
    const params = new URLSearchParams(country ? { country } : {});
    if (region) params.set('region', region);
    const kind = region ? 'cities' : country ? 'regions' : 'countries';
    const result = (async () => {
      try {
        const res = await request('https://dashboard.voidmob.com/api/v1/geo' + (country ? '?' + params : ''), {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }, signal: AbortSignal.timeout(5000), redirect: 'error',
        });
        if (res.status === 429 && key === credential) {
          const seconds = Number(res.headers.get('retry-after'));
          backoff = Date.now() + 1000 * (seconds > 0 && Number.isFinite(seconds) ? seconds : 60);
        }
        if (!res.ok) {
          console.warn('[voidmob-geo]', kind, 'HTTP', res.status);
          return null;
        }
        const rows = parseGeo(await res.json(), kind);
        if (rows) {
          const us = kind === 'countries' ? rows.find(r => r.name.toLowerCase() === 'us') : null;
          console.info('[voidmob-geo]', kind, country || 'global', rows.length, 'rows',
            kind === 'countries' ? 'US nodes=' + (us?.count ?? 'unknown') : 'with capacity=' + rows.filter(r => r.count).length);
        }
        return rows;
      } catch (e) {
        console.warn('[voidmob-geo]', kind, e instanceof SyntaxError ? 'invalid JSON' :
          e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'request failed');
        return null;
      }
    })();
    const entry = { expires: now + 300_000, result };
    cache.set(lookup, entry);
    void result.then(rows => { if (!rows) entry.expires = Date.now() + 30_000; });
    return result;
  }

  return async (states: string[], key = process.env.VOIDMOB_API_KEY?.trim()): Promise<MobileArea[]> => {
    if (!key || !states.length) return [];
    const regions = await read(key, 'us');
    if (!regions) return [];
    const areas: MobileArea[] = [];
    await Promise.all([...new Set(states)].map(async state => {
      const matches = (r: GeoNode) => regionMatchesState(r.name, state) || r.name.toUpperCase() === 'US-' + state;
      let region = regions.find(matches);
      let country: 'us' | 'US' = 'us';
      if (!region) {
        // Check country-wide supply before retrying an empty state directory.
        // Use the documented lowercase lookup first. Accept an alternate spelling
        // only when it yields a matching state, never override reported zeroes.
        const countries = await read(key, '');
        const us = countries?.find(r => r.name.toLowerCase() === 'us');
        if (us?.count === 0) {
          areas.push({state, nodes:0, sdId:null, cities:[]});
          return;
        }
        const alternate = (await read(key, 'US'))?.find(matches);
        if (alternate) {
          country = 'US';
          region = alternate;
        }
      }
      // Some region directories omit a state. Ask for its cities by the canonical
      // name before falling back. Never guess a numeric subdivision.
      const name = region?.name ?? US_STATE_NAMES[state];
      if (!name) return;
      let rows = region?.count === 0 ? [] : await read(key, country, name);
      if (rows?.length === 0 && region?.count !== 0 && country === 'us') {
        rows = await read(key, 'US', name);
      }
      const cities = rows?.map(c => ({ name: c.name, count: c.count! })) ?? null;
      const nodes = region?.count ?? cities?.reduce((n, c) => n + c.count, 0);
      if (nodes == null || (!region && !cities?.length)) return;
      areas.push({ state, nodes, sdId: region?.id ?? null, cities });
    }));
    return areas;
  };
}

export const voidmobGeo = geoReader((url, init) => fetch(url, init));
