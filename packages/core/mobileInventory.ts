/**
 * Where a mobile point's proxy is asked for, from VoidMob's own list of phones that are online
 * (GET /v1/geo/tree?country=us, or gb for a UK point) instead of a fixed list of cities.
 * Pure: the worker fetches the list (apps/worker/src/voidmobInventory.ts).
 */
import { cityCoords } from './grid';
import { normPlace } from './proxyGeo';
import { mobileDistanceKm, voidmobCity } from './voidmob';
import { possibleMobileAsn } from './proxyGate';
import { regionMatchesState, US_STATE_NAMES } from './proxySeller';
import type { Choice, MobilePoint } from './mobileTargets';
import { isUk, UK, ukTown } from './ukPlaces';

/** VoidMob: "We suggest hiding anything under 5" phones. */
export const MIN_PHONES = 5;
/** The closest live cities tried before the whole state. */
const CITY_TRIES = 3;
/** The closest city is always asked, up to here; another one only while it is nearer than the state would be. */
const FIRST_CITY_KM = 400;
const NEXT_CITY_KM = 100;

/** `region` is a UK city's own region: there the whole country is one "state". */
type LiveCity = { name: string; state: string; phones: number; ambiguous: boolean; at: { lat: number; lng: number } | null; region?: { name: string; sdId: number | null; phones: number } };
export type Inventory = {
  updatedAt: string | null;
  /** Every city with enough phones, on a carrier we accept. */
  cities: LiveCity[];
  /** Each state's phones, and the number that targets it (null when VoidMob gives none). */
  states: Record<string, { sdId: number | null; phones: number }>;
  /** The country's carriers, most phones first. */
  carriers: { asn: number; phones: number }[];
};

const whole = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const placeKey = (name: string) => normPlace(name).replace(/\s/g, '');

/** VoidMob's names for a city's centre: its boroughs and "New York City" are not postal names. */
const CENTRES: Record<string, { lat: number; lng: number }> = {
  'NY:newyorkcity': { lat: 40.7128, lng: -74.006 },
  'NY:newyork': { lat: 40.7128, lng: -74.006 },
  'NY:manhattan': { lat: 40.7831, lng: -73.9712 },
  'NY:queens': { lat: 40.7282, lng: -73.7949 },
  'NY:thebronx': { lat: 40.8448, lng: -73.8648 },
  'DC:washington': { lat: 38.9072, lng: -77.0369 },
};

/** Enough phones on carriers we accept, by network number, most first. */
function carriersOf(rows: unknown) {
  const phones = new Map<number, number>();
  for (const c of list(rows)) {
    const asn = whole(c.asn), n = whole(c.available_nodes);
    // One network can be listed under several names: the number targets all of them.
    if (asn && n && possibleMobileAsn(asn)) phones.set(asn, (phones.get(asn) ?? 0) + n);
  }
  return [...phones].map(([asn, n]) => ({ asn, phones: n })).filter((c) => c.phones >= MIN_PHONES).sort((a, b) => b.phones - a.phones || a.asn - b.asn);
}

/** Null when the reply is not a usable list (the older plan is used then, never an empty one). */
export function parseInventory(body: unknown, country: 'us' | 'gb' = 'us'): Inventory | null {
  const envelope = body as { success?: unknown; data?: Record<string, unknown> } | null;
  const data = envelope?.data;
  if (envelope?.success === false || !data || !Array.isArray(data.regions) || !Array.isArray(data.carriers)) return null;
  const states: Inventory['states'] = {};
  const cities: LiveCity[] = [];
  const seen = new Map<string, number>();
  for (const region of list(data.regions)) {
    const regionName = typeof region.name === 'string' ? region.name.trim() : '';
    // A name found in two places needs its state in the login, whether or not both have phones to spare.
    for (const c of list(region.cities)) if (typeof c.name === 'string') seen.set(placeKey(c.name), (seen.get(placeKey(c.name)) ?? 0) + 1);
    const sdId = whole(region.sd_id) || null, regionPhones = whole(region.available_nodes) ?? 0;
    const state = country === 'gb' ? UK : Object.keys(US_STATE_NAMES).find((s) => regionMatchesState(regionName, s) || regionName.toUpperCase() === 'US-' + s);
    if (!state) continue;
    // No number targets the whole UK: a region's own does (planLive).
    states[state] = country === 'gb' ? { sdId: null, phones: (states[state]?.phones ?? 0) + regionPhones } : { sdId, phones: regionPhones };
    for (const c of list(region.cities)) {
      const name = typeof c.name === 'string' ? c.name.trim() : '';
      const phones = whole(c.available_nodes) ?? 0;
      if (phones < MIN_PHONES || !/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(voidmobCity(name))) continue;
      if (Array.isArray(c.carriers) && !carriersOf(c.carriers).length) continue;
      cities.push(country === 'gb'
        ? { name, state, phones, ambiguous: false, at: ukTown(name, regionName), region: { name: regionName, sdId, phones: regionPhones } }
        : { name, state, phones, ambiguous: false, at: CENTRES[state + ':' + placeKey(name)] ?? cityCoords(name, state) });
    }
  }
  if (!cities.length || !Object.keys(states).length) return null;
  for (const c of cities) c.ambiguous = (seen.get(placeKey(c.name)) ?? 0) > 1;
  return { updatedAt: typeof data.updated_at === 'string' ? data.updated_at : null, cities, states, carriers: carriersOf(data.carriers) };
}

/**
 * The order for one point: the closest live cities whatever their state, then the point's whole
 * state, then (when allowed) the country's biggest live carriers.
 */
export function planLive(
  pin: Pick<MobilePoint, 'lat' | 'lng' | 'stateCode'>, live: Inventory,
  opts: { crossState?: boolean; carriers?: 'off' | 'scan' | 'customer' } = {},
): Choice[] {
  const home = live.states[pin.stateCode];
  const numberOf = (c: LiveCity) => (c.region ? c.region.sdId : live.states[c.state]?.sdId);
  const placed = live.cities.flatMap((c) => (c.at ? [{ ...c, km: mobileDistanceKm(pin, c.at) }] : []));
  // Around a border, a phone in the city asked for is often filed under the state across it.
  const nearStates = opts.crossState === false ? [] : [...new Set(placed.filter((c) => c.km <= NEXT_CITY_KM).map((c) => c.state))].sort();
  const near = placed
    .filter((c) => c.km <= FIRST_CITY_KM && (opts.crossState !== false || c.state === pin.stateCode))
    // A shared name with no state number could land in the other place.
    .filter((c) => !c.ambiguous || numberOf(c))
    .sort((a, b) => a.km - b.km || b.phones - a.phones)
    .filter((c, i) => !i || c.km <= NEXT_CITY_KM)
    .slice(0, CITY_TRIES);
  const plan: Choice[] = near.map((c) => ({
    rung: 'MOBILE_LIVE_CITY', live: true, proximity: true, state: c.state, city: c.name, place: c.name + ', ' + c.state,
    targetDistanceKm: Math.round(c.km), ...(c.ambiguous ? { regionId: numberOf(c)! } : {}),
    ...(c.km <= NEXT_CITY_KM && nearStates.some((s) => s !== c.state) ? { nearStates: nearStates.filter((s) => s !== c.state) } : {}),
  }));
  if (home?.sdId && home.phones >= MIN_PHONES) {
    plan.push({ rung: 'MOBILE_STATE_FALLBACK', live: true, proximity: true, state: pin.stateCode, place: pin.stateCode, sdId: home.sdId });
  }
  // The UK has no number for the whole country: the region of the closest city that has one.
  const region = isUk(pin.stateCode) ? near.find((c) => c.region?.sdId && c.region.phones >= MIN_PHONES)?.region : undefined;
  if (region?.sdId) plan.push({ rung: 'MOBILE_STATE_FALLBACK', live: true, proximity: true, state: UK, place: region.name + ', ' + UK, sdId: region.sdId });
  if (opts.carriers && opts.carriers !== 'off') {
    plan.push(...live.carriers.map(({ asn }): Choice => ({
      rung: 'MOBILE_CARRIER_FALLBACK', live: true, state: pin.stateCode, place: 'US AS' + asn, requiredAsn: asn,
      ...(opts.carriers === 'customer' ? { customerOnly: true as const } : {}),
    })));
  }
  return plan;
}

/**
 * What the gateway's answer means for the next step.
 * - 'none' (503 No exit node): nothing matches right now. Leave the place alone for a while and widen.
 * - 'slow' (504 Node connect timed out, or a phone that dropped the connection): one matched but did
 *   not answer. A new session gets another phone; the place is not marked.
 * - 'ok', and 'unknown' for anything else: carry on, the phone's own checks decide.
 */
export function gatewayAnswer(status: string): 'ok' | 'none' | 'slow' | 'unknown' {
  if (status === 'TLS_OK') return 'ok';
  if (status === 'CONNECT_503') return 'none';
  if (status === 'CONNECT_504' || /^TLS_/.test(status)) return 'slow';
  return 'unknown';
}

/** Where a 503 is remembered, for each place asked for on its own. */
export const emptyKey = (t: { rung: string; place?: string }) => 'stakeout:voidmob:empty:' + t.rung + ':' + (t.place ?? '');
/** VoidMob's counts change about every 15 minutes, but phones come and go all the time. */
export const EMPTY_SECONDS = 180;
