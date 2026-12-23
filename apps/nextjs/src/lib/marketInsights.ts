import type { PackRankReading } from '@stakeout/core/localRank';
import type { PinInsights } from '@stakeout/core/pinInsights';
import { pinAi, readByFlags } from '@stakeout/core/aiFlags';
import { isGoogleSource } from '@stakeout/core/googleSource';
import { siteOf } from '@stakeout/core/citeSites';
import { pointShares, type BuyingPowerPin } from './buyingPower';

/** Grid-wide insights for the report, from what each point stored (ranks, Census weights, insights). */
export type InsightPin = BuyingPowerPin & {
  packRank?: PackRankReading;
  /** The worker's own reading: the business is named in this point's AI Overview. */
  targetCitedInAi?: boolean | null;
  lat: number;
  lng: number;
  topCompetitors?: string[] | null;
  insights?: PinInsights | null;
  hasAiOverview?: boolean | null;
  /** From the report: no map pack on the page (no local rank), and the business's place in the AI Overview. */
  proxyMeta?: { noLocal?: boolean; aiPosition?: number | null; aiLead?: boolean } | null;
};

const norm = (s: string) =>
  s.toLowerCase().replace(/&/g, ' and ').replace(/\b(llc|inc|co|corp|company|ltd)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const done = (pins: InsightPin[]) => pins.filter((p) => p.status === 'COMPLETED');
/** A point's list with each business once, at its best place: a chain can have two shops of one name on it. */
const firstOfEach = (list: string[]) => list.map((name, i) => ({ name, i })).filter(({ name }, at) => list.findIndex((n) => norm(n) === norm(name)) === at);

/** 1. Who owns the valuable ground: each business's share of the grid's buying power where it is top 3. */
export function groundOwners(pins: InsightPin[], target: string, limit = 8) {
  const shares = pointShares(pins);
  const ranked = done(pins).filter((p) => p.topCompetitors?.length);
  const total = ranked.reduce((a, p) => a + (shares.get(p.id) ?? 0), 0);
  const rows = new Map<string, { name: string; top3: number; share: number }>();
  for (const p of ranked)
    for (const name of firstOfEach(p.topCompetitors!.slice(0, 3)).map((x) => x.name)) {
      const r = rows.get(norm(name)) ?? { name, top3: 0, share: 0 };
      r.top3++;
      r.share += shares.get(p.id) ?? 0;
      rows.set(norm(name), r);
    }
  const all = [...rows.values()]
    .map((r) => ({
      name: r.name,
      isYou: norm(r.name) === norm(target),
      top3Points: r.top3,
      standard: ranked.length ? (100 * r.top3) / ranked.length : 0,
      buyingPower: total > 0 ? (100 * r.share) / total : null,
    }))
    .sort((a, b) => (b.buyingPower ?? 0) - (a.buyingPower ?? 0) || b.top3Points - a.top3Points);
  if (!all.some((r) => r.isYou)) all.push({ name: target, isYou: true, top3Points: 0, standard: 0, buyingPower: total > 0 ? 0 : null });
  return { rows: [...all.slice(0, limit), ...all.slice(limit).filter((r) => r.isYou)], points: ranked.length };
}

function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(7917.6 * Math.asin(Math.sqrt(h)) * 100) / 100;
}

/**
 * 2. The winning radius: how far from the business it holds the top 3. Distances are Google's own
 * (from each point's Local Finder card); when the listing shows none, the grid's centre stands in.
 * The radius is the farthest top-3 point at which at least 3 in 4 points so far are top 3.
 */
export function winningRadius(pins: InsightPin[], center: { lat: number; lng: number }) {
  const points = done(pins)
    .map((p) => {
      const google = p.insights?.v === 1 ? (p.insights.you?.miles ?? null) : null;
      return { id: p.id, miles: google ?? milesBetween(p, center), fromGoogle: google !== null, rank: p.rankFound ?? null };
    })
    .sort((a, b) => a.miles - b.miles);
  if (!points.length) return null;
  const top = (r: number | null) => r !== null && r >= 1 && r <= 3;
  let radius: number | null = null,
    hits = 0;
  points.forEach((p, i) => {
    if (top(p.rank)) hits++;
    if (top(p.rank) && hits / (i + 1) >= 0.75) radius = p.miles;
  });
  const split = (inside: boolean) => {
    const list = points.filter((p) => (radius === null ? !inside : inside ? p.miles <= radius : p.miles > radius));
    return { top3: list.filter((p) => top(p.rank)).length, total: list.length };
  };
  const source = points.every((p) => p.fromGoogle) ? 'google' : points.some((p) => p.fromGoogle) ? 'mixed' : 'center';
  return { points, radius: radius as number | null, within: split(true), beyond: split(false), source };
}

/** 4. Paid pressure: who advertises where, and how many ads sit above the business in the Local Finder. */
export function paidPressure(pins: InsightPin[]) {
  const seen = done(pins).filter((p) => p.insights?.v === 1);
  const rows = new Map<string, { name: string; points: Set<string>; where: Set<string> }>();
  let withAds = 0;
  const above: number[] = [];
  for (const p of seen) {
    const i = p.insights!;
    if (i.ads.length) withAds++;
    if (i.adsAboveYou !== null) above.push(i.adsAboveYou);
    for (const a of i.ads) {
      const r = rows.get(norm(a.name)) ?? { name: a.name, points: new Set<string>(), where: new Set<string>() };
      r.points.add(p.id);
      r.where.add(a.where);
      rows.set(norm(a.name), r);
    }
  }
  return {
    points: seen.length,
    withAds,
    avgAdsAboveYou: above.length ? above.reduce((a, b) => a + b, 0) / above.length : null,
    advertisers: [...rows.values()]
      .map((r) => ({ name: r.name, points: r.points.size, where: [...r.where].sort() }))
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)),
  };
}

/** 5. What AI cites: the websites the AI Overviews linked to across the grid, and whether they named the business. */
export function aiSources(pins: InsightPin[], target: string) {
  const seen = done(pins).filter((p) => p.insights?.v === 1);
  const shown = seen.filter((p) => p.insights!.ai.shown);
  const counts = new Map<string, number>();
  // Google itself (the businesses' Google profiles, Maps, Search) is never counted, in old scans too.
  for (const p of shown) for (const d of new Set(p.insights!.ai.sources.filter((x) => !isGoogleSource(x)))) counts.set(d, (counts.get(d) ?? 0) + 1);
  return {
    points: seen.length,
    shown: shown.length,
    // In the answer by the four flags (featured, named, its listing or own website cited) where it was
    // read with them; on earlier points, named in the saved list or by the worker's single reading (an
    // answer captured collapsed has no list, yet can plainly name the business). An answer that
    // could not be read is not counted either way.
    youNamed: shown.filter((p) => {
      const a = pinAi(p);
      if (readByFlags(a)) return a.visible === true;
      return p.targetCitedInAi === true || p.insights!.ai.named.some((n) => norm(n) === norm(target));
    }).length,
    unread: shown.filter((p) => pinAi(p).state === 'unparsed').length,
    sources: [...counts]
      .map(([domain, points]) => ({ domain, points, label: domain }))
      .sort((a, b) => b.points - a.points || a.domain.localeCompare(b.domain)),
  };
}

/**
 * A business's place in one AI Overview's list of businesses (1 = named first), or null when it
 * is not in the list. Only list-style answers have an order: a paragraph that mentions a business
 * in passing stores no list, and so gives no position.
 */
export function aiPosition(named: string[], target: string): { pos: number; of: number } | null {
  const i = named.findIndex((n) => norm(n) === norm(target));
  return i >= 0 ? { pos: i + 1, of: named.length } : null;
}

/**
 * 6. Who the AI recommends: every business the AI Overviews listed across the grid, with how
 * many answers named it, how often it was named first, and its average place in the list.
 * Counted over the points whose answer was a list of businesses (`lists`). Kept apart from the
 * local rank: a place in the AI's list is not a place in the map results.
 */
export function aiBusinesses(pins: InsightPin[], target: string) {
  const lists = done(pins).filter((p) => p.insights?.v === 1 && p.insights.ai.shown && p.insights.ai.named.length > 0);
  const rows = new Map<string, { name: string; points: number; first: number; sum: number; best: number }>();
  for (const p of lists) {
    const seen = new Set<string>();
    p.insights!.ai.named.forEach((name, i) => {
      const k = norm(name);
      if (!k || seen.has(k)) return;
      seen.add(k);
      const r = rows.get(k) ?? { name, points: 0, first: 0, sum: 0, best: Infinity };
      r.points++;
      if (i === 0) r.first++;
      r.sum += i + 1;
      r.best = Math.min(r.best, i + 1);
      rows.set(k, r);
    });
  }
  const out = [...rows.values()]
    .map((r) => ({ name: r.name, isYou: norm(r.name) === norm(target), points: r.points, first: r.first, avgPos: Math.round((r.sum / r.points) * 10) / 10, best: r.best }))
    .sort((a, b) => b.points - a.points || b.first - a.first || a.avgPos - b.avgPos || a.name.localeCompare(b.name));
  return { lists: lists.length, rows: out, you: out.find((r) => r.isYou) ?? null };
}

/** What kind of website an AI Overview cited, so a list of sources reads as a story. */
export type SiteKind = 'you' | 'competitor' | 'retail' | 'directory' | 'forum' | 'site';
const DIRECTORIES = /(^|\.)(yelp|angi|angieslist|houzz|thumbtack|homeadvisor|bbb|yellowpages|nextdoor|porch|expertise|bark|homeguide|trustpilot|mapquest|manta|superpages|birdeye|threebestrated|buildzoom|facebook|instagram|linkedin)\.(com|org|net|co\.uk|ca)$/;
const FORUMS = /(^|\.)(reddit|quora|stackexchange|city-data)\.(com|org|net)$/;
/** Retail citations stay in the evidence, apart from local service competitors. */
const RETAIL_SITES = ['homedepot.com', 'lowes.com'];
/** Letters and digits of a business name, without the words every business name has. */
const nameKey = (name: string) => norm(name).replace(/\b(the|and|of|llc|inc|co|company|services?)\b/g, '').replace(/[^a-z0-9]/g, '');

/**
 * A cited site's kind. A business's own site is recognised when its domain holds most of the
 * business's name ("mcintyrepaintingtn.com" for "McIntyre Painting"): a judgement from the name,
 * since the report does not store each business's web address.
 */
export function siteKind(domain: string, target: string, businesses: string[] = []): SiteKind {
  const d = siteOf(domain) ?? '';
  if (FORUMS.test(d)) return 'forum';
  if (DIRECTORIES.test(d)) return 'directory';
  const retailer = RETAIL_SITES.find((site) => d === site || d.endsWith('.' + site));
  const host = (retailer ?? d).split('.')[0].replace(/[^a-z0-9]/g, '');
  const owns = (name: string) => {
    const k = nameKey(name);
    return k.length >= 6 && (host.includes(k) || (host.length >= 8 && k.includes(host)));
  };
  if (owns(target) || (retailer && nameKey(target) === host)) return 'you';
  if (retailer) return 'retail';
  return businesses.some(owns) ? 'competitor' : 'site';
}

/**
 * 7. The local leaderboard's order: businesses by how many points they hold in the top 3, then by
 * average rank (the same rule the leaderboard uses, so the two never disagree). A business's
 * place here is what its place in the AI's list is compared against.
 */
export function packOrder(pins: (InsightPin & { topCompetitors?: string[] | null })[]): string[] {
  const all = done(pins);
  const rows = new Map<string, { name: string; top3: number; sum: number; found: number }>();
  for (const p of all)
    firstOfEach(p.topCompetitors ?? []).forEach(({ name, i }) => {
      const k = norm(name);
      const r = rows.get(k) ?? { name, top3: 0, sum: 0, found: 0 };
      if (i < 3) r.top3++;
      r.sum += i + 1;
      r.found++;
      rows.set(k, r);
    });
  // The leaderboard's own order: top-3 share, then average rank across every point (a point
  // where the business is absent counts as 21), then name.
  const avg = (r: { sum: number; found: number }) => (r.sum + (all.length - r.found) * 21) / Math.max(1, all.length);
  return [...rows.values()].sort((a, b) => b.top3 - a.top3 || avg(a) - avg(b) || a.name.localeCompare(b.name)).map((r) => r.name);
}

/**
 * Each AI-named business's place in the AI's list against its place on the local leaderboard:
 * `delta` is places gained in AI (positive) or lost (negative), null when the business is not
 * among the leaderboard's top `depth`.
 */
export function aiVersusPack(aiNames: string[], pack: string[], depth = 10): { name: string; aiPos: number; packPos: number | null; delta: number | null }[] {
  const place = new Map(pack.slice(0, depth).map((n, i) => [norm(n), i + 1]));
  return aiNames.map((name, i) => {
    const packPos = place.get(norm(name)) ?? null;
    return { name, aiPos: i + 1, packPos, delta: packPos === null ? null : packPos - (i + 1) };
  });
}

