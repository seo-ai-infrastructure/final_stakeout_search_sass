import { randomUUID } from 'node:crypto';
import { cityCoords } from './grid';
import { decodoMobileConfigured } from './decodo';
import { possibleMobileAsn } from './proxyGate';

/**
 * VoidMob mobile proxies, Flex mode: one gateway (proxy.voidmob.com:10092) for everything; the
 * place and a sticky session go into the username per connection, e.g.
 *   <base>_c_US_city_Tampa_s_a1b2c3d4e5f6_ttl_30m
 * Docs: https://voidmob.com/docs/proxies (Flex username syntax).
 *
 * Chrome checks live city inventory for the grid first. The curated hubs still serve
 * other surfaces and provide coverage when the geo service is unavailable.
 */

type Env = Record<string, string | undefined>;

/**
 * Mobile data through VoidMob is set up either way: the package's ID and an API key (the worker reads
 * the package's own Flex login from VoidMob, so a new package only needs its ID), or a fixed login.
 */
export function voidmobConfigured(env: Env = process.env) {
  return Boolean((env.VOIDMOB_API_KEY?.trim() && env.VOIDMOB_PROXY_ID?.trim()) || (env.VOIDMOB_USERNAME?.trim() && env.VOIDMOB_PASSWORD));
}

/** A package's Flex gateway login: the base username (we add the place and session per point) and password. */
export type FlexLogin = { proxyId: string; host: string; port: number; username: string; password: string };

/**
 * The Flex login in VoidMob's reply to POST /v1/proxies/:id/flex_credentials (or GET /v1/proxies/:id):
 * { success, data: { proxy: { id, status, gateway: { host, port, username, password } } } }.
 * Null when the reply holds no usable login (gateway not set up, package not active, an error).
 */
export function parseFlexLogin(body: unknown, proxyId: string): FlexLogin | null {
  const proxy = (body as { data?: { proxy?: { id?: unknown; gateway?: unknown } } } | null)?.data?.proxy;
  // Never associate a different package's returned credentials with this package.
  if (typeof proxy?.id === 'string' && proxy.id !== proxyId) return null;
  const g = proxy?.gateway as { host?: unknown; port?: unknown; username?: unknown; password?: unknown } | null | undefined;
  if (!g || typeof g.username !== 'string' || typeof g.password !== 'string') return null;
  const username = g.username.trim();
  if (!username || !g.password) return null;
  const port = Number(g.port);
  return {
    proxyId,
    host: typeof g.host === 'string' && g.host.trim() ? g.host.trim() : 'proxy.voidmob.com',
    port: Number.isInteger(port) && port > 0 ? port : 10092,
    username,
    password: g.password,
  };
}

/**
 * Asks VoidMob for a package's Flex login. The call is idempotent and free: it returns the existing
 * login, creating it only the first time (VoidMob API: POST /v1/proxies/:id/flex_credentials).
 */
export async function fetchFlexLogin(key: string, proxyId: string): Promise<{ login: FlexLogin | null; status: number; code: string | null }> {
  const res = await fetch('https://dashboard.voidmob.com/api/v1/proxies/' + encodeURIComponent(proxyId) + '/flex_credentials', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Idempotency-Key': randomUUID() },
    signal: AbortSignal.timeout(15000),
  });
  const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
  return { login: parseFlexLogin(body, proxyId), status: res.status, code: body?.error?.code ?? null };
}

export function voidmobEndpoint(env: Env = process.env) {
  return {
    host: env.VOIDMOB_HOST?.trim() || 'proxy.voidmob.com',
    port: Number(env.VOIDMOB_PORT ?? 10092),
    protocol: (env.VOIDMOB_PROTOCOL?.trim().toLowerCase() === 'socks5' ? 'socks5' : 'http') as 'http' | 'socks5',
  };
}

/** The provider behind "Mobile data" scans: MOBILE_PROVIDER if set up, else VoidMob, else Decodo mobile. */
export function mobileProvider(env: Env = process.env): 'voidmob' | 'decodo' | null {
  const asked = (env.MOBILE_PROVIDER ?? '').trim().toLowerCase();
  if (asked === 'decodo' && decodoMobileConfigured(env)) return 'decodo';
  if (asked === 'voidmob' && voidmobConfigured(env)) return 'voidmob';
  if (voidmobConfigured(env)) return 'voidmob';
  if (decodoMobileConfigured(env)) return 'decodo';
  return null;
}

/** Each state's main cities, biggest first: where mobile carriers' IPs are located. */
export const MOBILE_HUBS: Record<string, string[]> = {
  AL: ['Birmingham', 'Huntsville', 'Montgomery', 'Mobile'],
  AK: ['Anchorage', 'Fairbanks'],
  AZ: ['Phoenix', 'Tucson', 'Mesa'],
  AR: ['Little Rock', 'Fayetteville', 'Fort Smith'],
  CA: ['Los Angeles', 'San Francisco', 'San Diego', 'San Jose', 'Sacramento', 'Fresno'],
  CO: ['Denver', 'Colorado Springs', 'Aurora'],
  CT: ['Hartford', 'New Haven', 'Bridgeport', 'Stamford'],
  DE: ['Wilmington', 'Dover'],
  DC: ['Washington'],
  FL: ['Miami', 'Orlando', 'Tampa', 'Jacksonville'],
  GA: ['Atlanta', 'Savannah', 'Augusta', 'Columbus'],
  HI: ['Honolulu'],
  ID: ['Boise'],
  IL: ['Chicago', 'Springfield', 'Peoria', 'Rockford'],
  IN: ['Indianapolis', 'Fort Wayne', 'Evansville'],
  IA: ['Des Moines', 'Cedar Rapids', 'Davenport'],
  KS: ['Wichita', 'Kansas City', 'Overland Park', 'Topeka'],
  KY: ['Louisville', 'Lexington'],
  LA: ['New Orleans', 'Baton Rouge', 'Shreveport'],
  ME: ['Portland', 'Bangor'],
  MD: ['Baltimore', 'Frederick'],
  MA: ['Boston', 'Worcester', 'Springfield'],
  MI: ['Detroit', 'Grand Rapids', 'Lansing'],
  MN: ['Minneapolis', 'Saint Paul', 'Rochester', 'Duluth'],
  MS: ['Jackson', 'Gulfport'],
  MO: ['Kansas City', 'St. Louis', 'Springfield'],
  MT: ['Billings', 'Missoula'],
  NE: ['Omaha', 'Lincoln'],
  NV: ['Las Vegas', 'Reno'],
  NH: ['Manchester', 'Nashua'],
  NJ: ['Newark', 'Jersey City', 'Trenton'],
  NM: ['Albuquerque', 'Santa Fe'],
  NY: ['New York', 'Buffalo', 'Rochester', 'Albany', 'Syracuse'],
  NC: ['Charlotte', 'Raleigh', 'Greensboro', 'Durham'],
  ND: ['Fargo', 'Bismarck'],
  OH: ['Columbus', 'Cleveland', 'Cincinnati', 'Toledo'],
  OK: ['Oklahoma City', 'Tulsa'],
  OR: ['Portland', 'Eugene', 'Salem'],
  PA: ['Philadelphia', 'Pittsburgh', 'Harrisburg', 'Allentown'],
  RI: ['Providence'],
  SC: ['Columbia', 'Charleston', 'Greenville'],
  SD: ['Sioux Falls', 'Rapid City'],
  TN: ['Nashville', 'Memphis', 'Knoxville', 'Chattanooga'],
  TX: ['Houston', 'Dallas', 'San Antonio', 'Austin', 'Fort Worth', 'El Paso'],
  UT: ['Salt Lake City', 'Provo'],
  VT: ['Burlington'],
  VA: ['Virginia Beach', 'Richmond', 'Norfolk', 'Arlington'],
  WA: ['Seattle', 'Spokane', 'Tacoma'],
  WV: ['Charleston', 'Huntington'],
  WI: ['Milwaukee', 'Madison', 'Green Bay'],
  WY: ['Cheyenne', 'Casper'],
  PR: ['San Juan'],
};

/** VoidMob's spelling of a city: hyphens for spaces, no dots or accents ("St-Louis", "New-York"). */
export function voidmobCity(name: string) {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[.'’]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function flexSession(session: string, minutes: number, asn?: number) {
  if (!/^[A-Za-z0-9]{6,32}$/.test(session)) throw new Error('PROXY_SESSION_ID_INVALID');
  if (asn !== undefined && !possibleMobileAsn(asn)) throw new Error('PROXY_ASN_INVALID');
  return (asn === undefined ? '' : '_asn_' + asn) + '_s_' + session + '_ttl_' + Math.min(1440, Math.max(1, Math.round(minutes))) + 'm';
}

/** The countries phones are asked for in, as a Flex login writes them. */
export type FlexCountry = 'US' | 'GB';

/** Never issue a country-only login if the carrier selector is missing. */
export function voidmobCarrierUser(base: string, asn: number, session: string, minutes = 30, country: FlexCountry = 'US') {
  if (!possibleMobileAsn(asn)) throw new Error('PROXY_ASN_INVALID');
  return base.trim() + '_c_' + country + flexSession(session, minutes, asn);
}

/** The Flex username for one try: the country, the hub city, and a sticky session for the whole point. */
export function voidmobUser(base: string, city: string, session: string, minutes = 30, asn?: number, country: FlexCountry = 'US') {
  return base.trim() + '_c_' + country + '_city_' + voidmobCity(city) + flexSession(session, minutes, asn);
}

export const mobileDistanceKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = Math.PI / 180,
    dLat = (b.lat - a.lat) * rad,
    dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

type MobileHub = { city: string; state: string; km: number | null; inState: boolean };

/**
 * The hub cities to ask for a mobile point, nearest first: every hub in its own state, then (unless
 * crossState is off) the nearest hubs over the state line, for a state with none in the pool,
 * which is what a real phone there often shows.
 */
export function mobileHubs(
  pin: { lat?: number | null; lng?: number | null; stateCode: string },
  opts: { crossState?: boolean; maxOther?: number; maxKm?: number } = {},
): MobileHub[] {
  const st = pin.stateCode.toUpperCase();
  const at = typeof pin.lat === 'number' && typeof pin.lng === 'number' ? { lat: pin.lat, lng: pin.lng } : null;
  const place = (city: string, state: string): MobileHub => {
    const c = cityCoords(city, state);
    return { city, state, km: at && c ? Math.round(mobileDistanceKm(at, c)) : null, inState: state === st };
  };
  // Unknown distances keep their list order (biggest first) after the known ones.
  const order = (a: MobileHub, b: MobileHub) => (a.km ?? Infinity) - (b.km ?? Infinity);
  const own = (MOBILE_HUBS[st] ?? []).map((c) => place(c, st)).sort(order);
  if (opts.crossState === false || !at) return own;
  const maxKm = opts.maxKm ?? 400;
  const others = Object.entries(MOBILE_HUBS)
    .filter(([s]) => s !== st)
    .flatMap(([s, cities]) => cities.map((c) => place(c, s)))
    .filter((h) => h.km !== null && h.km <= maxKm)
    .sort(order)
    .slice(0, opts.maxOther ?? 2);
  return [...own, ...others];
}

/**
 * VoidMob Chrome uses the actual grid point, not its scan centre or ZIP label.
 * Prefer a same-state hub only if it is within 25 km of the closest candidate.
 * A distant in-state city never outranks a substantially closer border metro.
 * The existing other-surface/residential hub ladder is unchanged.
 */
export function closestMobileHubs(
  pin: { lat: number; lng: number; stateCode: string },
  opts: { crossState?: boolean; limit?: number } = {},
): MobileHub[] {
  const st = pin.stateCode.toUpperCase();
  const hubs = Object.entries(MOBILE_HUBS)
    .filter(([state]) => opts.crossState !== false || state === st)
    .flatMap(([state, cities]) => cities.map((city) => {
      // These border metros need stable city-centre coordinates: ZIP centroids
      // can omit or displace the central business district (NYC boroughs, DC).
      const anchor = state === 'NY' && city === 'New York' ? { lat: 40.7128, lng: -74.0060 }
        : state === 'DC' && city === 'Washington' ? { lat: 38.9072, lng: -77.0369 } : null;
      const c = anchor ?? cityCoords(city, state);
      return { city, state, km: c ? Math.round(mobileDistanceKm(pin, c)) : null, inState: state === st };
    }))
    .filter((h): h is MobileHub & { km: number } => h.km !== null);
  // Same-state is a modest preference, not a hard border. Stable distance ordering.
  const score = (h: MobileHub & { km: number }) => h.km + (h.inState ? 0 : 25);
  return hubs.sort((a, b) => score(a) - score(b) || Number(b.inState) - Number(a.inState) || a.km - b.km)
    .slice(0, opts.limit ?? 4);
}

/** ZIP inventory is not returned by /geo. Use only a point's own five-digit ZIP. */
export function voidmobZipUser(base: string, zip: string, session: string, minutes = 30, asn?: number) {
  if (!/^\d{5}$/.test(zip)) throw new Error('PROXY_ZIP_INVALID');
  return base.trim() + '_c_US_zip_' + zip + flexSession(session, minutes, asn);
}

/** A documented subdivision selector, using only numeric IDs returned by VoidMob's geo API. */
export function voidmobRegionUser(base: string, sdId: number, session: string, minutes = 30, asn?: number, country: FlexCountry = 'US') {
  if (!Number.isSafeInteger(sdId) || sdId <= 0) throw new Error('PROXY_REGION_ID_INVALID');
  return base.trim() + '_c_' + country + '_sd_' + sdId + flexSession(session, minutes, asn);
}

/** A city in one state, for a name found in several: selectors can be combined in any order. */
export function voidmobCityUser(base: string, sdId: number, city: string, session: string, minutes = 30, country: FlexCountry = 'US') {
  if (!Number.isSafeInteger(sdId) || sdId <= 0) throw new Error('PROXY_REGION_ID_INVALID');
  return base.trim() + '_c_' + country + '_sd_' + sdId + '_city_' + voidmobCity(city) + flexSession(session, minutes);
}

/** Data left on the VoidMob package (VOIDMOB_API_KEY + VOIDMOB_PROXY_ID), for the admin page. */
export async function voidmobUsage(env: Env = process.env) {
  const key = env.VOIDMOB_API_KEY?.trim(),
    id = env.VOIDMOB_PROXY_ID?.trim();
  if (!key || !id) return null;
  const res = await fetch('https://dashboard.voidmob.com/api/v1/proxies/' + encodeURIComponent(id) + '/usage', {
    headers: { Authorization: 'Bearer ' + key },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error('VOIDMOB_USAGE_HTTP_' + res.status);
  const usage = parseVoidmobUsage(await res.json().catch(() => null));
  if (!usage) throw new Error('VOIDMOB_USAGE_INVALID_RESPONSE');
  return usage;
}

/** A failed or incomplete reading is unknown, never an invented zero balance. */
export function parseVoidmobUsage(body: unknown) {
  const u = (body as { success?: boolean; data?: { usage?: Record<string, unknown> } } | null)?.data?.usage;
  if (!u || (body as { success?: boolean } | null)?.success === false) return null;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v :
    typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
  const total = num(u.total_gb_allocated), left = num(u.remaining_bytes);
  if (left === null || total === null) return null;
  return { leftBytes: left, todayBytes: num(u.daily_bytes), limitBytes: total * 1073741824 };
}

/** A missing DuoPlus list field is not a proven record mismatch. Never discard an
 * explicitly observed mismatch unless the subsequent read confirms the intended record. */
export function phoneProxyBindingStatus(expected: string, actual: string | null, previousMismatch = false): 'verified' | 'mismatch' | 'unavailable' {
  if (actual && actual === expected) return 'verified';
  if (actual || previousMismatch) return 'mismatch';
  return 'unavailable';
}
