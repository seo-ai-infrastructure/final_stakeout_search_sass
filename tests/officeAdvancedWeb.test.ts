import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { InputError } from '../packages/core/grid';
import { officeInputHash } from '../packages/core/officeRuntime';
import { officeReportingPeriod, defaultOfficeReportingPeriod, type OfficeReportingSnapshot } from '../packages/core/officeReporting';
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
  await assert.rejects(unavailable.collect(user, 'conversion', { scanId: 'scan-a', from, to, gaPropertyId: 'properties/123', confirmSources: true }), /could not provide website sessions/);
});

async function reportingHarness({ restricted = false }: { restricted?: boolean } = {}) {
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
        if (body.dimensions?.[0] === 'date') return { rows: [{ keys: [previous ? '2026-11-07' : from], clicks: 2, impressions: 10, position: 3 }] };
        return { rows: [{ keys: body.dimensions?.length ? ['https://example.test/Contact'] : [], clicks: 6, impressions: 30, position: 3 }] };
      }
      if (url.includes(':batchRunReports')) return { reports: body.requests.map((item: any) => {
        const previous = item.dateRanges[0].startDate < from, dimension = item.dimensions?.[0]?.name;
        const key = dimension === 'date' ? (previous ? '20261107' : '20261110') : dimension === 'eventName' ? 'click' : '/Contact';
        return { rows: [{ ...(dimension ? { dimensionValues: [{ value: key }] } : {}), metricValues: item.metrics.map((metric: { name: string }) => ({ value: metric.name === 'sessions' ? (previous ? '0' : '100') : metric.name === 'engagedSessions' ? '60' : metric.name === 'sessionKeyEventRate' ? '0.07' : '250' })) }], ...(restricted ? { metadata: { subjectToThresholding: true } } : {}) };
      }) };
      throw new Error('Unexpected external read: ' + url);
    } },
  });
  return { collect: lib.collectOfficeReportingSnapshot, calls };
}
const sourceSelection = { scanId: 'scan-a', from, to, gaPropertyId: 'properties/123', gscSiteUrl: 'sc-domain:example.test', pageUrl: 'https://example.test/Contact', confirmSources: true };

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
