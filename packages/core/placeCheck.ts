/**
 * Whether the place Google says a search was for is the point's own. Google says it twice: at the top of
 * the results ("Longmont, CO 80504") and at the bottom ("Erie, Colorado - From your device"). Either can be
 * left over from the phone's earlier search: on 23 Dec 2026 a point in one town had its own area at the top
 * and the town of the phone's last search, 18 km away, at the bottom.
 *
 * Distance alone cannot tell. A neighbouring town is normal (99 of 100 lines name a place within 30 km),
 * a rural ZIP's centre can be 60 km from a point inside it, and a neighbourhood can share its name with a
 * town 300 km off. So a line counts as wrong only when
 *  - it names the place of the phone's previous search, and that is clearly not this point's; or
 *  - it is far beyond any of those distances, and names another state or the other line does not place
 *    the search here either.
 * The point's own ZIP code or town, by name, is always right.
 * A search that names a town ("plumber springfield") gets that town at the top wherever the phone is: there the
 * top line answers the search, not the phone, and only the bottom one ("From your device") counts.
 * A line that names no place we can find says nothing. Pure: no I/O.
 */
import zipcodes from 'zipcodes';
import { US_STATE_NAMES } from './proxySeller';

type Coordinate = { lat: number; lng: number };
/** A line this near the point is the point's own area. */
const OWN_AREA_KM = 15;
/** "The previous search's place": the line is this near that point, and nearer to it than to this one by as much. */
const LEFTOVER_KM = 8;
const FAR_TOWN_KM = 40;
/** A ZIP's centre can be far from its edge out west. */
const FAR_ZIP_KM = 75;

function km(a: Coordinate, b: Coordinate) {
  const r = Math.PI / 180;
  const h = Math.sin(((a.lat - b.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((a.lng - b.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
const codeOf = new Map(Object.entries(US_STATE_NAMES).map(([code, name]) => [name.toLowerCase(), code]));

type Place = { zip: string | null; town: string | null; state: string | null; centres: Coordinate[] };
/** The point, with its own ZIP codes (our label's and the Census area's), town and state. */
export type CheckedPoint = Coordinate & { zips?: (string | null | undefined)[]; city?: string | null; stateCode?: string | null };
/** The centres a location line can mean; null when it names none we know. */
export function placeOf(line: string | null | undefined): Place | null {
  const text = (line ?? '').replace(/\s+/g, ' ').replace(/\s+(?:[-–—]\s+)(?:From|Based)\b.*$/i, '').replace(/\s*\(top of the results\)$/, '').trim();
  if (!text) return null;
  const zip = /\b\d{5}\b/.exec(text)?.[0];
  if (zip) {
    const z = zipcodes.lookup(zip);
    return z ? { zip, town: null, state: z.state, centres: [{ lat: z.latitude, lng: z.longitude }] } : null;
  }
  const parts = text.split(',').map((x) => x.trim());
  if (parts.length < 2) return null;
  const last = parts[parts.length - 1];
  const state = /^[A-Z]{2}$/.test(last) ? last : codeOf.get(last.toLowerCase());
  if (!state) return null;
  // "Hilltop Village, Longmont, CO": the town, not the neighbourhood.
  const found = zipcodes.lookupByName(parts[parts.length - 2], state) ?? [];
  return found.length ? { zip: null, town: parts[parts.length - 2], state, centres: found.map((z) => ({ lat: z.latitude, lng: z.longitude })) } : null;
}
const words = (text: string) => ' ' + text.toLowerCase().replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\bsaint\b/g, 'st').replace(/\bfort\b/g, 'ft').replace(/\bmount\b/g, 'mt') + ' ';
/** Whether the search itself names the line's town or ZIP code. */
export function namedInSearch(line: string, keyword: string | null | undefined): boolean {
  if (!keyword) return false;
  const search = words(keyword), zip = /\b\d{5}\b/.exec(line)?.[0];
  if (zip && search.includes(` ${zip} `)) return true;
  // The town is the part before the state, never the neighbourhood in front of it.
  const parts = line.replace(/\b\d{5}\b/g, '').split(',').map((x) => x.trim()).filter(Boolean);
  const town = parts.length > 1 ? words(parts[parts.length - 2]) : '';
  return town.trim().length > 2 && search.includes(town);
}
const nearest = (p: Place, to: Coordinate) => Math.min(...p.centres.map((c) => km(c, to)));

export type PlaceCheck = {
  /** ok: nothing says otherwise. leftover: one line names the previous search's place, the other this point's. elsewhere: the search was for another place. */
  verdict: 'ok' | 'leftover' | 'elsewhere';
  /** The line that is wrong, as Google wrote it, and how far its place is from the point. */
  line?: string;
  km?: number;
  lines: { where: 'top' | 'bottom'; text: string; km: number | null }[];
};

export function checkPlace(point: CheckedPoint, lines: { top?: string | null; bottom?: string | null }, previous?: Coordinate | null, keyword?: string | null): PlaceCheck {
  type Seen = PlaceCheck['lines'][number] & { state: 'own' | 'near' | 'leftover' | 'far' | 'abroad' | 'unknown' };
  const seen = (['top', 'bottom'] as const).flatMap((where): Seen[] => {
    const text = lines[where]?.trim();
    if (!text) return [];
    const place = placeOf(text);
    if (!place) return [{ where, text, km: null, state: 'unknown' }];
    if (where === 'top' && namedInSearch(text, keyword)) return [{ where, text, km: Math.round(nearest(place, point)), state: 'unknown' }];
    const here = nearest(place, point), before = previous ? nearest(place, previous) : Infinity;
    const named = (place.zip !== null && (point.zips ?? []).includes(place.zip)) ||
      (place.town !== null && place.state === point.stateCode && place.town.toLowerCase() === (point.city ?? '').trim().toLowerCase());
    // ("Washington" is a state and the District: a name to be read either way proves nothing.)
    const abroad = Boolean(point.stateCode) && place.state !== point.stateCode && ![place.state, point.stateCode].some((s) => s === 'DC' || s === 'WA');
    const state = named || here <= OWN_AREA_KM ? ('own' as const)
      : before <= LEFTOVER_KM && here - before >= LEFTOVER_KM ? ('leftover' as const)
        : here > (place.zip ? FAR_ZIP_KM : FAR_TOWN_KM) ? (abroad ? ('abroad' as const) : ('far' as const)) : ('near' as const);
    return [{ where, text, km: Math.round(here), state }];
  });
  const kept = seen.map(({ where, text, km: d }) => ({ where, text, km: d }));
  const wrong = seen.find((x) => x.state === 'leftover' || x.state === 'abroad') ?? seen.find((x) => x.state === 'far');
  if (!wrong) return { verdict: 'ok', lines: kept };
  const placedHere = seen.some((x) => x.state === 'own' || x.state === 'near');
  // Far but not the previous place, while the other line is right: a name shared with another town.
  if (wrong.state === 'far' && placedHere) return { verdict: 'ok', lines: kept };
  return { verdict: placedHere ? 'leftover' : 'elsewhere', line: wrong.text, km: wrong.km!, lines: kept };
}

/** Nobody's local list is made only of towns this far away. */
const LIST_AWAY_KM = 160;
/**
 * The full list of businesses, by the towns in its own rows ("Longmont, CO"): the nearest one when at least
 * three rows name a town and every one of them is far from the point, else null. Rows that show a street
 * without a town say nothing, and a list for the town the search names is the one asked for.
 */
export function listElsewhere(point: Coordinate, rows: (string | null | undefined)[], keyword?: string | null): { town: string; km: number; named: number } | null {
  const towns = rows.flatMap((row) => {
    const town = /(?:^|·\s*)([A-Z][A-Za-z.'’ -]*, [A-Z]{2})(?=\s|$)/.exec(row ?? '')?.[1];
    const place = town ? placeOf(town) : null;
    return town && place ? [{ town, km: Math.round(nearest(place, point)) }] : [];
  });
  if (towns.length < 3 || towns.some((x) => namedInSearch(x.town, keyword))) return null;
  const closest = towns.reduce((a, b) => (b.km < a.km ? b : a));
  return closest.km > LIST_AWAY_KM ? { ...closest, named: towns.length } : null;
}
