/**
 * Prospecting from an account's own scans: which businesses in a finished scan are worth a pitch.
 * Everything here is worked out from what the scan already holds (the businesses at each point in
 * order, the ads seen there and of which kind, ratings and review counts), so looking costs nothing.
 *
 * Two lists: businesses that average position 4 to 10 ("contenders"), and businesses seen
 * advertising that barely rank ("spenders": worse than position 10, or absent from the local list).
 */
export type ProspectPoint = {
  status: string;
  /** The businesses on the page, in order (ads left out). */
  businesses?: string[] | null;
  /** The full local list, when the point has one: rating and reviews come from here. */
  finder?: { name: string; ad?: boolean; rating?: number | null; reviews?: number | null }[] | null;
  /** Ads seen at the point: Local Services Ads apart from every other Google ad. */
  ads?: { name: string; where: string }[] | null;
};
export type ProspectRow = {
  key: string; name: string;
  /** Points where it is in the results, and its average position there (null: never in them). */
  points: number; averagePosition: number | null; inTop3: number;
  rating: number | null; reviews: number | null;
  lsaPoints: number; adPoints: number;
  list: 'contender' | 'spender' | null;
};
export type ProspectCase = 'contender_ads' | 'contender_organic' | 'spender';

/** One spelling for a business: "True Plumbers & AC" and "True Plumbers & Ac" are the same one. */
export const prospectKey = (name: string) => name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

/** Every business a scan saw, with where it ranks and what it pays for, and the list it belongs on. */
export function prospectRows(points: ProspectPoint[], scanned: string): ProspectRow[] {
  const done = points.filter((p) => p.status === 'COMPLETED');
  type Acc = { names: Map<string, number>; pos: number[]; rating: number | null; reviews: number | null; lsa: number; ads: number };
  const by = new Map<string, Acc>();
  const at = (name: string) => {
    const key = prospectKey(name);
    if (!key) return null;
    let a = by.get(key);
    if (!a) by.set(key, (a = { names: new Map(), pos: [], rating: null, reviews: null, lsa: 0, ads: 0 }));
    a.names.set(name, (a.names.get(name) ?? 0) + 1);
    return a;
  };
  for (const p of done) {
    const seen = new Set<string>();
    (p.businesses ?? []).forEach((name, i) => {
      const k = prospectKey(String(name));
      if (!k || seen.has(k)) return;
      seen.add(k);
      at(String(name))?.pos.push(i + 1);
    });
    for (const f of p.finder ?? []) {
      if (f.ad) continue;
      const a = at(f.name);
      if (!a) continue;
      if (typeof f.reviews === 'number' && (a.reviews === null || f.reviews > a.reviews)) { a.reviews = f.reviews; a.rating = typeof f.rating === 'number' ? f.rating : a.rating; }
    }
    // A point counts once for each kind, however many of its ads were there.
    const lsa = new Set<string>(), other = new Set<string>();
    for (const ad of p.ads ?? []) (ad.where === 'local_services' ? lsa : other).add(prospectKey(ad.name));
    for (const k of lsa) { const a = k ? by.get(k) ?? at([...(p.ads ?? [])].find((x) => prospectKey(x.name) === k)!.name) : null; if (a) a.lsa++; }
    for (const k of other) { const a = k ? by.get(k) ?? at([...(p.ads ?? [])].find((x) => prospectKey(x.name) === k)!.name) : null; if (a) a.ads++; }
  }
  const own = prospectKey(scanned);
  const rows: ProspectRow[] = [];
  for (const [key, a] of by) {
    // The scanned business itself is never its own prospect.
    if (key === own || (own && (key.includes(own) || own.includes(key)))) continue;
    const name = [...a.names.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0][0];
    const avg = a.pos.length ? Math.round((a.pos.reduce((n, x) => n + x, 0) / a.pos.length) * 10) / 10 : null;
    const paying = a.lsa + a.ads > 0;
    // A contender is in the results at a fair share of the scan; a spender pays and barely shows.
    const enough = a.pos.length >= Math.max(3, Math.ceil(done.length * 0.1));
    // One stray ad sighting is noise: a spender was seen paying at three points or more.
    const list = avg !== null && enough && avg >= 4 && avg <= 10 ? 'contender' : paying && a.lsa + a.ads >= 3 && (avg === null || avg > 10 || !enough) ? 'spender' : null;
    rows.push({ key, name, points: a.pos.length, averagePosition: avg, inTop3: a.pos.filter((x) => x <= 3).length, rating: a.rating, reviews: a.reviews, lsaPoints: a.lsa, adPoints: a.ads, list });
  }
  return rows.sort((x, y) => y.points - x.points || y.lsaPoints + y.adPoints - (x.lsaPoints + x.adPoints) || (x.name < y.name ? -1 : 1));
}

/** Which pitch fits a prospect. */
export const prospectCase = (r: Pick<ProspectRow, 'list' | 'lsaPoints' | 'adPoints'>): ProspectCase => (r.list === 'spender' ? 'spender' : r.lsaPoints + r.adPoints > 0 ? 'contender_ads' : 'contender_organic');

/* ───────────── National chains: a seed list, and an account's own tags over it ───────────── */

/** Franchise and national brand names in home and local services. Matched on whole words anywhere in the name. */
export const CHAIN_SEED = [
  'roto rooter', 'mr rooter', 'benjamin franklin plumbing', 'one hour heating', 'mister sparky', 'mr electric', 'mr handyman', 'mr appliance', 'aire serv',
  'rainbow restoration', 'rainbow international', 'servpro', 'servicemaster', 'paul davis', 'puroclean', '1 800 water damage', 'molly maid', 'merry maids', 'the maids',
  'two men and a truck', 'college hunks', '1 800 got junk', 'junk king', 'trugreen', 'lawn doctor', 'weed man', 'terminix', 'orkin', 'rentokil', 'aptive', 'mosquito joe',
  'mosquito squad', 'window genie', 'glass doctor', 'safelite', 'the grounds guys', 'five star painting', 'certapro', 'chem dry', 'stanley steemer', 'zerorez', 'sears home services',
  'home depot', 'lowe s', 'ace handyman', 'handyman connection', 'leaffilter', 'leafguard', 'renewal by andersen', 'bath fitter', 're bath', 'budget blinds', 'the ups store',
  'jiffy lube', 'midas', 'meineke', 'firestone complete auto care', 'pep boys', 'valvoline', 'maaco', 'aamco', 'h and r block', 'jackson hewitt', 'liberty tax',
  'great clips', 'supercuts', 'sport clips', 'massage envy', 'aspen dental', 'western dental', 'heartland dental', 'banfield', 'vca animal', 'public storage', 'extra space storage',
  'u haul', 'penske', 'ars rescue rooter', 'service experts', 'horizon services', 'michael and son', 'len the plumber', 'neighborly',
];
const SEEDED = CHAIN_SEED.map((s) => ' ' + prospectKey(s) + ' ');
/** A chain by the seed list, unless the account tagged it otherwise (`tag` true or false). */
export const isChain = (name: string, tag?: boolean | null) => (typeof tag === 'boolean' ? tag : SEEDED.some((s) => (' ' + prospectKey(name) + ' ').includes(s)));

/* ───────────── The 90-day projection: modeled ranges, never a single promised figure ───────────── */

export type Assumptions = { callRate: number; closeRate: number; jobValue: number };
export const SAMPLE_ASSUMPTIONS: Assumptions = { callRate: 0.15, closeRate: 0.33, jobValue: 450 };
/**
 * Starting assumptions by trade, read from the scanned search: what a job or a case is worth and
 * how many calls become one differ a great deal between a plumber and a law firm. They are starting
 * points only, shown on the brief and editable for each prospect.
 */
const TRADES: [RegExp, Assumptions][] = [
  [/lawyer|attorney|law firm|injury|accident|legal|dui|divorce|bankruptcy/, { callRate: 0.1, closeRate: 0.15, jobValue: 5000 }],
  [/roof/, { callRate: 0.12, closeRate: 0.25, jobValue: 9000 }],
  [/window|door|siding|remodel|kitchen|bathroom|fence|deck|solar|foundation|paving|concrete/, { callRate: 0.12, closeRate: 0.25, jobValue: 6000 }],
  [/hvac|air condition|ac repair|furnace|heating|cooling/, { callRate: 0.15, closeRate: 0.33, jobValue: 900 }],
  [/dent|orthodont|implant/, { callRate: 0.12, closeRate: 0.4, jobValue: 1200 }],
  [/tree|landscap|pest|electric|garage door|water damage|restoration/, { callRate: 0.15, closeRate: 0.33, jobValue: 800 }],
];
export const tradeAssumptions = (keyword: string): Assumptions => TRADES.find(([re]) => re.test(keyword.toLowerCase()))?.[1] ?? SAMPLE_ASSUMPTIONS;
/** The share of searches that click a local result, low to high, by its position. An assumption, said so wherever it is shown. */
export function clickShare(position: number | null, adHeavy = false): { low: number; high: number } {
  // Where Local Services Ads and paid results sit above the local results (law, emergency trades), a local listing gets about half the clicks it would otherwise: 3% to 6% for the top three.
  const k = adHeavy ? 0.5 : 1, at = (low: number, high: number) => ({ low: +(low * k).toFixed(4), high: +(high * k).toFixed(4) });
  if (position === null || position > 20) return at(0, 0.002);
  if (position <= 1.5) return at(0.12, 0.2);
  if (position <= 3) return adHeavy ? { low: 0.03, high: 0.06 } : at(0.07, 0.12);
  if (position <= 5) return at(0.02, 0.045);
  if (position <= 10) return at(0.008, 0.022);
  return at(0.002, 0.008);
}
/** Searches where ads take much of the page above the local results. */
export const adHeavy = (keyword: string) => /lawyer|attorney|law firm|injury|accident|legal|dui|bankruptcy|emergency|24 ?(hour|hr)|plumb|locksmith|towing|water damage|restoration|hvac|ac repair|air condition|furnace|garage door|roof/i.test(keyword);
/** How much of each related search is counted beside the largest one: many are the same people searching again in other words. */
export const OVERLAP = 0.4;
export function cleanAssumptions(v: unknown): Assumptions {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const n = (x: unknown, d: number, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
  return { callRate: n(o.callRate, SAMPLE_ASSUMPTIONS.callRate, 0.005, 0.9), closeRate: n(o.closeRate, SAMPLE_ASSUMPTIONS.closeRate, 0.01, 1), jobValue: n(o.jobValue, SAMPLE_ASSUMPTIONS.jobValue, 1, 1000000) };
}
type Range = { low: number; high: number };
export type Projection = { /** The share of searches a top-three listing is taken to get. */ topShare?: Range; /** Related searches beside the largest are counted at this fraction. */ overlap?: number; days: 90; searches: number; cpc: number | null; visitsNow: Range; visitsTop3: Range; extraVisits: Range; extraCalls: Range; extraJobs: Range; extraRevenue: Range; adCost: Range | null; assumptions: Assumptions };
/** What reaching the top three would be worth over 90 days, from monthly searches and the local cost per click. Null without search figures. */
export function projection(o: { monthlySearches: number | null; cpc: number | null; averagePosition: number | null; assumptions?: unknown; adHeavy?: boolean }): Projection | null {
  if (!o.monthlySearches || o.monthlySearches <= 0) return null;
  const a = cleanAssumptions(o.assumptions), searches = Math.round(o.monthlySearches * 3);
  const now = clickShare(o.averagePosition, o.adHeavy), top = clickShare(2, o.adHeavy);
  const r = (lo: number, hi: number): Range => ({ low: Math.round(lo), high: Math.round(hi) });
  const visitsNow = r(searches * now.low, searches * now.high), visitsTop3 = r(searches * top.low, searches * top.high);
  // The cautious end sets the top-three low against today's high, and the other way round.
  const extraVisits = r(Math.max(0, visitsTop3.low - visitsNow.high), Math.max(0, visitsTop3.high - visitsNow.low));
  const extraCalls = r(extraVisits.low * a.callRate, extraVisits.high * a.callRate);
  const extraJobs = r(extraCalls.low * a.closeRate, extraCalls.high * a.closeRate);
  return {
    topShare: top, days: 90, searches, cpc: o.cpc, visitsNow, visitsTop3, extraVisits, extraCalls, extraJobs,
    extraRevenue: r(extraJobs.low * a.jobValue, extraJobs.high * a.jobValue),
    adCost: typeof o.cpc === 'number' && o.cpc > 0 ? r(extraVisits.low * o.cpc, extraVisits.high * o.cpc) : null,
    assumptions: a,
  };
}

/* ───────────── The market's searches: the most searched and the most expensive, as one group ───────────── */

/**
 * What to ask Google's related searches about: the scanned search, and the trade inside it with the
 * urgency, quality and place words taken off ("emergency plumber near me" gives "plumber"), so the
 * group covers the whole market and not only one corner of it.
 */
export function marketSeeds(keyword: string, city: string | null = null): string[] {
  const k = keyword.toLowerCase().replace(/\s+/g, ' ').trim();
  // The town's own name comes off too ("window installation tucson"): the place is given to Google separately.
  const town = (city ?? '').toLowerCase().replace(/[^a-z ]/g, '').trim(), noTown = town && k.includes(town) ? k.replace(town, ' ').replace(/\s+(az|fl|ny|tx|ca|[a-z]{2})$/, (m) => (m.trim().length === 2 ? ' ' : m)).replace(/\s+/g, ' ').trim() : k;
  const head = noTown.replace(/\b(near me|in my area|nearby|around me|close to me|open now)\b/g, ' ').replace(/\b(emergency|24 ?\/? ?7|24 ?(hour|hr)s?|same day|after hours|best|top|cheap|affordable|local|licensed|professional|residential|commercial)\b/g, ' ').replace(/\s+(in|near)\s+[a-z .]+$/, ' ').replace(/\s+/g, ' ').trim();
  // Google answers one seed with nothing often enough that a single seed is never sent: each is given its "near me" form and its
  // close twin (lawyer and attorney, repair and service), which also widens what comes back to the whole trade.
  const TWINS: [RegExp, string][] = [[/\blawyers?\b/, 'attorney'], [/\battorneys?\b/, 'lawyer'], [/\brepair\b/, 'service'], [/\binstallation\b/, 'replacement'], [/\breplacement\b/, 'installation'], [/\bdentist\b/, 'dental office'], [/\bcompany\b/, 'contractor'], [/\bcontractors?\b/, 'company']];
  const base = [...new Set([k, noTown, head].filter((x) => x.length >= 3))], out = new Set(base);
  for (const b of [head, noTown]) {
    if (b.length < 3) continue;
    if (!/near me$/.test(b)) out.add(b + ' near me');
    for (const [re, to] of TWINS) if (re.test(b)) { out.add(b.replace(re, to)); break; }
    out.add('best ' + b.replace(/^best /, ''));
  }
  return [...out].slice(0, 8);
}

export type MarketKeyword = { keyword: string; searches: number; cpc: number | null; why: 'scanned' | 'most searched' | 'highest cost' };
/**
 * The searches a prospect's 90-day range is built on: the scanned search, then the most searched
 * and the most expensive of Google's related searches in the place. Google repeats one set of
 * figures on every search in a family of near-identical ones, so a family is counted once (the
 * first of each pair of figures is kept) and its searches are never added twice.
 */
export function marketGroup(scanned: { keyword: string; searches: number | null; cpc: number | null } | null, ideas: { keyword: string; searches: number | null; cpc: number | null }[], each = 5): MarketKeyword[] {
  const seen = new Set<string>(), out: MarketKeyword[] = [];
  // A family shares its searches AND its price to the cent. With no price to go by, only searches that are the same words (in another order, or plural) are one family: two different searches that both round to 10 a month are not.
  const words = (kw: string) => kw.toLowerCase().split(/\s+/).map((w) => w.replace(/(?<=[a-z]{3})s$/, '')).sort().join(' ');
  const fig = (k: { keyword: string; searches: number | null; cpc: number | null }) => k.searches + '|' + (k.cpc ?? 'w:' + words(k.keyword));
  const add = (k: { keyword: string; searches: number | null; cpc: number | null }, why: MarketKeyword['why']) => {
    if (!k.searches || k.searches <= 0 || seen.has(fig(k)) || out.some((o) => o.keyword === k.keyword)) return;
    seen.add(fig(k));
    out.push({ keyword: k.keyword, searches: k.searches, cpc: k.cpc && k.cpc > 0 ? k.cpc : null, why });
  };
  if (scanned) add(scanned, 'scanned');
  // A search with a handful of lookups a month adds nothing but noise: keep those with real volume, unless that leaves too few.
  const top = Math.max(0, ...ideas.map((k) => k.searches ?? 0)), floor = Math.max(30, Math.round(top * 0.01));
  const real = ideas.filter((k) => (k.searches ?? 0) >= floor), usable = real.length >= 3 ? real : ideas.filter((k) => (k.searches ?? 0) >= 10);
  for (const k of [...usable].sort((a, b) => (b.searches ?? 0) - (a.searches ?? 0))) if (out.filter((o) => o.why === 'most searched').length < each) add(k, 'most searched');
  for (const k of [...usable].filter((k) => k.cpc).sort((a, b) => (b.cpc ?? 0) - (a.cpc ?? 0))) if (out.filter((o) => o.why === 'highest cost').length < each) add(k, 'highest cost');
  return out;
}

/** The 90-day range across a group of searches, each priced at its own cost per click. The prospect's position is measured for the scanned search only; the others are assumed to sit where it does. */
export function groupProjection(o: { keywords: MarketKeyword[]; averagePosition: number | null; assumptions?: unknown; adHeavy?: boolean }): Projection | null {
  // The largest search in full; each other at OVERLAP, so the same searcher is not counted once for every way of wording it.
  const biggest = o.keywords.reduce((m, k) => (k.searches > (m?.searches ?? 0) ? k : m), null as MarketKeyword | null);
  const parts = o.keywords.map((k) => ({ k, p: projection({ monthlySearches: k === biggest ? k.searches : k.searches * OVERLAP, cpc: k.cpc, averagePosition: o.averagePosition, assumptions: o.assumptions, adHeavy: o.adHeavy }) })).filter((x): x is { k: MarketKeyword; p: Projection } => Boolean(x.p));
  if (!parts.length) return null;
  const sum = (f: (p: Projection) => Range | null): Range => parts.reduce((t, x) => { const r = f(x.p); return r ? { low: t.low + r.low, high: t.high + r.high } : t; }, { low: 0, high: 0 });
  const a = cleanAssumptions(o.assumptions), extraVisits = sum((p) => p.extraVisits);
  const r = (lo: number, hi: number): Range => ({ low: Math.round(lo), high: Math.round(hi) });
  const extraCalls = r(extraVisits.low * a.callRate, extraVisits.high * a.callRate), extraJobs = r(extraCalls.low * a.closeRate, extraCalls.high * a.closeRate);
  const adCost = sum((p) => p.adCost);
  return { topShare: clickShare(2, o.adHeavy), overlap: OVERLAP, days: 90, searches: parts.reduce((n, x) => n + x.p.searches, 0), cpc: null, visitsNow: sum((p) => p.visitsNow), visitsTop3: sum((p) => p.visitsTop3), extraVisits, extraCalls, extraJobs, extraRevenue: r(extraJobs.low * a.jobValue, extraJobs.high * a.jobValue), adCost: adCost.high > 0 ? adCost : null, assumptions: a };
}

/* ───────────── The recordings a prospect is shown: its best spot and its worst ───────────── */

export type Recording = { pinId: string; kind: 'best' | 'worst'; rank: number | null; city: string | null };
/**
 * The two screen recordings worth a prospect's time: the search where it ranked best, and the one
 * where it did worst (left out of the results altogether, when that happened anywhere). Only
 * finished points that kept a recording; one of each at most, and never the same point twice.
 */
export function pickRecordings(pins: { id: string; rank: number | null; done: boolean; recorded: boolean; city?: string | null }[]): Recording[] {
  const have = pins.filter((p) => p.done && p.recorded);
  const ranked = have.filter((p) => p.rank !== null).sort((a, b) => a.rank! - b.rank!);
  const best = ranked[0] ?? null;
  const worst = have.find((p) => p.rank === null) ?? (ranked.length > 1 ? ranked[ranked.length - 1] : null);
  const out: Recording[] = [];
  if (best) out.push({ pinId: best.id, kind: 'best', rank: best.rank, city: best.city ?? null });
  if (worst && worst.id !== best?.id && (worst.rank === null || worst.rank !== best?.rank)) out.push({ pinId: worst.id, kind: 'worst', rank: worst.rank, city: worst.city ?? null });
  return out;
}

/**
 * The headline counts of an account's prospecting. A prospect counts as contacted once it is marked
 * contacted, replied or won; as replied once replied or won. Views are of the brief's link.
 */
export function overviewTotals(ps: { status: string; opens: number; reads: number; plays: number; hasEmail?: boolean }[]) {
  const n = (f: (p: (typeof ps)[number]) => boolean) => ps.filter(f).length;
  return {
    unlocked: ps.length, withEmail: n((p) => Boolean(p.hasEmail)),
    contacted: n((p) => ['contacted', 'replied', 'won'].includes(p.status)),
    opened: n((p) => p.opens > 0), read: n((p) => p.reads > 0), watched: n((p) => p.plays > 0),
    replied: n((p) => ['replied', 'won'].includes(p.status)), won: n((p) => p.status === 'won'), skipped: n((p) => p.status === 'skip'),
    views: ps.reduce((t, p) => t + p.opens, 0), plays: ps.reduce((t, p) => t + p.plays, 0),
  };
}

/** The dashboard's views of the pipeline, and which prospects each holds. "hot" is opened or watched with no reply yet. */
export const PIPELINE_FILTERS = ['all', 'hot', 'watched', 'not_sent', 'contacted', 'replied'] as const;
export type PipelineFilter = (typeof PIPELINE_FILTERS)[number];
export function inPipeline(p: { status: string; opens: number; plays: number }, f: PipelineFilter): boolean {
  if (f === 'hot') return (p.opens > 0 || p.plays > 0) && ['unlocked', 'contacted'].includes(p.status);
  if (f === 'watched') return p.plays > 0;
  if (f === 'not_sent') return p.status === 'unlocked';
  if (f === 'contacted') return ['contacted', 'replied', 'won'].includes(p.status);
  if (f === 'replied') return ['replied', 'won'].includes(p.status);
  return true;
}

/** Whether a request looks like a person's browser rather than a mail scanner, a link preview or a script. */
export const looksHuman = (ua: string | null) => Boolean(ua) && !/bot|crawl|spider|preview|slack|facebookexternalhit|whatsapp|telegram|discord|skype|curl|wget|python|node-fetch|axios|headless|phantom|scanner|proofpoint|mimecast|barracuda|safelinks|googleimageproxy|monitor|lighthouse|pingdom|uptime/i.test(ua!);

/* ───────────── The website check: what one fetch of a homepage shows ───────────── */

export type SiteCheck = { url: string; reachable: boolean; https: boolean; mobileViewport: boolean; tapToCall: boolean; email: string | null; adTags: boolean; note: string | null; emails?: string[]; facebook?: string | null; instagram?: string | null; contactForm?: string | null; phone?: string | null; pagesRead?: number; foundBy?: 'listing' | 'typed' };
export type SitePage = { url: string; html: string };
/** Cloudflare's hidden email (data-cfemail): the first byte is the key every later byte is XORed with. */
export function decodeCfEmail(hex: string): string {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i + 1 < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out.toLowerCase();
}

const JUNK_MAIL = /@(?:[a-z0-9-]+\.)*(?:sentry\.io|sentry-next\.wixpress\.com|wixpress\.com|example\.(?:com|org)|domain\.com|email\.com|yourdomain\.com|godaddy\.com|wordpress\.(?:org|com)|w3\.org|schema\.org|gravatar\.com|google\.com|cloudflare\.com|squarespace\.com|wix\.com)$/;
const NOT_MAIL = /\.(?:png|jpe?g|gif|webp|svg|avif|css|js|woff2?|ttf|ico)$|^(?:noreply|no-reply|donotreply|user|name|you|your|email|test)@/;
const bare = (host: string) => host.toLowerCase().replace(/^www\./, '');

/**
 * Every way to reach a business that its own pages give away: emails (mailto links, Cloudflare's
 * hidden ones, the site's structured data, plain text), its Facebook and Instagram pages, a phone
 * number and a contact form. Emails on the site's own domain come first. Nothing is guessed.
 */
export function readContacts(pages: SitePage[], siteUrl: string): { emails: string[]; facebook: string | null; instagram: string | null; contactForm: string | null; phone: string | null } {
  let host = ''; try { host = bare(new URL(siteUrl).hostname); } catch { /* no host to prefer */ }
  const found = new Map<string, number>();
  const add = (raw: string, weight: number) => {
    const e = raw.toLowerCase().replace(/^(?:u003e|%20|mailto:)+/, '').replace(/[.,;:)]+$/, '');
    if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,10}$/.test(e) || NOT_MAIL.test(e) || JUNK_MAIL.test(e) || e.length > 80) return;
    found.set(e, Math.max(found.get(e) ?? 0, weight));
  };
  let facebook: string | null = null, instagram: string | null = null, contactForm: string | null = null, phone: string | null = null;
  for (const pg of pages) {
    const html = pg.html;
    if (!html) continue;
    for (const m of html.matchAll(/data-cfemail=["']([a-f0-9]{6,})["']/gi)) add(decodeCfEmail(m[1]), 3);
    for (const m of html.matchAll(/\/cdn-cgi\/l\/email-protection#([a-f0-9]{6,})/gi)) add(decodeCfEmail(m[1]), 3);
    for (const m of html.matchAll(/mailto:([^"'?\s<>]+)/gi)) { try { add(decodeURIComponent(m[1]), 3); } catch { add(m[1], 3); } }
    for (const m of html.matchAll(/"email"\s*:\s*"(?:mailto:)?([^"]+)"/gi)) add(m[1], 2);
    for (const m of html.replace(/&#64;|&commat;/gi, '@').replace(/&#46;|&period;/gi, '.').matchAll(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,10}/g)) add(m[0], 1);
    facebook ??= html.match(/https?:\/\/(?:www\.|m\.)?facebook\.com\/(?!sharer|share\.php|tr[/?]|plugins|dialog|login|policy|help|privacy|2008|v\d)[A-Za-z0-9._\-/%]{2,120}/i)?.[0].replace(/[/.]+$/, '') ?? null;
    instagram ??= html.match(/https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|reel\/|explore|accounts|embed)[A-Za-z0-9._]{2,60}/i)?.[0] ?? null;
    phone ??= html.match(/href=["']tel:([+0-9().\-\s%]{7,24})["']/i)?.[1].replace(/%20/g, ' ').trim() ?? null;
    if (!contactForm && /contact|get-in-touch|request|quote|estimate|schedule/i.test(pg.url) && /<form[\s>]/i.test(html) && /<textarea|type=["']email["']|name=["'][^"']*(?:message|email)/i.test(html)) contactForm = pg.url;
  }
  const own = (e: string) => (host && (e.endsWith('@' + host) || e.endsWith('.' + host)) ? 1 : 0);
  const emails = [...found.entries()].sort((a, b) => own(b[0]) - own(a[0]) || b[1] - a[1] || a[0].localeCompare(b[0])).map(([e]) => e).slice(0, 5);
  return { emails, facebook, instagram, contactForm, phone };
}

/** The same-site pages worth reading for a way to reach the business: the usual addresses, and what the homepage itself links to. */
export function contactPaths(finalUrl: string, html: string): string[] {
  let base: URL; try { base = new URL(finalUrl); } catch { return []; }
  const out = new Set<string>();
  for (const m of html.matchAll(/href=["']([^"'#]+)(?:#[^"']*)?["']/gi)) {
    if (!/contact|about|get-in-touch|privacy/i.test(m[1]) || /\.(?:pdf|jpe?g|png|css|js)(?:\?|$)/i.test(m[1])) continue;
    try { const u = new URL(m[1], base); if (bare(u.hostname) === bare(base.hostname) && /^https?:$/.test(u.protocol)) out.add(u.origin + u.pathname); } catch { /* not a link */ }
    if (out.size >= 4) break;
  }
  for (const p of ['/contact', '/contact-us', '/about', '/about-us', '/privacy-policy']) out.add(base.origin + p);
  out.delete(base.origin + '/'); out.delete(base.origin + base.pathname);
  return [...out].slice(0, 7);
}

export function readSite(url: string, finalUrl: string, status: number, html: string, more: SitePage[] = []): SiteCheck {
  const ok = status >= 200 && status < 400;
  const c = readContacts([{ url: finalUrl, html }, ...more], finalUrl);
  return {
    url, reachable: ok, https: /^https:\/\//i.test(finalUrl),
    mobileViewport: /<meta[^>]+name=["']viewport["']/i.test(html),
    tapToCall: /href=["']tel:/i.test(html),
    email: c.emails[0] ?? null, emails: c.emails, facebook: c.facebook, instagram: c.instagram, contactForm: c.contactForm, phone: c.phone,
    pagesRead: (html ? 1 : 0) + more.filter((m) => m.html).length,
    adTags: /googleadservices\.com|gtag\(\s*['"]config['"]\s*,\s*['"]AW-|connect\.facebook\.net\/[^"']+\/fbevents\.js|fbq\(/i.test(html),
    note: ok ? null : status ? 'The site answered with an error (' + status + ').' : 'The site did not answer.',
  };
}

/* ───────────── The draft: three pitches, each from what the scan saw ───────────── */

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
const span = (r: Range, f: (n: number) => string = (n) => n.toLocaleString('en-US')) => (r.low === r.high ? f(r.low) : f(r.low) + ' to ' + f(r.high));
const ordinal = (p: number) => { const n = Math.round(p), s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

export function draftMessage(o: { row: ProspectRow; keyword: string; place: string; totalPoints: number; when: string; link: string | null; projection: Projection | null; site: SiteCheck | null }): { subject: string; body: string; variant: ProspectCase } {
  const { row: r } = o, variant = prospectCase(r), area = o.place || 'your area';
  const paid = [r.lsaPoints ? `a Local Services Ad at ${r.lsaPoints}` : '', r.adPoints ? `a Google Ad at ${r.adPoints}` : ''].filter(Boolean).join(' and ');
  const lines: string[] = ['Hi [NAME],', ''];
  lines.push(`I searched “${o.keyword}” from ${o.totalPoints} spots around ${area} on real phones ${o.when}.`);
  if (variant === 'spender') {
    lines.push(r.points ? `${r.name} came up in the local results at only ${r.points} of them.` : `${r.name} did not come up in the local results at any of them.`);
    lines.push(`At the same time you were paying for ads on that search: ${paid} of the spots. Every one of those calls is rented: the day the ads stop, so do the calls.`);
  } else {
    lines.push(`${r.name} came up in the local results at ${r.points} of them, on average around ${ordinal(r.averagePosition ?? 0)}${r.inTop3 ? `, and in the top three at ${r.inTop3}` : ', and never in the top three'}.`);
    if (variant === 'contender_ads') lines.push(`You were also paying for ads on the same search: ${paid} of the spots. You are close enough to the top three that ranking there would replace clicks you pay for now.`);
    else lines.push('That is close: the businesses in the top three take most of the calls, and you are one step outside it.');
  }
  if (o.projection) {
    const p = o.projection;
    lines.push('', `Ranking in the top three for this search would bring an estimated ${span(p.extraVisits)} more visits over 90 days${p.adCost ? `, visits that would cost roughly ${span(p.adCost, money)} to buy as ad clicks` : ''}. Those are estimates from Google’s own keyword figures, not a promise.`);
  }
  if (o.link) lines.push('', `I put the full brief together for you, with the map of every spot and what the top three is worth: ${o.link}`);
  const fixes = o.site && o.site.reachable ? [!o.site.tapToCall ? 'there is no tap-to-call link on a phone' : '', !o.site.https ? 'the site does not load securely (https)' : '', !o.site.mobileViewport ? 'the pages are not set up for a phone screen' : ''].filter(Boolean) : [];
  if (fixes.length) lines.push('', `One thing I noticed on your site: ${fixes.slice(0, 2).join(', and ')}.`);
  lines.push('', 'Worth a ten-minute call this week?', '[YOUR NAME]');
  const subject = variant === 'spender' ? `${r.name}: paying for “${o.keyword}” calls around ${area}` : `Where ${r.name} shows up for “${o.keyword}” around ${area}`;
  return { subject, body: lines.join('\n'), variant };
}
