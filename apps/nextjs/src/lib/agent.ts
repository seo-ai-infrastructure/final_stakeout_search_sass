import { accountNames } from '@stakeout/core/clients';
import { underReportName } from '@stakeout/core/clientNames';
import { db } from '@stakeout/db';
import { aiPositionOf, finderTruncated, localRankOf, noLocalResults } from '@stakeout/core/localRank';
import { InputError } from '@stakeout/core/grid';
import { topRivals } from '@stakeout/core/gbpGaps';
import { PREVIEWS, callSummary, toolCall, type Call } from '@stakeout/core/agentTools';
import { scanDiagnosis } from '@stakeout/core/scanDiagnosis';
import { firstLook, type LookRow } from '@stakeout/core/firstLook';
import { changeBack } from '@stakeout/core/gbpWatch';
import type { FieldChange, GbpLocation } from '@stakeout/core/gbp';
import { activity } from '@/lib/agentLog';
import { createEmbed, embedFor } from '@/lib/embeds';
import { isProspectTool, runProspectTool } from '@/lib/prospectAgent';
import { isInsightTool } from '@/lib/insightTools';
import { canProspect } from '@/lib/prospectAccess';
import { prospectLists, unlock, agentProspectBudget } from '@/lib/prospects';
import { brandForUser } from '@stakeout/core/brands';
import { acting, type ActingUser } from '@/lib/acting';
import { GET as listings } from '@/app/api/admin/gbp/route';
import { GET as location } from '@/app/api/admin/gbp/location/route';
import { GET as insights } from '@/app/api/admin/gbp/insights/route';
import { GET as extrasGet, POST as extrasPost } from '@/app/api/admin/gbp/extras/route';
import { GET as reviewsGet, POST as reviewsPost } from '@/app/api/admin/gbp/reviews/route';
import { GET as postsGet, POST as postsPost, PATCH as postsPatch, DELETE as postsDelete } from '@/app/api/admin/gbp/posts/route';
import { GET as queuesGet, POST as queuesPost } from '@/app/api/admin/gbp/queues/route';
import { GET as mediaGet, POST as mediaPost, DELETE as mediaDelete } from '@/app/api/admin/gbp/media/route';
import { GET as categories } from '@/app/api/admin/gbp/categories/route';
import { POST as overview } from '@/app/api/admin/google/overview/route';
import { POST as update } from '@/app/api/admin/gbp/update/route';
import { GET as watch, POST as watchPost } from '@/app/api/admin/gbp/watch/route';
import { POST as explore } from '@/app/api/admin/google/explore/route';
import { GET as site } from '@/app/api/admin/google/site/route';
import { GET as scans } from '@/app/api/scans/route';
import { POST as scanCreate } from '@/app/api/scans/create/route';
import { POST as scanAction } from '@/app/api/scans/[scanId]/route';
import { compareProblem, compareScans, type ComparedScan } from '@stakeout/core/scanCompare';
import { scheduleText } from '@stakeout/core/grid';
import { getListed } from '@stakeout/core/citeSites';
import { needsReply, isLow, type Review } from '@stakeout/core/gbpReviews';
import type { GbpChange } from '@stakeout/core/gbp';
import type { GbpPost } from '@stakeout/core/gbpPosts';
import { keptRivals } from '@/lib/rivals';
import { siteFromScans } from '@/lib/businessSite';
import { agentBudget, reserveAgentCredits } from '@/lib/agentLimits';
import { postproxy } from '@/lib/postproxy';
import { appUrl } from '@/lib/mailer';

/**
 * Carries out a tool call for an account's AI agent by handing it to the same handler the site's
 * own pages use, as that account. So an agent meets every check a person does (whose listing it
 * is, the plan it is on, what Google allows), and nothing an agent does skips the edit log.
 */
type Handler = (req: Request) => Promise<Response>;
const ROUTES: Record<string, Handler> = {
  'listings GET': listings as unknown as Handler,
  'location GET': location,
  'insights GET': insights,
  'extras GET': extrasGet,
  'extras POST': extrasPost,
  'reviews GET': reviewsGet,
  'reviews POST': reviewsPost,
  'posts GET': postsGet,
  'posts POST': postsPost,
  'posts PATCH': postsPatch,
  'posts DELETE': postsDelete,
  'queues GET': queuesGet,
  'queues POST': queuesPost,
  'media GET': mediaGet,
  'media POST': mediaPost,
  'media DELETE': mediaDelete,
  'categories GET': categories,
  'overview POST': overview,
  'watch POST': watchPost,
  'update POST': update,
  'watch GET': watch as unknown as Handler,
  'explore POST': explore,
  'site GET': site,
  'scans GET': scans as unknown as Handler,
  'scan-create POST': scanCreate,
};

// A first page can establish positions for the listed businesses only.
const partialMiss = (p: { status: string; rankFound: number | null; proxyMeta: unknown }) =>
  p.status === 'COMPLETED' && p.rankFound === null && !noLocalResults(p.proxyMeta) && finderTruncated(p.proxyMeta);
const partialNote = 'Only the first local results page was captured. The business was absent from that page and its rank is unknown.';

/** A scan as the comparison takes it: its grid and, at each point, the rank and the first three businesses. */
async function gridOf(user: ActingUser, id: string): Promise<ComparedScan> {
  const scan = await db.gridScan.findFirst({ where: { id, ...(user.role === 'ADMIN' ? {} : { userId: user.id }) }, select: { id: true, keyword: true, targetBusiness: true, gridSize: true, spacingKm: true, centerLat: true, centerLng: true, targetType: true, createdAt: true } });
  if (!scan) throw new InputError('Unknown scan: ' + id + '.', 404);
  const pins = await db.gridPin.findMany({ where: { scanId: id }, orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }], select: { rowIdx: true, colIdx: true, status: true, rankFound: true, topCompetitors: true, proxyMeta: true } });
  return { id: scan.id, keyword: scan.keyword, business: scan.targetBusiness, gridSize: scan.gridSize, spacingKm: scan.spacingKm, centerLat: scan.centerLat, centerLng: scan.centerLng, targetType: scan.targetType, createdAt: scan.createdAt, pins: pins.map((p) => ({ row: p.rowIdx, col: p.colIdx, status: p.status, rank: localRankOf(p.proxyMeta, p.rankFound), rankUnknown: partialMiss(p), top3: (Array.isArray(p.topCompetitors) ? (p.topCompetitors as unknown[]) : []).filter((x): x is string => typeof x === 'string').slice(0, 3) })) };
}

/** Two scans of the same grid, point by point. */
async function compare(user: ActingUser, b: { a: string; b: string; timezone: string }) {
  const [x, y] = await Promise.all([gridOf(user, b.a), gridOf(user, b.b)]);
  const problem = compareProblem(x, y);
  if (problem) throw new InputError(problem);
  let zone = b.timezone;
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); } catch { zone = 'UTC'; }
  return compareScans(x, y, zone);
}

/** One scan, small enough for an agent to read: the rank at each point and which other businesses are seen most among the first three. */
async function scanSummary(user: ActingUser, id: string) {
  const scanned = await db.gridScan.findFirst({
    where: { id, ...(user.role === 'ADMIN' ? {} : { userId: user.id }) },
    select: { id: true, userId: true, targetType: true, scheduleType: true, scheduleCron: true, keyword: true, targetBusiness: true, targetKgmid: true, targetDomain: true, centerLat: true, centerLng: true, status: true, solv: true, gridSize: true, spacingKm: true, city: true, stateCode: true, totalPins: true, completedPins: true, failedPins: true, createdAt: true, trackAiOverviews: true },
  });
  if (!scanned) throw new InputError('Unknown scan.', 404);
  const readPins = await db.gridPin.findMany({ where: { scanId: id }, orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }], select: { lat: true, lng: true, rowIdx: true, colIdx: true, city: true, status: true, rankFound: true, topCompetitors: true, hasAiOverview: true, targetCitedInAi: true, aiCitations: true, proxyMeta: true } });
  // Under the name the account's reports use.
  const { pins: rawPins, ...scan } = underReportName({ ...scanned, pins: readPins }, await accountNames(scanned.userId));
  // A page with no map pack has no local rank: its stored rank, if any, is the place in the AI answer.
  const pins = rawPins.map((p) => ({ ...p, rankFound: localRankOf(p.proxyMeta, p.rankFound), noLocal: noLocalResults(p.proxyMeta), aiPosition: aiPositionOf(p.proxyMeta, p.rankFound) }));
  const done = pins.filter((p) => p.status === 'COMPLETED');
  const withLocal = done.filter((p) => !p.noLocal);
  const unknown = withLocal.filter(partialMiss).length;
  const ranked = withLocal.filter((p) => p.rankFound !== null);
  // Rivals are counted in local results only: an AI answer's list is not a map pack.
  const rivals = topRivals(withLocal.map((p) => ({ status: p.status, topCompetitors: p.topCompetitors as string[] | null })), scan.targetBusiness, 8);
  // Categories, rating and review count for the three most often above the business, from what is already kept.
  const known = await keptRivals(rivals.slice(0, 3).map((r) => r.name), scan.centerLat, scan.centerLng).catch(() => ({}) as Awaited<ReturnType<typeof keptRivals>>);
  const answered = done.filter((p) => p.hasAiOverview);
  const maps = scan.targetType === 'mobile_maps';
  const repeats = scheduleText(scan.scheduleType, scan.scheduleCron);
  const { userId: _owner, targetKgmid: _listing, targetDomain: _site, targetType: _type, trackAiOverviews: _ai, centerLat: _lat, centerLng: _lng, scheduleType: _kind, scheduleCron: _cron, ...shown } = scan;
  // A scan with no website of its own borrows the one from the account's other scans of the same business.
  const website = scan.targetDomain ?? (await siteFromScans(scan.userId, scan.targetBusiness).catch(() => null));
  const cited = getListed(done, website);
  // Where it is strong and weak, by direction and distance, and who is first where it is not.
  const diagnosis = scanDiagnosis({ lat: scan.centerLat, lng: scan.centerLng }, pins.filter((p) => !partialMiss(p)).map((p) => ({ lat: p.lat, lng: p.lng, status: p.status, rank: p.rankFound, noLocal: p.noLocal, first: p.topCompetitors as string[] | null })), scan.targetBusiness);
  const left = pins.filter((p) => !['COMPLETED', 'FAILED'].includes(p.status)).length;
  return {
    ...shown,
    website,
    ...(left && !['COMPLETED', 'PARTIAL', 'FAILED'].includes(scan.status) ? { progress: `${pins.length - left} of ${pins.length} points done. wait_for_scan waits for the rest.` } : {}),
    ...(diagnosis ? { diagnosis } : {}),
    searchedIn: maps ? 'Google Maps app' : 'Google search in Chrome',
    ...(repeats ? { repeats } : {}),
    points: pins.map((p) => ({ row: p.rowIdx, col: p.colIdx, lat: p.lat, lng: p.lng, city: p.city, status: p.status, rank: p.rankFound, ...(partialMiss(p) ? { localResults: partialNote, rankUnknown: true } : p.noLocal ? { localResults: 'none on the page (no map pack): local rank not applicable', ...(p.aiPosition != null ? { aiAnswerPosition: p.aiPosition } : {}) } : {}), ...(scan.trackAiOverviews ? { aiAnswer: p.hasAiOverview, citedInAi: p.targetCitedInAi } : {}) })),
    averageRank: ranked.length ? Math.round((ranked.reduce((n, p) => n + (p.rankFound ?? 0), 0) / ranked.length) * 10) / 10 : null,
    notFoundAt: withLocal.length - ranked.length - unknown,
    ...(unknown ? { unknownRankAt: unknown } : {}),
    noMapPackAt: done.length - withLocal.length,
    topRivals: rivals.map((r, i) => ({ name: r.name, inTopThreeAtPoints: r.points, ...(i < 3 ? known[r.name] ?? { details: 'Not looked up yet: a person can open this scan’s rival comparison on the site to fetch them.' } : {}) })),
    ...(maps ? { aiAnswers: 'Not applicable: this scan searched the Google Maps app, which shows no AI Overview. A scan in Google search (the default) always records them.' } : {}),
    ...(scan.trackAiOverviews ? { aiAnswers: { pointsWithAnAnswer: answered.length, pointsCitingTheBusiness: answered.filter((p) => p.targetCitedInAi).length, ownSiteCitedAt: cited.ownAnswers, mostCitedSites: [...cited.act, ...cited.others].sort((a, b) => b.answers - a.answers).slice(0, 10).map((c) => ({ site: c.site, name: c.name, answers: c.answers, share: c.share })) } } : {}),
  };
}

/** Keeps an answer to a size an agent can take in: long lists are cut, and the cut is said. */
function trim(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) {
    const max = depth === 0 ? 400 : 250;
    const out = v.slice(0, max).map((x) => trim(x, depth + 1));
    return v.length > max ? [...out, `…and ${v.length - max} more`] : out;
  }
  // A time stays a time: taken apart as an object it would come out empty.
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, trim(x, depth + 1)]));
  return typeof v === 'string' && v.length > 6000 ? v.slice(0, 6000) + '…' : v;
}

type Invoke = <T = Record<string, unknown>>(route: string, method: string, o?: { query?: Record<string, string>; body?: Record<string, unknown> }) => Promise<T>;
/** Fields an agent may settle by itself when someone else changed them; everything else waits for a person. */
const SAFE_FIELDS = new Set(['description', 'regularHours', 'specialHours']);

/**
 * Decides one change the watchdog found. A description or hours are accepted or put back at once
 * (the edit goes through the editor's own checks and its log). An identity field is left open: the
 * answer says a person has to decide it, so an agent can never confirm or undo one by itself.
 */
async function resolveChange(invoke: Invoke, b: { id: string; action: 'accept' | 'revert' }) {
  const w = await invoke<{ open: { id: string; profileId: string; locationId: string; title: string | null; field: string; label: string; was: string; now: string; revert: GbpChange | null }[] }>('watch', 'GET');
  const d = w.open.find((x) => x.id === b.id);
  if (!d) throw new InputError('Unknown change, or one that has already been dealt with. list_changes shows the open ones.', 404);
  const about = { listing: d.title, field: d.label, was: d.was, now: d.now };
  const staged = (why: string) => ({ done: false, staged: true, ...about, message: why + ' Nothing was changed. A person decides it on the Changes tab: ' + appUrl('/profiles?tab=changes') });
  if (!SAFE_FIELDS.has(d.field)) return staged(`“${d.label}” is an identity field, which an agent may not confirm or undo.`);
  if (b.action === 'accept') {
    await invoke('watch', 'POST', { body: { action: 'keep', id: d.id } });
    return { done: true, action: 'accepted', ...about };
  }
  if (!d.revert) return staged('This change cannot be put back from here (the earlier value is no longer held, or the hours are a kind the editor cannot write).');
  let edit: Record<string, unknown> | null = null;
  try {
    edit = await invoke('update', 'POST', { body: { profile: d.profileId, location: d.locationId, change: d.revert as Record<string, unknown> } });
  } catch (e) {
    // Already back as it was (Google or someone else got there first): the change is still closed.
    if (!(e instanceof InputError) || !/^Nothing to change/.test(e.message)) throw e;
  }
  await invoke('watch', 'POST', { body: { action: 'reverted', id: d.id } });
  return { done: true, action: 'reverted', ...about, ...(edit ? { edit: { status: edit.status, waiting: edit.waiting } } : {}) };
}

/** One short read of what needs attention. Each part is read on its own, so one that fails does not hide the rest. */
async function briefing(user: ActingUser, invoke: Invoke) {
  const part = async <T,>(f: () => Promise<T>): Promise<T | { problem: string }> => { try { return await f(); } catch (e) { return { problem: e instanceof InputError ? e.message : 'Could not be read just now.' }; } };
  const listed = await part(() => invoke<{ profiles: { id: string; name: string; locations: { id: string; name: string; plan: string | null }[] }[] }>('listings', 'GET'));
  // The listings an agent can work on: the ones on a plan (for an admin, the first dozen).
  const mine = 'profiles' in listed ? listed.profiles.flatMap((p) => p.locations.filter((l) => l.plan).map((l) => ({ profile: p.id, location: l.id, name: l.name }))).slice(0, 12) : [];
  const [changes, reviews, posts, scans, budget, activity] = await Promise.all([
    part(async () => {
      const w = await invoke<{ open: { id: string; title: string | null; field: string; label: string; was: string; now: string }[] }>('watch', 'GET');
      return { waiting: w.open.length, first: w.open.slice(0, 8).map((d) => ({ id: d.id, listing: d.title, field: d.label, was: d.was.slice(0, 120), now: d.now.slice(0, 120), agentMayResolve: SAFE_FIELDS.has(d.field) })) };
    }),
    part(async () => {
      const pages = await Promise.all(mine.slice(0, 8).map((l) => invoke<{ reviews: Review[]; total: number }>('reviews', 'GET', { query: { profile: l.profile, location: l.location, page: '1' } }).then((r) => ({ l, r })).catch(() => null)));
      const open = pages.flatMap((x) => (x ? x.r.reviews.filter(needsReply).map((r) => ({ x, r })) : []));
      return {
        listingsRead: pages.filter(Boolean).length, withoutReply: open.length, withoutReplyAt3StarsOrFewer: open.filter((o) => isLow(o.r)).length,
        draftsWaitingForAPerson: open.filter((o) => o.r.agentDraft).length,
        oldestFirst: open.sort((a, b) => String(a.r.postedAt).localeCompare(String(b.r.postedAt))).slice(0, 6).map((o) => ({ profile: o.x.l.profile, listing: o.x.l.name, review: o.r.id, stars: o.r.stars, author: o.r.author, postedAt: o.r.postedAt, text: o.r.text.slice(0, 160), hasDraft: Boolean(o.r.agentDraft) })),
        note: 'From the newest 50 reviews of each listing.',
      };
    }),
    part(async () => {
      const all = await invoke<{ posts: (GbpPost & { profile: string })[] }>('posts', 'GET', { query: { all: '1' } });
      const names = new Map(mine.map((l) => [l.location, l.name]));
      const waiting = all.posts.filter((p) => p.state === 'scheduled'), week = Date.now() - 7 * 86400000;
      const out = all.posts.filter((p) => p.state === 'published' && Date.parse(String(p.at)) > week);
      return {
        scheduled: waiting.length, next: waiting[0] ? { listing: names.get(waiting[0].location) ?? waiting[0].location, at: waiting[0].at } : null, publishedLast7Days: out.length,
        failed: all.posts.filter((p) => p.state === 'failed' && Date.parse(String(p.at)) > Date.now() - 14 * 86400000).slice(0, 5).map((p) => ({ listing: names.get(p.location) ?? p.location, id: p.id, at: p.at, error: p.error })),
        listingsWithNoPostIn7Days: mine.filter((l) => !out.some((p) => p.location === l.location) && !waiting.some((p) => p.location === l.location)).map((l) => l.name).slice(0, 12),
      };
    }),
    part(async () => {
      const names = await accountNames(user.id);
      const rows = (await db.gridScan.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 40, select: { id: true, keyword: true, targetBusiness: true, targetKgmid: true, status: true, solv: true, createdAt: true } })).map((s) => ({ ...s, targetBusiness: names.name(s) }));
      const same = (a: (typeof rows)[number], b: (typeof rows)[number]) => a.keyword.toLowerCase() === b.keyword.toLowerCase() && a.targetBusiness.toLowerCase() === b.targetBusiness.toLowerCase();
      return rows.slice(0, 6).map((s, i) => {
        const before = rows.slice(i + 1).find((x) => x.status === 'COMPLETED' && same(x, s));
        return { id: s.id, keyword: s.keyword, business: s.targetBusiness, status: s.status, at: s.createdAt, shareOfLocalVoice: s.solv, before: before ? { id: before.id, shareOfLocalVoice: before.solv, at: before.createdAt } : null };
      });
    }),
    part(() => agentBudget(user.id).then((b) => ({ scanCreditsLeftThisMonth: b.left, monthlyLimit: b.cap, usedThisMonth: b.used }))),
    // The service's own tally of the last week: every connected account for an admin, a customer's own otherwise. Left out when it cannot be read.
    (async () => {
      type Sum = { posts?: { published?: number; published_previous?: number | null; failed?: number }; reviews?: { awaiting_reply?: number } };
      const groups = user.role === 'ADMIN' ? [undefined] : (await db.gbpAccount.findMany({ where: { userId: user.id, profileId: { not: null } }, select: { groupId: true }, take: 5 }).catch(() => [])).map((g: { groupId: string }) => g.groupId);
      const got = (await Promise.all(groups.map((g: string | undefined) => postproxy<Sum>('/api/summary', { query: { window: '7d', profile_group_id: g } }).catch(() => null)))).filter((r): r is Sum => Boolean(r?.posts));
      if (!got.length) return null;
      const sum = (f: (r: Sum) => number | null | undefined) => got.reduce((n, r) => n + (Number(f(r)) || 0), 0);
      return { last7Days: { postsPublished: sum((r) => r.posts?.published), postsPublishedTheWeekBefore: sum((r) => r.posts?.published_previous), postsFailed: sum((r) => r.posts?.failed) }, reviewsAwaitingReplyOnTheWholeGoogleAccount: sum((r) => r.reviews?.awaiting_reply) };
    })(),
  ]);
  // An account with no listing on a plan (a free one, or one that only scans): what is open to its agent, said first.
  const google = user.role === 'ADMIN' || mine.length ? null : await db.googleConnection.findUnique({ where: { userId: user.id }, select: { userId: true } }).catch(() => null);
  const startHere = user.role !== 'ADMIN' && !mine.length
    ? {
        open: 'Everything about this account’s scans: list_scans, get_scan (with a diagnosis of where it is weak), get_scan_point, compare_scans, share_scan, wait_for_scan, and start_scan with the account’s phone sessions.' + (google ? ' Search Console and Analytics too: website_first_look, search_console, analytics, inspect_url.' : ''),
        ...(google ? {} : { connectGoogle: 'Search Console and Analytics open once Google is connected on the Connected Accounts page: ' + appUrl('/profiles') }),
        closed: 'The listing tools (reviews, posts, edits) need the listing on a plan.',
        firstJob: 'The "first_look" playbook: what the scans and Search Console say, and the three things to fix first.',
      }
    : null;
  return {
    asOf: new Date().toISOString(),
    ...(startHere ? { startHere } : {}),
    // An admin reaches every connected listing, so "on a plan" would be wrong for one: this briefing looks at the first dozen and says so.
    listings: 'profiles' in listed
      ? user.role === 'ADMIN'
        ? { connected: listed.profiles.reduce((n, p) => n + p.locations.length, 0), coveredByThisBriefing: mine.length, note: 'An admin account reaches every connected listing. The reviews and posts below cover only the listings in `list` (the first ' + mine.length + '); use list_listings and the listing tools for the rest.', list: mine }
        : { onAPlan: mine.length, connected: listed.profiles.reduce((n, p) => n + p.locations.length, 0), list: mine }
      : listed,
    changesNobodyHereMade: changes, reviews, posts, latestScans: scans, agentScanBudget: budget, ...(activity ? { activity } : {}),
  };
}

const own = (user: ActingUser) => (user.role === 'ADMIN' ? {} : { userId: user.id });
const ENDED = ['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED', 'CANCELED'];

/** The AI answer as it read on the page, without the marks the capture leaves around highlighted words. */
const aiText = (t: string | null) => (t ? t.replace(/\[Highlight (?:start|end)\]\n?/g, '').replace(/\n\s*([,.;:])/g, '$1').replace(/\n{2,}/g, '\n').trim() : t);

/** One point of a scan in full: the page as Google showed it there, the AI answer and its sources, and where the recording is. */
async function scanPoint(user: ActingUser, q: { scanId: string; row: string; col: string }) {
  const scan = await db.gridScan.findFirst({ where: { id: q.scanId, ...own(user) }, select: { id: true, keyword: true, targetBusiness: true, shareToken: true, targetType: true } });
  if (!scan) throw new InputError('Unknown scan.', 404);
  const p = await db.gridPin.findFirst({ where: { scanId: scan.id, rowIdx: Number(q.row), colIdx: Number(q.col) }, select: { id: true, lat: true, lng: true, city: true, stateCode: true, zip: true, status: true, rankFound: true, topCompetitors: true, hasAiOverview: true, targetCitedInAi: true, aiOverviewText: true, aiCitations: true, proxyMeta: true, videoUrl: true, evidenceSha256: true, updatedAt: true } });
  if (!p) throw new InputError('This scan has no point at that row and col. get_scan lists its points.', 404);
  const noLocal = noLocalResults(p.proxyMeta);
  return trim({
    scanId: scan.id, keyword: scan.keyword, business: scan.targetBusiness, row: Number(q.row), col: Number(q.col),
    searchedFrom: { town: [p.city, p.stateCode].filter(Boolean).join(', '), zip: p.zip, lat: p.lat, lng: p.lng },
    searchedIn: scan.targetType === 'mobile_maps' ? 'Google Maps app' : 'Google search in Chrome',
    status: p.status, searchedAt: p.status === 'COMPLETED' ? p.updatedAt : null,
    rank: localRankOf(p.proxyMeta, p.rankFound),
    ...(partialMiss(p) ? { localResults: partialNote, rankUnknown: true } : noLocal ? { localResults: 'none on the page (no map pack)' } : {}),
    businessesInOrder: Array.isArray(p.topCompetitors) ? p.topCompetitors : [],
    aiOverview: p.hasAiOverview ? { namesTheBusiness: p.targetCitedInAi, text: aiText(p.aiOverviewText), cites: p.aiCitations ?? [] } : scan.targetType === 'mobile_maps' ? 'Not applicable in the Maps app.' : 'None on this page.',
    evidence: {
      recording: !p.videoUrl ? 'No recording was kept for this point.' : scan.shareToken ? appUrl('/api/proof/' + p.id + '?share=' + scan.shareToken) : 'On the scan’s page, for someone signed in: ' + appUrl('/scans/' + scan.id) + '. share_scan makes a public link.',
      ...(p.evidenceSha256 ? { fingerprint: p.evidenceSha256 } : {}),
    },
  });
}

const miles = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 3958.8, d = (x: number) => (x * Math.PI) / 180, dLat = d(b.lat - a.lat), dLng = d(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(d(a.lat)) * Math.cos(d(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 10) / 10;
};
type PointInsights = { you?: { pos?: number | null; miles?: number | null }; ads?: { name?: string; where?: string }[]; finder?: { ad?: boolean; pos?: number | null; name?: string; miles?: number | null; rating?: number | null; reviews?: number | null }[]; ai?: { shown?: boolean; named?: unknown[]; presence?: { named?: boolean; featured?: unknown; websiteCited?: boolean; listingCitedAsSource?: boolean; citedSites?: string[] } } };

/**
 * Why the business ranks where it does at one point: the page as the phone saw it there, read for
 * what pushed the business down (a single-business panel, ads, distance, an AI answer that named
 * others). With no row and col it takes the point where the business did worst.
 */
async function explainPoint(user: ActingUser, a: Record<string, unknown>) {
  const id = String(a.scanId ?? '');
  const scan = await db.gridScan.findFirst({ where: { id, ...own(user) }, select: { id: true, keyword: true, targetBusiness: true, centerLat: true, centerLng: true, targetType: true } });
  if (!scan) throw new InputError('Unknown scan.', 404);
  const pins = await db.gridPin.findMany({ where: { scanId: scan.id }, select: { rowIdx: true, colIdx: true, lat: true, lng: true, city: true, stateCode: true, status: true, rankFound: true, topCompetitors: true, hasAiOverview: true, targetCitedInAi: true, aiCitations: true, proxyMeta: true, insights: true } });
  const done = pins.filter((p) => p.status === 'COMPLETED');
  if (!done.length) throw new InputError('This scan has no finished points yet. wait_for_scan waits for it.');
  const measured = done.filter((p) => !partialMiss(p));
  const rankOf = (p: (typeof pins)[number]) => localRankOf(p.proxyMeta, p.rankFound);
  const given = a.row !== undefined && a.row !== null && a.col !== undefined && a.col !== null;
  const p = given
    ? pins.find((x) => x.rowIdx === Number(a.row) && x.colIdx === Number(a.col))
    : [...measured].sort((x, y) => (rankOf(y) ?? 99) - (rankOf(x) ?? 99) || miles({ lat: scan.centerLat, lng: scan.centerLng }, y) - miles({ lat: scan.centerLat, lng: scan.centerLng }, x))[0] ?? done[0];
  if (!p) throw new InputError('This scan has no point at that row and col. get_scan lists its points.', 404);
  if (p.status !== 'COMPLETED') throw new InputError('That point has no reading (' + p.status.toLowerCase() + '). Pick another, or leave row and col out.');
  const ins = (p.insights ?? {}) as PointInsights;
  const rank = rankOf(p), noLocal = noLocalResults(p.proxyMeta);
  const order = (Array.isArray(p.topCompetitors) ? p.topCompetitors : []) as string[];
  const organic = (ins.finder ?? []).filter((f) => !f.ad);
  const ads = ins.ads ?? [];
  const adsAbove = ads.filter((x) => x.where === 'local_services' || x.where === 'results');
  const away = miles({ lat: scan.centerLat, lng: scan.centerLng }, p);
  const first = order[0] && order[0] !== scan.targetBusiness ? order[0] : order[1];
  const firstRow = organic.find((f) => f.name === first);
  const better = done.filter((x) => { const r = rankOf(x); return r !== null && r <= 3; }).length;
  const reasons: string[] = [];
  if (partialMiss(p)) reasons.push(partialNote);
  else if (noLocal) reasons.push('Google showed no map pack on this page, so there was no local list to be in.');
  else if (rank === null) reasons.push(`The business was not among the local results the phone saw here${order.length ? ` (${order.length} businesses were listed)` : ''}.`);
  else if (rank === 1) reasons.push('The business was first in the local results here.');
  else reasons.push(`The business was ${rank}${rank === 2 ? 'nd' : rank === 3 ? 'rd' : 'th'} in the local results here${first ? `, behind ${first}` : ''}.`);
  if (order.length === 1 && first && !finderTruncated(p.proxyMeta)) reasons.push(`One business took the whole screen: Google showed a single-business panel for ${first} and no list of three.`);
  if (rank !== 1 && firstRow?.miles != null && ins.you?.miles != null && firstRow.miles + 0.3 < ins.you.miles) reasons.push(`${first} is closer to this point (${firstRow.miles} mi) than the business is (${ins.you.miles} mi), and distance weighs heavily in local results.`);
  else if (!partialMiss(p) && rank !== 1 && away >= 3) reasons.push(`This point is ${away} miles from the centre of the scan; rankings usually fall with distance from the business.`);
  if (rank !== 1 && firstRow?.reviews != null) reasons.push(`${first} shows ${firstRow.rating ?? '?'} stars from ${firstRow.reviews} reviews.`);
  if (adsAbove.length) reasons.push(`${adsAbove.length} ad${adsAbove.length === 1 ? '' : 's'} ran above the results (${[...new Set(adsAbove.map((x) => x.name))].slice(0, 4).join(', ')}), pushing every unpaid result down the screen.`);
  // Paid places inside the local list itself that sat above the business.
  const list = ins.finder ?? [], mine = list.findIndex((f) => !f.ad && rank !== null && f.pos === rank);
  const paidAhead = (mine < 0 ? list : list.slice(0, mine)).filter((f) => f.ad);
  if (paidAhead.length && rank !== 1) reasons.push(`${paidAhead.length} paid listing${paidAhead.length === 1 ? '' : 's'} sat in the local list ahead of the business (${paidAhead.map((f) => f.name).slice(0, 4).join(', ')}).`);
  if (scan.targetType !== 'mobile_maps') {
    if (!p.hasAiOverview) reasons.push('Google gave no AI answer on this page.');
    else if (p.targetCitedInAi || ins.ai?.presence?.named) reasons.push('Google’s AI answer named the business here.');
    else reasons.push('Google gave an AI answer here and it did not name the business' + (ins.ai?.presence?.citedSites?.length ? `; it drew on ${ins.ai.presence.citedSites.slice(0, 5).join(', ')}.` : '.'));
  }
  return {
    scanId: scan.id, keyword: scan.keyword, business: scan.targetBusiness, row: p.rowIdx, col: p.colIdx, pickedBecause: given ? 'asked for' : !measured.length ? 'only partial lists were captured' : 'the point where the business did worst',
    searchedFrom: { town: [p.city, p.stateCode].filter(Boolean).join(', '), milesFromScanCentre: away },
    rank, ...(partialMiss(p) ? { rankUnknown: true } : {}), businessesInOrder: order.slice(0, 10),
    localResults: organic.slice(0, 10).map((f) => ({ position: f.pos, name: f.name, miles: f.miles, rating: f.rating, reviews: f.reviews })),
    ads: ads.map((x) => ({ name: x.name, kind: x.where === 'local_services' ? 'Local Services Ad' : x.where === 'finder' ? 'ad in the local list' : 'search ad' })),
    aiAnswer: scan.targetType === 'mobile_maps' ? 'Not applicable in the Maps app.' : p.hasAiOverview ? { namedTheBusiness: Boolean(p.targetCitedInAi || ins.ai?.presence?.named), ownWebsiteCited: Boolean(ins.ai?.presence?.websiteCited), citedSites: ins.ai?.presence?.citedSites ?? [] } : 'None on this page.',
    acrossTheScan: !measured.length ? 'No local ranks could be established.' : `In the top three at ${better} of ${measured.length} points.`,
    reasons,
    more: 'get_scan_point gives the AI answer’s full text and the screen recording for this point. These reasons are read from one search on one phone at one moment; a repeat scan shows whether they hold.',
  };
}

/** The AI-answer figures of a scan's finished points. */
async function aiFigures(scanId: string) {
  const pins = await db.gridPin.findMany({ where: { scanId, status: 'COMPLETED' }, select: { hasAiOverview: true, targetCitedInAi: true } });
  const withAnswer = pins.filter((p) => p.hasAiOverview);
  return { pointsRead: pins.length, pointsWithAnAnswer: withAnswer.length, pointsNamingTheBusiness: withAnswer.filter((p) => p.targetCitedInAi).length };
}

/** A month in review for one client: the newest scan against one of the same grid about a month before, AI answers, reviews and the agency's brand. */
async function clientReport(user: ActingUser, a: Record<string, unknown>, invoke: Invoke) {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const days = Math.min(120, Math.max(7, Math.round(Number(a.days)) || 30));
  const fields = { id: true, keyword: true, targetBusiness: true, targetKgmid: true, gridSize: true, spacingKm: true, centerLat: true, centerLng: true, targetType: true, createdAt: true, trackAiOverviews: true } as const;
  const finished = { status: { in: ['COMPLETED', 'PARTIAL'] } };
  const names = await accountNames(user.id);
  const after = str(a.scanId)
    ? await db.gridScan.findFirst({ where: { id: str(a.scanId), ...own(user) }, select: fields })
    : str(a.business)
      ? await db.gridScan.findFirst({ where: { ...own(user), ...finished, targetBusiness: { in: names.aliases({ targetBusiness: str(a.business) }), mode: 'insensitive' } }, orderBy: { createdAt: 'desc' }, select: fields })
      : null;
  if (!after) throw new InputError(str(a.scanId) ? 'Unknown scan.' : str(a.business) ? 'No finished scan of that business on this account. list_scans shows the names as scanned.' : 'Give the scan’s id or the business name.', 404);
  // The "before": the one asked for, or the scan of the same grid closest to `days` earlier (at least a week back).
  let before = str(a.compareTo) ? await db.gridScan.findFirst({ where: { id: str(a.compareTo), ...own(user) }, select: fields }) : null;
  if (str(a.compareTo) && !before) throw new InputError('Unknown scan to compare with.', 404);
  if (!before) {
    const want = after.createdAt.getTime() - days * 86400000;
    const earlier = await db.gridScan.findMany({
      where: { ...own(user), ...finished, id: { not: after.id }, targetBusiness: { in: names.aliases(after) }, keyword: after.keyword, gridSize: after.gridSize, targetType: after.targetType, createdAt: { lt: new Date(after.createdAt.getTime() - 7 * 86400000) } },
      orderBy: { createdAt: 'desc' }, take: 60, select: fields,
    });
    before = earlier.filter((e) => Math.abs(e.spacingKm - after.spacingKm) < 0.01 && miles({ lat: e.centerLat, lng: e.centerLng }, { lat: after.centerLat, lng: after.centerLng }) < 0.09).sort((x, y) => Math.abs(x.createdAt.getTime() - want) - Math.abs(y.createdAt.getTime() - want))[0] ?? null;
  }
  const brand = await brandForUser(user.id).catch(() => null);
  const agency = brand ? { name: brand.name, accentColour: brand.accent, hasLogo: brand.hasLogo, note: 'Put this agency’s name on the report, not Stakeout’s.' } : { note: 'No agency brand is set on this account (Plan and billing has it). Leave the report unbranded rather than putting Stakeout’s name on it.' };
  const latest = { ...(await scanSummary(user, after.id)) } as Record<string, unknown>;
  delete latest.points;
  const out: Record<string, unknown> = { agency, business: names.name(after), keyword: after.keyword, latestScan: { id: after.id, ranAt: after.createdAt, ...latest } };
  if (before) {
    const compared = await compare(user, { a: before.id, b: after.id, timezone: str(a.timezone) || 'UTC' }).catch((e) => ({ problem: (e as Error).message }));
    out.before = { id: before.id, ranAt: before.createdAt, daysEarlier: Math.round((after.createdAt.getTime() - before.createdAt.getTime()) / 86400000) };
    out.comparison = compared;
    if (after.targetType !== 'mobile_maps') {
      const [was, now] = await Promise.all([aiFigures(before.id), aiFigures(after.id)]);
      out.aiAnswers = { before: was, after: now, change: { pointsWithAnAnswer: now.pointsWithAnAnswer - was.pointsWithAnAnswer, pointsNamingTheBusiness: now.pointsNamingTheBusiness - was.pointsNamingTheBusiness } };
    }
  } else {
    out.before = null;
    out.note = `There is no earlier finished scan of the same grid and keyword at least a week before this one, so there is nothing to compare it with yet. Report the latest scan as a starting point; a repeating scan (start_scan with repeat) gives next month its "before".`;
    if (after.targetType !== 'mobile_maps') out.aiAnswers = { latest: await aiFigures(after.id) };
  }
  if (str(a.profile) && str(a.location)) {
    out.reviews = await invoke<{ reviews?: { stars: number | null; postedAt: string | null; reply: unknown; deleted?: boolean; text?: string; author?: string }[]; total?: number }>('reviews', 'GET', { query: { profile: str(a.profile), location: str(a.location), page: '1' } })
      .then((r) => {
        const since = after.createdAt.getTime() - days * 86400000;
        const fresh = (r.reviews ?? []).filter((x) => !x.deleted && x.postedAt && Date.parse(x.postedAt) >= since);
        const rated = fresh.filter((x) => typeof x.stars === 'number');
        return { totalOnGoogle: r.total ?? null, newInThePeriod: fresh.length, averageOfTheNew: rated.length ? Math.round((rated.reduce((n, x) => n + (x.stars ?? 0), 0) / rated.length) * 10) / 10 : null, newWithoutAReply: fresh.filter((x) => !x.reply).length, newest: fresh.slice(0, 5).map((x) => ({ author: x.author, stars: x.stars, postedAt: x.postedAt, text: (x.text ?? '').slice(0, 300) })), note: 'Counted from the newest page of reviews (the most recent ones).' };
      })
      .catch((e) => ({ unavailable: (e as Error).message }));
  } else out.reviews = { unavailable: 'Give the listing’s profile and location (from list_listings) to include reviews.' };
  out.writing = 'Write the report from these figures only, in plain English, under the agency’s name. Lead with what changed for the client. Say what a rank or a point means the first time. Where something got worse, say so. Promise nothing about future rankings. share_scan gives a link to the latest scan’s report to include.';
  return out;
}

/** A shortlist of prospects from the account's own scans of a trade in a place; with `unlock`, each one's brief too. */
async function findProspects(user: ActingUser, a: Record<string, unknown>) {
  if (!(await canProspect(user))) throw new InputError('Prospecting is not open on this account yet.', 403);
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const words = str(a.keyword).toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !['near', 'the', 'and', 'for'].includes(w));
  if (!words.length) throw new InputError('Give the trade or search, e.g. "plumber".');
  const place = str(a.place).toLowerCase();
  const count = Math.min(10, Math.max(1, Math.round(Number(a.count)) || 5));
  const scans = await db.gridScan.findMany({ where: { userId: user.id, status: { in: ['COMPLETED', 'PARTIAL'] } }, orderBy: { createdAt: 'desc' }, take: 300, select: { id: true, keyword: true, targetBusiness: true, city: true, stateCode: true, gridSize: true, createdAt: true } });
  // A word matches a keyword with or without its plural: "plumbers" finds "emergency plumber near me".
  const stem = (w: string) => w.replace(/s$/, '');
  const onTrade = scans.filter((sc) => words.every((w) => sc.keyword.toLowerCase().includes(stem(w))));
  const inPlace = place ? onTrade.filter((sc) => [sc.city, sc.stateCode].filter(Boolean).join(', ').toLowerCase().includes(place) || place.includes((sc.city ?? '').toLowerCase() || '\u0000')) : onTrade;
  if (!inPlace.length) {
    const have = [...new Set(scans.slice(0, 40).map((sc) => `"${sc.keyword}" in ${[sc.city, sc.stateCode].filter(Boolean).join(', ') || 'an unnamed place'}`))].slice(0, 8);
    return { prospects: [], note: `No finished scan on this account covers "${str(a.keyword)}"${place ? ' in ' + str(a.place) : ''}. Prospects come from what a scan saw, so one is needed first: start_scan with that keyword, centred on the town, for any business there (25 phone sessions for a 5×5; ask the person first).`, scansThisAccountHas: have };
  }
  const seen = new Map<string, Record<string, unknown> & { score: number; scanId: string; key: string }>();
  const skipped: string[] = [];
  for (const sc of inPlace.slice(0, 4)) {
    const l = await prospectLists(user, sc.id).catch(() => null);
    if (!l) continue;
    if (l.client) { skipped.push(`"${sc.keyword}" for ${sc.targetBusiness}: marked as a client’s scan, so its competitors are hidden from prospecting.`); continue; }
    const rows = [...l.contenders.map((r) => ({ r, list: 'ranks 4 to 10 on average' })), ...l.spenders.map((r) => ({ r, list: 'pays for ads but barely ranks' }))];
    for (const { r, list } of rows) {
      if (a.includeChains !== true && r.chain) continue;
      if (r.reviews !== null && r.reviews < (Math.max(0, Math.round(Number(a.minReviews)) || 0))) continue;
      const k = r.name.toLowerCase();
      if (seen.has(k)) continue;
      // Worth a pitch: far from the top three, rarely in it, and already paying for attention.
      const score = (r.averagePosition ?? 11) + Math.min(r.lsaPoints + r.adPoints, 20) * 0.3 - (r.inTop3 / Math.max(r.points, 1)) * 8 + Math.min(r.points, 10) * 0.2;
      seen.set(k, { key: r.key, scanId: sc.id, score, name: r.name, why: list, averagePosition: r.averagePosition, seenAtPoints: r.points, pointsInTop3: r.inTop3, rating: r.rating, reviews: r.reviews, localServicesAdPoints: r.lsaPoints, googleAdPoints: r.adPoints, status: r.status, ...(r.prospectId ? { id: r.prospectId } : {}), fromScan: `"${sc.keyword}" around ${[sc.city, sc.stateCode].filter(Boolean).join(', ')}, ${sc.createdAt.toISOString().slice(0, 10)}` });
    }
  }
  const best = [...seen.values()].sort((x, y) => y.score - x.score).slice(0, count);
  const out: Record<string, unknown>[] = [];
  for (const b of best) {
    const { score: _score, ...row } = b;
    if (a.unlock === true) {
      const got = await unlock(user, b.scanId, b.key, { agent: true }).catch((e) => ({ problem: (e as Error).message }));
      out.push('problem' in got ? { ...row, brief: { unavailable: got.problem } } : { ...row, charged: got.charged, brief: got.prospect });
    } else out.push(row);
  }
  return {
    prospects: out,
    ...(skipped.length ? { skipped } : {}),
    agentProspectBriefs: await agentProspectBudget(user.id),
    next: a.unlock === true
      ? 'Draft each message from its brief. Its range is a modeled estimate, never a promise. Never call the scanned business a client of the agency. Stakeout sends nothing: send through the person’s own mail connector after they approve, then update_prospect_status.'
      : 'This list is free. To draft outreach, call this again with unlock: true (1 Prospect Brief each for those not already unlocked): ask the person first.',
  };
}

/** Waits (a little under a minute at most) for a scan to end, and says how far it has got. */
async function scanWait(user: ActingUser, q: { scanId: string; seconds: string }) {
  const until = Date.now() + Math.min(50, Math.max(5, Number(q.seconds) || 40)) * 1000;
  const read = () => db.gridScan.findFirst({ where: { id: q.scanId, ...own(user) }, select: { id: true, status: true, totalPins: true, completedPins: true, failedPins: true, dispatchedAt: true, runAt: true, completedAt: true, solv: true, arp: true } });
  let s = await read();
  if (!s) throw new InputError('Unknown scan.', 404);
  while (!ENDED.includes(s.status) && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 5000));
    s = (await read()) ?? s;
  }
  const done = s.completedPins + s.failedPins, left = Math.max(0, s.totalPins - done);
  if (ENDED.includes(s.status)) return { scanId: s.id, finished: true, status: s.status, pointsDone: s.completedPins, pointsFailed: s.failedPins, shareOfLocalVoice: s.solv, averageRank: s.arp, next: 'get_scan reads it, with its diagnosis.' };
  // How long the rest should take, from the pace so far.
  const since = s.dispatchedAt ? (Date.now() - s.dispatchedAt.getTime()) / 60000 : 0;
  const minutesLeft = done >= 2 && since > 0 ? Math.max(1, Math.round((since / done) * left)) : null;
  const waiting = s.status === 'SCHEDULED' && s.runAt && s.runAt.getTime() > Date.now();
  return {
    scanId: s.id, finished: false, status: s.status, pointsDone: done, pointsLeft: left,
    ...(waiting ? { startsAt: s.runAt } : minutesLeft ? { aboutMinutesLeft: minutesLeft } : {}),
    next: waiting ? 'This scan is scheduled and has not started. Come back after it starts.' : `Call wait_for_scan again${minutesLeft && minutesLeft > 3 ? ' in a few minutes' : ''}; there is no need to fetch the scan in between.`,
  };
}

/** A public link to a finished scan's report and, when asked, its live map embed. */
async function scanShare(user: ActingUser, b: { scanId: string; embed: boolean }, origin: string) {
  const scan = await db.gridScan.findFirst({ where: { id: b.scanId, userId: user.id }, select: { id: true, status: true } });
  if (!scan) throw new InputError('Unknown scan, or not one of this account’s own.', 404);
  if (!['COMPLETED', 'PARTIAL'].includes(scan.status)) throw new InputError('This scan has not finished, so there is no report to share yet. wait_for_scan says when it has.', 409);
  const res = await scanAction(new Request(origin + '/agent/scan-share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'share' }) }), { params: Promise.resolve({ scanId: scan.id }) });
  const made = (await res.json().catch(() => null)) as { path?: string; url?: string | null; error?: string } | null;
  if (!res.ok || !made?.path) throw new InputError(made?.error ?? 'The link could not be made.', res.status);
  const out: Record<string, unknown> = { scanId: scan.id, reportLink: made.url ?? appUrl(made.path), note: 'Anyone with this link can open the report. A person can turn it off on the scan’s page.' };
  if (b.embed) {
    try {
      const e = await createEmbed(user.id, scan.id);
      out.embed = { address: e.url, snippet: e.snippet, note: 'Always shows the newest finished scan of this business, keyword and grid.' };
    } catch (e) {
      // The link still stands when the plan has no embeds: the answer says why there is no snippet.
      const have = await embedFor(user.id, scan.id).catch(() => null);
      out.embed = have?.embed ? { address: have.embed.url, snippet: have.embed.snippet } : { unavailable: e instanceof InputError ? e.message : 'The embed could not be made.' };
    }
  }
  return out;
}

/** A website's first look from Search Console: two reads (by search, by page) and what they say to fix first. */
async function firstLookOf(invoke: Invoke, website: string) {
  type Got = { property: string; range: unknown; recent: { a: number; b: number; c: number | null }; before: { a: number; b: number; c: number | null }; rows: LookRow[] };
  const [byQuery, byPage] = await Promise.all([
    invoke<Got>('explore', 'POST', { body: { source: 'gsc', website, by: 'query', days: 28 } }),
    invoke<Got>('explore', 'POST', { body: { source: 'gsc', website, by: 'page', days: 28 } }),
  ]);
  return { website, property: byQuery.property, range: byQuery.range, ...firstLook({ recent: byQuery.recent, before: byQuery.before, queries: byQuery.rows ?? [], pages: byPage.rows ?? [] }), next: 'search_console and inspect_url dig into any one of these. A rank scan (start_scan) shows where the business ranks on the map, point by point.' };
}

/** What a call would do, without doing it. A listing edit and a post are checked in full by their own handlers. */
async function previewOf(user: ActingUser, name: string, args: Record<string, unknown>, call: Call, invoke: Invoke) {
  if (name === 'update_listing' || name === 'create_post' || name === 'enqueue_post') return trim(await invoke(call.route, call.method, { body: { ...call.body, preview: true } }));
  if (name === 'start_scan') {
    const size = Number(call.body?.gridSize) || 5, budget = await agentBudget(user.id).catch(() => null);
    return { preview: true, nothingStarted: true, wouldUse: `${size * size} phone sessions for each run (a ${size}×${size} grid)`, repeat: call.body?.scheduleType ?? 'once', ...(budget ? { agentScanBudgetLeftThisMonth: budget.left } : {}) };
  }
  // The listing is read first, so a preview is refused exactly where the change itself would be.
  const at = { profile: String(call.body?.profile ?? call.query?.profile ?? ''), location: String(call.body?.location ?? call.query?.location ?? '') };
  if (at.profile && at.location) await invoke('location', 'GET', { query: at });
  return { preview: true, nothingChanged: true, wouldDo: callSummary(name, args, {}), with: trim(call.body ?? call.query ?? {}) };
}

/** Puts back one change an agent made: a listing edit goes back to what it was; a post is cancelled or taken down. */
async function undoChange(user: ActingUser, invoke: Invoke, id: string) {
  const row = await db.agentCall.findFirst({ where: { id, userId: user.id } });
  if (!row) throw new InputError('Unknown change. list_agent_activity shows this account’s.', 404);
  if (row.undoneAt) throw new InputError('That change has already been undone.', 409);
  const u = row.undo as { kind?: string; id?: string; profile?: string; location?: string; ids?: string[] } | null;
  if (!row.ok || row.preview || !u) throw new InputError('That call cannot be undone from here' + (row.write ? ': only a listing’s description and hours, and posts, can be put back.' : ': it changed nothing.'), 409);
  if (u.kind === 'edit') {
    const edit = await db.gbpEdit.findUnique({ where: { id: String(u.id) } });
    if (!edit || edit.userId !== user.id) throw new InputError('The record of that edit is no longer held.', 404);
    const today = new Date().toISOString().slice(0, 10), changes = (Array.isArray(edit.changes) ? edit.changes : []) as unknown as FieldChange[];
    let back: Record<string, unknown> = {};
    const notBack: string[] = [];
    for (const c of changes) {
      const one = changeBack(edit.before as unknown as GbpLocation, String(c.key), today);
      if (one) back = { ...back, ...one }; else notBack.push(c.label);
    }
    if (!Object.keys(back).length) throw new InputError(`This edit changed ${notBack.join(', ')}, which cannot be put back from here. A person can do it in the editor.`, 409);
    let sent: Record<string, unknown> | null = null;
    try {
      sent = await invoke('update', 'POST', { body: { profile: edit.profileId, location: edit.locationId, change: back } });
    } catch (e) {
      // Already as it was: someone got there first, and the undo is still done.
      if (!(e instanceof InputError) || !/^Nothing to change/.test(e.message)) throw e;
    }
    await db.agentCall.update({ where: { id: row.id }, data: { undoneAt: new Date() } });
    return { done: true, listing: edit.title, putBack: changes.filter((c) => !notBack.includes(c.label)).map((c) => c.label), ...(notBack.length ? { notPutBack: notBack, why: 'These cannot be put back from here; a person can do it in the editor.' } : {}), ...(sent ? { status: sent.status, waiting: sent.waiting } : { note: 'The listing already had the earlier values.' }) };
  }
  if (u.kind === 'post' && u.profile && u.location) {
    const gone: string[] = [], failed: string[] = [];
    for (const post of u.ids ?? []) {
      try { await invoke('posts', 'DELETE', { query: { profile: u.profile, location: u.location, id: post, google: '1' } }); gone.push(post); }
      catch (e) { if (e instanceof InputError && e.status === 404) gone.push(post); else failed.push(post + ': ' + (e instanceof InputError ? e.message : 'could not be removed')); }
    }
    if (!failed.length) await db.agentCall.update({ where: { id: row.id }, data: { undoneAt: new Date() } });
    return { done: !failed.length, postsRemoved: gone.length, ...(failed.length ? { notRemoved: failed } : {}) };
  }
  throw new InputError('That call cannot be undone from here.', 409);
}

/** Runs one tool for this account and returns its answer, or throws what went wrong in plain words. */
export async function runTool(user: ActingUser, name: string, args: Record<string, unknown>, origin: string): Promise<unknown> {
  // Prospecting has its own tools, kept apart while it is open to few accounts.
  if (isProspectTool(name)) return acting.run({ user }, async () => trim(await runProspectTool(user, name, args)));
  const insight = isInsightTool(name);
  const call: Call | string = insight ? { route: 'insight', method: 'OP' } : toolCall(name, args);
  if (typeof call === 'string') throw new InputError(call);
  return acting.run({ user }, async () => {
    const invoke: Invoke = async <T,>(route: string, method: string, o: { query?: Record<string, string>; body?: Record<string, unknown> } = {}) => {
      const handler = ROUTES[route + ' ' + method];
      if (!handler) throw new InputError('Unknown tool.');
      const url = new URL(origin + '/agent/' + route);
      for (const [k, v] of Object.entries(o.query ?? {})) url.searchParams.set(k, v);
      const res = await handler(new Request(url, { method, ...(o.body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o.body) } : {}) }));
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new InputError(data?.error ?? 'That did not work.', res.status);
      return data as T;
    };
    if (insight) return trim(name === 'explain_scan_point' ? await explainPoint(user, args) : name === 'draft_client_report' ? await clientReport(user, args, invoke) : await findProspects(user, args));
    if (args.preview === true && PREVIEWS.has(name)) return previewOf(user, name, args, call, invoke);
    if (call.route === 'scan') return scanSummary(user, String(call.query?.scanId));
    if (call.route === 'scan-point') return scanPoint(user, call.query as { scanId: string; row: string; col: string });
    if (call.route === 'scan-wait') return scanWait(user, call.query as { scanId: string; seconds: string });
    if (call.route === 'scan-share') return scanShare(user, call.body as { scanId: string; embed: boolean }, origin);
    if (call.route === 'first-look') return trim(await firstLookOf(invoke, String(call.query?.website)));
    if (call.route === 'activity') return { activity: (await activity(user.id, Number(call.query?.limit) || 30)).map(({ canUndo, undoneAt, ...r }) => ({ ...r, ...(canUndo ? { canUndo: true } : {}), ...(undoneAt ? { undoneAt } : {}) })) };
    if (call.route === 'undo') return undoChange(user, invoke, String((call.body as { id: string }).id));
    if (call.route === 'briefing') return trim(await briefing(user, invoke));
    if (call.route === 'compare') return compare(user, call.body as { a: string; b: string; timezone: string });
    if (call.route === 'scan-action') {
      // Pausing or resuming goes through the site's own handler, which only acts on the account's own repeating scans.
      const { scanId, action } = call.body as { scanId: string; action: string };
      const res = await scanAction(new Request(origin + '/agent/scan-action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }), { params: Promise.resolve({ scanId }) });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new InputError(data?.error === 'Invalid schedule action.' ? 'This scan does not repeat, so it has no schedule to pause or resume.' : data?.error ?? 'That did not work.', res.status);
      return { scanId, schedule: action === 'pause' ? 'paused' : 'running' };
    }
    if (call.route === 'resolve') return resolveChange(invoke, call.body as { id: string; action: 'accept' | 'revert' });
    if (call.route === 'scan-create') {
      // An agent's scans count against the account's monthly limit; the credits go back if the scan does not start.
      const size = Number(call.body?.gridSize) || 5;
      // A repeating scan keeps charging after this first run: one whose month of runs costs more than the agents' monthly limit is refused outright.
      const runs = call.body?.scheduleType === 'daily' ? 31 : call.body?.scheduleType === 'weekly' ? 5 : 1;
      if (runs > 1) {
        const budget = await agentBudget(user.id);
        if (size * size * runs > budget.cap) throw new InputError(`A ${size}×${size} scan every ${runs === 31 ? 'day' : 'week'} uses about ${size * size * runs} phone sessions a month, more than the ${budget.cap} this account’s agents may spend. Choose a smaller grid or a weekly scan, or a person can raise the limit on the Connected Accounts page, under AI agents.`, 402);
      }
      const back = await reserveAgentCredits(user.id, size * size);
      try {
        const made = await invoke<{ scanId: string; creditsCharged: number }>('scan-create', 'POST', { body: call.body });
        const b = await agentBudget(user.id).catch(() => null);
        return { ...made, ...(runs > 1 ? { repeats: 'This scan runs now and then on its schedule. Each later run uses the account’s phone sessions as it starts, and the schedule pauses itself if they run out. set_scan_schedule pauses it.' } : {}), ...(b ? { agentCreditsLeftThisMonth: b.left } : {}) };
      } catch (e) {
        await back();
        throw e;
      }
    }
    return trim(await invoke(call.route, call.method, { query: call.query, body: call.body }));
  });
}
