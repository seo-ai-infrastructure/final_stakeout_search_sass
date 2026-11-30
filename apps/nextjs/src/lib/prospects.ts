import { randomBytes } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { sameBusiness } from '@stakeout/core/businessSite';
import { buildBrief, searchFigures } from '@/lib/brief';
import { visibilityForProspect } from '@/lib/visibilityReport';
import { keywordIdeas } from '@/lib/keywordPrices';
import { listingsNamed } from '@/lib/rivals';
import { canProspect } from '@/lib/prospectAccess';
import { PROSPECT_BRIEF_PACKS } from '@/lib/pricing';
import { redis } from '@stakeout/core/redis';
import { appUrl } from '@/lib/mailer';
import { getAuthenticatedUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { cleanAssumptions, draftMessage, adHeavy, groupProjection, isChain, marketGroup, tradeAssumptions, SAMPLE_ASSUMPTIONS, marketSeeds, projection, prospectKey, prospectRows, contactPaths, looksHuman, overviewTotals, pickRecordings, readSite, type MarketKeyword, type ProspectPoint, type ProspectRow, type SiteCheck } from '@/lib/prospectCore';

/**
 * Prospecting from an account's own scans. Every read and write here is for one account and names
 * its id: a prospect comes only from a scan that account ran, and nothing is pooled across accounts
 * (an admin sees the admin account's own, like anyone else).
 *
 * Looking at a scan's lists is free and uses only what the scan holds. Unlocking one prospect uses
 * one Prospect Brief, once: the record and the deduction go in one transaction, and the one-per-scan
 * constraint makes a double click or a second open free. A Prospect Brief may spend at most one
 * keyword lookup (shared by the whole scan, kept 45 days) and one fetch of the prospect's homepage.
 */
type User = { id: string; role: string };

/** Prospecting is open to the admin account, and to everyone once it is switched on; anyone else gets the same answer as a missing page. */
export async function prospector() {
  const u = await getAuthenticatedUser();
  if (!(await canProspect(u))) throw new InputError('Not found.', 404);
  return u;
}


type Stored = { id: string; user_id: string; scan_id: string; key: string; name: string; status: string; notes: string; website: string | null; data: Record<string, unknown>; share_token: string | null; paid_by: string; created_at: Date; updated_at: Date };
export const STATUSES = ['unlocked', 'contacted', 'replied', 'won', 'skip'];

const kept = async (scope: string, prefix: string) => new Map((await db.$queryRaw<{ key: string; value: string }[]>`SELECT key, value FROM "Kept" WHERE scope = ${scope} AND key LIKE ${prefix + '%'}`).map((r) => [r.key.slice(prefix.length), r.value]));
const keep = (scope: string, key: string, value: string) => db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt") VALUES (${scope}, ${key}, ${value}, now()) ON CONFLICT (scope, key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`;

async function scanOf(u: User, scanId: string) {
  // The account's own scan, finished. An admin too: prospects are never drawn from another account's scans.
  const scan = await db.gridScan.findFirst({ where: { id: scanId, userId: u.id, status: { in: ['COMPLETED', 'PARTIAL'] } }, select: { id: true, keyword: true, targetBusiness: true, city: true, stateCode: true, totalPins: true, completedAt: true, createdAt: true, centerLat: true, centerLng: true, spacingKm: true, gridSize: true } });
  if (!scan) throw new InputError('Unknown scan, or one that has not finished.', 404);
  return scan;
}
async function rowsOf(scanId: string, scanned: string) {
  const pins = await db.gridPin.findMany({ where: { scanId }, select: { status: true, topCompetitors: true, insights: true } });
  const points: ProspectPoint[] = pins.map((p: { status: string; topCompetitors: unknown; insights: unknown }) => {
    const i = (p.insights && typeof p.insights === 'object' ? p.insights : {}) as { finder?: ProspectPoint['finder']; ads?: ProspectPoint['ads'] };
    return { status: p.status, businesses: Array.isArray(p.topCompetitors) ? (p.topCompetitors as string[]) : [], finder: Array.isArray(i.finder) ? i.finder : [], ads: Array.isArray(i.ads) ? i.ads : [] };
  });
  return { rows: prospectRows(points, scanned), done: points.filter((p) => p.status === 'COMPLETED').length };
}
/** Whether the scanned business is one the account manages: a saved business or a listing on a plan. */
async function managed(userId: string, business: string) {
  const [saved, plans] = await Promise.all([
    db.savedBusiness.findMany({ where: { userId }, select: { name: true }, take: 500 }),
    db.gbpPlan.findMany({ where: { userId }, select: { title: true }, take: 500 }),
  ]);
  return [...saved.map((s: { name: string }) => s.name), ...plans.map((p: { title: string | null }) => p.title ?? '')].some((n) => n && sameBusiness(n, business));
}
/* How many Prospect Briefs an account's AI agents may unlock in a calendar month (UTC). Unlocks made on the site never count. */
export const DEFAULT_AGENT_PROSPECTS = 10;
const month = () => new Date().toISOString().slice(0, 7);
export async function agentProspectBudget(userId: string) {
  const rows = await db.$queryRaw<{ scope: string; value: string }[]>`SELECT scope, value FROM "Kept" WHERE (scope = 'agent-prospect-cap' AND key = ${userId}) OR (scope = 'agent-prospect-used' AND key = ${userId + '|' + month()})`;
  const cap = Number(rows.find((r) => r.scope === 'agent-prospect-cap')?.value ?? DEFAULT_AGENT_PROSPECTS), used = Number(rows.find((r) => r.scope === 'agent-prospect-used')?.value ?? 0);
  return { monthlyLimit: cap, usedThisMonth: used, left: Math.max(0, cap - used), month: month() };
}
export async function setAgentProspectCap(userId: string, v: unknown) {
  const n = Math.round(Number(v));
  if (v === null || v === '' || !Number.isFinite(n) || n < 0 || n > 5000) throw new InputError('Give a number of Prospect Briefs between 0 and 5000.');
  await keep('agent-prospect-cap', userId, String(n));
}
/** Counts one against the month, only while it stays within the limit (one statement). Returns how to give it back. */
async function reserveAgentProspect(userId: string) {
  const b = await agentProspectBudget(userId), key = userId + '|' + month();
  const took = await db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt") SELECT 'agent-prospect-used', ${key}, '1', now() WHERE ${b.monthlyLimit} >= 1 ON CONFLICT (scope, key) DO UPDATE SET value = (("Kept".value)::int + 1)::text, "updatedAt" = now() WHERE ("Kept".value)::int < ${b.monthlyLimit}`;
  if (took !== 1) throw new InputError(`This account’s agents have used their ${b.monthlyLimit} Prospect Briefs for ${b.month}. A person can raise the limit on the Connected Accounts page, under AI agents, or unlock this one on the Prospects page.`, 402);
  return async () => { await db.$executeRaw`UPDATE "Kept" SET value = GREATEST(0, (value)::int - 1)::text WHERE scope = 'agent-prospect-used' AND key = ${key}`.catch(() => {}); };
}

/** Prospect Briefs bought and not yet used, whoever the account is (an admin's are never taken). */
export const heldOf = async (userId: string) => (await db.$queryRaw<{ remaining: number }[]>`SELECT remaining FROM prospect_balances WHERE user_id = ${userId}`)[0]?.remaining ?? 0;
/** The packs on sale: key, how many, and the price. */
export const prospectPacks = () => PROSPECT_BRIEF_PACKS.map((p) => ({ key: p.key, briefs: p.prospectBriefs ?? 0, cents: p.cents }));
export const balanceOf = async (u: User) => (u.role === 'ADMIN' ? null : (await db.$queryRaw<{ remaining: number }[]>`SELECT remaining FROM prospect_balances WHERE user_id = ${u.id}`)[0]?.remaining ?? 0);

/** Where a prospect's brief is read: the full brief, about that business alone. */
const briefUrl = (token: string) => appUrl('/prospect/' + token);
/* ───────────── Whether the brief was opened, read and its recordings played ───────────── */

export type Activity = { opens: number; firstOpened: string | null; lastOpened: string | null; reads: number; plays: number; lastPlayed: string | null; /** Each recording that was played: which one, how often, and the furthest anyone watched. */ recordings: { which: string; plays: number; lastPlayed: string; watchedSeconds: number | null; lengthSeconds: number | null }[] };
/** What a prospect's brief link has seen. Counts visits, not people: a link forwarded on looks the same. */
export async function activityOf(prospectId: string): Promise<Activity> {
  const rows = await db.$queryRaw<{ kind: string; n: bigint; first: Date | null; last: Date | null }[]>`SELECT kind, count(*) AS n, min(at) AS first, max(at) AS last FROM prospect_events WHERE prospect_id = ${prospectId} GROUP BY kind`.catch(() => []);
  const of = (k: string) => rows.find((r) => r.kind === k);
  const recs = await db.$queryRaw<{ detail: string | null; n: bigint; last: Date; seconds: number | null; duration: number | null }[]>`SELECT detail, count(*) AS n, max(at) AS last, max(seconds) AS seconds, max(duration) AS duration FROM prospect_events WHERE prospect_id = ${prospectId} AND kind = 'play' GROUP BY detail ORDER BY detail`.catch(() => []);
  const recordings = recs.map((r) => ({ which: r.detail === 'best' ? 'strongest spot' : r.detail === 'worst' ? 'weakest spot' : 'a recording', plays: Number(r.n), lastPlayed: r.last.toISOString(), watchedSeconds: r.seconds, lengthSeconds: r.duration }));
  return { recordings, opens: Number(of('open')?.n ?? 0), firstOpened: of('open')?.first?.toISOString() ?? null, lastOpened: of('open')?.last?.toISOString() ?? null, reads: Number(of('read')?.n ?? 0), plays: Number(of('play')?.n ?? 0), lastPlayed: of('play')?.last?.toISOString() ?? null };
}
/**
 * Notes one visit to a prospect's brief: opened, scrolled through ("read"), or a recording played.
 * Not counted: a scanner or link preview, the account that owns the prospect, and a repeat of the
 * same thing within 30 minutes (so a count is of visits). Keeps the time and phone or desktop; no
 * address, no cookie. Never throws.
 */
export async function noteVisit(v: { id: string; userId: string }, kind: 'open' | 'read' | 'play', req: Request, pinId: string | null = null, /** For a play: which recording, best or worst. */ detail: string | null = null) {
  try {
    const ua = req.headers.get('user-agent');
    if (!looksHuman(ua)) return;
    const me = await getAuthenticatedUser().catch(() => null);
    if (me && (me.id === v.userId || me.role === 'ADMIN')) return;
    const device = /Mobi|Android|iPhone|iPad/i.test(ua ?? '') ? 'phone' : 'desktop';
    await db.$executeRaw`INSERT INTO prospect_events (prospect_id, kind, pin_id, device, detail) SELECT ${v.id}, ${kind}, ${pinId}, ${device}, ${detail} WHERE NOT EXISTS (SELECT 1 FROM prospect_events WHERE prospect_id = ${v.id} AND kind = ${kind} AND pin_id IS NOT DISTINCT FROM ${pinId} AND at > now() - interval '30 minutes')`;
  } catch (e) { console.warn('[prospects] visit not noted:', e instanceof Error ? e.message : e); }
}
/**
 * How far into a recording a visitor got: kept on that recording's latest play, as the furthest
 * second reached. Said by the brief's own player, so a recording opened in its own tab has none.
 */
export async function noteWatch(v: { id: string; userId: string }, pinId: string, seconds: number, duration: number, req: Request) {
  try {
    if (!looksHuman(req.headers.get('user-agent')) || !(seconds > 0) || seconds > 3600) return;
    const me = await getAuthenticatedUser().catch(() => null);
    if (me && (me.id === v.userId || me.role === 'ADMIN')) return;
    const s = Math.round(seconds), d = duration > 0 && duration < 3600 ? Math.round(duration) : null;
    await db.$executeRaw`UPDATE prospect_events SET seconds = greatest(coalesce(seconds, 0), ${s}), duration = coalesce(${d}, duration) WHERE id = (SELECT id FROM prospect_events WHERE prospect_id = ${v.id} AND kind = 'play' AND pin_id = ${pinId} AND at > now() - interval '3 hours' ORDER BY at DESC LIMIT 1)`;
  } catch (e) { console.warn('[prospects] watch time not noted:', e instanceof Error ? e.message : e); }
}
const shown = async (p: Stored) => ({ ...shownBase(p), activity: await activityOf(p.id) });

/** The stored recording behind one of a prospect's chosen points (its key in storage), or null: only the points picked for that brief can be played with its link. */
export async function recordingKey(token: string, pinId: string): Promise<{ view: NonNullable<Awaited<ReturnType<typeof prospectView>>>; key: string } | null> {
  const view = await prospectView(token);
  if (!view || !view.recordings.some((r) => r.pinId === pinId)) return null;
  const pin = await db.gridPin.findFirst({ where: { id: pinId, scanId: view.scan.id }, select: { videoUrl: true, scanId: true } });
  if (!pin?.videoUrl) return null;
  const key = pin.videoUrl.startsWith('https://') ? decodeURIComponent(new URL(pin.videoUrl).pathname.slice(1)) : pin.videoUrl;
  return key.startsWith('scans/' + pin.scanId + '/') ? { view, key } : null;
}

/**
 * The account's prospecting at a glance: every prospect it has unlocked, across all its scans, with
 * what each brief's link has seen, the totals, and the latest visits. The account's own only.
 */
export async function prospectOverview(u: User) {
  const rows = await db.$queryRaw<{ id: string; name: string; status: string; scan_id: string; created_at: Date; updated_at: Date; website: string | null; email: string | null; phone: string | null; lsa: number | null; ads: number | null; pos: number | null; last_at: Date | null; secs: number | null; dur: number | null; opens: bigint; reads: bigint; plays: bigint; last_open: Date | null; last_play: Date | null }[]>`
    SELECT p.id, p.name, p.status, p.scan_id, p.created_at, p.updated_at, p.website, p.data->'site'->'emails'->>0 AS email, p.data->'site'->>'phone' AS phone, (p.data->'row'->>'lsaPoints')::int AS lsa, (p.data->'row'->>'adPoints')::int AS ads, (p.data->'row'->>'averagePosition')::float AS pos, max(e.at) AS last_at, max(e.seconds) AS secs, max(e.duration) AS dur,
      count(e.id) FILTER (WHERE e.kind = 'open') AS opens, count(e.id) FILTER (WHERE e.kind = 'read') AS reads, count(e.id) FILTER (WHERE e.kind = 'play') AS plays,
      max(e.at) FILTER (WHERE e.kind = 'open') AS last_open, max(e.at) FILTER (WHERE e.kind = 'play') AS last_play
    FROM prospects p LEFT JOIN prospect_events e ON e.prospect_id = p.id WHERE p.user_id = ${u.id} GROUP BY p.id ORDER BY greatest(max(e.at), p.updated_at) DESC LIMIT 500`;
  const scans = rows.length ? await db.gridScan.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.scan_id))] }, userId: u.id }, select: { id: true, keyword: true, city: true, stateCode: true } }) : [];
  const scanOfId = new Map(scans.map((s: { id: string; keyword: string; city: string | null; stateCode: string | null }) => [s.id, s] as const));
  const recent = rows.length ? await db.$queryRaw<{ id: string; scan_id: string; name: string; phone: string | null; kind: string; device: string | null; at: Date; detail: string | null; seconds: number | null; duration: number | null }[]>`SELECT p.id, p.scan_id, p.name, p.data->'site'->>'phone' AS phone, e.kind, e.device, e.at, e.detail, e.seconds, e.duration FROM prospect_events e JOIN prospects p ON p.id = e.prospect_id WHERE p.user_id = ${u.id} ORDER BY e.at DESC LIMIT 20` : [];
  const prospects = rows.map((r) => { const s = scanOfId.get(r.scan_id); return { id: r.id, name: r.name, status: r.status, scanId: r.scan_id, keyword: s?.keyword ?? '', place: [s?.city, s?.stateCode].filter(Boolean).join(', '), unlockedAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(), hasEmail: Boolean(r.email), email: r.email, phone: r.phone, localServicesAdPoints: r.lsa ?? 0, googleAdPoints: r.ads ?? 0, averagePosition: r.pos, lastActivity: r.last_at?.toISOString() ?? null, watchedSeconds: r.secs, recordingSeconds: r.dur, opens: Number(r.opens), reads: Number(r.reads), plays: Number(r.plays), lastOpened: r.last_open?.toISOString() ?? null, lastPlayed: r.last_play?.toISOString() ?? null }; });
  return { totals: overviewTotals(prospects), prospects, held: await heldOf(u.id), recent: recent.map((e) => { const s = scanOfId.get(e.scan_id); return { id: e.id, scanId: e.scan_id, keyword: s?.keyword ?? '', place: [s?.city, s?.stateCode].filter(Boolean).join(', '), phone: e.phone, name: e.name, kind: e.kind, device: e.device, which: e.kind === 'play' ? (e.detail === 'best' ? 'strongest spot' : e.detail === 'worst' ? 'weakest spot' : null) : null, watchedSeconds: e.seconds, recordingSeconds: e.duration, at: e.at.toISOString() }; }) };
}

/** The site's bare domain ("trueplumbers.com"), for an email finder to search by. */
const rootOf = (website: string | null) => { try { return website ? new URL(website).hostname.toLowerCase().replace(/^www\./, '') : null; } catch { return null; } };
/** Every way found to reach the business, in one place. */
const contactOf = (site: SiteCheck | null | undefined) => (site ? { emails: site.emails ?? (site.email ? [site.email] : []), contactPage: site.contactForm ?? null, facebook: site.facebook ?? null, instagram: site.instagram ?? null, phone: site.phone ?? null } : null);
const shownBase = (p: Stored) => { const { fullBrief: _old, ...data } = p.data as { fullBrief?: unknown } & Record<string, unknown>; void _old; return { id: p.id, key: p.key, name: p.name, status: p.status, notes: p.notes, website: p.website, unlockedAt: p.created_at, link: p.share_token ? briefUrl(p.share_token) : null, rootDomain: rootOf(p.website), contact: contactOf(data.site as SiteCheck | null | undefined), ...data }; };

/**
 * The prospect's own visibility score: the scan's report made over with the prospect as its subject,
 * scored as any business's is. From stored scan data alone (no lookup).
 */
async function scoreFor(o: { scanId: string; userId: string; name: string; website: string | null; token: string }) {
  const v = await visibilityForProspect({ scanId: o.scanId, userId: o.userId, name: o.name, website: o.website, link: '/prospect/' + o.token }, null);
  const b = (await buildBrief(v, { lookUp: false, assumptions: null, link: { report: '/prospect/' + o.token } })) as unknown as { headline?: { score?: number; first?: number; points?: number } };
  return typeof b.headline?.score === 'number' ? { score: b.headline.score, at: new Date().toISOString() } : null;
}

/**
 * The market's searches for a scan: Google's related searches around the scanned one, in the same
 * place, as one group of the most searched and the most expensive. One paid request, kept 45 days
 * for the scan, so every prospect on it shares it.
 */
async function marketFor(scan: { id: string; keyword: string; city?: string | null }, figures: { searches: number | null; cpc: number | null; code?: number } | null): Promise<MarketKeyword[]> {
  const scanned = figures ? { keyword: scan.keyword.toLowerCase(), searches: figures.searches, cpc: figures.cpc } : null;
  if (!figures?.code) return marketGroup(scanned, []);
  const key = 'stakeout:prospect:market:v6:' + scan.id + ':' + figures.code;
  const kept = await redis().get(key).catch(() => null);
  if (kept) return JSON.parse(kept) as MarketKeyword[];
  const ideas = await keywordIdeas(marketSeeds(scan.keyword, scan.city), { location_code: figures.code }, 'en', 200).catch((e) => { console.warn('[prospects] related searches not had:', e instanceof Error ? e.message : e); return null; });
  const group = marketGroup(scanned, (ideas?.results ?? []).map((k) => ({ keyword: k.keyword, searches: k.searches, cpc: k.cpc })));
  console.info(`[prospects] related searches for "${scan.keyword}" · seeds ${JSON.stringify(marketSeeds(scan.keyword, scan.city))} · ${ideas ? ideas.found + ' found, ' + ideas.results.length + ' read' : 'none had'} · top ${JSON.stringify((ideas?.results ?? []).slice(0, 4).map((k) => [k.keyword, k.searches, k.cpc]))} · ${group.length} kept`);
  // A group of one is not kept: the next unlock asks again rather than living with a thin answer for 45 days.
  if (ideas && group.length > 1) await redis().set(key, JSON.stringify(group), 'EX', 45 * 86400).catch(() => null);
  return group;
}


/** The scans an account can prospect from, newest first. */
export const prospectScans = (u: User) => db.gridScan.findMany({ where: { userId: u.id, status: { in: ['COMPLETED', 'PARTIAL'] } }, orderBy: { createdAt: 'desc' }, take: 60, select: { id: true, keyword: true, targetBusiness: true, city: true, stateCode: true, totalPins: true, createdAt: true } });

/** A scan's two lists (free), with what is unlocked, the chain tags and the client switch. */
export async function prospectLists(u: User, scanId: string) {
  const scan = await scanOf(u, scanId);
  const [{ rows, done }, tags, switches, unlocked, isManaged, balance] = await Promise.all([
    rowsOf(scan.id, scan.targetBusiness), kept('prospect-chain', u.id + '|'), kept('prospect-client', u.id + '|'),
    db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE user_id = ${u.id} AND scan_id = ${scan.id}`, managed(u.id, scan.targetBusiness), balanceOf(u),
  ]);
  const set = switches.get(scan.id);
  // On for a managed client's scan unless switched off by hand; off for any other unless switched on.
  const client = set === undefined ? isManaged : set === '1';
  const got = new Map(unlocked.map((p) => [p.key, p]));
  // What each unlocked prospect's link has seen, for the table's badges.
  const seenRows = unlocked.length ? await db.$queryRaw<{ prospect_id: string; kind: string; n: bigint; last: Date }[]>`SELECT prospect_id, kind, count(*) AS n, max(at) AS last FROM prospect_events WHERE prospect_id IN (SELECT id FROM prospects WHERE user_id = ${u.id} AND scan_id = ${scan.id}) GROUP BY prospect_id, kind`.catch(() => []) : [];
  const seenOf = (id: string, kind: string) => seenRows.find((x) => x.prospect_id === id && x.kind === kind);
  const listed = rows.filter((r) => r.list).map((r) => {
    const tag = tags.has(r.key) ? tags.get(r.key) === '1' : null, p = got.get(r.key);
    return { ...r, chain: isChain(r.name, tag), chainTagged: tag !== null, status: p?.status ?? null, prospectId: p?.id ?? null, opens: p ? Number(seenOf(p.id, 'open')?.n ?? 0) : 0, lastOpened: (p && seenOf(p.id, 'open')?.last?.toISOString()) || null, played: p ? Number(seenOf(p.id, 'play')?.n ?? 0) > 0 : false };
  });
  return {
    scan: { id: scan.id, keyword: scan.keyword, business: scan.targetBusiness, place: [scan.city, scan.stateCode].filter(Boolean).join(', '), points: scan.totalPins, pointsDone: done, at: scan.completedAt ?? scan.createdAt },
    client, clientByDefault: isManaged, seen: rows.length,
    // A client's competitors are not offered for a pitch: the lists come back empty while the switch is on.
    contenders: client ? [] : listed.filter((r) => r.list === 'contender'), spenders: client ? [] : listed.filter((r) => r.list === 'spender'),
    balance,
  };
}

/** One fetch of a homepage, read for what a phone visitor needs. Private and odd addresses are refused. */
export async function checkSite(raw: string): Promise<SiteCheck> {
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : 'https://' + raw.trim()); } catch { throw new InputError('That is not a website address.'); }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || /(^|\.)(localhost|internal|local)$/i.test(url.hostname) || (url.port && !['80', '443'].includes(url.port))) throw new InputError('That is not a public website address.');
  const UA = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36', Accept: 'text/html' };
  const text = async (res: Response) => (/html|text/i.test(res.headers.get('content-type') ?? 'text/html') ? (await res.text()).slice(0, 600000) : '');
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(9000), headers: UA });
    const html = await text(res), final = res.url || url.toString();
    // The pages a business's email usually sits on, read at once; one that is missing or slow is left out.
    const more = res.ok ? await Promise.all(contactPaths(final, html).map(async (u) => {
      try { const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(4000), headers: UA }); return { url: r.url || u, html: r.ok && new URL(r.url || u).hostname.replace(/^www\./, '') === new URL(final).hostname.replace(/^www\./, '') ? await text(r) : '' }; } catch { return { url: u, html: '' }; }
    })) : [];
    return readSite(url.toString(), final, res.status, html, more);
  } catch {
    return readSite(url.toString(), url.toString(), 0, '');
  }
}

/**
 * A prospect's website, when nobody has typed one: from its Google listing, found by searching Maps
 * for its name near the scan's centre, and taken only when a listing's name is the prospect's. Then
 * the site is read.
 */
async function findSite(name: string, scan: { centerLat: number; centerLng: number; city?: string | null; stateCode?: string | null }): Promise<{ website: string; site: SiteCheck; phone: string | null } | null> {
  const found = await listingsNamed(name, scan.centerLat, scan.centerLng).catch((e) => { console.warn('[prospects] listing not had:', e instanceof Error ? e.message : e); return []; });
  const l = found.find((x) => x.website && sameBusiness(name, x.title)) ?? null;
  if (!l?.website) return null;
  // Without the tracking marks a listing's link carries (utm_source and the like).
  let clean = l.website; try { const u = new URL(l.website); [...u.searchParams.keys()].filter((k) => /^(utm_|gclid|fbclid|y_source)/i.test(k)).forEach((k) => u.searchParams.delete(k)); clean = u.toString().replace(/\?$/, ''); } catch { /* as given */ }
  const site = await checkSite(clean).catch(() => null);
  if (!site) return null;
  return { website: site.url, site: { ...site, phone: site.phone ?? l.phone, foundBy: 'listing' }, phone: l.phone };
}

/** The scan's keyword figures: its own town, else the town most of its points are in. One lookup, kept for the whole scan. */
async function figuresFor(scan: { id: string; keyword: string; city: string | null; stateCode: string | null }) {
  const towns = await db.gridPin.groupBy({ by: ['city'], where: { scanId: scan.id }, _count: { city: true }, orderBy: { _count: { city: 'desc' } }, take: 3 }).catch(() => []);
  // The county most points sit in, from each point's census tract ("Census Tract 104.01, Polk County").
  const census = await db.gridPin.findMany({ where: { scanId: scan.id }, select: { census: true } }).catch(() => []);
  const counties = census.map((p: { census: unknown }) => /,\s*([^,]+ (?:County|Parish|Borough))\s*$/i.exec(String((p.census as { tract?: { nm?: unknown } } | null)?.tract?.nm ?? ''))?.[1]).filter((x: string | undefined): x is string => Boolean(x));
  const tally = new Map<string, number>(); for (const c of counties) tally.set(c, (tally.get(c) ?? 0) + 1);
  const county = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return searchFigures(scan.keyword, [scan.city, ...towns.map((t: { city: string }) => t.city)], scan.stateCode, county).catch(() => null);
}

function build(row: ProspectRow, scan: Awaited<ReturnType<typeof scanOf>>, done: number, figures: { searches: number | null; cpc: number | null; via: string; place?: string; code?: number } | null, site: SiteCheck | null, assumptions: unknown, link: string | null, market: MarketKeyword[] = []) {
  // Starting assumptions fit the trade (a case is not a drain repair) until the account sets its own.
  assumptions = assumptions ?? tradeAssumptions(scan.keyword);
  // The range is built on the market's group of searches when there is one; otherwise on the scanned search alone.
  const built0 = (market.length ? groupProjection({ keywords: market, averagePosition: row.averagePosition, assumptions, adHeavy: adHeavy(scan.keyword) }) : null) ?? projection({ monthlySearches: figures?.searches ?? null, cpc: figures?.cpc ?? null, averagePosition: row.averagePosition, assumptions, adHeavy: adHeavy(scan.keyword) });
  // A market too small to be worth a dollar figure gets no range at all, rather than a brief that pitches $0.
  const proj = built0 && built0.extraRevenue.high > 0 ? built0 : null;
  const when = 'on ' + (scan.completedAt ?? scan.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  const draft = draftMessage({ row, keyword: scan.keyword, place: [scan.city, scan.stateCode].filter(Boolean).join(', '), totalPoints: done, when, link, projection: proj, site });
  return { row, figures, market, site, assumptions: cleanAssumptions(assumptions), projection: proj, draft, keyword: scan.keyword, place: [scan.city, scan.stateCode].filter(Boolean).join(', '), totalPoints: done };
}

/** Unlocks one prospect: free to open again, one Prospect Brief the first time (an admin's are not counted). */
export async function unlock(u: User, scanId: string, key: string, o: { agent?: boolean } = {}) {
  const scan = await scanOf(u, scanId);
  const had = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE user_id = ${u.id} AND scan_id = ${scan.id} AND key = ${key}`)[0];
  if (had) return { prospect: await shown(had), charged: false };
  if ((await prospectLists(u, scanId)).client) throw new InputError('This scan is marked as your client’s, so its competitors are hidden from prospecting.', 409);
  const { rows, done } = await rowsOf(scan.id, scan.targetBusiness);
  const row = rows.find((r) => r.key === key && r.list);
  if (!row) throw new InputError('That business is not on this scan’s prospect lists.', 404);
  if (u.role !== 'ADMIN' && ((await balanceOf(u)) ?? 0) < 1) throw new InputError('No Prospect Briefs left. A pack adds more.', 402);
  // An agent's unlock counts against the month's limit for agents; it is given back if nothing was unlocked.
  const giveBack = o.agent ? await reserveAgentProspect(u.id) : null;
  // The one lookup a Prospect Brief may make; a failure leaves the projection out rather than stopping the unlock.
  const figures = await figuresFor(scan);
  const token = randomBytes(18).toString('base64url'), id = 'pr_' + randomBytes(12).toString('hex');
  const market = await marketFor(scan, figures);
  const found = await findSite(row.name, scan);
  const built = build(row, scan, done, figures, found?.site ?? null, null, briefUrl(token), market);
  const visibility = await scoreFor({ scanId: scan.id, userId: u.id, name: row.name, website: found?.website ?? null, token }).catch((e) => { console.warn('[prospects] not scored:', e instanceof Error ? e.message : e); return null; });
  const data = { ...built, ...(visibility ? { visibility } : {}) };
  try {
    await db.$transaction(async (tx) => {
      // The record first: a second click meets the one-per-scan constraint here, before anything is taken.
      await tx.$executeRaw`INSERT INTO prospects (id, user_id, scan_id, key, name, website, data, share_token, paid_by) VALUES (${id}, ${u.id}, ${scan.id}, ${key}, ${row.name}, ${found?.website ?? null}, ${JSON.stringify(data)}::jsonb, ${token}, ${u.role === 'ADMIN' ? 'admin' : 'bought'})`;
      if (u.role !== 'ADMIN') {
        const took = await tx.$executeRaw`UPDATE prospect_balances SET remaining = remaining - 1, updated_at = now() WHERE user_id = ${u.id} AND remaining > 0`;
        if (took !== 1) throw new InputError('No Prospect Briefs left. A pack adds more.', 402);
      }
    });
  } catch (e) {
    await giveBack?.();
    if (e instanceof InputError) throw e;
    // Someone got there first (a double click): what they made is returned, and nothing more is taken.
    const now = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE user_id = ${u.id} AND scan_id = ${scan.id} AND key = ${key}`)[0];
    if (now) return { prospect: await shown(now), charged: false };
    throw e;
  }
  const made = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE id = ${id}`)[0];
  return { prospect: await shown(made), charged: u.role !== 'ADMIN' };
}

/** Changes to an unlocked prospect: its status, notes, website (checked when given), or the projection's assumptions. All free. */
export async function updateProspect(u: User, id: string, b: { status?: unknown; notes?: unknown; website?: unknown; assumptions?: unknown; recheck?: unknown }) {
  const p = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE id = ${id} AND user_id = ${u.id}`)[0];
  if (!p) throw new InputError('Unknown prospect.', 404);
  let status = p.status, notes = p.notes, website = p.website, data = p.data as ReturnType<typeof build> & { visibility?: unknown; fullBrief?: unknown };
  if (typeof b.status === 'string') { if (!STATUSES.includes(b.status)) throw new InputError('Unknown status.'); status = b.status; }
  if (typeof b.notes === 'string') notes = b.notes.slice(0, 4000);
  let site: SiteCheck | undefined = typeof b.website === 'string' && b.website.trim() ? { ...(await checkSite(b.website)), foundBy: 'typed' } : b.recheck === true && website ? { ...(await checkSite(website)), foundBy: (data.site as SiteCheck | null)?.foundBy } : undefined;
  if (typeof b.website === 'string') website = b.website.trim() ? site!.url : null;
  else if (b.recheck === true && !website) { const f = await findSite(p.name, await scanOf(u, p.scan_id)); if (f) { site = f.site; website = f.website; } }
  if (site !== undefined || b.assumptions !== undefined || b.recheck === true || (typeof b.website === 'string' && !b.website.trim())) {
    const scan = await scanOf(u, p.scan_id);
    // Figures that could not be had when it was unlocked are asked for again (the same single, kept lookup).
    const figures = data.figures?.code && b.recheck !== true ? data.figures : (await figuresFor(scan)) ?? data.figures;
    const market = data.market?.length && b.recheck !== true ? data.market : await marketFor(scan, figures);
    const score = b.recheck === true || !data.visibility || website !== p.website ? await scoreFor({ scanId: p.scan_id, userId: u.id, name: p.name, website, token: p.share_token ?? '' }).catch(() => null) : null;
    data = { ...build(data.row, scan, data.totalPoints, figures, typeof b.website === 'string' && !b.website.trim() ? null : site ?? data.site, b.assumptions ?? ((['callRate', 'closeRate', 'jobValue'] as const).every((k) => data.assumptions?.[k] === SAMPLE_ASSUMPTIONS[k]) ? null : data.assumptions), p.share_token ? briefUrl(p.share_token) : null, market), ...(score ?? data.visibility ? { visibility: score ?? data.visibility } : {}) };
  }
  await db.$executeRaw`UPDATE prospects SET status = ${status}, notes = ${notes}, website = ${website}, data = ${JSON.stringify(data)}::jsonb, updated_at = now() WHERE id = ${id} AND user_id = ${u.id}`;
  return await shown({ ...p, status, notes, website, data: data as unknown as Record<string, unknown> });
}

export async function getProspect(u: User, id: string) {
  const p = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE id = ${id} AND user_id = ${u.id}`)[0];
  if (!p) throw new InputError('Unknown prospect.', 404);
  return await shown(p);
}

/** An account's own settings: a chain tag on a business name, or the client switch on a scan. */
export async function setTag(u: User, b: { chain?: { key?: unknown; on?: unknown }; client?: { scanId?: unknown; on?: unknown } }) {
  if (b.chain && typeof b.chain.key === 'string' && typeof b.chain.on === 'boolean') await keep('prospect-chain', u.id + '|' + prospectKey(b.chain.key), b.chain.on ? '1' : '0');
  else if (b.client && typeof b.client.scanId === 'string' && typeof b.client.on === 'boolean') { await scanOf(u, b.client.scanId); await keep('prospect-client', u.id + '|' + b.client.scanId, b.client.on ? '1' : '0'); }
  else throw new InputError('Say what to set.');
}

/** What the public link shows: the prospect and where it ranks, point by point. Never the scanned business. */
export async function prospectView(token: string) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(token)) return null;
  const p = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE share_token = ${token}`)[0];
  if (!p) return null;
  const scan = await db.gridScan.findFirst({ where: { id: p.scan_id, userId: p.user_id }, select: { id: true, keyword: true, city: true, stateCode: true, gridSize: true, completedAt: true, centerLat: true, centerLng: true, spacingKm: true } });
  if (!scan) return null;
  const pins = await db.gridPin.findMany({ where: { scanId: scan.id }, orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }], select: { id: true, city: true, videoUrl: true, rowIdx: true, colIdx: true, lat: true, lng: true, status: true, topCompetitors: true } });
  const at = (list: unknown) => { const i = (Array.isArray(list) ? (list as string[]) : []).findIndex((n) => prospectKey(String(n)) === p.key); return i < 0 ? null : i + 1; };
  const recordings = pickRecordings(pins.map((x: { id: string; city: string | null; videoUrl: string | null; status: string; topCompetitors: unknown }) => ({ id: x.id, rank: at(x.topCompetitors), done: x.status === 'COMPLETED', recorded: Boolean(x.videoUrl), city: x.city })));
  return { id: p.id, name: p.name, userId: p.user_id, website: p.website, recordings, data: p.data as ReturnType<typeof build>, scan, pins: pins.map((x: { rowIdx: number; colIdx: number; lat: number; lng: number; status: string; topCompetitors: unknown }) => ({ rowIdx: x.rowIdx, colIdx: x.colIdx, lat: x.lat, lng: x.lng, status: x.status, rankFound: at(x.topCompetitors), targetCitedInAi: null, hasAiOverview: null })) };
}

