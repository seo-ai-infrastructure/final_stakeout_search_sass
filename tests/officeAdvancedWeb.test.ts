import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { InputError } from '../packages/core/grid';
import { officeInputHash } from '../packages/core/officeRuntime';
import { officeReportingPeriod, defaultOfficeReportingPeriod, type OfficeReportingSnapshot } from '../packages/core/officeReporting';
import { buildOfficeAdvancedReport } from '../packages/core/officeAdvancedSpecialists';
import type { OfficeScanInput } from '../packages/core/officeAnalysis';

const user = { id: 'account-a', role: 'AGENCY' };
const from = '2026-11-10', to = '2026-11-12', requestKey = 'advanced-request-123456789';
const capturedAt = '2026-12-07T16:00:00.000Z';
const compile = async (entry: string, mocked: string[]) => {
  const result = await build({ entryPoints: [entry], platform: 'node', format: 'cjs', bundle: true, write: false, logLevel: 'silent', plugins: [{ name: 'advanced-source-doubles', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => mocked.includes(args.path) ? { path: args.path, namespace: 'advanced-double' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'advanced-double' }, args => ({ contents: `module.exports = __mocks[${JSON.stringify(args.path)}];`, loader: 'js' }));
  } }] });
  return (mocks: Record<string, unknown>) => {
    const module = { exports: {} };
    runInNewContext(result.outputFiles[0].text, { module, exports: module.exports, require: createRequire(import.meta.url), __mocks: mocks, Date, URL, Request, Response, TextEncoder, setTimeout, clearTimeout, console });
    return module.exports as Record<string, (...args: any[]) => Promise<any>>;
  };
};
const routeBundle = compile('apps/nextjs/src/app/api/office/specialists/route.ts', ['@/lib/auth', '@/lib/api', '@/lib/officeAccess', '@/lib/officeGbp', '@/lib/officeReportingSources', '@/lib/officeAdvancedSources', '@/lib/officeSpecialistBindings', '@stakeout/core/grid', '@stakeout/core/platformClients', '@stakeout/core/officeRuntime', '@stakeout/core/officeReporting']);
const collectorBundle = compile('apps/nextjs/src/lib/officeAdvancedSources.ts', ['@stakeout/db', '@stakeout/core/grid', './officeReportingSources']);
const reportingBundle = compile('apps/nextjs/src/lib/officeReportingSources.ts', ['@stakeout/db', '@stakeout/core/grid', './googleOAuth', './postproxy', './officeGbp']);
const response = (data: unknown, status = 200) => Response.json(data, { status });
const request = (body: unknown) => new Request('https://www.stakeoutsearch.com/api/office/specialists', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const performance = (patch: Partial<OfficeReportingSnapshot> = {}): OfficeReportingSnapshot => ({
  schemaVersion: 1, specialist: 'reporting', userId: user.id, subject: 'Example', capturedAt, scanId: 'scan-a', profileId: null, locationId: null, placeId: 'place-a', website: 'https://example.test/',
  period: officeReportingPeriod({ from, to }, new Date(capturedAt)),
  sources: [{ id: 'ga4', kind: 'ga4', label: 'Google Analytics', capturedAt, status: 'available', note: 'Explicitly selected property.', scope: 'properties/123' }],
  metrics: [{ id: 'ga4.sessions', label: 'Sessions', value: 100, previous: 90, unit: 'count', note: 'Property sessions.', sourceIds: ['ga4'] }], tables: [], limitations: [], ...patch,
});

async function routeHarness(options: { ready?: boolean; existing?: unknown; baselineClient?: string } = {}) {
  const events: string[] = [];
  let admitted: any, selected: any;
  const api = (await routeBundle)({
    '@/lib/auth': { getAuthenticatedUser: async () => user, getSignedInUser: async () => ({ id: 'actor-a' }) },
    '@/lib/api': { errorResponse: (error: unknown) => response({ error: error instanceof Error ? error.message : 'Unavailable' }, error instanceof InputError ? error.status : 503) },
    '@/lib/officeAccess': { officeAccess: async () => ({ canAnalyze: true }), officeRequest: (req: Request) => req.json(), officeResponse: response },
    '@/lib/officeGbp': {}, '@/lib/officeReportingSources': {}, '@/lib/officeSpecialistBindings': {},
    '@/lib/officeAdvancedSources': { collectOfficeAdvancedSnapshot: async (account: typeof user, specialist: string, selection: any) => {
      events.push('collect'); assert.equal(account.id, user.id); selected = { specialist, ...selection };
      return { specialist, userId: user.id, scanId: 'scan-a', profileId: null, locationId: null, ...(selection.baselineScanId ? { baseline: { scanId: selection.baselineScanId } } : {}) };
    } },
    '@stakeout/core/grid': { InputError }, '@stakeout/core/officeReporting': { officeReportingPeriod, defaultOfficeReportingPeriod },
    '@stakeout/core/platformClients': { bindPlatformScan: async (account: string, id: string) => { events.push('bind:' + id); assert.equal(account, user.id); return { clientId: id === 'baseline-a' ? options.baselineClient ?? 'client-a' : 'client-a', locationId: null }; } },
    '@stakeout/core/officeRuntime': {
      officeInputHash,
      existingOfficeSpecialistRequest: async () => { events.push('existing'); return options.existing ?? null; },
      getOfficeWorkerHealth: async () => ({ supportsAdvancedSpecialists: options.ready !== false, supportsGbpSpecialist: true, supportsReportingSpecialist: true }),
      createOfficeSpecialistWorkOrder: async (input: any) => { events.push('create'); admitted = input; return { id: 'new-order', status: 'QUEUED' }; },
    },
  });
  return { api, events, admitted: () => admitted, selected: () => selected };
}

test('advanced admissions require the v2 worker before any source read; idempotent retries still return saved work', async () => {
  for (const specialist of ['data-science', 'conversion', 'ai-visibility', 'maps-onebox']) {
    const body = { specialist, scanId: 'scan-a', from, to, requestKey, gaPropertyId: 'properties/123', confirmSources: true };
    const stopped = await routeHarness({ ready: false });
    assert.equal((await stopped.api.POST(request(body))).status, 409); assert.deepEqual(stopped.events, ['existing']);
    const retry = await routeHarness({ ready: false, existing: { id: 'saved-order' } });
    assert.equal((await retry.api.POST(request(body))).status, 202); assert.deepEqual(retry.events, ['existing']);
  }
});

test('malformed specialist identifiers do not reach source collection or idempotency lookup', async () => {
  const h = await routeHarness();
  for (const specialist of [['gbp'], ['maps-onebox'], { name: 'data-science' }, null]) {
    assert.equal((await h.api.POST(request({ specialist, scanId: 'scan-a', from, to, requestKey }))).status, 400);
  }
  assert.deepEqual(h.events, []);
});

test('advanced admission binds the effective owner and includes exact selections in the idempotency hash', async () => {
  const h = await routeHarness();
  assert.equal((await h.api.POST(request({ specialist: 'conversion', scanId: 'scan-a', from, to, gaPropertyId: 'properties/123', pageUrl: 'https://example.test/Contact', confirmSources: true, requestKey, userId: 'foreign', clientId: 'foreign' }))).status, 202);
  assert.equal(h.admitted().userId, user.id); assert.equal(h.admitted().actorId, 'actor-a'); assert.equal(h.admitted().frozen.clientId, 'client-a');
  assert.equal(h.admitted().frozen.selectionHash, officeInputHash(h.selected()));
  assert.equal(h.selected().pageUrl, 'https://example.test/Contact');
  assert.deepEqual(h.events, ['existing', 'collect', 'bind:scan-a', 'create']);
});

test('a baseline with a different verified client binding is never admitted', async () => {
  const h = await routeHarness({ baselineClient: 'other-client' });
  const result = await h.api.POST(request({ specialist: 'maps-onebox', scanId: 'scan-a', baselineScanId: 'baseline-a', requestKey }));
  assert.equal(result.status, 409); assert.match((await result.json()).error, /different verified client/);
  assert.ok(!h.events.includes('create'));
});

function scan(id = 'scan-a', patch: Partial<OfficeScanInput> = {}): OfficeScanInput {
  return { id, userId: user.id, targetBusiness: 'Example', keyword: 'plumber', targetType: 'mobile_chrome', targetPlaceId: 'place-a', targetKgmid: null, targetDomain: 'example.test',
    status: 'COMPLETED', totalPins: 1, gridSize: 1, spacingKm: 1, centerLat: 20, centerLng: 10, network: 'residential', phoneModel: 'pixel', ispMode: 'auto', isps: [], trackAiOverviews: true,
    createdAt: new Date('2026-11-12T11:00:00Z'), completedAt: new Date('2026-11-12T12:00:00Z'),
    pins: [{ id: id + '-pin', scanId: id, rowIdx: 0, colIdx: 0, lat: 20, lng: 10, status: 'COMPLETED', rankFound: 1, hasAiOverview: false, proxyMeta: {} }], ...patch };
}
async function collectorHarness(rows: OfficeScanInput[], savedPerformance = performance()) {
  const reads: any[] = [], options: any[] = [];
  const lib = (await collectorBundle)({ '@stakeout/core/grid': { InputError },
    '@stakeout/db': { db: { gridScan: { findFirst: async (query: any) => { reads.push(query); return rows.find(row => row.id === query.where.id && row.userId === query.where.userId && query.where.targetType.in.includes(row.targetType)) ?? null; } } } },
    './officeReportingSources': { collectOfficeReportingSnapshot: async (_user: any, selection: any, settings: any) => { options.push({ selection, settings }); return savedPerformance; } },
  });
  return { collect: lib.collectOfficeAdvancedSnapshot, reads, options };
}

test('advanced scan reads enforce account ownership and role-specific Google surfaces', async () => {
  for (const role of ['ai-visibility', 'maps-onebox']) for (const row of [scan('scan-a', { userId: 'foreign' }), scan('scan-a', { targetType: 'mobile_apple' })]) {
    const h = await collectorHarness([row]);
    await assert.rejects(h.collect(user, role, { scanId: 'scan-a' }), (error: unknown) => error instanceof InputError && error.status === 404);
    assert.equal(h.reads[0].where.userId, user.id);
  }
});

test('invalid saved scan evidence is a selection error rather than a service outage', async () => {
  for (const role of ['ai-visibility', 'maps-onebox']) {
    const invalid = scan('scan-a', { totalPins: 226 });
    const current = await collectorHarness([invalid]);
    await assert.rejects(current.collect(user, role, { scanId: 'scan-a' }),
      (error: unknown) => error instanceof InputError && error.status === 400 && /current scan/.test(error.message));
    const baseline = await collectorHarness([scan(), scan('baseline-a', { centerLat: 200 })]);
    await assert.rejects(baseline.collect(user, role, { scanId: 'scan-a', baselineScanId: 'baseline-a' }),
      (error: unknown) => error instanceof InputError && error.status === 400 && /baseline scan/.test(error.message));
  }
});

test('advanced snapshots freeze compatible earlier pins and never infer OneBox from rank one', async () => {
  const prior = scan('baseline-a', { createdAt: new Date('2026-11-10T11:00:00Z'), completedAt: new Date('2026-11-10T12:00:00Z') });
  const h = await collectorHarness([scan(), prior]);
  const frozen = await h.collect(user, 'maps-onebox', { scanId: 'scan-a', baselineScanId: 'baseline-a' });
  assert.equal(frozen.current.scanId, 'scan-a'); assert.equal(frozen.baseline.scanId, 'baseline-a');
  assert.equal(frozen.mapObservations[0].oneBox, null); assert.equal(frozen.current.pins[0].rank, 1);
  assert.match(frozen.hash, /^[a-f0-9]{64}$/);
  const different = await collectorHarness([scan(), { ...prior, centerLat: 20.01 }]);
  await assert.rejects(different.collect(user, 'ai-visibility', { scanId: 'scan-a', baselineScanId: 'baseline-a' }), (error: unknown) => error instanceof InputError && error.status === 409);
});

test('conversion requires usable GA4 while Data Science requests bounded daily observations', async () => {
  const h = await collectorHarness([]);
  await assert.rejects(h.collect(user, 'conversion', { scanId: 'scan-a', from, to, confirmSources: false }), /Analytics property/);
  await h.collect(user, 'conversion', { scanId: 'scan-a', from, to, gaPropertyId: 'properties/123', confirmSources: true });
  assert.equal(h.options[0].settings.conversionRates, true); assert.equal(h.options[0].settings.daily, false);
  await h.collect(user, 'data-science', { scanId: 'scan-a', from, to, gaPropertyId: 'properties/123', confirmSources: true });
  assert.equal(h.options[1].settings.daily, true);
  const unavailable = await collectorHarness([], performance({ metrics: [] }));
  await assert.rejects(unavailable.collect(user, 'conversion', { scanId: 'scan-a', from, to, gaPropertyId: 'properties/123', confirmSources: true }), /could not provide sessions for the selected scope/);
});

type ReportingHarnessOptions = {
  restricted?: boolean;
  gaBatchError?: (requests: any[]) => Error | null;
  gaReport?: (request: any, report: any) => any;
  gscReport?: (request: any, report: any) => any;
};
async function reportingHarness({ restricted = false, gaBatchError, gaReport, gscReport }: ReportingHarnessOptions = {}) {
  const calls: { url: string; body: any }[] = [];
  const lib = (await reportingBundle)({ '@stakeout/core/grid': { InputError },
    '@stakeout/db': { db: { googleConnection: { findUnique: async () => ({ userId: user.id }) }, gridScan: { findFirst: async () => scan(), findMany: async () => [] } } },
    './officeGbp': { readOfficeGbpLocation: async () => { throw new Error('Unexpected listing read.'); } },
    './postproxy': { postproxy: async () => { throw new Error('Unexpected provider mutation.'); } },
    './googleOAuth': { googleAccess: async () => 'test-token', google: async (_token: string, url: string, body: any) => {
      calls.push({ url, body });
      if (url.endsWith('/sites')) return { siteEntry: [{ siteUrl: 'sc-domain:example.test', permissionLevel: 'siteOwner' }] };
      if (url.includes('accountSummaries')) return { accountSummaries: [{ propertySummaries: [{ property: 'properties/123', displayName: 'Example' }] }] };
      if (url.includes('searchAnalytics/query')) {
        const previous = body.startDate < from;
        const report = body.dimensions?.[0] === 'date'
          ? { rows: [{ keys: [previous ? '2026-11-07' : from], clicks: 2, impressions: 10, position: 3 }] }
          : { rows: [{ keys: body.dimensions?.length ? ['https://example.test/Contact'] : [], clicks: 6, impressions: 30, position: 3 }] };
        return gscReport ? gscReport(body, report) : report;
      }
      if (url.includes(':batchRunReports')) {
        const error = gaBatchError?.(body.requests); if (error) throw error;
        return { reports: body.requests.map((item: any) => {
          const previous = item.dateRanges[0].startDate < from, dimension = item.dimensions?.[0]?.name;
          const key = dimension === 'date' ? (previous ? '20261107' : '20261110') : dimension === 'eventName' ? 'click' : '/Contact';
          const report = { rows: [{ ...(dimension ? { dimensionValues: [{ value: key }] } : {}), metricValues: item.metrics.map((metric: { name: string }) => ({ value: metric.name === 'sessions' ? (previous ? '0' : '100') : metric.name === 'engagedSessions' ? '60' : metric.name === 'sessionKeyEventRate' ? '0.07' : '250' })) }], metadata: { timeZone: 'America/New_York', ...(restricted ? { subjectToThresholding: true } : {}) } };
          return gaReport ? gaReport(item, report) : report;
        }) };
      }
      throw new Error('Unexpected external read: ' + url);
    } },
  });
  return { collect: lib.collectOfficeReportingSnapshot, calls };
}
const sourceSelection = { scanId: 'scan-a', from, to, gaPropertyId: 'properties/123', gscSiteUrl: 'sc-domain:example.test', pageUrl: 'https://example.test/Contact', confirmSources: true };

test('Search Console describes the normalized page URL scope and query exclusion', async () => {
  const h = await reportingHarness();
  const report = await h.collect(user, { ...sourceSelection, pageUrl: 'https://www.example.test/Contact/?campaign=x#section' });
  const source = report.sources.find((item: any) => item.id === 'gsc');
  assert.equal(source.scope, 'Normalized page URL scope: https://www.example.test/Contact/');
  assert.match(source.note, /query string or fragment/);
  assert.match(source.note, /HTTP\/HTTPS, www, and trailing-slash variants/);
  assert.match(source.note, /page URLs containing query strings are excluded/);
  const requests = h.calls.filter(call => call.url.includes('searchAnalytics/query'));
  for (const { body } of requests) {
    const pattern = new RegExp(body.dimensionFilterGroups[0].filters[0].expression);
    assert.ok(pattern.test('http://example.test/Contact'));
    assert.ok(pattern.test('https://www.example.test/Contact/'));
    assert.equal(pattern.test('https://www.example.test/Contact/?campaign=x'), false);
  }
});

test('native GA4 session rate remains distinct from event occurrences and retains exact case-sensitive page scope', async () => {
  const h = await reportingHarness();
  const report = await h.collect(user, sourceSelection, { conversionRates: true });
  assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.keyEvents').value, 250);
  const rate = report.metrics.find((metric: any) => metric.id === 'ga4.sessionKeyEventRate');
  assert.equal(rate.value, 7); assert.equal(rate.previous, null); assert.equal(rate.unit, 'percent');
  assert.equal(report.tables.find((table: any) => table.id === 'ga4-pages').rows[0].sessionKeyEventRate, 7);
  const requests = h.calls.filter(call => call.url.includes(':batchRunReports')).flatMap(call => call.body.requests);
  for (const item of requests) {
    const scope = JSON.stringify(item.dimensionFilter);
    assert.match(scope, /hostName/); assert.match(scope, /landingPage/); assert.match(scope, /Contact/); assert.match(scope, /"caseSensitive":true/);
  }
  const native = requests.filter(item => item.metrics.some((metric: any) => metric.name === 'sessionKeyEventRate'));
  assert.equal(native.length, 6);
  const cohort = ({ dateRanges, dimensions, dimensionFilter, orderBys, limit }: any) => ({ dateRanges, dimensions, dimensionFilter, orderBys, limit });
  for (const item of native) {
    assert.ok(requests.some(base => base !== item && !base.metrics.some((metric: any) => metric.name === 'sessionKeyEventRate')
      && JSON.stringify(cohort(base)) === JSON.stringify(cohort(item))), 'optional rate retains the exact base cohort and bounds');
    assert.equal(item.metrics.map((metric: any) => metric.name).join(','), 'sessions,sessionKeyEventRate');
  }
  assert.ok(!requests.some(item => JSON.stringify(item).includes('pagePath') || JSON.stringify(item).includes('userKeyEventRate')));
});

test('restricted and explicitly unavailable empty Analytics totals remain null and cannot satisfy CRO admission', async () => {
  for (const metadata of [
    { subjectToThresholding: true }, { dataLossFromOtherRow: true }, { samplingMetadatas: [{ samplesReadCount: '1' }] },
    { emptyReason: 'Data is unavailable for this request.' }, { dataTruncationReasons: [{ reason: 'DATA_TRUNCATED' }] },
    { schemaRestrictionResponse: { activeMetricRestrictions: [{ metricName: 'sessions' }] } },
  ]) {
    const h = await reportingHarness({ gaReport: () => ({ rows: [], metadata: { ...metadata, timeZone: 'America/New_York' } }) });
    const report = await h.collect(user, sourceSelection);
    for (const id of ['ga4.sessions', 'ga4.engagedSessions', 'ga4.keyEvents']) {
      assert.equal(report.metrics.find((metric: any) => metric.id === id).value, null);
      assert.equal(report.metrics.find((metric: any) => metric.id === id).previous, null);
    }
    assert.equal(report.sources.find((source: any) => source.id === 'ga4').status, 'partial');
    assert.match(report.limitations.join(' '), /unavailable/);
    assert.match(report.sources.find((source: any) => source.id === 'ga4').note, /America\/New_York/);
    const advanced = await collectorHarness([], report);
    await assert.rejects(advanced.collect(user, 'conversion', sourceSelection), /could not provide sessions for the selected scope/);
  }
});

test('empty finalized Search Console aggregates do not invent zero or satisfy Data Scientist admission', async () => {
  const selection = { ...sourceSelection, gaPropertyId: undefined };
  const empty = await reportingHarness({ gscReport: () => ({ rows: [] }) });
  const report = await empty.collect(user, selection, { daily: true });
  assert.equal(report.sources.find((source: any) => source.id === 'gsc').status, 'partial');
  for (const id of ['gsc.clicks', 'gsc.impressions', 'gsc.ctr', 'gsc.position']) {
    assert.equal(report.metrics.find((metric: any) => metric.id === id).value, null);
    assert.equal(report.metrics.find((metric: any) => metric.id === id).previous, null);
  }
  assert.match(report.limitations.join(' '), /empty finalized-data response does not establish zero/);
  const advanced = await collectorHarness([], report);
  await assert.rejects(advanced.collect(user, 'data-science', selection), /No selected source returned usable measurements/);

  const zero = await reportingHarness({ gscReport: (_request, report) => ({ rows: report.rows.map((row: any) => ({ ...row, clicks: 0, impressions: 0, position: 0 })) }) });
  const observed = await zero.collect(user, selection);
  assert.equal(observed.metrics.find((metric: any) => metric.id === 'gsc.clicks').value, 0);
  assert.equal(observed.metrics.find((metric: any) => metric.id === 'gsc.clicks').previous, 0);
  const eligible = await collectorHarness([], observed);
  assert.equal((await eligible.collect(user, 'data-science', selection)).specialist, 'data-science');
});

test('explicit Analytics zeros remain observations and unfiltered labels describe selected-property traffic', async () => {
  const h = await reportingHarness({ restricted: true, gaReport: (_request, report) => ({ ...report,
    rows: report.rows.map((row: any) => ({ ...row, metricValues: row.metricValues.map(() => ({ value: '0' })) })) }) });
  const report = await h.collect(user, { ...sourceSelection, pageUrl: undefined });
  for (const id of ['ga4.sessions', 'ga4.engagedSessions', 'ga4.keyEvents']) assert.equal(report.metrics.find((metric: any) => metric.id === id).value, 0);
  assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.sessions').label, 'Selected-property sessions');
  const source = report.sources.find((source: any) => source.id === 'ga4');
  assert.match(source.scope, /All traffic in the selected property/);
  assert.match(source.scope, /web and app/);
  assert.match(source.note, /not a verified provider refresh time/);
});

test('optional native-rate errors preserve base GA4 evidence and do not retry permission or timeout failures', async () => {
  for (const error of [new InputError('Metric is incompatible with the requested dimensions.', 400), new InputError('Permission denied.', 403), new Error('Request timed out.')]) {
    const h = await reportingHarness({ gaBatchError: requests => requests.some(item => item.metrics.some((metric: any) => metric.name === 'sessionKeyEventRate')) ? error : null });
    const report = await h.collect(user, sourceSelection, { conversionRates: true });
    assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.sessions').value, 100);
    assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.sessions').previous, 0);
    assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.keyEvents').value, 250);
    assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.sessionKeyEventRate').value, null);
    assert.equal(report.sources.find((source: any) => source.id === 'ga4').status, 'partial');
    const page = report.tables.find((table: any) => table.id === 'ga4-pages').rows[0];
    assert.equal(page.sessions, 100); assert.equal(page.sessionKeyEventRate, null);
    assert.match(report.limitations.join(' '), /Optional landing-page native session key-event rates could not be read/);
    const batches = h.calls.filter(call => call.url.includes(':batchRunReports'));
    assert.equal(batches.length, 5, 'two base batches and three independent optional cohort batches, without retries');
    const advanced = await collectorHarness([], report);
    const saved = await advanced.collect(user, 'conversion', sourceSelection);
    const brief = buildOfficeAdvancedReport(saved);
    assert.equal(brief.metrics.find(metric => metric.id === 'ga4.sessions')!.value, 100);
    assert.equal(brief.hasGaps, true);
    assert.ok(brief.findings.some(finding => finding.text.includes('will not be substituted')));
  }
});

test('one incompatible optional landing-page batch does not remove aggregate or channel native rates', async () => {
  const h = await reportingHarness({ gaBatchError: requests => requests.some(item => item.dimensions?.[0]?.name === 'landingPagePlusQueryString'
    && item.metrics.some((metric: any) => metric.name === 'sessionKeyEventRate')) ? new Error('Incompatible landing-page metric.') : null });
  const report = await h.collect(user, sourceSelection, { conversionRates: true });
  assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.sessionKeyEventRate').value, 7);
  assert.equal(report.tables.find((table: any) => table.id === 'ga4-channels').rows[0].sessionKeyEventRate, 7);
  assert.equal(report.tables.find((table: any) => table.id === 'ga4-pages').rows[0].sessionKeyEventRate, null);
  assert.equal(report.tables.find((table: any) => table.id === 'ga4-pages').rows[0].sessions, 100);
});

test('optional rates require the same returned row and session denominator, with explicit zero rates preserved', async () => {
  for (const mismatch of ['row', 'denominator', 'restricted', 'missing', 'blank']) {
    const h = await reportingHarness({ gaReport: (request, report) => {
      if (request.dimensions?.[0]?.name !== 'landingPagePlusQueryString' || !request.metrics.some((metric: any) => metric.name === 'sessionKeyEventRate')) return report;
      if (mismatch === 'row') report.rows[0].dimensionValues[0].value = '/Different';
      if (mismatch === 'denominator') report.rows[0].metricValues[0].value = '101';
      if (mismatch === 'restricted') report.metadata.subjectToThresholding = true;
      if (mismatch === 'missing') report.rows[0].metricValues.pop();
      if (mismatch === 'blank') report.rows[0].metricValues[1].value = '';
      return report;
    } });
    const report = await h.collect(user, sourceSelection, { conversionRates: true });
    assert.equal(report.tables.find((table: any) => table.id === 'ga4-pages').rows[0].sessionKeyEventRate, null);
    assert.equal(report.tables.find((table: any) => table.id === 'ga4-pages').rows[0].sessions, 100);
    assert.equal(report.sources.find((source: any) => source.id === 'ga4').status, 'partial');
  }
  const zero = await reportingHarness({ gaReport: (request, report) => {
    const rateIndex = request.metrics.findIndex((metric: any) => metric.name === 'sessionKeyEventRate');
    if (rateIndex >= 0) report.rows[0].metricValues[rateIndex].value = '0';
    return report;
  } });
  const report = await zero.collect(user, sourceSelection, { conversionRates: true });
  assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.sessionKeyEventRate').value, 0);
  assert.equal(report.tables.find((table: any) => table.id === 'ga4-pages').rows[0].sessionKeyEventRate, 0);
});

test('optional native-rate timezone conflicts withhold only the affected rate and preserve base measurements', async () => {
  for (const affected of ['all', 'current-landing-page']) {
    const h = await reportingHarness({ gaReport: (request, report) => {
      request.metrics.forEach((metric: any, index: number) => { if (metric.name === 'sessions') report.rows[0].metricValues[index].value = '100'; });
      const isRate = request.metrics.some((metric: any) => metric.name === 'sessionKeyEventRate');
      const isCurrentPage = request.dimensions?.[0]?.name === 'landingPagePlusQueryString' && request.dateRanges[0].startDate === from;
      if (isRate && (affected === 'all' || isCurrentPage)) report.metadata.timeZone = 'America/Los_Angeles';
      return report;
    } });
    const report = await h.collect(user, sourceSelection, { conversionRates: true });
    const sessions = report.metrics.find((metric: any) => metric.id === 'ga4.sessions');
    const rate = report.metrics.find((metric: any) => metric.id === 'ga4.sessionKeyEventRate');
    const pages = report.tables.find((table: any) => table.id === 'ga4-pages').rows[0];
    const channels = report.tables.find((table: any) => table.id === 'ga4-channels').rows[0];
    assert.equal(sessions.value, 100); assert.equal(sessions.previous, 100);
    assert.equal(pages.sessions, 100); assert.equal(pages.previous, 100);
    assert.equal(pages.sessionKeyEventRate, null);
    assert.equal(rate.value, affected === 'all' ? null : 7);
    assert.equal(rate.previous, affected === 'all' ? null : 7);
    assert.equal(channels.sessionKeyEventRate, affected === 'all' ? null : 7);
    assert.equal(pages.previousSessionKeyEventRate, affected === 'all' ? null : 7);
    assert.equal(report.sources.find((source: any) => source.id === 'ga4').status, 'partial');
    assert.match(report.limitations.join(' '), /conflicting timezones for optional native rates/);
    assert.match(report.limitations.join(' '), /base America\/New_York, rate America\/Los_Angeles/);
    assert.equal(h.calls.filter(call => call.url.includes(':batchRunReports')).length, 5);
  }
});

test('missing optional or base timezone metadata records uncertainty without discarding matching native rates', async () => {
  for (const missing of ['optional', 'base']) {
    const h = await reportingHarness({ gaReport: (request, report) => {
      request.metrics.forEach((metric: any, index: number) => { if (metric.name === 'sessions') report.rows[0].metricValues[index].value = '100'; });
      const isRate = request.metrics.some((metric: any) => metric.name === 'sessionKeyEventRate');
      if ((missing === 'optional') === isRate) delete report.metadata.timeZone;
      return report;
    } });
    const report = await h.collect(user, sourceSelection, { conversionRates: true });
    const rate = report.metrics.find((metric: any) => metric.id === 'ga4.sessionKeyEventRate');
    const page = report.tables.find((table: any) => table.id === 'ga4-pages').rows[0];
    assert.equal(rate.value, 7); assert.equal(rate.previous, 7);
    assert.equal(page.sessionKeyEventRate, 7); assert.equal(page.previousSessionKeyEventRate, 7);
    assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.sessions').previous, 100);
    assert.match(report.limitations.join(' '), /Timezone metadata was not returned for one or both reads/);
    assert.match(report.limitations.join(' '), /timezone alignment cannot be verified/);
    assert.equal(report.sources.find((source: any) => source.id === 'ga4').status, 'partial');
  }
});

test('daily timezone conflicts retain current observations and withhold only daily comparisons', async () => {
  for (const [currentZone, priorZone] of [
    ['America/New_York', 'America/Los_Angeles'],
    ['America/Los_Angeles', 'America/Los_Angeles'],
    ['America/Los_Angeles', 'America/New_York'],
  ]) {
    const h = await reportingHarness({ gaReport: (request, report) => {
      if (request.dimensions?.[0]?.name === 'date') report.metadata.timeZone = request.dateRanges[0].startDate === from ? currentZone : priorZone;
      return report;
    } });
    const report = await h.collect(user, sourceSelection, { daily: true });
    const daily = report.tables.find((table: any) => table.id === 'ga4-daily');
    assert.equal(daily.rows[0].sessions, 100); assert.equal(daily.rows[0].engaged, 60); assert.equal(daily.rows[0].keyEvents, 250);
    assert.equal(daily.rows[0].previousSessions, null); assert.equal(daily.rows[0].previousEngaged, null); assert.equal(daily.rows[0].previousKeyEvents, null);
    const aggregate = report.metrics.find((metric: any) => metric.id === 'ga4.sessions');
    assert.equal(aggregate.value, 100); assert.equal(aggregate.previous, 0);
    assert.equal(report.tables.find((table: any) => table.id === 'ga4-pages').rows[0].previous, 0);
    assert.match(report.limitations.join(' '), /conflicting daily timezones/);
    assert.match(report.limitations.join(' '), /base aggregate measurements are unchanged/);
    const source = report.sources.find((source: any) => source.id === 'ga4');
    assert.equal(source.status, 'partial');
    assert.match(source.note, /America\/New_York for the base Analytics reports/);
    const dailyZoneText = `Daily report timezones: current ${currentZone}; prior ${priorZone}.`;
    assert.ok(source.note.includes(dailyZoneText)); assert.ok(daily.note.includes(dailyZoneText));
  }
});

test('missing daily or aggregate timezone metadata leaves observations usable with an explicit alignment limitation', async () => {
  for (const missing of ['daily', 'base']) {
    const h = await reportingHarness({ gaReport: (request, report) => {
      const isDaily = request.dimensions?.[0]?.name === 'date';
      if ((missing === 'daily') === isDaily) delete report.metadata.timeZone;
      return report;
    } });
    const report = await h.collect(user, sourceSelection, { daily: true });
    const daily = report.tables.find((table: any) => table.id === 'ga4-daily');
    assert.equal(daily.rows[0].sessions, 100); assert.equal(daily.rows[0].previousSessions, 0);
    assert.equal(daily.rows[0].previousEngaged, 60); assert.equal(daily.rows[0].previousKeyEvents, 250);
    assert.equal(report.metrics.find((metric: any) => metric.id === 'ga4.sessions').previous, 0);
    assert.match(report.limitations.join(' '), /Daily calendar alignment cannot be fully verified/);
    assert.equal(report.sources.find((source: any) => source.id === 'ga4').status, 'partial');
    if (missing === 'daily') assert.match(daily.note, /current not returned; prior not returned/);
  }
});

test('daily observations preserve missing dates and withhold restricted prior data', async () => {
  const h = await reportingHarness({ restricted: true });
  const report = await h.collect(user, sourceSelection, { daily: true });
  const gsc = report.tables.find((table: any) => table.id === 'gsc-daily'), ga = report.tables.find((table: any) => table.id === 'ga4-daily');
  assert.equal(gsc.rows.length, 3); assert.equal(ga.rows.length, 3);
  assert.equal(gsc.rows[0].clicks, 2); assert.equal(gsc.rows[1].clicks, null);
  assert.equal(ga.rows[0].sessions, 100); assert.equal(ga.rows[1].sessions, null); assert.equal(ga.rows[0].previousSessions, null);
  assert.equal(report.sources.find((source: any) => source.id === 'ga4').status, 'partial');
  assert.equal(report.tables.find((table: any) => table.id === 'ga4-pages').rows[0].previous, null);
});

test('unauthorized Google properties and unconfirmed source mappings fail before analytics queries', async () => {
  const h = await reportingHarness();
  await assert.rejects(h.collect(user, { ...sourceSelection, confirmSources: false }, { daily: true }), /Confirm/);
  assert.equal(h.calls.length, 0);
  await assert.rejects(h.collect(user, { ...sourceSelection, gaPropertyId: 'properties/999' }, { conversionRates: true }), (error: unknown) => error instanceof InputError && error.status === 403);
  assert.ok(!h.calls.some(call => call.url.includes(':batchRunReports')));
});
