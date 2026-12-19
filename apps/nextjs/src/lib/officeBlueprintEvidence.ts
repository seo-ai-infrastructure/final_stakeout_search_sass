import 'server-only';

import { db } from '@stakeout/db';
import { siteDomain } from '@stakeout/core/businessSite';
import { CONVERSATION_SURFACE, SAFE_ID } from '@stakeout/core/conversationCapture';
import { businessKey, sameBusinessName, samePlace } from '@stakeout/core/locations';
import { openingOf, serviceAreasOf } from '@stakeout/core/gbp';
import { pageOf } from '@stakeout/core/googleExplore';
import { InputError } from '@stakeout/core/grid';
import { analyzeOfficeSnapshot, buildOfficeScanSnapshot } from '@stakeout/core/officeAnalysis';
import { officeGbpListing } from '@stakeout/core/officeGbp';
import type { OfficeReportingPeriod } from '@stakeout/core/officeReporting';
import type { OfficeReportingSelection, OfficeSpecialistMetric, OfficeSpecialistSource, OfficeSpecialistTable } from '@stakeout/core/officeSpecialistTypes';
import { isAgent } from './acting';
import { readConversationObservations } from './conversationEvidence';
import { loadWorkspaceConversationScan } from './conversationScanAccess';
import { buildConversationShareSnapshot } from './conversationShareSnapshot';
import { conversationListRank, isTurnRecommendation } from './conversationTurnRank';
import { readOfficeListingDetails } from './officeGbp';
import { collectOfficeBlueprintSources } from './officeReportingSources';

export type BlueprintEvidenceSelection = OfficeReportingSelection & { conversationScanId?: string };
export type BlueprintEvidence = {
  subject: string;
  website: string | null;
  industry: string | null;
  market: string | null;
  keyword: string | null;
  listing: Record<string, unknown> | null;
  scan: Record<string, unknown> | null;
  sources: OfficeSpecialistSource[];
  metrics: OfficeSpecialistMetric[];
  tables: OfficeSpecialistTable[];
  limitations: string[];
  period: OfficeReportingPeriod;
  capturedAt: string;
};

type Inputs = Awaited<ReturnType<typeof collectOfficeBlueprintSources>>;
type User = { id: string; role: string; email: string };
const text = (value: unknown, limit = 200) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const marketOf = (city?: string | null, region?: string | null) => [text(city), text(region)].filter(Boolean).join(', ') || null;
const page = (value: unknown) => pageOf(text(value, 2048)) || null;

function checkSelection(user: User, selection: BlueprintEvidenceSelection) {
  if (!user.id || user.role === 'BLOCKED') throw new InputError('Account unavailable.', 403);
  const limits = { scanId: 100, conversationScanId: 96, profileId: 80, locationId: 200, gscSiteUrl: 2000, gaPropertyId: 100, pageUrl: 2048 };
  for (const field of Object.keys(limits) as (keyof typeof limits)[]) {
    const value = selection[field];
    if (value != null && (typeof value !== 'string' || value !== value.trim() || value.length > limits[field]))
      throw new InputError('Choose a valid source from the list.');
  }
  if (selection.conversationScanId) {
    if (isAgent()) throw new InputError('Sign in to use Conversation Loop.', 403);
    if (!SAFE_ID.test(selection.conversationScanId)) throw new InputError('Conversation unavailable.', 404);
    if ((selection.scanId || selection.profileId) && selection.confirmSources !== true)
      throw new InputError('Confirm that the conversation and other sources describe the same business and location.');
  }
}

// Check existing mappings without creating clients or editing their saved resource bindings.
async function checkPairings(userId: string, { anchor, listing }: Inputs, conversationId?: string) {
  if ([anchor, listing, conversationId].filter(Boolean).length < 2) return;
  const rows = await db.$queryRaw<{ client_id: string; location_id: string | null }[]>`
    SELECT client_id, location_id FROM platform_resource_bindings WHERE user_id = ${userId}
      AND ((source_type = 'scan' AND source_id IN (${anchor?.id ?? null}, ${conversationId ?? null}))
        OR (source_type = 'gbp' AND source_id = ${listing ? listing.profileId + '|' + listing.locationId : null}))`;
  if (new Set(rows.map(r => r.client_id)).size > 1 || new Set(rows.map(r => r.location_id).filter(Boolean)).size > 1)
    throw new InputError('These sources are saved to different clients or locations. Review their assignments before combining them.', 409);
}

async function addListing(out: BlueprintEvidence, authorized: NonNullable<Inputs['listing']>) {
  const { location, placeId } = authorized;
  const serviceOnly = (location.serviceArea as { businessType?: string } | undefined)?.businessType === 'CUSTOMER_LOCATION_ONLY';
  const facts = officeGbpListing(serviceOnly ? { ...location, storefrontAddress: undefined } : location);
  if (!facts.title) throw new InputError('Google did not return a business name for this listing. Reconnect the profile.', 409);
  const { services, links, attributes } = await readOfficeListingDetails(authorized);
  const areas = serviceAreasOf(location).slice(0, 20).map(v => text(v));
  const answered = attributes.data?.filter(a => a.value != null && (!Array.isArray(a.value) || a.value.length)) ?? null;
  const partial = [services, links, attributes].some(s => s.problem || s.partial)
    || (answered?.length ?? 0) > 40 || (services.data?.listed.length ?? 0) > 50 || (links.data?.length ?? 0) > 20;
  out.subject = facts.title;
  out.website = page(facts.website) || out.website;
  out.industry = facts.primaryCategory;
  out.market = marketOf(facts.locality, facts.region) || out.market || areas.slice(0, 3).join(', ') || null;
  const pin = location.latlng as {latitude?: unknown; longitude?: unknown} | undefined;
  const pinValid = !serviceOnly && typeof pin?.latitude === 'number' && Math.abs(pin.latitude) <= 90
    && typeof pin.longitude === 'number' && Math.abs(pin.longitude) <= 180;
  out.listing = {
    latitude: pinValid ? pin?.latitude : null, longitude: pinValid ? pin?.longitude : null,
    ...facts, website: page(facts.website), placeId, openingDate: openingOf(location) || null,
    postalCode: serviceOnly ? null : text(location.storefrontAddress?.postalCode, 32) || null, country: text(location.storefrontAddress?.regionCode, 8) || null,
    serviceAreas: areas, services: services.data?.listed.slice(0, 50) ?? null,
    attributes: answered?.slice(0, 40).map(({ label, value }) => ({ label,
      value: Array.isArray(value) ? value.map(v => /^https?:/i.test(v) ? page(v) : v) : value })) ?? null,
    links: links.data?.flatMap(({ type, uri }) => { const url = page(uri); return url ? [{ type, uri: url }] : []; }).slice(0, 20) ?? null,
  };
  out.sources.unshift({ id: 'listing', label: 'Google Business Profile details', kind: 'listing', scope: facts.title, href: '/profiles',
    status: partial ? 'partial' : 'available', capturedAt: out.capturedAt,
    note: 'Live profile at collection time. Up to 50 listed services, 40 answered attributes and 20 action links. Category suggestions are excluded.' });
  for (const section of [services, links, attributes]) if (section.problem) out.limitations.push(section.problem);
  if (partial) out.limitations.push('Some profile fields were unavailable or exceeded the collection limits. Verify the live listing before making changes.');
}

function repeatedNames(groups: string[][], target: string, normalize = businessKey) {
  const names = new Map<string, { name: string; count: number }>();
  const targetKey = normalize(target);
  for (const group of groups) {
    const seen = new Set<string>();
    for (const value of group) {
      const name = text(value, 253), key = normalize(name);
      if (!key || key === targetKey || seen.has(key)) continue;
      seen.add(key);
      const row = names.get(key) ?? { name, count: 0 };
      row.count++;
      names.set(key, row);
    }
  }
  return [...names.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 15);
}

async function addGrid(out: BlueprintEvidence, anchor: NonNullable<Inputs['anchor']>) {
  const source = { id: 'scan-current', label: 'Selected grid scan', kind: 'scans', capturedAt: out.capturedAt,
    href: '/scans/' + encodeURIComponent(anchor.id), scope: anchor.keyword } as const;
  const row = await db.gridScan.findFirst({
    where: { id: anchor.id, userId: anchor.userId, status: { in: ['COMPLETED', 'PARTIAL'] }, completedPins: { gt: 0 }, targetType: anchor.targetType,
      targetBusiness: anchor.targetBusiness, targetPlaceId: anchor.targetPlaceId },
    include: { pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }], take: 226 } },
  });
  if (!row) throw new InputError('The selected grid scan changed. Refresh the scan list and try again.', 409);
  let report;
  try { report = analyzeOfficeSnapshot(buildOfficeScanSnapshot(row, out.capturedAt)); }
  catch {
    const note = 'The saved scan could not be analyzed. Select a completed grid with up to 225 valid points.';
    out.sources.push({ ...source, status: 'unavailable', note });
    out.limitations.push(note);
    return;
  }
  const date = row.createdAt.toISOString();
  const { coverage, evidence } = report;
  out.scan = { date, surface: row.targetType, business: row.targetBusiness, keyword: row.keyword, market: marketOf(row.city, row.stateCode), coverage };
  out.sources.push({ ...source, status: report.status === 'complete' ? 'available' : 'partial',
    note: `Selected scan from ${date.slice(0, 10)}. ${coverage.completed}/${coverage.total} points completed. This capture is separate from period comparisons.` });
  const sourceIds = [source.id];
  for (const m of report.metrics) out.metrics.push({
    id: 'scan.' + m.key, label: m.label, value: m.percent, previous: null, unit: 'percent', sourceIds,
    note: `${m.numerator}/${m.denominator} eligible points. ${m.note}`,
  });
  const local = evidence.filter(p => ['observed', 'not_found'].includes(p.localRankState) && p.topResults.length);
  const parsed = evidence.filter(p => p.aiState === 'parsed');
  if (local.length) out.tables.push({ id: 'scan-competitors', title: 'Other businesses in local results', sourceIds,
    note: `Up to 15 names from ${local.length} points with recorded results. Counted once per point. Names can have variants and are not verified entities or ranks.`,
    columns: [{ key: 'name', label: 'Recorded name' }, { key: 'count', label: 'Points' }],
    rows: repeatedNames(local.map(p => p.topResults), row.targetBusiness) });
  const domains = parsed.map(p => p.citedSites.map(siteDomain).filter((s): s is string => !!s));
  if (domains.some(d => d.length)) out.tables.push({ id: 'ai-citation-domains', title: 'Domains in saved AI answers', sourceIds,
    note: `Recorded at most once per point from ${parsed.length} parsed answers. Observed citations do not imply backlinks or ownership.`,
    columns: [{ key: 'domain', label: 'Domain' }, { key: 'count', label: 'Points' }],
    rows: repeatedNames(domains, '', domain => domain).map(({ name, count }) => ({ domain: name, count })) });
  if (date.slice(0, 10) < out.period.from || date.slice(0, 10) > out.period.to)
    out.limitations.push('The selected grid scan falls outside the reporting dates. It is a separate snapshot.');
  if (coverage.completed !== coverage.total) out.limitations.push('The selected grid scan has incomplete points. Missing points are excluded from visibility rates.');
}

async function addConversation(out: BlueprintEvidence, userId: string, id: string, anchor: Inputs['anchor']) {
  const meta = await db.gridScan.findFirst({
    where: { id, userId, targetType: CONVERSATION_SURFACE, totalPins: { lte: 16 }, completedPins: { gt: 0 }, status: { in: ['COMPLETED', 'PARTIAL'] } },
    select: { targetPlaceId: true, targetKgmid: true, targetDomain: true, targetBusiness: true, city: true, stateCode: true, centerLat: true, centerLng: true },
  });
  if (!meta) throw new InputError('Choose a completed Conversation Loop scan in your workspace.', 404);
  const placeId = out.listing?.placeId || anchor?.targetPlaceId;
  const placeMatches = placeId && meta.targetPlaceId && placeId === meta.targetPlaceId;
  const sameEntity = anchor?.targetKgmid && meta.targetKgmid && anchor.targetKgmid === meta.targetKgmid;
  const nameMatches = !out.subject || sameBusinessName(out.subject, meta.targetBusiness);
  const marketMatches = !anchor || samePlace(
    { business: anchor.targetBusiness, lat: anchor.centerLat, lng: anchor.centerLng },
    { business: meta.targetBusiness, lat: meta.centerLat, lng: meta.centerLng });
  if ((placeId && meta.targetPlaceId && !placeMatches) || (anchor?.targetKgmid && meta.targetKgmid && !sameEntity)
    || (!placeMatches && !sameEntity && (!nameMatches || !marketMatches)))
    throw new InputError('The conversation targets a different business or market. Select a matching conversation or analyze it separately.', 409);

  const scan = await loadWorkspaceConversationScan(id, userId);
  if (!['COMPLETED', 'PARTIAL'].includes(scan.status) || scan.targetBusiness !== meta.targetBusiness)
    throw new InputError('The selected conversation changed. Refresh the scan list and try again.', 409);
  const data = await readConversationObservations(scan, []);
  const report = buildConversationShareSnapshot(scan, data);
  const all = report.points.flatMap(p => p.turns);
  const read = all.filter(t => t.submitted && t.matrixStatus === 'Read');
  const planned = report.branchTotals.plannedTurns;
  const sourceIds = ['conversation'];
  if (out.subject && !placeMatches && !sameEntity)
    out.limitations.push('Conversation Loop uses a matching target name and your source confirmation. The location has no shared verified ID. Check its market before applying a recommendation.');
  out.subject ||= report.targetBusiness;
  out.keyword ||= report.keyword;
  out.market ||= marketOf(meta.city, meta.stateCode);
  out.website ||= meta.targetDomain ? page('https://' + meta.targetDomain) : null;
  out.scan = { ...out.scan, conversation: { date: report.createdAt, market: marketOf(meta.city, meta.stateCode), keyword: report.keyword,
    business: report.targetBusiness, planned, readable: read.length, points: report.points.length } };
  out.sources.push({ id: 'conversation', kind: 'scans', label: 'Conversation Loop', capturedAt: out.capturedAt, scope: report.keyword,
    status: !read.length ? 'unavailable' : read.length < planned || data.readFailureCount ? 'partial' : 'available',
    note: `Selected run from ${report.createdAt.slice(0, 10)}. ${read.length}/${planned} readable replies matched a submitted prompt. Counts describe these replies only, separately from grid rankings and period comparisons.` });
  if (read.length < planned || data.readFailureCount)
    out.limitations.push('Some Conversation Loop replies could not be verified. Unreadable, missing and unmatched replies are excluded.');
  const rows = [...new Set(all.map(t => t.turn))].sort((a, b) => a - b).map(turn => {
    const submitted = all.filter(t => t.turn === turn && t.submitted), replies = read.filter(t => t.turn === turn);
    const prompts = new Set(submitted.map(t => t.prompt).filter(Boolean));
    return { turn, prompt: prompts.size === 1 ? submitted.find(t => t.prompt)?.prompt ?? null : null,
      submitted: submitted.length, readable: replies.length,
      named: replies.length ? replies.filter(t => t.rank !== null && t.rank !== 'absent').length : null,
      recommended: replies.length ? replies.filter(t => isTurnRecommendation(t.rank)).length : null,
      listed: replies.length ? replies.filter(t => conversationListRank(t.rank) !== null).length : null,
      absent: replies.length ? replies.filter(t => t.rank === 'absent').length : null,
      unknown: replies.length ? replies.filter(t => t.rank === null).length : null };
  });
  out.tables.push({ id: 'conversation-turns', title: 'Target visibility by conversation turn', sourceIds,
    note: 'Recommendations and ranked list entries can overlap with mentions. Unknown means neither a mention nor verified absence was established. Counts cover readable replies only.',
    columns: [{ key: 'turn', label: 'Turn' }, { key: 'prompt', label: 'Submitted prompt' }, { key: 'submitted', label: 'Submitted' },
      { key: 'readable', label: 'Readable' }, { key: 'named', label: 'Named' }, { key: 'recommended', label: 'Recommended' },
      { key: 'listed', label: 'Ranked' }, { key: 'absent', label: 'Verified absent' }, { key: 'unknown', label: 'Unknown' }], rows });
  const competitors = repeatedNames(read.map(t => t.competitors?.map(c => c.name) ?? []), report.targetBusiness);
  if (competitors.length) out.tables.push({ id: 'conversation-competitors', title: 'Other businesses observed in replies', sourceIds,
    note: 'Up to 15 observed names. Each name counts once per readable reply, including unranked mentions.',
    columns: [{ key: 'name', label: 'Name' }, { key: 'count', label: 'Replies' }], rows: competitors });
  const themes = report.branchGroups.filter(g => g.replyTurns > 0).map(g => ({ topic: g.label, turns: g.replyTurns, points: g.replyPoints }));
  if (themes.length) out.tables.push({ id: 'conversation-themes', title: 'Topics in analyzed replies', sourceIds,
    note: 'Topic counts may overlap and do not identify algorithmic weights or ranking causes.',
    columns: [{ key: 'topic', label: 'Topic' }, { key: 'turns', label: 'Replies' }, { key: 'points', label: 'Points' }], rows: themes });
}

function publicTable(table: OfficeSpecialistTable): OfficeSpecialistTable {
  if (!['gsc-pages', 'gsc-query-pages', 'ga4-pages'].includes(table.id)) return table;
  const ga = table.id === 'ga4-pages';
  return { ...table, note: table.note + ' URL parameters and fragments are removed from display. Separate variants can appear under the same path.',
    rows: table.rows.map(row => ga ? { ...row, name: text(row.name, 2048).split(/[?#]/)[0] || null } : { ...row, page: page(row.page) }) };
}

/** Read only from the signed-in workspace. Project field-by-field before storage or a model call. */
export async function collectBlueprintEvidence(user: User, selection: BlueprintEvidenceSelection): Promise<BlueprintEvidence> {
  checkSelection(user, selection);
  const inputs = await collectOfficeBlueprintSources(user, selection);
  const { snapshot, anchor, listing } = inputs;
  await checkPairings(user.id, inputs, selection.conversationScanId);
  const { period, capturedAt, metrics } = snapshot;
  const sources = snapshot.sources.map(source => {
    if (listing && ['gbp', 'reviews'].includes(source.id)) return { ...source, scope: snapshot.subject, href: '/profiles' };
    if (source.id === 'scans' && (listing || anchor)) return { ...source, scope: snapshot.subject };
    return source;
  });
  const skipped = sources.filter(s => s.status === 'not_selected').map(s => s.label + ': ' + s.note);
  const selectedSite = selection.gscSiteUrl && sources.some(s => s.id === 'gsc' && ['available', 'partial'].includes(s.status))
    ? page(selection.gscSiteUrl.replace(/^sc-domain:/, 'https://')) : null;
  const out: BlueprintEvidence = {
    subject: listing || anchor ? snapshot.subject : '', website: page(snapshot.website) || selectedSite, industry: null,
    keyword: anchor?.keyword ?? null, market: marketOf(anchor?.city, anchor?.stateCode), listing: null, scan: null,
    sources, metrics, tables: snapshot.tables.filter(t => t.id !== 'reviews-period').map(publicTable),
    limitations: snapshot.limitations.filter(l => !skipped.includes(l)), capturedAt, period,
  };
  if (listing) await addListing(out, listing);
  if (anchor) await addGrid(out, anchor);
  if (selection.conversationScanId) await addConversation(out, user.id, selection.conversationScanId, anchor);
  return out;
}
