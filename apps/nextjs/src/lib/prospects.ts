import { randomBytes } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { sameBusiness } from '@stakeout/core/businessSite';
import { buildBrief, searchFigures } from '@/lib/brief';
import { visibilityForProspect } from '@/lib/visibilityReport';
import { appUrl } from '@/lib/mailer';
import { getAuthenticatedUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { cleanAssumptions, draftMessage, isChain, projection, prospectKey, prospectRows, readSite, type ProspectPoint, type ProspectRow, type SiteCheck } from '@/lib/prospectCore';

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

/** Prospecting is open to the admin account only for now; anyone else gets the same answer as a missing page. */
export async function prospector() {
  const u = await getAuthenticatedUser();
  if (u.role !== 'ADMIN') throw new InputError('Not found.', 404);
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

export const balanceOf = async (u: User) => (u.role === 'ADMIN' ? null : (await db.$queryRaw<{ remaining: number }[]>`SELECT remaining FROM prospect_balances WHERE user_id = ${u.id}`)[0]?.remaining ?? 0);

/** Where a prospect's brief is read: the full brief, about that business alone. */
const briefUrl = (token: string) => appUrl('/reports/brief.html?prospect=' + token);
const shown = (p: Stored) => { const { fullBrief, ...data } = p.data as { fullBrief?: { at?: string } } & Record<string, unknown>; return { id: p.id, key: p.key, name: p.name, status: p.status, notes: p.notes, website: p.website, unlockedAt: p.created_at, link: p.share_token ? briefUrl(p.share_token) : null, mapLink: p.share_token ? appUrl('/prospect/' + p.share_token) : null, fullBriefAt: fullBrief?.at ?? null, ...data }; };

/**
 * The prospect's own visibility report and revenue brief, compiled once and kept with the prospect:
 * the scan's report made over with the prospect as its subject, then the brief built from it with
 * live local ad prices. Opening the link never pays for a lookup; compiling again is the owner's call.
 */
async function compileBrief(o: { scanId: string; userId: string; name: string; website: string | null; token: string }) {
  const v = await visibilityForProspect({ scanId: o.scanId, userId: o.userId, name: o.name, website: o.website, link: '/reports/visibility.html?prospect=' + o.token }, null);
  const brief = await buildBrief(v, { lookUp: true, assumptions: null, link: { report: '/reports/visibility.html?prospect=' + encodeURIComponent(o.token) } });
  return { at: new Date().toISOString(), brief: JSON.parse(JSON.stringify(brief)) };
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
  const listed = rows.filter((r) => r.list).map((r) => {
    const tag = tags.has(r.key) ? tags.get(r.key) === '1' : null, p = got.get(r.key);
    return { ...r, chain: isChain(r.name, tag), chainTagged: tag !== null, status: p?.status ?? null, prospectId: p?.id ?? null };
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
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36', Accept: 'text/html' } });
    const html = /html|text/i.test(res.headers.get('content-type') ?? 'text/html') ? (await res.text()).slice(0, 600000) : '';
    return readSite(url.toString(), res.url || url.toString(), res.status, html);
  } catch {
    return readSite(url.toString(), url.toString(), 0, '');
  }
}

/** The scan's keyword figures: its own town, else the town most of its points are in. One lookup, kept for the whole scan. */
async function figuresFor(scan: { id: string; keyword: string; city: string | null; stateCode: string | null }) {
  const towns = await db.gridPin.groupBy({ by: ['city'], where: { scanId: scan.id }, _count: { city: true }, orderBy: { _count: { city: 'desc' } }, take: 3 }).catch(() => []);
  return searchFigures(scan.keyword, [scan.city, ...towns.map((t: { city: string }) => t.city)], scan.stateCode).catch(() => null);
}

function build(row: ProspectRow, scan: Awaited<ReturnType<typeof scanOf>>, done: number, figures: { searches: number | null; cpc: number | null; via: string; place?: string } | null, site: SiteCheck | null, assumptions: unknown, link: string | null) {
  const proj = projection({ monthlySearches: figures?.searches ?? null, cpc: figures?.cpc ?? null, averagePosition: row.averagePosition, assumptions });
  const when = 'on ' + (scan.completedAt ?? scan.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  const draft = draftMessage({ row, keyword: scan.keyword, place: [scan.city, scan.stateCode].filter(Boolean).join(', '), totalPoints: done, when, link, projection: proj, site });
  return { row, figures, site, assumptions: cleanAssumptions(assumptions), projection: proj, draft, keyword: scan.keyword, place: [scan.city, scan.stateCode].filter(Boolean).join(', '), totalPoints: done };
}

/** Unlocks one prospect: free to open again, one Prospect Brief the first time (an admin's are not counted). */
export async function unlock(u: User, scanId: string, key: string, o: { agent?: boolean } = {}) {
  const scan = await scanOf(u, scanId);
  const had = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE user_id = ${u.id} AND scan_id = ${scan.id} AND key = ${key}`)[0];
  if (had) return { prospect: shown(had), charged: false };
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
  const built = build(row, scan, done, figures, null, null, briefUrl(token));
  // The full brief is compiled now, by the owner's unlock; if it cannot be, the prospect is still unlocked and it can be compiled again later.
  const fullBrief = await compileBrief({ scanId: scan.id, userId: u.id, name: row.name, website: null, token }).catch((e) => { console.warn('[prospects] brief not compiled:', e instanceof Error ? e.message : e); return null; });
  const data = { ...built, ...(fullBrief ? { fullBrief } : {}) };
  try {
    await db.$transaction(async (tx) => {
      // The record first: a second click meets the one-per-scan constraint here, before anything is taken.
      await tx.$executeRaw`INSERT INTO prospects (id, user_id, scan_id, key, name, data, share_token, paid_by) VALUES (${id}, ${u.id}, ${scan.id}, ${key}, ${row.name}, ${JSON.stringify(data)}::jsonb, ${token}, ${u.role === 'ADMIN' ? 'admin' : 'bought'})`;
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
    if (now) return { prospect: shown(now), charged: false };
    throw e;
  }
  const made = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE id = ${id}`)[0];
  return { prospect: shown(made), charged: u.role !== 'ADMIN' };
}

/** Changes to an unlocked prospect: its status, notes, website (checked when given), or the projection's assumptions. All free. */
export async function updateProspect(u: User, id: string, b: { status?: unknown; notes?: unknown; website?: unknown; assumptions?: unknown; recheck?: unknown }) {
  const p = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE id = ${id} AND user_id = ${u.id}`)[0];
  if (!p) throw new InputError('Unknown prospect.', 404);
  let status = p.status, notes = p.notes, website = p.website, data = p.data as ReturnType<typeof build> & { fullBrief?: unknown };
  if (typeof b.status === 'string') { if (!STATUSES.includes(b.status)) throw new InputError('Unknown status.'); status = b.status; }
  if (typeof b.notes === 'string') notes = b.notes.slice(0, 4000);
  const site = typeof b.website === 'string' && b.website.trim() ? await checkSite(b.website) : b.recheck === true && website ? await checkSite(website) : undefined;
  if (typeof b.website === 'string') website = b.website.trim() ? site!.url : null;
  if (site !== undefined || b.assumptions !== undefined || b.recheck === true || (typeof b.website === 'string' && !b.website.trim())) {
    const scan = await scanOf(u, p.scan_id);
    // Figures that could not be had when it was unlocked are asked for again (the same single, kept lookup).
    const kept = data.fullBrief;
    data = { ...build(data.row, scan, data.totalPoints, data.figures ?? (await figuresFor(scan)), typeof b.website === 'string' && !b.website.trim() ? null : site ?? data.site, b.assumptions ?? data.assumptions, p.share_token ? briefUrl(p.share_token) : null), ...(kept ? { fullBrief: kept } : {}) };
    // Compiled again when asked, when there is none yet, or when the website (which decides whose site an AI answer cited) changed.
    if (p.share_token && (b.recheck === true || !kept || website !== p.website)) {
      const again = await compileBrief({ scanId: p.scan_id, userId: u.id, name: p.name, website, token: p.share_token }).catch((e) => { console.warn('[prospects] brief not compiled:', e instanceof Error ? e.message : e); return null; });
      if (again) data = { ...data, fullBrief: again };
    }
  }
  await db.$executeRaw`UPDATE prospects SET status = ${status}, notes = ${notes}, website = ${website}, data = ${JSON.stringify(data)}::jsonb, updated_at = now() WHERE id = ${id} AND user_id = ${u.id}`;
  return shown({ ...p, status, notes, website, data: data as unknown as Record<string, unknown> });
}

export async function getProspect(u: User, id: string) {
  const p = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE id = ${id} AND user_id = ${u.id}`)[0];
  if (!p) throw new InputError('Unknown prospect.', 404);
  return shown(p);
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
  const pins = await db.gridPin.findMany({ where: { scanId: scan.id }, orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }], select: { rowIdx: true, colIdx: true, lat: true, lng: true, status: true, topCompetitors: true } });
  const at = (list: unknown) => { const i = (Array.isArray(list) ? (list as string[]) : []).findIndex((n) => prospectKey(String(n)) === p.key); return i < 0 ? null : i + 1; };
  return { name: p.name, userId: p.user_id, website: p.website, data: p.data as ReturnType<typeof build>, scan, pins: pins.map((x: { rowIdx: number; colIdx: number; lat: number; lng: number; status: string; topCompetitors: unknown }) => ({ rowIdx: x.rowIdx, colIdx: x.colIdx, lat: x.lat, lng: x.lng, status: x.status, rankFound: at(x.topCompetitors), targetCitedInAi: null, hasAiOverview: null })) };
}

/** What the prospect's public pages read: the report made over for it, and its compiled brief. Never a paid lookup. */
export async function prospectReport(token: string, brand: { name: string; accent: string | null; logo: string | null } | null, want: 'visibility' | 'brief') {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(token)) throw new InputError('Report unavailable.', 404);
  const p = (await db.$queryRaw<Stored[]>`SELECT * FROM prospects WHERE share_token = ${token}`)[0];
  if (!p) throw new InputError('Report unavailable.', 404);
  const kept = (p.data as { fullBrief?: { brief?: Record<string, unknown> } }).fullBrief?.brief;
  if (want === 'brief' && kept) return { ...kept, brand, canEdit: false };
  const v = await visibilityForProspect({ scanId: p.scan_id, userId: p.user_id, name: p.name, website: p.website, link: '/reports/visibility.html?prospect=' + token }, brand);
  if (want === 'visibility') return v;
  return { ...(await buildBrief(v, { lookUp: false, assumptions: null, link: { report: '/reports/visibility.html?prospect=' + encodeURIComponent(token) } })), canEdit: false };
}
export const prospectOwner = async (token: string) => (/^[A-Za-z0-9_-]{16,40}$/.test(token) ? (await db.$queryRaw<{ user_id: string }[]>`SELECT user_id FROM prospects WHERE share_token = ${token}`)[0]?.user_id ?? null : null);
