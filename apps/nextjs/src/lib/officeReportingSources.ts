import { db, type Prisma } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { analyzeOfficeSnapshot, buildOfficeScanSnapshot } from '@stakeout/core/officeAnalysis';
import { gaEventsRequest, gaRequest, pageOf } from '@stakeout/core/googleExplore';
import { needsReply, readReview, type Review } from '@stakeout/core/gbpReviews';
import { officeReportingGaScope, officeReportingGscRequest, officeReportingPeriod, summarizeOfficeGbpDays, validateOfficeReportingSnapshot, type OfficeReportingPeriod, type OfficeReportingSnapshot } from '@stakeout/core/officeReporting';
import type { OfficeGoogleSourceOptions, OfficeReportingSelection, OfficeSpecialistMetric, OfficeSpecialistSource, OfficeSpecialistTable } from '@stakeout/core/officeSpecialistTypes';
import { google, googleAccess } from './googleOAuth';
import { postproxy } from './postproxy';
import { readOfficeGbpLocation } from './officeGbp';
import { reportComparisonKey } from './visibilityHistory';

type User = { id: string; role: string };
type Section = { source: OfficeSpecialistSource; metrics: OfficeSpecialistMetric[]; tables: OfficeSpecialistTable[]; limitations: string[] };
type GscRow = { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number };
type GscReport = { rows?: GscRow[] };
type GaRow = { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] };
type GaReport = { rows?: GaRow[]; rowCount?: number; metadata?: { subjectToThresholding?: boolean; dataLossFromOtherRow?: boolean; samplingMetadatas?: unknown[] } };
const clean = (value: unknown, max = 300) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const n = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
const gaValue = (row: GaRow | undefined, index: number) => !row ? 0 : row.metricValues?.[index]?.value === undefined ? null : n(Number(row.metricValues[index].value));
const failure = (id: string, label: string, kind: OfficeSpecialistSource['kind'], at: string, note: string, status: OfficeSpecialistSource['status'] = 'unavailable'): Section => ({
  source: { id, label, kind, capturedAt: at, status, note }, metrics: [], tables: [], limitations: [label + ': ' + note],
});
const metric = (id: string, label: string, value: number | null, previous: number | null, source: string, note: string, unit: OfficeSpecialistMetric['unit'] = 'count'): OfficeSpecialistMetric => ({ id, label, value, previous, unit, note, sourceIds: [source] });
const hrefForListing = (profile: string, location: string) => '/profiles?profile=' + encodeURIComponent(profile) + '&location=' + encodeURIComponent(location);

async function googleInventory(user: User): Promise<{ token: string | null; options: OfficeGoogleSourceOptions; sitesReadable: boolean; propertiesReadable: boolean }> {
  const connection = await db.googleConnection.findUnique({ where: { userId: user.id }, select: { userId: true } });
  if (!connection) return { token: null, options: { connected: false, sites: [], properties: [], note: 'Connect Google in Connected Accounts to include Search Console and Analytics.' }, sitesReadable: false, propertiesReadable: false };
  let token: string;
  try { token = await googleAccess(user.id); } catch { return { token: null, options: { connected: false, sites: [], properties: [], note: 'The Google connection could not be read. Reconnect it in Connected Accounts.' }, sitesReadable: false, propertiesReadable: false }; }
  const notes: string[] = [];
  const [sites, properties] = await Promise.allSettled([
    google<{ siteEntry?: { siteUrl: string; permissionLevel?: string }[] }>(token, 'https://www.googleapis.com/webmasters/v3/sites'),
    (async () => {
      const rows: { id: string; label: string }[] = [];
      let page = '';
      for (let i = 0; i < 5; i++) {
        const data = await google<{ accountSummaries?: { displayName?: string; propertySummaries?: { property: string; displayName?: string }[] }[]; nextPageToken?: string }>(token,
          'https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200' + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
        for (const account of data.accountSummaries ?? []) for (const property of account.propertySummaries ?? []) if (/^properties\/\d+$/.test(property.property))
          rows.push({ id: property.property, label: clean(property.displayName || property.property, 200) + (account.displayName ? ' · ' + clean(account.displayName, 100) : '') });
        page = data.nextPageToken ?? '';
        if (!page) break;
      }
      if (page) notes.push('Only the first five Analytics account pages are listed.');
      return [...new Map(rows.map(row => [row.id, row])).values()].sort((a, b) => a.label.localeCompare(b.label));
    })(),
  ]);
  if (sites.status === 'rejected') notes.push('Search Console properties are unavailable from this Google connection.');
  if (properties.status === 'rejected') notes.push('Analytics properties are unavailable from this Google connection.');
  const readableSites = sites.status === 'fulfilled' ? (sites.value.siteEntry ?? []).filter(site => site.permissionLevel !== 'siteUnverifiedUser')
    .filter(site => /^sc-domain:[a-z0-9.-]+$/i.test(site.siteUrl) || Boolean(pageOf(site.siteUrl)))
    .map(site => ({ id: site.siteUrl, label: site.siteUrl })).slice(0, 2000) : [];
  return { token, options: { connected: true, sites: readableSites, properties: properties.status === 'fulfilled' ? properties.value : [], ...(notes.length ? { note: notes.join(' ') } : {}) },
    sitesReadable: sites.status === 'fulfilled', propertiesReadable: properties.status === 'fulfilled' };
}

export async function listOfficeGoogleSources(user: User): Promise<OfficeGoogleSourceOptions> { return (await googleInventory(user)).options; }

function pageCoveredByProperty(page: string, property: string): boolean {
  const selected = new URL(page);
  if (property.startsWith('sc-domain:')) {
    const domain = property.slice(10).toLowerCase(), host = selected.hostname.toLowerCase();
    return host === domain || host.endsWith('.' + domain);
  }
  const scope = new URL(property);
  return selected.origin === scope.origin && selected.pathname.startsWith(scope.pathname);
}

async function searchConsole(token: string, property: string, page: string | null, p: OfficeReportingPeriod, at: string): Promise<Section> {
  const current = { from: p.from, to: p.to }, previous = { from: p.previousFrom, to: p.previousTo };
  const ask = (range: typeof current, dimension: 'query' | 'page' | null) => google<GscReport>(token,
    'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(property) + '/searchAnalytics/query', officeReportingGscRequest(range, page, dimension));
  const [now, was, queries, queriesWas, pages, pagesWas] = await Promise.all([ask(current, null), ask(previous, null), ask(current, 'query'), ask(previous, 'query'), ask(current, 'page'), ask(previous, 'page')]);
  const total = (report: GscReport, field: 'clicks' | 'impressions') => report.rows?.length ? n(report.rows[0][field]) : 0;
  const clicks = total(now, 'clicks'), impressions = total(now, 'impressions'), oldClicks = total(was, 'clicks'), oldImpressions = total(was, 'impressions');
  const ctr = (a: number | null, b: number | null) => a !== null && b !== null && b > 0 ? n(a / b * 100) : null;
  const scope = page ? 'Exact landing page: ' + page : 'Whole Search Console property: ' + property;
  const note = 'Google Web Search totals for the selected scope. Query rows omit anonymized searches and are not a substitute for property totals.';
  const table = (id: string, title: string, data: GscReport, prior: GscReport, key: string): OfficeSpecialistTable => {
    const old = new Map((prior.rows ?? []).map(row => [row.keys?.[0], row]));
    return { id, title, sourceIds: ['gsc'], note: 'Top 10 of up to 250 returned rows. A missing previous row is unknown; it is not treated as zero.',
      columns: [{ key, label: key === 'query' ? 'Search' : 'Page' }, { key: 'clicks', label: 'Clicks' }, { key: 'previous', label: 'Previous clicks' }, { key: 'impressions', label: 'Impressions' }, { key: 'position', label: 'Avg. position' }],
      rows: (data.rows ?? []).filter(row => row.keys?.[0]).slice(0, 10).map(row => ({ [key]: clean(row.keys![0], 2000), clicks: n(row.clicks), previous: old.has(row.keys![0]) ? n(old.get(row.keys![0])!.clicks) : null, impressions: n(row.impressions), position: n(row.position) })) };
  };
  return { source: { id: 'gsc', label: 'Google Search Console', kind: 'gsc', status: 'available', capturedAt: at, scope, note,
    href: 'https://search.google.com/search-console/performance/search-analytics?resource_id=' + encodeURIComponent(property) },
    metrics: [metric('gsc.clicks', 'Organic search clicks', clicks, oldClicks, 'gsc', scope), metric('gsc.impressions', 'Organic search impressions', impressions, oldImpressions, 'gsc', scope),
      metric('gsc.ctr', 'Organic click-through rate', ctr(clicks, impressions), ctr(oldClicks, oldImpressions), 'gsc', 'Aggregate clicks divided by aggregate impressions. A zero impression denominator is unavailable.', 'percent'),
      metric('gsc.position', 'Average search position', n(now.rows?.[0]?.position), n(was.rows?.[0]?.position), 'gsc', 'Google’s aggregate average position; lower is better. Query and device mix can change it.', 'position')],
    tables: [table('gsc-queries', 'Searches driving clicks', queries, queriesWas, 'query'), table('gsc-pages', 'Pages receiving organic clicks', pages, pagesWas, 'page')],
    limitations: ['Search Console omits some low-volume query rows for privacy. Queries and pages are bounded breakdowns; the scorecard uses independent aggregate totals.'] };
}

async function analytics(token: string, property: string, page: string | null, p: OfficeReportingPeriod, at: string): Promise<Section> {
  const current = { from: p.from, to: p.to }, previous = { from: p.previousFrom, to: p.previousTo };
  const filters = page ? { website: page, scope: 'page' } : {};
  const requests = [gaRequest(current, filters, null), gaRequest(previous, filters, null), gaRequest(current, filters, 'sessionDefaultChannelGroup', 30), gaRequest(previous, filters, 'sessionDefaultChannelGroup', 100),
    gaRequest(current, filters, 'landingPagePlusQueryString', 30), gaRequest(previous, filters, 'landingPagePlusQueryString', 100), gaEventsRequest(current, filters, 100), gaEventsRequest(previous, filters, 100)];
  const batches = [requests.slice(0, 5), requests.slice(5)].map(batch => batch.map(request => officeReportingGaScope(request, page)));
  const got = (await Promise.all(batches.map(async items => {
    const r = await google<{ reports?: GaReport[] }>(token, 'https://analyticsdata.googleapis.com/v1beta/' + property + ':batchRunReports', { requests: items });
    if (r.reports?.length !== items.length) throw new Error('Analytics returned an incomplete batch.');
    return r.reports;
  }))).flat();
  const [now, was, channels, channelsWas, pages, pagesWas, events, eventsWas] = got;
  const restricted = got.some(report => report.metadata?.subjectToThresholding || report.metadata?.dataLossFromOtherRow || report.metadata?.samplingMetadatas?.length);
  const scope = property + (page ? ' · Selected hostname and exact landing page: ' + page : ' · All website traffic');
  const table = (id: string, title: string, data: GaReport, prior: GaReport, label: string): OfficeSpecialistTable => {
    const old = new Map((prior.rows ?? []).map(row => [row.dimensionValues?.[0]?.value, row]));
    return { id, title, sourceIds: ['ga4'], note: 'Top 10 returned rows. A missing previous row is unknown, not zero. Key events follow the property’s configuration.',
      columns: [{ key: 'name', label }, { key: 'sessions', label: 'Sessions' }, { key: 'previous', label: 'Previous sessions' }, { key: 'engaged', label: 'Engaged sessions' }, { key: 'keyEvents', label: 'Key events' }],
      rows: (data.rows ?? []).slice(0, 10).map(row => ({ name: clean(row.dimensionValues?.[0]?.value || '(not set)', 2000), sessions: gaValue(row, 0), previous: old.has(row.dimensionValues?.[0]?.value) ? gaValue(old.get(row.dimensionValues?.[0]?.value), 0) : null, engaged: gaValue(row, 1), keyEvents: gaValue(row, 2) })) };
  };
  const oldEvents = new Map((eventsWas.rows ?? []).map(row => [row.dimensionValues?.[0]?.value, row]));
  return { source: { id: 'ga4', label: 'Google Analytics 4', kind: 'ga4', status: restricted ? 'partial' : 'available', capturedAt: at, scope,
    note: 'The property was explicitly selected from this account’s Google connection.' + (restricted ? ' Google flagged thresholding, sampling, or an aggregated other row; treat comparisons cautiously.' : ''),
    href: 'https://analytics.google.com/analytics/web/#/p' + property.split('/')[1] },
    metrics: [metric('ga4.sessions', 'Website sessions', gaValue(now.rows?.[0], 0), restricted ? null : gaValue(was.rows?.[0], 0), 'ga4', scope),
      metric('ga4.engagedSessions', 'Engaged website sessions', gaValue(now.rows?.[0], 1), restricted ? null : gaValue(was.rows?.[0], 1), 'ga4', scope),
      metric('ga4.keyEvents', 'Recorded website key events', gaValue(now.rows?.[0], 2), restricted ? null : gaValue(was.rows?.[0], 2), 'ga4', 'Key events are configured events, not independently verified leads or sales. ' + scope)],
    tables: [table('ga4-channels', 'Website traffic by channel', channels, channelsWas, 'Channel'), table('ga4-pages', 'Website landing pages', pages, pagesWas, 'Landing page'),
      { id: 'ga4-events', title: 'Recorded event names', sourceIds: ['ga4'], note: 'Top 10 returned event names. These counts are not deduplicated people or verified lead outcomes.',
        columns: [{ key: 'name', label: 'Event' }, { key: 'count', label: 'Occurrences' }, { key: 'previous', label: 'Previous occurrences' }, { key: 'keyEvents', label: 'Key events' }],
        rows: (events.rows ?? []).slice(0, 10).map(row => ({ name: clean(row.dimensionValues?.[0]?.value, 200), count: gaValue(row, 0), previous: oldEvents.has(row.dimensionValues?.[0]?.value) ? gaValue(oldEvents.get(row.dimensionValues?.[0]?.value), 0) : null, keyEvents: gaValue(row, 1) })) }],
    limitations: ['Analytics dates use the selected property’s reporting timezone. GSC dates and GBP dates can use different reporting conventions; the sections are not added together.',
      ...(page ? ['Analytics page scope matches the selected hostname (with or without www) and exact landing-page path in the selected property.'] : []),
      ...(restricted ? ['Google Analytics reported data restrictions; prior-period headline changes are withheld.'] : [])] };
}

async function listingPerformance(profile: string, location: string, p: OfficeReportingPeriod, at: string): Promise<Section> {
  const response = await postproxy<{ data?: { records?: unknown[] } }>('/api/profiles/' + encodeURIComponent(profile) + '/daily_stats', { query: { placement_id: location, from: p.previousFrom, to: p.to } });
  const read = summarizeOfficeGbpDays(response.data?.records ?? [], p);
  return { source: { id: 'gbp', label: 'Google Business Profile performance', kind: 'gbp', status: read.complete ? 'available' : 'partial', capturedAt: at,
    scope: location, href: hrefForListing(profile, location), note: read.hasData ? 'Daily figures are summed only where each metric was supplied. Prior-period deltas require complete coverage for that metric.' : 'No requested daily performance values were returned. A trailing snapshot is not substituted for the selected dates.' },
    metrics: read.metrics, tables: [{ id: 'gbp-daily', title: 'Listing activity by recorded day', sourceIds: ['gbp'], note: 'Blank metrics were not supplied by the source; they are not zero.',
      columns: [{ key: 'date', label: 'Date' }, { key: 'calls', label: 'Call interactions' }, { key: 'websiteClicks', label: 'Website clicks' }, { key: 'directions', label: 'Directions' }, { key: 'views', label: 'Views' }], rows: read.rows }],
    limitations: ['GBP call interactions, website clicks, and direction requests measure listing actions rather than completed transactions.'] };
}

async function listingReviews(profile: string, location: string, p: OfficeReportingPeriod, at: string): Promise<Section> {
  const reviews = new Map<string, Review>(); let complete = false; let unknownDates = false;
  for (let page = 1; page <= 4; page++) {
    const data = await postproxy<{ total?: number; data?: unknown[] }>('/api/profiles/' + encodeURIComponent(profile) + '/comments', { query: { placement_id: location, page: String(page), per_page: '50' } });
    const rows = (data.data ?? []).map(readReview).filter((review): review is Review => Boolean(review && !review.deleted && review.location === location));
    for (const review of rows) { reviews.set(review.id, review); if (!review.postedAt || !Number.isFinite(Date.parse(review.postedAt))) unknownDates = true; }
    const reachedStart = rows.some(review => review.postedAt && review.postedAt.slice(0, 10) < p.previousFrom);
    if ((data.data ?? []).length < 50 || (typeof data.total === 'number' && page * 50 >= data.total) || reachedStart) { complete = true; break; }
  }
  complete = complete && !unknownDates;
  const between = (from: string, to: string) => [...reviews.values()].filter(review => review.postedAt && review.postedAt.slice(0, 10) >= from && review.postedAt.slice(0, 10) <= to);
  const current = between(p.from, p.to), previous = between(p.previousFrom, p.previousTo);
  const average = (rows: Review[]) => { const rated = rows.filter(row => row.stars !== null); return rated.length ? n(rated.reduce((sum, row) => sum + row.stars!, 0) / rated.length) : null; };
  const note = complete ? 'The collected newest-first review pages cover both periods.' : 'At most 200 newest reviews were collected; these are observed lower-bound counts, and prior-period comparisons are withheld.';
  return { source: { id: 'reviews', label: 'Google reviews', kind: 'reviews', status: complete ? 'available' : 'partial', capturedAt: at, scope: location, href: hrefForListing(profile, location), note },
    metrics: [metric('reviews.new', 'Reviews posted in the period', current.length, complete ? previous.length : null, 'reviews', note), metric('reviews.rating', 'Average of newly posted ratings', average(current), complete ? average(previous) : null, 'reviews', 'Only ratings on the collected period reviews. This is not the listing’s lifetime rating.', 'number'),
      metric('reviews.unanswered', 'Period reviews needing a reply', current.filter(needsReply).length, null, 'reviews', 'Reply status is observed at collection time, not reconstructed at the end of the historical period.')],
    tables: [{ id: 'reviews-period', title: 'Recent reviews in the period', sourceIds: ['reviews'], note: 'Up to 10 reviews. Reviewer names and review text are excluded from this client scorecard.',
      columns: [{ key: 'date', label: 'Posted' }, { key: 'stars', label: 'Stars' }, { key: 'reply', label: 'Reply status now' }], rows: current.slice(0, 10).map(review => ({ date: review.postedAt!.slice(0, 10), stars: review.stars, reply: needsReply(review) ? 'Needs reply' : 'Reply recorded' })) }],
    limitations: ['Reviews are synced through the connected listing provider and may lag Google. Removed reviews are excluded; period totals can change after moderation.'] };
}

const scanFields = { id: true, userId: true, campaignId: true, targetBusiness: true, targetPlaceId: true, targetKgmid: true, targetDomain: true, keyword: true, createdAt: true, completedAt: true,
  centerLat: true, centerLng: true, gridSize: true, spacingKm: true, targetType: true, network: true, city: true, stateCode: true, completedPins: true, totalPins: true } as const;
type AnchorScan = Prisma.GridScanGetPayload<{ select: typeof scanFields }>;

async function scanPerformance(user: User, anchor: AnchorScan | null, placeId: string | null, p: OfficeReportingPeriod, at: string): Promise<Section> {
  if (!anchor && !placeId) return failure('scans', 'Saved scan visibility', 'scans', at, 'The listing has no verified place ID for matching saved scans. Select a scan directly to include its evidence.', 'not_selected');
  const identity: Prisma.GridScanWhereInput = anchor?.targetPlaceId ? { targetPlaceId: anchor.targetPlaceId } : anchor?.targetKgmid ? { targetKgmid: anchor.targetKgmid } : anchor ? { campaignId: anchor.campaignId } : { targetPlaceId: placeId };
  const rows = await db.gridScan.findMany({ where: { userId: user.id, ...identity, status: { in: ['COMPLETED', 'PARTIAL'] }, completedPins: { gt: 0 }, createdAt: { gte: new Date(p.previousFrom + 'T00:00:00Z'), lte: new Date(p.to + 'T23:59:59.999Z') } },
    select: scanFields, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 501 });
  const groups = new Map<string, { current?: AnchorScan; previous?: AnchorScan }>();
  for (const row of rows.slice(0, 500)) {
    const key = reportComparisonKey(row), group = groups.get(key) ?? {};
    const period = row.createdAt.toISOString().slice(0, 10) >= p.from ? 'current' : 'previous';
    if (!group[period]) group[period] = row;
    groups.set(key, group);
  }
  const all = [...groups.values()].filter(group => group.current), selected = all.slice(0, 20);
  const out: { row: Record<string, string | number | null>; report: ReturnType<typeof analyzeOfficeSnapshot> }[] = [];
  let failed = 0, next = 0;
  await Promise.all(Array.from({ length: Math.min(4, selected.length) }, async () => { for (;;) {
    const index = next++; if (index >= selected.length) return; const group = selected[index];
    try {
      const [current, previous] = await Promise.all([db.gridScan.findFirst({ where: { id: group.current!.id, userId: user.id }, include: { pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] } } }),
        group.previous ? db.gridScan.findFirst({ where: { id: group.previous.id, userId: user.id }, include: { pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] } } }) : Promise.resolve(null)]);
      if (!current) throw new Error('Saved scan unavailable.');
      const report = analyzeOfficeSnapshot(buildOfficeScanSnapshot(current, at), previous ? buildOfficeScanSnapshot(previous, at) : null);
      const local = report.metrics.find(m => m.key === 'local_top3'), compared = report.comparison?.compatible ? report.comparison.metrics.find(m => m.key === 'local_top3') : null;
      out.push({ report, row: { keyword: current.keyword, surface: current.targetType, date: current.createdAt.toISOString().slice(0, 10), completed: `${report.coverage.completed}/${report.coverage.total}`,
        top3: local?.percent ?? null, previous: compared?.beforePercent ?? null, change: compared?.changePercentagePoints ?? null,
        comparison: compared ? `${compared.denominator} matched eligible points; current ${compared.afterPercent}%` : report.comparison?.reasons.join(' ') || 'No prior-period comparable capture',
        receipt: 'https://www.stakeoutsearch.com/scans/' + current.id, priorReceipt: previous ? 'https://www.stakeoutsearch.com/scans/' + previous.id : null } });
    } catch { failed++; }
  } }));
  out.sort((a, b) => String(a.row.keyword).localeCompare(String(b.row.keyword)) || String(a.row.receipt).localeCompare(String(b.row.receipt)));
  const omitted = all.length - selected.length, bounded = rows.length > 500 || omitted > 0 || failed > 0;
  const metrics = [{ key: 'local_top3', id: 'localTop3', label: 'Top-3 presence across selected scan points' }, { key: 'ai_overview', id: 'aioTriggered', label: 'AI Overview trigger rate across selected scan points' }, { key: 'ai_named', id: 'aiNamed', label: 'Named in readable AI answers' }, { key: 'ai_website', id: 'websiteCited', label: 'Verified website citation presence' }].map(item => {
    const values = out.map(x => x.report.metrics.find(m => m.key === item.key)).filter((x): x is NonNullable<typeof x> => Boolean(x));
    const numerator = values.reduce((sum, value) => sum + value.numerator, 0), denominator = values.reduce((sum, value) => sum + value.denominator, 0);
    return metric('scans.' + item.id, item.label, denominator ? n(numerator / denominator * 100) : null, null, 'scans', `${numerator}/${denominator} eligible point observations in the latest current-period capture per selected series. Overall prior value is withheld because the scan mix can differ; use the matched-point comparisons below.`, 'percent');
  });
  return { source: { id: 'scans', label: 'Saved scan visibility', kind: 'scans', status: !out.length || bounded ? 'partial' : 'available', capturedAt: at,
    scope: anchor?.targetPlaceId || anchor?.targetKgmid || (anchor ? 'Scan campaign ' + anchor.campaignId : 'Google place ' + placeId), ...(out[0] ? { href: '/scans/' + out[0].report.scanId } : {}),
    note: `${out.length} current-period comparison series loaded. Latest current and prior captures are selected separately for each exact keyword, entity, grid, surface, and network. ${omitted ? `${omitted} series exceed the 20-series report limit. ` : ''}${rows.length > 500 ? 'Only the latest 500 matching scan records were considered. ' : ''}${failed ? `${failed} selected series could not be read. ` : ''}${!out.length ? 'No usable current-period capture was available.' : ''}`.trim() },
    metrics, tables: [{ id: 'scan-comparisons', title: 'Saved local and AI visibility captures', sourceIds: ['scans'], note: 'Top-3 is the latest capture’s eligible-point rate. Prior and change use only points valid on both sides, so their comparison denominator may differ. Changes are percentage points.',
      columns: [{ key: 'keyword', label: 'Keyword' }, { key: 'surface', label: 'Surface' }, { key: 'date', label: 'Scan date' }, { key: 'completed', label: 'Points completed' }, { key: 'top3', label: 'Current top-3 %' }, { key: 'previous', label: 'Matched prior %' }, { key: 'change', label: 'Matched change (pp)' }, { key: 'comparison', label: 'Comparison coverage' }, { key: 'receipt', label: 'Current receipt' }, { key: 'priorReceipt', label: 'Prior receipt' }], rows: out.map(x => x.row) }],
    limitations: ['Scan figures are discrete observations on saved grid points, not continuous ranking averages. Scan dates identify runs, not a verified per-pin capture timestamp.',
      'One latest capture per exact series is used in each period; unmatched grids and surfaces are not treated as a trend.', ...(bounded ? ['The saved scan section is bounded or contains unreadable series; inspect its source ledger before treating it as full client coverage.'] : [])] };
}

/** Collect only explicitly selected, authorized sources; freeze sanitized values rather than credentials or raw responses. */
export async function collectOfficeReportingSnapshot(user: User, selection: OfficeReportingSelection): Promise<OfficeReportingSnapshot> {
  const capturedAt = new Date().toISOString(), period = officeReportingPeriod(selection, new Date(capturedAt));
  const scanId = clean(selection.scanId, 100), profileId = clean(selection.profileId, 80), locationId = clean(selection.locationId, 200);
  if (!scanId && !(profileId && locationId)) throw new InputError('Choose a saved scan or connected Google listing as the report’s client anchor.');
  if (Boolean(profileId) !== Boolean(locationId)) throw new InputError('Choose both the Google profile and listing.');
  const hasGoogle = Boolean(selection.gscSiteUrl || selection.gaPropertyId);
  if (hasGoogle && selection.confirmSources !== true) throw new InputError('Confirm that the selected website sources belong to this report’s client.');
  const page = selection.pageUrl ? pageOf(selection.pageUrl) : null;
  if (selection.pageUrl && (!page || selection.pageUrl.length > 2048)) throw new InputError('Enter a valid http or https page URL, or leave page scope empty.');
  if (selection.gaPropertyId && !/^properties\/\d+$/.test(selection.gaPropertyId)) throw new InputError('Choose a valid Analytics property.');
  const [anchor, listing, inventory] = await Promise.all([
    scanId ? db.gridScan.findFirst({ where: { id: scanId, userId: user.id, status: { in: ['COMPLETED', 'PARTIAL'] }, completedPins: { gt: 0 } }, select: scanFields }) : Promise.resolve(null),
    profileId ? readOfficeGbpLocation(user, { profileId, locationId }) : Promise.resolve(null),
    hasGoogle ? googleInventory(user) : Promise.resolve(null),
  ]);
  if (scanId && !anchor) throw new InputError('That completed scan is not available in this account.', 404);
  if (anchor && listing && (!anchor.targetPlaceId || !listing.placeId || anchor.targetPlaceId !== listing.placeId))
    throw new InputError('The scan and listing do not have the same verified Google place ID. Choose one client anchor instead of combining them.', 409);
  const subject = clean(listing?.location.title || anchor?.targetBusiness || 'Client performance', 500);
  const gscSite = clean(selection.gscSiteUrl, 2000), gaProperty = clean(selection.gaPropertyId, 100);
  if (gscSite && inventory?.sitesReadable && !inventory.options.sites.some(site => site.id === gscSite)) throw new InputError('That Search Console property is not available to this account.', 403);
  if (gaProperty && inventory?.propertiesReadable && !inventory.options.properties.some(property => property.id === gaProperty)) throw new InputError('That Analytics property is not available to this account.', 403);
  if (page && gscSite && inventory?.sitesReadable && !pageCoveredByProperty(page, gscSite)) throw new InputError('The scoped page is outside the selected Search Console property.');
  const noListing = 'No connected listing was selected for this report.';
  const noGoogle = inventory?.options.note || 'Google is not connected for this account.';
  const attempt = (id: string, label: string, kind: OfficeSpecialistSource['kind'], run: () => Promise<Section>) => run().catch(() => failure(id, label, kind, capturedAt, 'The selected source could not be read. Check its connection and access, then generate a fresh report.'));
  const sections = await Promise.all([
    listing ? attempt('gbp', 'Google Business Profile performance', 'gbp', () => listingPerformance(profileId, locationId, period, capturedAt)) : failure('gbp', 'Google Business Profile performance', 'gbp', capturedAt, noListing, 'not_selected'),
    listing ? attempt('reviews', 'Google reviews', 'reviews', () => listingReviews(profileId, locationId, period, capturedAt)) : failure('reviews', 'Google reviews', 'reviews', capturedAt, noListing, 'not_selected'),
    gscSite ? inventory?.token && inventory.sitesReadable ? attempt('gsc', 'Google Search Console', 'gsc', () => searchConsole(inventory.token!, gscSite, page, period, capturedAt)) : failure('gsc', 'Google Search Console', 'gsc', capturedAt, noGoogle, inventory?.options.connected ? 'unavailable' : 'not_connected') : failure('gsc', 'Google Search Console', 'gsc', capturedAt, 'No Search Console property was selected.', 'not_selected'),
    gaProperty ? inventory?.token && inventory.propertiesReadable ? attempt('ga4', 'Google Analytics 4', 'ga4', () => analytics(inventory.token!, gaProperty, page, period, capturedAt)) : failure('ga4', 'Google Analytics 4', 'ga4', capturedAt, noGoogle, inventory?.options.connected ? 'unavailable' : 'not_connected') : failure('ga4', 'Google Analytics 4', 'ga4', capturedAt, 'No Analytics property was selected.', 'not_selected'),
    attempt('scans', 'Saved scan visibility', 'scans', () => scanPerformance(user, anchor, listing?.placeId ?? null, period, capturedAt)),
  ]);
  const snapshot: OfficeReportingSnapshot = { schemaVersion: 1, specialist: 'reporting', userId: user.id, capturedAt, subject, scanId: anchor?.id ?? null, profileId: listing?.profileId ?? null,
    locationId: listing?.locationId ?? null, placeId: listing?.placeId ?? anchor?.targetPlaceId ?? null, website: page || clean(listing?.location.websiteUri, 2048) || (anchor?.targetDomain ? 'https://' + anchor.targetDomain : null),
    period, sources: sections.map(section => section.source), metrics: sections.flatMap(section => section.metrics), tables: sections.flatMap(section => section.tables),
    limitations: [...new Set(sections.flatMap(section => section.limitations)), ...(period.to > new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10) ? ['The selected end date includes recent days that Google may not have finished reporting.'] : [])] };
  const frozen = JSON.parse(JSON.stringify(snapshot)) as OfficeReportingSnapshot;
  if (!validateOfficeReportingSnapshot(frozen)) throw new InputError('The collected report could not be validated. Try a smaller period or fewer sources.', 502);
  return frozen;
}
