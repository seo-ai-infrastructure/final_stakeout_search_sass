import { regionMatchesState, US_STATE_NAMES } from '@stakeout/core/proxySeller';
import { possibleMobileAsn } from '@stakeout/core/proxyGate';
import type { MobileArea } from '@stakeout/core/mobileTargets';

type GeoNode = { name: string; count: number | null; id: number | null };
type Entry = { expires: number; result: Promise<GeoNode[] | null> };

const matchesState = (region: GeoNode, state: string) =>
  regionMatchesState(region.name, state) || region.name.toUpperCase() === 'US-' + state;
const liveStates = (regions: GeoNode[]) => Object.keys(US_STATE_NAMES)
  .filter(state => regions.some(r => r.count && matchesState(r, state)));

function integer(value: unknown) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** Keep diagnostics independent of the response body. No auth headers or raw provider
 * values are logged. Accept the geo envelope, or an array of rows under data. */
function parseGeo(body: unknown, kind: 'countries' | 'regions' | 'cities' | 'isps' | 'carriers') {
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
    nodes.push({ name: name.trim(), count, id: integer(kind === 'carriers' ? row.asn : row.sd_id) || null });
  }
  if (rows.length && !nodes.length) {
    console.warn('[voidmob-geo]', kind, 'no readable rows', rows.length,
      'name type', typeof rows[0]?.name, 'count type', typeof rows[0]?.available_nodes);
    return null;
  }
  // A dropped row could be the only usable carrier in the country.
  if (kind === 'carriers' && nodes.length !== rows.length) return null;
  return nodes;
}

/** One country lookup and one per relevant region per five-minute inventory window.
 * null means unknown (use the offline plan). An advertised zero is authoritative. */
export function geoReader(request: typeof fetch) {
  const cache = new Map<string, Entry>();
  let credential = '';
  let backoff = 0;
  let ispReads: number[] = [];

  function read(key: string, country: 'us' | 'US' | '', region = '', city = '', carriers = false): Promise<GeoNode[] | null> {
    if (key !== credential) {
      cache.clear();
      credential = key;
      backoff = 0;
    }
    const now = Date.now();
    const lookup = JSON.stringify([country, region, city, carriers]);
    const hit = cache.get(lookup);
    if (hit && hit.expires > now) return hit.result;
    if (now < backoff) return Promise.resolve(null);
    const params = new URLSearchParams(country ? { country } : {});
    if (region) params.set('region', region);
    if (city) {
      // Leave room for country, region and package reads under the shared quota.
      ispReads = ispReads.filter(t => t > now - 60000);
      if (ispReads.length >= 16) return Promise.resolve(null);
      ispReads.push(now);
      params.set('city',city);
    }
    const kind = carriers ? 'carriers' : city ? 'isps' : region ? 'cities' : country ? 'regions' : 'countries';
    const result = (async () => {
      try {
        const res = await request('https://dashboard.voidmob.com/api/v1/geo' + (carriers ? '/carriers' : '') + (country ? '?' + params : ''), {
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
          if (kind === 'carriers') {
            const live = rows.filter(r => r.count && r.id);
            const candidates = live.filter(r => possibleMobileAsn(r.id!));
            console.info('[voidmob-carriers] US', live.length, 'live entries, candidate ASNs',
              candidates.map(c => c.id + '=' + c.count).join(',') || 'none',
              'unknown entries', rows.filter(r => !r.id || r.count === null).length);
          }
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

  // The state-only Flex selector needs one live, unambiguous subdivision.
  // Reuse the cached country directory without launching city or ISP reads.
  const subdivision = async (state: string, key = process.env.VOIDMOB_API_KEY?.trim()): Promise<number | null> => {
    if (!key || !Object.hasOwn(US_STATE_NAMES, state)) return null;
    const regions = await read(key, 'us');
    if (!regions || key !== credential) return null;
    const matches = regions.filter(r => matchesState(r, state));
    if (matches.length !== 1) return null;
    const region = matches[0];
    if (!region.count || !region.id || regions.some(r => r !== region && r.id === region.id)) return null;
    return region.id;
  };

  const forStates = async (states: string[], key = process.env.VOIDMOB_API_KEY?.trim()): Promise<MobileArea[]> => {
    if (!key || !states.length) return [];
    const regions = await read(key, 'us');
    if (!regions) return [];
    const areas: MobileArea[] = [];
    await Promise.all([...new Set(states)].map(async state => {
      const matches = (r: GeoNode) => matchesState(r, state);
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
      // A populated US directory which omits this state plus an empty direct
      // lookup means no advertised supply. A failed read is still unknown.
      if (nodes == null || (!region && !cities?.length && !liveStates(regions).length)) return;
      areas.push({ state, nodes, sdId: region?.id ?? null, cities });
    }));
    return areas;
  };

  // Only look beyond the grid when its local plan is empty. Query states with
  // advertised supply, sharing cached results across concurrent planning calls.
  const loadMarkets = async (key: string): Promise<MobileArea[]> => {
    const regions = await read(key, 'us');
    if (!regions?.length || key !== credential) return [];
    const countries = await read(key, '');
    if (countries?.some(r => r.name.toLowerCase() === 'us' && r.count === 0)) return [];
    const states = liveStates(regions);
    const covered: MobileArea[] = [];
    for (let i = 0; i < states.length && key === credential; i += 4) {
      const areas = await forStates(states.slice(i, i + 4), key);
      covered.push(...areas.filter(a => a.nodes > 0 && a.cities?.some(c => c.count > 0)));
    }
    return covered;
  };
  let loading: { key: string; result: Promise<MobileArea[]> } | null = null;
  const advertised = (key = process.env.VOIDMOB_API_KEY?.trim()): Promise<MobileArea[]> => {
    if (!key) return Promise.resolve([]);
    if (loading?.key === key) return loading.result;
    const result = loadMarkets(key).finally(() => {
      if (loading?.result === result) loading = null;
    });
    loading = {key, result};
    return result;
  };
  // null means unknown. Only a complete catalog can rule out an entire market.
  // City ISP names are hints. Where they cannot be matched, still constrain the
  // login to live US candidates and require independent proof on the phone.
  const mobileAsns = async (state?: string, city?: string, key = process.env.VOIDMOB_API_KEY?.trim()) => {
    if (!key) return null;
    const carriers = await read(key, 'us', '', '', true);
    if (!carriers?.length || key !== credential || carriers.some(c => !c.id || c.count === null)) return null;
    const eligible = carriers.filter(c => c.count && possibleMobileAsn(c.id!));
    const ids = (rows: GeoNode[]) => [...new Set(rows.map(c => c.id!))];
    const region = state && US_STATE_NAMES[state];
    if (!eligible.length || !region || !city) return ids(eligible);
    const isps = await read(key, 'us', region, city);
    if (key !== credential) return null;
    if (!isps?.length || isps.some(r => r.count === null)) return ids(eligible);
    const live = isps.filter(r => r.count);
    const names = new Set(live.map(r => r.name.toLowerCase()));
    const matched = eligible.filter(c => names.has(c.name.toLowerCase()));
    const unknown = live.some(isp => !carriers.some(c => c.name.toLowerCase() === isp.name.toLowerCase()));
    return ids(unknown ? [...matched, ...eligible] : matched);
  };
  return Object.assign(forStates, { advertised, mobileAsns, subdivision });
}

export const voidmobGeo = geoReader((url, init) => fetch(url, init));
