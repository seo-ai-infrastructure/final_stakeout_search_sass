/**
 * The United Kingdom, for scans outside the US. A UK point has "GB" where a US one has its state, its
 * nearest town, and no ZIP code: every state rule then has one place to ask (isUk). Offline and pure.
 */
import { UK_TOWNS } from './ukTowns';

export const UK = 'GB';
export const UK_TIME_ZONE = 'Europe/London';
export const isUk = (stateCode: string | null | undefined) => (stateCode ?? '').trim().toUpperCase() === UK;

type Coordinate = { lat: number; lng: number };
type Town = Coordinate & { name: string; nation: string };
let towns: Town[] | null = null;
const all = () => (towns ??= UK_TOWNS.replace(/\n/g, '').split(';').filter(Boolean).map((row) => {
  const [name, lat, lng, nation] = row.split('|');
  return { name, lat: Number(lat), lng: Number(lng), nation };
}));

const km = (a: Coordinate, b: Coordinate) => Math.hypot((a.lat - b.lat) * 111.2, (a.lng - b.lng) * 111.2 * Math.cos((a.lat * Math.PI) / 180));
const key = (name: string) => name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\bsaint\b/g, 'st').replace(/[^a-z0-9]/g, '');

/** As far as a UK place is from a listed town. Calais is 34 km from Dover. */
const NEAR_TOWN_KM = 30;
/** The Republic of Ireland is next door to Northern Ireland's towns. */
const NEAR_NI_TOWN_KM = 12;

/** The nearest town to a UK point, or null for a point that is not in the UK. */
export function ukPlace(lat: number, lng: number): { city: string; stateCode: string; zip: string } | null {
  if (!(lat > 49.8 && lat < 61 && lng > -8.7 && lng < 1.9)) return null;
  let best: Town | null = null, d = Infinity;
  for (const t of all()) {
    const at = km({ lat, lng }, t);
    if (at < d) [best, d] = [t, at];
  }
  return best && d <= (best.nation === 'N' ? NEAR_NI_TOWN_KM : NEAR_TOWN_KM) ? { city: best.name, stateCode: UK, zip: '' } : null;
}

/**
 * Where a UK town is, by name: the biggest of that name (the list is in that order). `region` settles
 * a shared name when it says the nation ("Newport, Wales").
 */
export function ukTown(name: string, region = ''): Coordinate | null {
  const k = key(name);
  if (!k) return null;
  const nation = { england: 'E', scotland: 'S', wales: 'W', northernireland: 'N' }[key(region)];
  const found = all().filter((t) => key(t.name) === k);
  const t = found.find((x) => x.nation === nation) ?? found[0];
  return t ? { lat: t.lat, lng: t.lng } : null;
}
