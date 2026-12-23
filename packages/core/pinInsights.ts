import type { AiPresenceData } from './aiFlags';
import { isGoogleSource } from './googleSource';
import { canonicalUrl } from './aioChecklist';
import { findBusiness } from './locations';
import { aiNameFor, isLocalFinder, isMapsList, readAiCopy, readAiOverview, readLocalFinder, readMapsList, readResultsPage, sameBusiness, uiLabels } from './serpEvidence';
import { readOrganicResults, type OrganicObservation } from './organicResults';

/**
 * A compact record of what the phone saw at one point, saved on the point (GridPin.insights) so
 * reports can compare points without reopening evidence bundles: the Local Finder with each
 * business's distance, who advertised, and which websites the AI Overview cited.
 */
export type InsightListing = { name: string; pos: number | null; ad: boolean; miles: number | null; rating: number | null; reviews: number | null };
export type PinInsights = {
  v: 1;
  /** Captured unpaid website results, separately from Local Finder and AI evidence. Older points lack it. */
  organic?: OrganicObservation;
  /** Set on a Maps point read with the list merge that keeps an advertiser's own listing (2). */
  m?: number;
  /** Set on a point with an AI Overview read with the copy reader that also finds businesses named without a Google link (2). */
  c?: number;
  /** Local Finder cards in page order (ads included). */
  finder: InsightListing[];
  /** The tracked business in the Local Finder here: organic position and distance from the phone. */
  you: { pos: number | null; miles: number | null };
  /** Advertisers at this point, once each per place. */
  ads: { name: string; where: 'results' | 'local_services' | 'finder' | 'maps' }[];
  /** Ads shown before the business's own card in the Local Finder (null when it is not listed). */
  adsAboveYou: number | null;
  /** Set on a point whose AI Overview was read keeping each cited page's address, not just its website (1). */
  u?: number;
  /**
   * The AI Overview: whether one was shown, the websites it cited (in order) and the businesses it
   * named. `cites`: the cited pages themselves, in the order the answer numbered them (only when
   * the answer's own text was copied; a snapshot alone names websites, not pages).
   */
  ai: {
    shown: boolean;
    sources: string[];
    named: string[];
    cites?: { n: number; url: string }[];
    /** The tracked business as the role-aware capture read it (featured, named, listing cited, website cited): see aiFlags.ts. Absent on points read before it. */
    presence?: AiPresenceData;
  };
};

/** "0.4 mi" / "850 ft" / "1.2 km" as miles. */
export function toMiles(d: string | null | undefined): number | null {
  const m = /^(\d+(?:\.\d+)?) ?(mi|ft|km)$/.exec((d ?? '').trim());
  if (!m) return null;
  const v = Number(m[1]);
  return Math.round((m[2] === 'mi' ? v : m[2] === 'ft' ? v / 5280 : v * 0.621371) * 100) / 100;
}

/** "6.5K" / "1,234" / "85" as a number. */
export function toCount(r: string | null | undefined): number | null {
  const m = /^(\d+(?:[.,]\d+)?)(K)?$/i.exec((r ?? '').trim());
  if (!m) return null;
  const v = Number(m[1].replace(',', m[2] ? '.' : ''));
  return Math.round(m[2] ? v * 1000 : v);
}

export { isGoogleSource };

function domainOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/**
 * The sources an AI Overview cites, read from a snapshot, in order. Each source card is a title
 * link, the source's name ("Angie's List", "Housecall Pro", or a domain such as
 * "proplumberlakeland.com"), then an "About this result" button: the label just before that
 * button is the source. Layouts without those buttons fall back to any domain shown inside the
 * AI Overview. Reading stops at the AI Overview's own end (its footer, its collapsed button, or
 * the next ads block), so ads are never counted. The page keeps the collapsed part too.
 */
export function aiSourcesFromSnapshot(xml: string | null | undefined): string[] {
  if (!xml) return [];
  const L = uiLabels(xml);
  const start = L.findIndex((x) => x.label === 'AI Overview');
  if (start < 0) return [];
  const span: string[] = [];
  for (const { label } of L.slice(start + 1)) {
    if (/^(Copy text|Good response|Bad response|More options for response|Show more AI Overview|Ads|Sponsored|People also ask)$/.test(label)) break;
    span.push(label.trim());
  }
  const out: string[] = [];
  const add = (v: string) => {
    const d = /^(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:\/\S*)?$/i.exec(v);
    const name = d ? d[1].toLowerCase() : v;
    if (name && !out.some((o) => o.toLowerCase() === name.toLowerCase())) out.push(name);
  };
  span.forEach((v, i) => {
    if (v === 'About this result' && i > 0 && span[i - 1] !== 'About this result') add(span[i - 1]);
  });
  if (!out.length) for (const v of span) if (/^(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(v)) add(v);
  return out;
}

/** The tracked business's own card among the list's (-1: not on it); its ad is not its place. */
export function youIn(finder: InsightListing[], target: string, targetKgmid?: string | null): number {
  const organic = finder.map((l, at) => ({ l, at })).filter((x) => !x.l.ad);
  return organic[findBusiness(organic.map((x) => x.l.name), target, targetKgmid, sameBusiness)]?.at ?? -1;
}

export function buildPinInsights(input: {
  serp: string | null;
  finder: string | null;
  aiExpanded?: string | null;
  aiCopy?: string | null;
  /** Maps app points: every list snapshot in order (the final one included). */
  mapsScreens?: (string | null | undefined)[];
  target: string;
  /** The scan's Google ID for the business: the AI answer's entries that link it are kept under the business's own name. */
  targetKgmid?: string | null;
}): PinInsights {
  const maps = input.mapsScreens?.some((x) => isMapsList(x)) ? readMapsList(input.mapsScreens) : null;
  const list = maps ? [] : input.finder && isLocalFinder(input.finder) ? readLocalFinder(input.finder) : [];
  const finder: InsightListing[] = maps
    ? maps.map((c) => ({ name: c.name, pos: c.pos, ad: c.ad, miles: toMiles(c.distance), rating: c.rating ? Number(c.rating) : null, reviews: toCount(c.reviews) }))
    : list.map((l) => ({
        name: l.name,
        pos: l.pos,
        ad: l.ad,
        miles: toMiles(l.distance),
        rating: l.rating ? Number(l.rating) : null,
        reviews: toCount(l.reviews),
      }));
  const youAt = youIn(finder, input.target, input.targetKgmid);
  const you = youAt >= 0 ? { pos: finder[youAt].pos, miles: finder[youAt].miles } : { pos: null, miles: null };

  const ads: PinInsights['ads'] = [];
  const add = (name: string, where: PinInsights['ads'][number]['where']) => {
    if (!ads.some((a) => a.where === where && sameBusiness(a.name, name))) ads.push({ name, where });
  };
  const page = input.serp ? readResultsPage(input.serp) : null;
  for (const l of page?.pack ?? []) if (l.ad) add(l.name, 'results');
  for (const l of page?.localServicesAds.listings ?? []) add(l.name, 'local_services');
  for (const l of finder) if (l.ad) add(l.name, maps ? 'maps' : 'finder');
  const adsAboveYou = youAt >= 0 ? finder.slice(0, youAt).filter((l) => l.ad).length : null;

  let sources: string[] = [],
    named: string[] = [];
  const cites: { n: number; url: string }[] = [];
  if (input.aiCopy) {
    const copy = readAiCopy(input.aiCopy);
    for (const c of copy.citations) {
      const url = canonicalUrl(c.url);
      if (url && !isGoogleSource(domainOf(url) ?? '') && !cites.some((x) => x.url === url) && cites.length < 25) cites.push({ n: c.n, url });
    }
    sources = [...new Set(copy.citations.map((c) => domainOf(c.url)).filter((d): d is string => Boolean(d)))];
    named = copy.businesses.map((b) => aiNameFor(b, input.target, input.targetKgmid));
  }
  if (!named.length && input.aiExpanded) named = readAiOverview(input.aiExpanded)?.businesses.map((b) => b.name) ?? [];
  // No copied text: the cited websites come straight from the AI Overview in the snapshot.
  if (!sources.length) {
    const fromAi = aiSourcesFromSnapshot(input.aiExpanded);
    sources = fromAi.length ? fromAi : aiSourcesFromSnapshot(input.serp);
  }
  // Google itself (the businesses' Google profiles, Maps, Search) is never a cited website.
  sources = sources.filter((s) => !isGoogleSource(s));
  if (!named.length && input.serp) named = readAiOverview(input.serp)?.businesses.map((b) => b.name) ?? [];
  // An AI Overview was shown only if one was copied or a snapshot actually holds one: a saved
  // aio_ snapshot file on its own proves nothing (the template saves one on every page).
  const shown = Boolean(
    input.aiCopy?.trim() || (input.aiExpanded && readAiOverview(input.aiExpanded)) || page?.aiPreview || (input.serp && readAiOverview(input.serp)),
  );
  return { v: 1, organic: readOrganicResults(input.serp, { targetType: maps ? 'mobile_maps' : undefined }), ...(maps ? { m: 2 } : {}), ...(shown ? { c: 2, u: 1 } : {}), finder, you, ads, adsAboveYou, ai: { shown, sources, named, ...(cites.length ? { cites } : {}) } };
}
