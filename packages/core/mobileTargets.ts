import zipcodes from 'zipcodes';
import { cityCoords } from './grid';
import { normPlace } from './proxyGeo';
import { closestMobileHubs, mobileDistanceKm, mobileHubs, voidmobCarrierUser, voidmobCity, voidmobCityUser, voidmobRegionUser, voidmobUser, voidmobZipUser } from './voidmob';
import { dcMetroPoint, possibleMobileAsn } from './proxyGate';
import { US_STATE_NAMES } from './proxySeller';
import { isUk } from './ukPlaces';

export type MobilePoint = { lat: number; lng: number; stateCode: string; city: string; zip: string };
export type MobileArea = {
  state: string; nodes: number; sdId: number | null;
  cities: { name: string; count: number }[] | null;
};
type Hub = ReturnType<typeof closestMobileHubs>[number];
export type Choice = { state: string; place: string; targetDistanceKm?: number; asns?: number[]; proximity?: boolean; /** From VoidMob's list of phones online (mobileInventory.ts). */ live?: true; /** States whose cities are as near to the point: a phone filed under one of them will do. */ nearStates?: string[] } & (
  | { rung: 'MOBILE_LIVE_CITY'; city: string; /** The state's number, for a city name found in more than one state. */ regionId?: number }
  | { rung: 'MOBILE_GRID_CITY' | 'MOBILE_GRID_FALLBACK' | 'MOBILE_NEARBY_CITY' | 'MOBILE_HUB' | 'MOBILE_HUB_NEARBY_STATE' | 'MOBILE_NEAREST_US_CITY'; city: string }
  | { rung: 'MOBILE_ZIP'; zip: string }
  | { rung: 'MOBILE_STATE_FALLBACK'; sdId: number }
  | { rung: 'MOBILE_CARRIER_FALLBACK'; requiredAsn: number; customerOnly?: true }
);

const distance = (a: MobilePoint, b: { lat: number; lng: number }) =>
  Math.hypot(111.2 * (a.lat - b.lat), 111.2 * (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180));
const cityKey = (city: string) => normPlace(city).replace(/\s/g, '').replace(/^newyorkcity$/, 'newyork');
const safeCity = (name: string) => /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(voidmobCity(name));

/** Estimate distance to the requested city centre, independently of the observed exit IP. */
function targetKm(pin: MobilePoint, city: string, state: string) {
  const key = cityKey(city);
  const center = state === 'NY' && key === 'newyork' ? { lat: 40.7128, lng: -74.006 }
    : state === 'DC' && key === 'washington' ? { lat: 38.9072, lng: -77.0369 }
    : cityCoords(city, state);
  return center ? mobileDistanceKm(pin, center) : undefined;
}

/** Only expand after exhausting local inventory. Flex city names are country-wide.
 * Skip unmappable or empty cities and keep the closest occurrence of each name. */
export function nearestAdvertised(pin: MobilePoint, areas: MobileArea[], limit = 4): Choice[] {
  const choices: { city: string; state: string; km: number; count: number }[] = [];
  for (const area of areas) {
    if (area.nodes <= 0) continue;
    for (const city of area.cities ?? []) {
      if (city.count <= 0 || !safeCity(city.name)) continue;
      const km = targetKm(pin, city.name, area.state);
      if (km !== undefined && Number.isFinite(km)) choices.push({city:city.name, state:area.state, km, count:city.count});
    }
  }
  choices.sort((a,b) => a.km - b.km || b.count - a.count || a.city.localeCompare(b.city) || a.state.localeCompare(b.state));
  const seen = new Set<string>();
  const targets: Choice[] = [];
  for (const {city,state,km} of choices) {
    const key = cityKey(city);
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({rung:'MOBILE_NEAREST_US_CITY', state, city, place:city + ', ' + state, targetDistanceKm:Math.round(km)});
    if (targets.length === limit) break;
  }
  return targets;
}

/** Include border cities. The nearest grid points work for clipped and irregular scans too. */
export function targetStates(pin: MobilePoint, grid: MobilePoint[], hubs: Hub[]) {
  const nearby = [
    ...grid.map(p => ({ state: p.stateCode, km: distance(pin, p) })),
    ...hubs.map(h => ({ state: h.state, km: h.km ?? Infinity })),
  ].filter(p => p.km <= 100).sort((a,b) => a.km - b.km || a.state.localeCompare(b.state));
  return [...new Set([pin.stateCode, ...nearby.map(p => p.state)])].slice(0, 3);
}

/** Select proxy targets only. Never change the query, GPS, or expected city/ZIP of the pin. */
export function mobileTargets(pin: MobilePoint, grid: MobilePoint[], areas: MobileArea[], hubs = closestMobileHubs(pin)): Choice[] {
  const home = areas.find(a => a.state === pin.stateCode);
  const candidates: { choice: Extract<Choice, { city: string }>; inGrid: boolean; score: number; count: number }[] = [];
  const anchors = new Map<string, number>();
  for (const p of [pin, ...grid]) {
    const key = p.stateCode + ':' + cityKey(p.city);
    anchors.set(key, Math.min(anchors.get(key) ?? Infinity, distance(pin, p)));
  }
  for (const area of areas) {
    if (!area.nodes || !area.cities) continue;
    for (const city of area.cities) {
      if (city.count <= 0 || !safeCity(city.name)) continue;
      const key = cityKey(city.name);
      const local = anchors.get(area.state + ':' + key);
      const hub = hubs.find(h => h.state === area.state && cityKey(h.city) === key);
      const center = local == null && hub?.km == null ? cityCoords(city.name, area.state) : null;
      const km = local ?? hub?.km ?? (center ? distance(pin, center) : Infinity);
      if (km > (area.state === pin.stateCode ? 150 : 100)) continue;
      const inGrid = local != null;
      candidates.push({
        choice: { state: area.state, place: city.name + ', ' + area.state, city: city.name,
          rung: inGrid ? 'MOBILE_GRID_CITY' : 'MOBILE_NEARBY_CITY' },
        inGrid, score: km + (area.state === pin.stateCode ? 0 : 25), count: city.count,
      });
    }
  }
  // The city feed can be missing even when Flex works. Try up to two distinct
  // cities from actual ZIPs on this grid, with the nearest hubs still in reserve.
  const unknown = !home || (home.nodes > 0 && home.cities === null);
  if (unknown) {
    const names = new Set<string>();
    const local = grid.filter(p => p.stateCode === pin.stateCode && distance(pin, p) <= 100)
      .sort((a, b) => distance(pin, a) - distance(pin, b) || a.zip.localeCompare(b.zip));
    for (const point of local) {
      if (!/^\d{5}$/.test(point.zip)) continue;
      const z = zipcodes.lookup(point.zip);
      if (!z || z.state !== pin.stateCode || z.country !== 'US' ||
          !safeCity(z.city) || names.has(cityKey(z.city))) continue;
      names.add(cityKey(z.city));
      candidates.push({
        choice: { state: z.state, place: z.city + ', ' + z.state, city: z.city, rung: 'MOBILE_GRID_FALLBACK' },
        inGrid: false, score: distance(pin, point), count: 0,
      });
      if (names.size === 2) break;
    }
  }
  // Preserve the offline hub plan for unknown inventory. Never add a known empty target back.
  for (const h of hubs) {
    const area = areas.find(a => a.state === h.state);
    if (area && (!area.nodes || area.cities !== null)) continue;
    if (areas.length && !h.inState && (!area || h.km == null || h.km > 100)) continue;
    candidates.push({
      choice: { state: h.state, place: h.city + ', ' + h.state, city: h.city,
        rung: h.inState ? 'MOBILE_HUB' : 'MOBILE_HUB_NEARBY_STATE' },
      inGrid: false, score: (h.km ?? Infinity) + (h.inState ? 0 : 25), count: 0,
    });
  }
  candidates.sort((a, b) => Number(b.inGrid) - Number(a.inGrid) || a.score - b.score ||
    b.count - a.count || a.choice.place.localeCompare(b.choice.place));
  const targets: Choice[] = [];
  const seen = new Set<string>();
  for (const { choice } of candidates) {
    // City-only Flex requests with the same name generate the same username in either state.
    const key = cityKey(choice.city);
    if (seen.has(key)) continue;
    seen.add(key);
    const km = targetKm(pin, choice.city, choice.state);
    targets.push(km === undefined ? choice : { ...choice, targetDistanceKm: Math.round(km) });
    if (targets.length === 4) break;
  }
  // One speculative postal lookup only when no grid city has advertised availability.
  if ((unknown || home?.nodes) && !candidates.some(c => c.inGrid) && /^\d{5}$/.test(pin.zip) &&
      !home?.cities?.some(c => !c.count && cityKey(c.name) === cityKey(pin.city))) {
    targets.splice(1, 0, { rung: 'MOBILE_ZIP', state: pin.stateCode, place: pin.zip, zip: pin.zip });
  }
  if (home?.nodes && home.sdId) {
    // Preserve a region attempt even for a single pass through the five targets.
    if (targets.length === 5) targets.pop();
    targets.push({ rung: 'MOBILE_STATE_FALLBACK', state: home.state, place: home.state, sdId: home.sdId });
  }
  return targets;
}

/** Prefer a known live city to an unverified ZIP or a whole state. If the
 * service is unreachable, retain the existing offline plan. */
export async function planMarket(pin: MobilePoint, grid: MobilePoint[], inventory:
  ((states: string[]) => Promise<MobileArea[]>) & {
    advertised: () => Promise<MobileArea[]>;
    mobileAsns?: (state?: string, city?: string) => Promise<number[] | null>;
  }) {
  const country = await inventory.mobileAsns?.();
  if (country?.length === 0) return [];
  async function compatible(options: Choice[]) {
    if (!country) return options;
    const choices = await Promise.all(options.map(async t => {
      const asns = 'city' in t && ['MOBILE_GRID_CITY','MOBILE_NEARBY_CITY','MOBILE_NEAREST_US_CITY'].includes(t.rung)
        ? await inventory.mobileAsns!(t.state,t.city) ?? country : country;
      return { ...t, asns };
    }));
    return choices.filter(t => t.asns.length > 0);
  }
  const hubs = closestMobileHubs(pin);
  const areas = await inventory(targetStates(pin, grid, hubs));
  const local = await compatible(mobileTargets(pin, grid, areas, hubs));
  const home = areas.find(a => a.state === pin.stateCode);
  if (!home || home.cities === null || local.some(t => t.rung === 'MOBILE_GRID_CITY' || t.rung === 'MOBILE_NEARBY_CITY')) {
    return local;
  }
  const ranked = nearestAdvertised(pin, await inventory.advertised(), 16);
  const nearest: Choice[] = [];
  for (let start = 0; start < ranked.length && nearest.length < 4; start += 4) {
    const batch = await compatible(ranked.slice(start, start + 4));
    nearest.push(...batch.slice(0,4 - nearest.length));
  }
  if (!nearest.length) return local;
  return [...nearest, ...local.filter(t => t.rung === 'MOBILE_STATE_FALLBACK')];
}

/** Build Chrome's local choices independently of carrier access. A cached
 * directory cannot tell whether the gateway will serve a particular city. */
export async function planChromeMarket(
  pin: MobilePoint, grid: () => Promise<MobilePoint[]>, inventory: Parameters<typeof planMarket>[2],
  crossState: boolean,
): Promise<Choice[]> {
  const dc = pin.stateCode === 'DC' && dcMetroPoint(pin);
  const hubs = dc
    ? mobileHubs(pin, { crossState, maxOther: 3, maxKm: 80 })
        .filter(h => ['DC','MD','VA'].includes(h.state)).sort((a,b) => (a.km ?? Infinity) - (b.km ?? Infinity))
    : mobileHubs(pin, { crossState });
  const seen = new Set<string>();
  const targets: Choice[] = [];
  for (const hub of hubs) {
    // Flex uses the city without a state selector. Avoid identical logins
    // for a city listed on both sides of a state boundary.
    const key = cityKey(hub.city);
    if (!safeCity(hub.city) || seen.has(key)) continue;
    seen.add(key);
    targets.push({
      rung: hub.inState ? 'MOBILE_HUB' : 'MOBILE_HUB_NEARBY_STATE',
      city: hub.city, state: hub.state, place: hub.city + ', ' + hub.state,
      targetDistanceKm: hub.km ?? undefined,
    });
  }
  if (targets.length) return targets;
  const fallback = await planMarket(pin, await grid(), inventory);
  return crossState ? fallback : fallback.filter(t => t.state === pin.stateCode);
}

type CarrierMode = 'off' | 'scan' | 'customer';

export function carrierAttemptAllowed(mode: CarrierMode, pending: boolean, targets: {rung: string; customerOnly?: boolean}[]) {
  if (mode === 'customer') return true;
  if (mode === 'off' || pending || targets.some(t => t.customerOnly)) return false;
  // Temporary grants are local-first. A busy city has no verdict yet.
  // Carrier-only plans remain valid when all hubs are cooling down.
  return targets[0]?.rung !== 'MOBILE_CARRIER_FALLBACK' || targets.every(t => t.rung === 'MOBILE_CARRIER_FALLBACK');
}

/** Preserve the original city sequence for a scan carrying an operator grant.
 * A missing switch alone never authorizes country-wide fallback. */
export function carrierFallbackMode(state: string, grantSeconds: number, setting: string | null): CarrierMode {
  if (!Object.prototype.hasOwnProperty.call(US_STATE_NAMES, state)) return 'off';
  if (grantSeconds > 0 && grantSeconds <= 21600) return 'scan';
  return setting === 'enabled' ? 'customer' : 'off';
}

/** Customer routes have two one-shot geographic choices. VoidMob chooses
 * the carrier within a city/subdivision, and the phone must verify it.
 * Nationwide requests always specify a live, eligible ASN. */
export function withCarrierFallback(plan: Choice[], state: string, live: number[] | null, mode: CarrierMode = 'scan', sdId: number | null = null): Choice[] {
  if (mode === 'off') return plan;
  const carriers = [...new Set(live?.filter(possibleMobileAsn))].map((requiredAsn): Choice => ({
    rung: 'MOBILE_CARRIER_FALLBACK', state, place: 'US AS' + requiredAsn, requiredAsn,
    // A later operator-only grant requires rebuilding the full local ladder.
    ...(mode === 'customer' ? { customerOnly: true as const } : {}),
  }));
  // Keep the full local ladder for temporary, scan-specific permissions.
  if (mode === 'scan') return carriers.length ? [...plan, ...carriers] : plan;
  const choices: Choice[] = [];
  // planChromeMarket orders the hubs by distance within the pin's state.
  const local = plan.find(t => t.state === state && 'city' in t);
  if (local) choices.push({ ...local, proximity: true });
  if (sdId !== null && Number.isSafeInteger(sdId) && sdId > 0) {
    choices.push({ rung: 'MOBILE_STATE_FALLBACK', state, place: state, sdId, proximity: true });
  }
  return [...choices, ...carriers];
}

/** A city refusal says nothing about the state pool or national supply. */
export function hubCooldownKey(target: {rung: string; place?: string; state?: string; proximity?: boolean}) {
  if (target.proximity && target.rung === 'MOBILE_STATE_FALLBACK' && target.state) {
    return 'stakeout:voidmob:state-cooldown:' + target.state;
  }
  const hub = target.rung === 'MOBILE_HUB' || target.rung === 'MOBILE_HUB_NEARBY_STATE';
  const city = target.proximity && ['MOBILE_GRID_CITY','MOBILE_GRID_FALLBACK','MOBILE_NEARBY_CITY','MOBILE_NEAREST_US_CITY'].includes(target.rung);
  if (!target.place || (!hub && !city)) return null;
  return 'stakeout:voidmob:hub-cooldown:' + target.place;
}

export async function skipUnavailableHubs(plan: Choice[], read: (keys:string[]) => Promise<(string|null)[]>) {
  if (!plan.some(t => t.rung === 'MOBILE_CARRIER_FALLBACK')) return plan;
  const keys = plan.map(hubCooldownKey).filter((k): k is string => k !== null);
  if (!keys.length) return plan;
  const states = await read(keys).catch(() => null);
  if (!states || states.length !== keys.length) return plan;
  const cooled = new Set(keys.filter((_, i) => states[i] === 'unavailable'));
  return plan.filter(t => !cooled.has(hubCooldownKey(t) ?? ''));
}

export function flexUser(target: Choice, base: string, session: string, minutes: number) {
  const country = isUk(target.state) ? 'GB' as const : 'US' as const;
  if (target.rung === 'MOBILE_CARRIER_FALLBACK') return voidmobCarrierUser(base, target.requiredAsn, session, minutes, country);
  if (target.rung === 'MOBILE_LIVE_CITY' && target.regionId) return voidmobCityUser(base, target.regionId, target.city, session, minutes, country);
  const asn = target.asns?.[0];
  if ('zip' in target) return voidmobZipUser(base, target.zip, session, minutes, asn);
  if ('sdId' in target) return voidmobRegionUser(base, target.sdId, session, minutes, asn, country);
  return voidmobUser(base, target.city, session, minutes, asn, country);
}

/** Prefer another area before reusing a target. Keep the previous five-target attempt budget. */
export function mobileAttempts(plan: Choice[], tries: number) {
  const rounds = Number.isFinite(tries) ? Math.min(10, Math.max(1, Math.floor(tries))) : 2;
  // Already ordered and deduplicated. Never repeat the city or subdivision,
  // including when there is no nationwide inventory.
  if (plan.some(t => t.proximity)) return plan.slice(0, 5 * rounds);
  // Spend the budget on distinct carriers, reserving a slot for the closest
  // available location. Preserve the order authorized by withCarrierFallback.
  const carriers = plan.filter(t => t.rung === 'MOBILE_CARRIER_FALLBACK');
  if (carriers.length) {
    const limit = 5 * rounds;
    const local = plan.filter(t => t.rung !== 'MOBILE_CARRIER_FALLBACK');
    const selected = carriers.slice(0, limit - (local.length ? 1 : 0));
    const places = local.slice(0, limit - selected.length);
    return plan[0].rung === 'MOBILE_CARRIER_FALLBACK' ? [...selected, ...places] : [...places, ...selected];
  }
  const attempts: Choice[] = [];
  for (let i = 0; i < rounds && plan.length; i++) {
    for (const t of plan) {
      if (i && (t.rung === 'MOBILE_ZIP' || t.rung === 'MOBILE_GRID_FALLBACK')) continue;
      attempts.push(t.asns?.length ? { ...t, asns: [t.asns[i % t.asns.length]] } : t);
      if (attempts.length >= 5 * rounds) return attempts;
    }
  }
  return attempts;
}

/** Include the final gate verdict even when the caller retains only 140 characters. */
export function mobileRejections(tried: string[]) {
  const counts = new Map<string, number>();
  for (const attempt of tried.slice().reverse()) {
    const reasons = attempt.split(':').slice(2).join(':');
    for (const code of reasons.split('+')) {
      const key = /^[A-Z][A-Z0-9_]{0,49}$/.test(code) ? code : 'OTHER';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return Array.from(counts, ([key, n]) => key + '=' + n).join(',');
}
