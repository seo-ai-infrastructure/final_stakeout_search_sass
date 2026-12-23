/**
 * Proxy-Seller residential LISTS: one login per (market, ISP), created before a
 * grid runs and reused by every later scan in that market.
 *
 *   scan created → resolveMarket(city, state) → ensureList() per chosen ISP
 *   worker       → pin's ISP → its list → phone's DuoPlus proxy record
 *
 * Proxy-Seller puts the API key in the URL path, so URLs are never logged here.
 */
import { cityCoords } from './grid';
import { db, type ProxyList } from '@stakeout/db';
import { InputError } from './grid';
import { listsToRelease } from './idleProxy';
import {
  extractGeoRows,
  listRotation,
  matchMarket,
  parseProxyLines,
  type GeoRow,
  type Market,
  marketKey,
  listTries,
  nearestLists,
  readPackage,
} from './proxyGeo';
export * from './proxyGeo';

const BASE = 'https://proxy-seller.com/personal/api/v2/';

/**
 * Proxy-Seller is retired: every phone search runs on VoidMob mobile data. Off in code, not by
 * leaving out the key, so a PROXY_SELLER_API_KEY still set somewhere can't bring it back: on
 * 22 Dec 2026 its package had ended and admin test points stopped with PROXY_SELLER_ERROR.
 */
export const listsEnabled = (): boolean => false;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function psCall(path: string, body?: unknown, expectText = false, method?: 'DELETE'): Promise<any> {
  const key = process.env.PROXY_SELLER_API_KEY?.trim();
  if (!key) throw new Error('PROXY_SELLER_API_KEY_MISSING');
  const endpoint = path.split('?')[0];
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(BASE + key + '/' + path, {
        method: method ?? (body === undefined ? 'GET' : 'POST'),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(60000),
      });
    } catch {
      throw new Error('PROXY_SELLER_UNREACHABLE ' + endpoint);
    }
    const raw = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(raw);
    } catch {
      if (expectText && res.ok) return raw;
    }
    const errors: { message?: string }[] = data?.errors ?? [];
    // Business errors come back as HTTP 200 with errors[] filled in.
    if (errors.some((e) => /request limit/i.test(e.message ?? '')) && attempt < 3) {
      await pause(2000 * (attempt + 1));
      continue;
    }
    if (!res.ok || errors.length || data?.status === 'error')
      throw new Error('PROXY_SELLER_ERROR ' + endpoint + ' ' + errors.map((e) => e.message).join('; ').slice(0, 200));
    return data;
  }
}

let geoCache: { at: number; rows: GeoRow[] } | null = null;
async function geoRows() {
  if (geoCache && Date.now() - geoCache.at < 86400000) return geoCache.rows;
  const rows = extractGeoRows(await psCall('resident/geo'));
  if (!rows.length) throw new Error('PROXY_SELLER_GEO_UNREADABLE');
  geoCache = { at: Date.now(), rows };
  return rows;
}

/** Market for a city, cached in the database for 7 days so most scans skip the GEO download. */
/** The residential package's traffic, in bytes: what was bought, used and left (Proxy-Seller resident/package). */
export async function residentPackage() {
  return readPackage(await psCall('resident/package'));
}

export async function resolveMarket(city: string, stateCode: string): Promise<Market> {
  const key = marketKey(city, stateCode);
  const cached = await db.proxyMarket.findUnique({ where: { key } });
  // A place saved as state-wide is looked at again: it may now resolve to its nearest covered city.
  if (cached && cached.level !== 'region' && Date.now() - +cached.refreshedAt < 7 * 86400000)
    return { country: 'US', region: cached.region, city: cached.city, level: cached.level as Market['level'], isps: cached.isps as string[] };
  const m = matchMarket(await geoRows(), city, stateCode, cityCoords);
  if (!m) throw new InputError('Residential proxies are not available in ' + stateCode + ' yet.', 422);
  await db.proxyMarket.upsert({
    where: { key },
    create: { key, region: m.region, city: m.city, level: m.level, isps: m.isps },
    update: { region: m.region, city: m.city, level: m.level, isps: m.isps, refreshedAt: new Date() },
  });
  return m;
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

/**
 * Returns the stored list for (market, ISP, rotation), creating it at Proxy-Seller
 * the first time. isp = '' means any ISP in the market.
 */
async function ensureList(m: Pick<Market, 'region' | 'city'>, isp: string, rotation = listRotation()) {
  const where = { region_city_isp_rotation: { region: m.region, city: m.city, isp, rotation } };
  const existing = await db.proxyList.findUnique({ where });
  // Marked as just used, so the idle clean-up never deletes a list a scan is being prepared with.
  if (existing) return db.proxyList.update({ where: { id: existing.id }, data: { lastUsedAt: new Date() } });
  const created = await psCall('resident/list/add', {
    title: ['stakeout', 'US', m.region, m.city || '*', isp || '*', 'r' + rotation].join('|').slice(0, 120),
    whitelist: '',
    geo: { country: 'US', region: m.region, city: m.city, isp },
    export: { ports: Number(process.env.PROXY_LIST_PORTS ?? 50), ext: 'txt' },
    rotation,
  });
  const id = Number(created?.data?.id);
  if (!id) throw new Error('PROXY_SELLER_LIST_NOT_CREATED');
  const fmt = encodeURIComponent('%ip%:%port%:%login%:%password%');
  const endpoints = parseProxyLines(String(await psCall(`proxy/download/resident?ext=${fmt}&listId=${id}`, undefined, true)));
  if (!endpoints.length) throw new Error('PROXY_SELLER_LIST_EMPTY');
  try {
    return await db.proxyList.upsert({
      where,
      create: {
        psListId: id,
        region: m.region,
        city: m.city,
        isp,
        rotation,
        host: endpoints[0].host,
        login: endpoints[0].login,
        password: endpoints[0].password,
        ports: endpoints.map((e) => e.port),
      },
      update: {},
    });
  } catch (e) {
    // The same list was saved a moment ago by another point: use that one, and delete the one
    // just made at Proxy-Seller so it is not left behind unused.
    const theirs = await db.proxyList.findUnique({ where });
    if (!theirs) throw e;
    await psCall('resident/list/delete', { id }, false, 'DELETE').catch(() => {});
    return theirs;
  }
}

/**
 * Prepares every list a scan needs BEFORE its grid runs: one per chosen ISP, plus
 * an any-ISP list for the city as the fallback when an ISP has no IPs available.
 */
async function prepareScanProxies(city: string, stateCode: string, isps: string[]) {
  const m = await resolveMarket(city, stateCode);
  const unknown = isps.filter((i) => !m.isps.includes(i));
  if (unknown.length)
    throw new InputError('Not available in this market: ' + unknown.join(', ') + '. Choose from the ISP list.', 422);
  try {
    for (const isp of isps) await ensureList(m, isp);
    await ensureList(m, '');
  } catch (e) {
    // The provider lists the town but refuses a proxy list for it ("Invalid city ISO code"): the
    // scan uses the whole state's addresses instead of being turned away.
    if (!m.city || !/invalid city/i.test(e instanceof Error ? e.message : '')) throw e;
    console.warn('[proxy] the provider refused a list for', m.city + ',', m.region, '- using the whole state');
    const wide = { ...m, city: '', level: 'region' as Market['level'] };
    for (const isp of isps) await ensureList(wide, isp);
    await ensureList(wide, '');
    return wide;
  }
  // Any address in the state, kept ready as the last resort for every scan: a small town's own
  // list can have only a handful of real IPs behind its ports, and a large or doubled-up scan
  // uses them all up (each IP is capped per hour). Its points then fall back to this list.
  if (m.city) await ensureList({ region: m.region, city: '' }, '');
  return m;
}

/** Lists to try for a pin, most specific first. */
/**
 * Before a grid is queued: lists for the centre city (validating the chosen
 * ISPs there), then for every other city the grid's points fall in, so each
 * point can search from its own city. A place Proxy-Seller only covers at
 * state level, or doesn't cover, simply keeps using the centre city's lists.
 */
export async function prepareGridProxies(
  center: { city: string; stateCode: string },
  places: { city: string; stateCode: string }[],
  isps: string[],
) {
  const market = await prepareScanProxies(center.city, center.stateCode, isps);
  const seen = new Set([marketKey(center.city, center.stateCode)]);
  const cities = [market.city || market.region];
  for (const p of places) {
    const key = marketKey(p.city, p.stateCode);
    if (seen.has(key) || seen.size > 25) continue; // a very wide grid caps the extra lists
    seen.add(key);
    try {
      const m = await resolveMarket(p.city, p.stateCode);
      if (m.level !== 'city' || (m.region === market.region && m.city === market.city)) continue;
      for (const isp of isps) if (m.isps.includes(isp)) await ensureList(m, isp);
      await ensureList(m, '');
      cities.push(m.city);
    } catch {
      // That place keeps using the centre city's lists.
    }
  }
  return { market, cities };
}

/** List creations in progress, so points arriving together make one list, not one each. */
const listsInFlight = new Map<string, Promise<Awaited<ReturnType<typeof ensureList>> | null>>();
function sharedList(m: { region: string; city: string }, isp: string, rotation: number) {
  const key = [m.region, m.city, isp, rotation].join('|');
  let p = listsInFlight.get(key);
  if (!p) {
    p = ensureList(m, isp, rotation)
      .catch((e) => {
        console.warn('[proxy] could not create the list for', m.region, m.city || '(whole state)', isp || '*', (e as Error).message);
        return null;
      })
      .finally(() => listsInFlight.delete(key));
    listsInFlight.set(key, p);
  }
  return p;
}
const wideList = (region: string, rotation: number) => sharedList({ region, city: '' }, '', rotation);

/** The saved lists a grid point uses, best first (see listTries for the order). */
export async function listsForPin(
  scan: { proxyRegion: string | null; proxyCity: string | null },
  pin: { isp?: string | null; city?: string | null; stateCode?: string | null; lat?: number | null; lng?: number | null },
) {
  if (!scan.proxyRegion) return [];
  const rotation = listRotation();
  const center = { region: scan.proxyRegion, city: scan.proxyCity ?? '' };
  let local: { region: string; city: string } | null = null;
  if (pin.city && pin.stateCode) {
    const m = await db.proxyMarket.findUnique({ where: { key: marketKey(pin.city, pin.stateCode) } });
    if (m && m.level === 'city') local = { region: m.region, city: m.city };
  }
  const lists: ProxyList[] = [];
  for (const t of listTries(center, local, pin.isp ?? '')) {
    const found = await db.proxyList.findUnique({ where: { region_city_isp_rotation: { ...t, rotation } } });
    if (found) lists.push(found);
  }
  if (!lists.length) {
    // Lists are deleted while no scan runs (see releaseIdleProxyLists), so a re-run or a scan that
    // started around that moment finds none: it makes them again, the point's own town first, then
    // the centre city (its chosen ISP, then any). Points arriving together share each new list.
    const sameAsCentre = local && local.region === center.region && local.city === center.city;
    const places = local && !sameAsCentre ? [local, center] : [center];
    for (const [n, place] of places.entries())
      for (const isp of n === places.length - 1 && pin.isp ? [pin.isp, ''] : ['']) {
        const made = await sharedList(place, isp, rotation);
        if (made && !lists.some((l) => l.id === made.id)) lists.push(made);
      }
  }
  // Then the neighbouring towns' lists (already made for this grid or another scan nearby), nearest
  // to the point first: a local address from the next town over beats one from across the state.
  if (lists.length && pin.stateCode && typeof pin.lat === 'number' && typeof pin.lng === 'number') {
    const others = await db.proxyList.findMany({ where: { region: center.region, isp: '', rotation, NOT: { city: '' } } });
    const near = nearestLists(others.filter((l) => !lists.some((x) => x.id === l.id)), { lat: pin.lat, lng: pin.lng }, (city) => cityCoords(city, pin.stateCode!));
    lists.push(...near);
  }
  // Last resort, when it was prepared (the scan's city is not covered, so it borrows the nearest
  // one): any address in the state, tried only after every city list has failed.
  if (center.city) {
    const found = await db.proxyList.findUnique({ where: { region_city_isp_rotation: { region: center.region, city: '', isp: '', rotation } } });
    // A scan queued before this list was kept for every scan (or after it was deleted as idle) gets it now.
    const wide = found ?? (lists.length ? await wideList(center.region, rotation) : null);
    if (wide && !lists.some((l) => l.id === wide.id)) lists.push(wide);
  }
  return lists;
}

/**
 * Proxy-Seller bills bandwidth whenever a phone still points at a list, even while idle. Phones
 * move to their own idle proxy between points (the worker's idleProxy), and this is the backstop:
 * a list no open scan needs is deleted 3 minutes after its last use (PROXY_LIST_KEEP_MINUTES; see
 * listsToRelease), in Proxy-Seller and here, so nothing can stay on it. A running mobile scan with a
 * home-internet town keeps that town's lists too: the phones the unlimited lines can't take use
 * them (overflowTown.ts). The next scan creates fresh lists (ensureList, or listsForPin
 * above). `minIdleMs` 0 deletes at once (a phone could not be moved off its paid proxy).
 * Returns how many were deleted.
 */
export async function releaseIdleProxyLists(minIdleMs = Number(process.env.PROXY_LIST_KEEP_MINUTES ?? 3) * 60000) {
  const open = async () => {
    const scans = await db.gridScan.findMany({
      where: { status: { in: ['QUEUED', 'RUNNING'] }, proxyRegion: { not: null } },
      select: { proxyRegion: true, createdAt: true },
    });
    return {
      regions: new Set(scans.map((s) => s.proxyRegion as string)),
      oldestAt: scans.length ? new Date(Math.min(...scans.map((s) => s.createdAt.getTime()))) : null,
    };
  };
  const all = await db.proxyList.findMany({ select: { id: true, psListId: true, region: true, lastUsedAt: true } });
  if (!all.length) return 0;
  const lists = listsToRelease(all, await open(), Date.now(), minIdleMs);
  let deleted = 0;
  for (const l of lists) {
    // A scan that started meanwhile may need it: look again before each one.
    if (!listsToRelease([l], await open(), Date.now(), minIdleMs).length) continue;
    try {
      await psCall('resident/list/delete', { id: l.psListId }, false, 'DELETE');
    } catch (e) {
      if (!/not-found/i.test((e as Error).message)) {
        console.warn('[proxy] could not delete list', l.psListId, (e as Error).message);
        continue;
      }
    }
    await db.proxyList.delete({ where: { id: l.id } }).catch(() => {});
    deleted++;
  }
  if (deleted) console.log(`[proxy] deleted ${deleted} proxy list(s) no open scan needs, so nothing stays on paid bandwidth`);
  return deleted;
}
