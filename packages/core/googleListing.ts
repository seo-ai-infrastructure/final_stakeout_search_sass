/**
 * One business, several Google listings: which of them a scan is about (its Google ID), and keeping
 * the scan's ranks to that one. Pure: no database (googleIds.ts reads and writes).
 */
import type { Prisma } from '@stakeout/db';
import { SAME_PLACE_KM, businessKey, km, sameBusinessName } from './locations';
import type { PinInsights } from './pinInsights';

type Spot = { lat: number; lng: number };
/** Somewhere an account has a business: a saved business, or a scan made with its Google ID. */
export type IdPlace = Spot & { name: string; kgmid: string | null; saved: boolean };

/** This close together, two centres are the same address. */
const SPOT_KM = 2;

/**
 * The Google ID of the business a scan is about, from the places its account has it at; null when
 * they do not leave it certain. Nobody checks the answer, so a name alone is not enough: the place has
 * to be in the same area, and of several offices with one name, the one the scan is centred on.
 */
export function idFor(scan: Spot & { name: string }, places: IdPlace[]): string | null {
  const key = businessKey(scan.name);
  const near = places
    .filter((p) => businessKey(p.name) === key)
    .map((p) => ({ ...p, far: km(scan, p) }))
    .filter((p) => p.far <= SAME_PLACE_KM)
    .sort((a, b) => a.far - b.far);
  const known = near.filter((p) => p.kgmid);
  if (!known.length) return null;
  if (new Set(known.map((p) => p.kgmid)).size > 1) {
    const here = new Set(known.filter((p) => p.far <= SPOT_KM).map((p) => p.kgmid));
    return here.size === 1 ? known[0].kgmid : null;
  }
  // Saved without an ID, and closer to the scan than the one that has it: that may be another office.
  const other = near.find((p) => p.saved && !p.kgmid);
  return other && known[0].far - other.far > SPOT_KM ? null : known[0].kgmid;
}

/** A saved business or a scan that carries no Google ID. */
export type Bare = Spot & { id: string; userId: string; name: string; saved: boolean; at: number; place: string; website: string | null };

/**
 * One account's saved businesses and scans of one name, put together by area (a scan belongs to the
 * saved business it was made around). A business saved around one town and only ever scanned in
 * another (the form's default place was left in) is still one business.
 */
export function areasOf(items: Bare[]): Bare[][] {
  const out: Bare[][] = [];
  for (const it of [...items].sort((a, b) => Number(b.saved) - Number(a.saved) || b.at - a.at)) {
    const had = out.find((a) => km(a[0], it) <= SAME_PLACE_KM);
    if (had) had.push(it);
    else out.push([it]);
  }
  const scanned = out.filter((a) => a.some((i) => !i.saved)), never = out.filter((a) => a.every((i) => i.saved));
  return scanned.length === 1 && never.length === 1 ? [[...never[0], ...scanned[0]]] : out;
}

type RankedPoint = { id: string; rankFound: number | null; topCompetitors: unknown; proxyMeta: unknown; insights: unknown };
export const namesOf = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * Points of a scan made for one Google listing where another listing of the business was the one
 * ranked ("Acme Repair - Uptown" on a scan of "Acme Repair"), and what they say for the listing itself:
 * its own place in the list, or none. Only once this scan has shown the listing by exactly the tracked
 * name somewhere: Google may write a business's name longer than it was typed. A page with no list of
 * local results (one business alone, an AI Overview's list) is left as it is.
 */
export function otherListingRanks(points: RankedPoint[], target: string) {
  const key = businessKey(target);
  const own = (list: string[]) => list.findIndex((n) => businessKey(n) === key);
  if (!points.some((p) => own(namesOf(p.topCompetitors)) >= 0)) return [];
  return points.flatMap((p) => {
    const list = namesOf(p.topCompetitors), name = p.rankFound === null ? undefined : list[p.rankFound - 1];
    if (!name || businessKey(name) === key || !sameBusinessName(name, target)) return [];
    const meta = (p.proxyMeta as Record<string, unknown> | null) ?? {};
    if (meta.finderShown === false && meta.rankFrom !== 'map_pack') return [];
    const rank = own(list) < 0 ? null : own(list) + 1;
    const insights = p.insights as PinInsights | null;
    const finder = Array.isArray(insights?.finder) ? insights.finder : [];
    const at = rank === null ? -1 : finder.findIndex((l) => !l.ad && l.pos === rank);
    return [{
      id: p.id,
      data: {
        rankFound: rank,
        // What stood in for it stays on record with the point.
        proxyMeta: { ...meta, otherListing: { name, rank: p.rankFound } } as Prisma.InputJsonValue,
        ...(insights
          ? { insights: {
              ...insights,
              you: at < 0 ? { pos: null, miles: null } : { pos: rank, miles: finder[at].miles },
              adsAboveYou: at < 0 ? null : finder.slice(0, at).filter((l) => l.ad).length,
            } as unknown as Prisma.InputJsonValue }
          : {}),
      },
    }];
  });
}
