/**
 * Pre-flight gatekeeper for residential proxy exits.
 *
 * One sticky proxy port per grid point: the exit IP is checked from the phone itself,
 * through that port, before the screen recording starts, and the same IP must still be
 * in use when the capture ends. All rules here are pure so they can be unit-tested.
 */
import { US_STATE_NAMES } from './proxySeller';
import { isUk } from './ukPlaces';

type Coordinate = { lat: number; lng: number };
type IpinfoExit = { ip: string; country: string; region: string; city: string; org: string; coordinates?: Coordinate };
type IpapiExit = {
  ip: string;
  countryCode: string;
  region: string; // state code, e.g. "TN"
  regionName: string;
  city: string;
  isp: string;
  org: string;
  as: string; // e.g. "AS7922 Comcast Cable Communications, LLC"
  hosting: boolean | null;
  proxy: boolean;
  mobile?: boolean;
  coordinates?: Coordinate;
};
type GoogleProbe = { host: string | null; lang: string | null; usFooter: boolean | null };
type ExitEvidence = { ipinfo: IpinfoExit | null; ipapi: IpapiExit | null; google: GoogleProbe | null };
export type GatePolicy = 'strict' | 'deny' | 'off';

/** Major US residential and mobile access networks (ASNs). Extend with PROXY_ASN_ALLOW. */
const RESIDENTIAL_ASNS = new Set<number>([
  7922, // Comcast
  7018, 20057, // AT&T, AT&T Mobility
  20115, 11427, 11426, 10796, 11351, 12271, 33363, 7843, // Charter / Spectrum (incl. former TWC)
  701, 6167, 22394, // Verizon Fios, Verizon Wireless
  21928, // T-Mobile USA
  5650, // Frontier
  22773, // Cox
  4181, // TDS Telecom
  209, 22561, // CenturyLink / Lumen residential, Brightspeed region
  6128, 19108, // Optimum (Altice), Suddenlink
  7029, // Windstream
  30036, // Mediacom
  12083, // WideOpenWest
  11492, // Cable One / Sparklight
  16591, // Google Fiber
  6181, // Cincinnati Bell / altafiber
  20001, // Charter (former Time Warner West)
]);

/** Name hints for residential ISPs (used when an ASN is not in the list). */
const RESIDENTIAL_NAMES = [
  'comcast', 'xfinity', 'charter', 'spectrum', 'timewarner', 'att', 'verizon', 'tmobile', 'frontier', 'cox',
  'tds', 'centurylink', 'lumen', 'brightspeed', 'optimum', 'altice', 'suddenlink', 'windstream', 'mediacom',
  'wideopenwest', 'cableone', 'sparklight', 'googlefiber', 'cincinnatibell', 'altafiber', 'consolidated',
  'ziply', 'astound', 'rcn', 'grande', 'wave', 'metronet', 'hotwire', 'midco', 'midcontinent', 'buckeye',
  'shentel', 'gci', 'hawaiiantelcom', 'cellcom', 'uscellular',
];

/** Datacenter, hosting and transit networks: never a real household. */
const DATACENTER_NAMES = [
  'cogent', 'hurricane', 'amazon', 'aws', 'google cloud', 'googlecloud', 'microsoft', 'azure', 'digitalocean',
  'linode', 'akamai', 'ovh', 'hetzner', 'leaseweb', 'vultr', 'choopa', 'm247', 'datacamp', 'psychz',
  'quadranet', 'colocrossing', 'hostwinds', 'contabo', 'zenlayer', 'cloudflare', 'oracle', 'alibaba',
  'tencent', 'scaleway', 'servers', 'hosting', 'datacenter', 'data center',
];

const squash = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (v: string) => v.toLowerCase().replace(/&/g, '').replace(/[^a-z0-9 ]/g, ' ');

/** "AS7922 Comcast Cable Communications, LLC" -> 7922 */
export function asnOf(v: string | null | undefined): number | null {
  const m = /\bAS(\d{1,10})\b/i.exec(v ?? '');
  return m ? Number(m[1]) : null;
}

/** A chosen ISP ("Comcast Cable", "AT&T Services", "TDS Telecom") seen in an exit's network name. */
export function ispMatches(chosen: string, observed: string) {
  const stop = new Set(['communications', 'communication', 'services', 'service', 'inc', 'llc', 'corp',
    'corporation', 'company', 'co', 'cable', 'the', 'of', 'holdings', 'group', 'network', 'networks']);
  const tokens = words(chosen).split(/\s+/).filter((t) => t && !stop.has(t));
  const key = squash(tokens[0] ?? chosen);
  return key.length > 1 && squash(observed).includes(key);
}

function residentialByName(network: string) {
  const s = squash(network);
  return RESIDENTIAL_NAMES.some((n) => s.includes(n));
}
function datacenterByName(network: string, boost: boolean) {
  // Boost may report its cloud partner's name. Ignore only those complete
  // tokens during this check. Keep the original ISP and receipt unchanged.
  const s = (boost ? network.replace(/\b(?:amazon|aws)\b/gi, ' ') : network).toLowerCase();
  return DATACENTER_NAMES.some((n) => s.includes(n));
}

function stateMatches(region: string, regionCode: string | null, stateCode: string) {
  const code = stateCode.toUpperCase();
  if (regionCode && regionCode.toUpperCase() === code) return true;
  const name = US_STATE_NAMES[code] ?? '';
  return Boolean(region) && (squash(region) === squash(name) || region.toUpperCase() === code);
}

type GateVerdict = {
  ok: boolean;
  reasons: string[];
  ip: string | null;
  asn: number | null;
  network: string;
  hosting: boolean | null;
  googleLang: string | null;
  sourcesAgree: boolean | null;
  stateMatched?: boolean;
  nearbyMetro?: { rule: 'dc_mobile_metro'; maxKm: number; sources: { source: 'ipinfo' | 'ipapi'; state: string; city: string; distanceKm: number; locationBasis: 'provider' | 'city_centroid' }[] };
};

/**
 * The gatekeeper's decision for one exit. Fails closed: an exit is only accepted
 * when the checks that ran all pass and at least one geolocation source answered.
 */
export function judgeExit(
  ev: ExitEvidence,
  opts: { stateCode: string; /** Other states that will do: a border city's phones are often filed under its neighbour. */ altStates?: string[]; isp?: string | null; policy?: GatePolicy; extraAsns?: number[]; /** A shared mobile port sits wherever its modem is: the state rule is skipped (US still required). */ anyState?: boolean },
): GateVerdict {
  return evaluateExit(ev, opts, false);
}

function evaluateExit(ev: ExitEvidence, opts: Parameters<typeof judgeExit>[1], boost: boolean): GateVerdict {
  const policy = opts.policy ?? 'strict';
  const inState = (region: string, code: string | null) => [opts.stateCode, ...(opts.altStates ?? [])].some((s) => stateMatches(region, code, s));
  const reasons: string[] = [];
  const { ipinfo, ipapi, google } = ev;
  const ip = ipapi?.ip || ipinfo?.ip || null;
  const network = [ipapi?.as, ipapi?.isp, ipapi?.org, ipinfo?.org].filter(Boolean).join(' · ');
  const asn = asnOf(ipapi?.as) ?? asnOf(ipinfo?.org);
  let sourcesAgree: boolean | null = null;

  if (!ipinfo && !ipapi) reasons.push('NO_GEOLOCATION');
  // 1. Every geolocation source must say US and the point's state. For a UK point: the UK, anywhere in
  // it (databases place its mobile networks in a handful of cities whatever the phone's own).
  const uk = isUk(opts.stateCode);
  const anyState = opts.anyState || uk;
  if (ipinfo) {
    if (!(uk ? /^(gb|uk|united kingdom)$/i : /^(us|usa|united states)$/i).test(ipinfo.country.trim())) reasons.push('IPINFO_COUNTRY_' + (ipinfo.country || '?'));
    else if (!anyState && !inState(ipinfo.region, null)) reasons.push('IPINFO_STATE_' + squash(ipinfo.region || '?'));
  }
  if (ipapi) {
    if (ipapi.countryCode.toUpperCase() !== (uk ? 'GB' : 'US')) reasons.push('IPAPI_COUNTRY_' + (ipapi.countryCode || '?'));
    else if (!anyState && !inState(ipapi.regionName, ipapi.region)) reasons.push('IPAPI_STATE_' + (ipapi.region || '?'));
    // 2. Datacenter / leased ranges masquerading as residential.
    if (ipapi.hosting) reasons.push('HOSTING_RANGE');
  }
  // A sticky port must show one IP to every lookup.
  if (ipinfo && ipapi) {
    sourcesAgree = ipinfo.ip === ipapi.ip;
    if (!sourcesAgree) reasons.push('EXIT_NOT_STICKY');
  }
  // 3. Residential network: ASN allow-list or a known residential ISP name; never a datacenter.
  // No network name from either lookup is not a pass: fail closed.
  if (policy !== 'off' && !network) reasons.push('NO_NETWORK_EVIDENCE');
  if (policy !== 'off' && network) {
    if (datacenterByName(network, boost)) reasons.push('DATACENTER_NETWORK');
    else if (policy === 'strict') {
      const allowed = (asn !== null && (RESIDENTIAL_ASNS.has(asn) || (opts.extraAsns ?? []).includes(asn))) || residentialByName(network);
      if (!allowed) reasons.push('NOT_RESIDENTIAL_' + (asn ? 'AS' + asn : 'UNKNOWN'));
    }
  }
  // The receipt names the ISP that was chosen, so the exit must be on it.
  if (opts.isp && network && !ispMatches(opts.isp, network)) reasons.push('ISP_MISMATCH');
  // 4. What Google itself serves this exit: English, on google.com, and US when it says.
  if (google) {
    if (google.lang && !/^en\b/i.test(google.lang)) reasons.push('GOOGLE_LANG_' + google.lang);
    if (google.host && !(uk ? /(^|\.)google\.(com|co\.uk)$/i : /(^|\.)google\.com$/i).test(google.host)) reasons.push('GOOGLE_REDIRECT_' + google.host);
    if (!uk && google.usFooter === false) reasons.push('GOOGLE_NOT_US');
  }
  return {
    ok: reasons.length === 0,
    reasons,
    ip,
    asn,
    network,
    hosting: ipapi ? ipapi.hosting : null,
    googleLang: google?.lang ?? null,
    sourcesAgree,
  };
}


/** DC is a small jurisdiction surrounded by MD/VA carrier egress. A city/ASN
 * mismatch is only an exception when every responding source verifies a nearby
 * US mobile carrier. Never apply the broad anyState lane rule to this path. */
const DC_CENTER = { lat: 38.9072, lng: -77.0369 };
const DC_EXIT_MAX_KM = 80;
const DC_METRO_STATES = ['DC', 'MD', 'VA'];
const MOBILE_CARRIER_ASNS = new Set([20057, 21928, 6167, 22394]);
const C_SPIRE_WIRELESS = 15212;
const BOOST_MOBILE = 398378;

// VoidMob sometimes marks known fixed-line exits mobile. Do not request them
// or accept a cloud provider's own ASN as proof of a carrier.
const NON_MOBILE_ASNS = new Set([7922, 8047, 11272, 19108, 5650, 16509, 14618]);

/** A candidate for a VoidMob request, never a verdict on the actual exit.
 * Exclude reserved, private, documentation and transition-only AS numbers. */
export function possibleMobileAsn(asn: number) {
  return Number.isInteger(asn) && asn !== 23456 &&
    ((asn > 0 && asn < 64496) || (asn > 65551 && asn < 4200000000)) &&
    !NON_MOBILE_ASNS.has(asn);
}

/** A mobile-only exit has positive carrier evidence, not just a generic residential ISP name.
 * A mixed-use ASN (e.g. AT&T 7018) requires the provider's positive cellular classification. */
export function judgeMobileCarrierExit(
  ev: ExitEvidence,
  opts: { stateCode: string; altStates?: string[]; point: Coordinate; dcMetro?: boolean; isp?: string | null; extraAsns?: number[]; anyState?: boolean; requiredAsn?: number; provider?: 'voidmob' },
  cityCoords: (city: string, state: string) => Coordinate | null,
): GateVerdict {
  const asns = [...(ev.ipinfo ? [asnOf(ev.ipinfo.org)] : []), ...(ev.ipapi ? [asnOf(ev.ipapi.as)] : [])];
  // VoidMob's city request can return a carrier absent from its directory.
  // Only expand the strict check for this observation, never globally.
  const candidate = asns[0];
  const eligible = candidate === C_SPIRE_WIRELESS ||
    (opts.provider === 'voidmob' && candidate != null && possibleMobileAsn(candidate));
  const wirelessAsn = eligible &&
    asns[0] === asns[1] && ev.ipapi?.mobile === true && ev.ipapi.hosting === false &&
    !!ev.ipinfo?.ip.trim() && ev.ipinfo.ip === ev.ipapi.ip ? asns[0] : null;
  const boost = wirelessAsn === BOOST_MOBILE;
  const strict = { ...opts, policy: 'strict' as const,
    extraAsns: wirelessAsn ? [...(opts.extraAsns ?? []), wirelessAsn] : opts.extraAsns };
  // VoidMob Chrome selects the closest carrier hub when provisioning. IP geo
  // databases may label a mobile carrier exit in a different state; retain that
  // as evidence, not a second location gate. Country/network/ISP checks remain.
  const verdict = opts.anyState
    ? { ...evaluateExit(ev, strict, boost),
        stateMatched: (!ev.ipinfo || stateMatches(ev.ipinfo.region, null, opts.stateCode)) &&
          (!ev.ipapi || stateMatches(ev.ipapi.regionName, ev.ipapi.region, opts.stateCode)) }
    : opts.dcMetro
      ? judgeDcMetroExit(ev, strict, cityCoords)
      : evaluateExit(ev, strict, boost);
  if (!verdict.ok) return verdict;
  const mobile = asns.length > 0 && asns.every(a => a !== null) && new Set(asns).size === 1 &&
    (opts.requiredAsn === undefined || asns[0] === opts.requiredAsn) &&
    (wirelessAsn !== null || MOBILE_CARRIER_ASNS.has(asns[0]!) || (ev.ipapi?.mobile === true && asns[0] === 7018));
  return mobile ? verdict : { ...verdict, ok: false, reasons: ['MOBILE_CARRIER_UNVERIFIED'] };
}

function validCoordinate(p: Coordinate | null | undefined): p is Coordinate {
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}
function distanceKm(a: Coordinate, b: Coordinate) {
  const rad = Math.PI / 180;
  const h = Math.sin((a.lat - b.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((a.lng - b.lng) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
function parseCoordinates(lat: unknown, lng: unknown): Coordinate | null {
  if ((typeof lat !== 'number' && typeof lat !== 'string') ||
      (typeof lng !== 'number' && typeof lng !== 'string') ||
      String(lat).trim() === '' || String(lng).trim() === '') return null;
  const p = { lat: Number(lat), lng: Number(lng) };
  return validCoordinate(p) ? p : null;
}
export function dcMetroPoint(point: Coordinate) {
  return validCoordinate(point) && distanceKm(point, DC_CENTER) <= 40;
}

export function judgeDcMetroExit(
  ev: ExitEvidence,
  opts: { point: Coordinate; isp?: string | null; policy?: GatePolicy; extraAsns?: number[] },
  cityCoords: (city: string, state: string) => Coordinate | null,
): GateVerdict {
  const exact = judgeExit(ev, { ...opts, stateCode: 'DC' });
  if (exact.ok || !dcMetroPoint(opts.point)) return exact;
  // State is the only permitted relaxation. The cross-state path positively
  // checks the country, sticky IP, carrier, hosting and existing Google/ISP rules.
  const strict = judgeExit(ev, { ...opts, stateCode: 'DC', anyState: true, policy: 'strict' });
  if (!strict.ok) return { ...strict, reasons: [...strict.reasons, 'DC_METRO_OTHER_GATE'] };
  const asns = [...(ev.ipinfo ? [asnOf(ev.ipinfo.org)] : []), ...(ev.ipapi ? [asnOf(ev.ipapi.as)] : [])];
  if (!asns.length || asns.some(a => a === null || !MOBILE_CARRIER_ASNS.has(a)) || new Set(asns).size !== 1)
    return { ...strict, ok: false, reasons: ['DC_METRO_MOBILE_CARRIER_UNVERIFIED'] };
  const sources: NonNullable<GateVerdict['nearbyMetro']>['sources'] = [];
  const evidence = [
    ...(ev.ipinfo ? [{ source: 'ipinfo' as const, region: ev.ipinfo.region, code: null, city: ev.ipinfo.city, coords: ev.ipinfo.coordinates }] : []),
    ...(ev.ipapi ? [{ source: 'ipapi' as const, region: ev.ipapi.regionName, code: ev.ipapi.region, city: ev.ipapi.city, coords: ev.ipapi.coordinates }] : []),
  ];
  for (const e of evidence) {
    const state = DC_METRO_STATES.find(s => (!e.code || e.code.toUpperCase() === s) && (!e.region || stateMatches(e.region, null, s)) && Boolean(e.code || e.region));
    if (!state) return { ...strict, ok: false, reasons: ['DC_METRO_REGION_OUTSIDE'] };
    const usingProvider = validCoordinate(e.coords);
    const coords = usingProvider ? e.coords : e.city ? cityCoords(e.city, state) : null;
    if (!validCoordinate(coords)) return { ...strict, ok: false, reasons: ['DC_METRO_LOCATION_UNKNOWN'] };
    const distance = distanceKm(opts.point, coords);
    if (distance > DC_EXIT_MAX_KM)
      return { ...strict, ok: false, reasons: ['DC_METRO_EXIT_TOO_FAR'] };
    sources.push({ source: e.source, state, city: e.city, distanceKm: Math.round(distance * 10) / 10, locationBasis: usingProvider ? 'provider' : 'city_centroid' });
  }
  if (!sources.length || sources.every(s => s.state === 'DC')) return exact;
  return { ...strict, nearbyMetro: { rule: 'dc_mobile_metro', maxKm: DC_EXIT_MAX_KM, sources } };
}

/** Parses ipinfo.io/json. */
export function parseIpinfo(raw: string): IpinfoExit | null {
  try {
    const j = JSON.parse(raw);
    if (!j?.ip) return null;
    const loc = typeof j.loc === 'string' ? j.loc.split(',') : [];
    const coords = loc.length === 2 ? parseCoordinates(loc[0], loc[1]) : null;
    return { ip: String(j.ip), country: String(j.country ?? ''), region: String(j.region ?? ''), city: String(j.city ?? ''), org: String(j.org ?? ''), ...(coords ? { coordinates: coords } : {}) };
  } catch {
    return null;
  }
}

/** Parses ip-api.com/json (fields=status,countryCode,region,regionName,city,isp,org,as,hosting,proxy,query). */
export function parseIpapi(raw: string): IpapiExit | null {
  try {
    const j = JSON.parse(raw);
    if (j?.status !== 'success' || !j.query) return null;
    return {
      ip: String(j.query),
      countryCode: String(j.countryCode ?? ''),
      region: String(j.region ?? ''),
      regionName: String(j.regionName ?? ''),
      city: String(j.city ?? ''),
      isp: String(j.isp ?? ''),
      org: String(j.org ?? ''),
      as: String(j.as ?? ''),
      hosting: typeof j.hosting === 'boolean' ? j.hosting : null,
      proxy: j.proxy === true,
      ...(typeof j.mobile === 'boolean' ? { mobile: j.mobile } : {}),
      ...(parseCoordinates(j.lat, j.lon) ? { coordinates: parseCoordinates(j.lat, j.lon)! } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Parses the phone's probe of Google's homepage: line 1 the final URL after redirects,
 * line 2 the <html ...lang="..."> tag, line 3 how often "United States" appears.
 */
export function parseGoogleProbe(raw: string): GoogleProbe | null {
  const lines = raw.split(/\r?\n/).map((l) => l.trim());
  const url = lines.find((l) => /^https?:\/\//i.test(l)) ?? '';
  const langTag = lines.find((l) => /<html/i.test(l)) ?? '';
  const countLine = [...lines].reverse().find((l) => /^\d+$/.test(l));
  let host: string | null = null;
  try {
    host = url ? new URL(url).hostname : null;
  } catch {
    host = null;
  }
  const lang = /lang="([^"]+)"/i.exec(langTag)?.[1] ?? null;
  if (!host && !lang) return null;
  return { host, lang, usFooter: countLine === undefined ? null : Number(countLine) > 0 ? true : null };
}

/** Order in which a point tries a list's ports: spread by point, never the same port twice. */
export function portOrder(ports: number[], seed: string): number[] {
  if (!ports.length) return [];
  let h = 0;
  for (const c of seed) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  const start = Math.abs(h) % ports.length;
  return ports.map((_, i) => ports[(start + i) % ports.length]);
}
