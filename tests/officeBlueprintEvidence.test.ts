import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { InputError } from '../packages/core/grid';
import { defaultOfficeReportingPeriod } from '../packages/core/officeReporting';
import type { collectBlueprintEvidence } from '../apps/nextjs/src/lib/officeBlueprintEvidence';

const user = { id: 'workspace-a', role: 'AGENCY', email: 'secret@example.test' };
const today = defaultOfficeReportingPeriod().to;
const selection = { from: today, to: today, confirmSources: true };
const listing = { profileId: 'profile-a', locationId: 'accounts/123/locations/456' };
const web = { gscSiteUrl: 'sc-domain:example.test', gaPropertyId: 'properties/123', pageUrl: 'https://example.test/Contact' };
const scan = {
  userId: user.id, id: 'scan-a', targetBusiness: 'Example Plumbing', keyword: 'plumber', targetType: 'mobile_maps', targetPlaceId: 'place-1',
  targetDomain: 'example.test', createdAt: new Date(today), completedPins: 1, totalPins: 1, gridSize: 1, spacingKm: 1, centerLat: 42, centerLng: -74,
  city: 'Albany', stateCode: 'NY', status: 'COMPLETED', phoneModel: 'secret-phone',
  pins: [{ id: 'secret-pin', rowIdx: 0, colIdx: 0, lat: 42, lng: -74, status: 'COMPLETED', rankFound: 1,
    topCompetitors: ['Example Plumbing', 'Competitor', 'competitor'], aiOverviewText: 'secret-raw-answer',
    insights: { ai: { presence: { status: 'parsed', named: true, websiteCited: 'verified',
      citedSites: ['example.test', 'https://example.test/?secret', 'not a domain'] } } } }],
};
const doubles = ['server-only', '@stakeout/db', '@stakeout/core/grid',
  './googleOAuth', './postproxy', '@/lib/postproxy', '@/lib/gbpAccess', '@/lib/gbpAdmin', '@/lib/gbpExtras',
  './conversationEvidence', './conversationScanAccess', './conversationShareSnapshot'];
const bundle = build({ entryPoints: ['apps/nextjs/src/lib/officeBlueprintEvidence.ts'], platform: 'node', format: 'cjs', bundle: true,
  write: false, logLevel: 'silent', plugins: [{ name: 'doubles', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => doubles.includes(args.path) ? { path: args.path, namespace: 'double' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'double' }, args => ({ contents: `module.exports = mocks[${JSON.stringify(args.path)}];`, loader: 'js' }));
  } }] });

async function harness(opts: { place?: string; conflict?: boolean; noPairs?: boolean; noServices?: boolean; otherBusiness?: boolean; distant?: boolean } = {}) {
  const calls: { url: string; body?: any }[] = [];
  const db = {
    gridScan: {
      findFirst: async ({ where }: any) => {
        assert.equal(where.userId, user.id);
        if (where.id === 'conversation') return { ...scan, centerLat: opts.distant ? 35 : scan.centerLat, targetPlaceId: null, targetBusiness: opts.otherBusiness ? 'Other plumber' : scan.targetBusiness };
        return where.id === scan.id ? scan : null;
      },
      findMany: async ({ where }: any) => { assert.equal(where.userId, user.id); assert.ok(where.targetType.notIn.includes('mobile_conversation')); return [scan]; },
    },
    googleConnection: { findUnique: async ({ where }: any) => { assert.equal(where.userId, user.id); return { userId: user.id }; } },
    $queryRaw: async () => opts.conflict ? [{ client_id: 'a' }, { client_id: 'b' }] : [],
  };
  const postproxy = async (url: string, body: any) => {
    calls.push({ url, body });
    assert.equal(body.query.location_id || body.query.placement_id, listing.locationId);
    if (url.endsWith('daily_stats')) return { data: { records: [{ date: today, call_clicks: 0, website_clicks: 3 }] } };
    if (url.endsWith('comments')) return { data: [{ id: 'secret-id', placement_id: listing.locationId, posted_at: today, author_username: 'secret-name', body: 'secret-text', platform_data: { star_rating: 5 } }] };
    if (url === 'service_list') {
      if (opts.noServices) throw new Error('secret-token');
      return { serviceItems: [{ freeFormServiceItem: { label: { displayName: 'Repair' } } }] };
    }
    if (url === 'place_action_links') return { placeActionLinks: [{ name: 'locations/456/placeActionLinks/123', uri: 'https://example.test/book?secret', placeActionType: 'APPOINTMENT' }] };
    return {};
  };
  const google = async (token: string, url: string, body: any) => {
    calls.push({ url, body }); assert.equal(token, 'secret-token');
    if (url.endsWith('/sites')) return { siteEntry: [{ siteUrl: web.gscSiteUrl }] };
    if (url.includes('accountSummaries')) return { accountSummaries: [{ propertySummaries: [{ property: web.gaPropertyId }] }] };
    if (url.includes('searchAnalytics/query')) {
      if (body.dimensions?.length === 2 && opts.noPairs) throw new Error('secret-token');
      return { rows: [{ keys: body.dimensions?.map((d: string) => d === 'query' ? 'plumber' : web.pageUrl + '?secret'),
        clicks: body.startDate === today ? 4 : 0, impressions: 8, position: 2 }] };
    }
    if (url.includes(':batchRunReports')) return { reports: body.requests.map((r: any) => ({
      metadata: { timeZone: 'America/New_York' }, rows: [{ dimensionValues: [{ value: r.dimensions?.[0]?.name === 'landingPage' ? '/Contact?secret' : 'channel' }],
        metricValues: r.metrics.map((m: any) => ({ value: m.name === 'sessionKeyEventRate' ? '0.05' : '60' })) }],
    })) };
    throw new Error('Unexpected read.');
  };
  const mocks = {
    'server-only': {}, '@stakeout/db': { db }, '@stakeout/core/grid': { InputError },
    './googleOAuth': { googleAccess: async () => 'secret-token', google }, './postproxy': { postproxy },
    '@/lib/postproxy': { postproxy, gbpPath: (_: string, what: string) => what },
    '@/lib/gbpAccess': { allow: async (account: typeof user, profile: string, location: string, action: string) => {
      assert.equal(account.id, user.id); assert.equal(profile, listing.profileId); assert.equal(location, listing.locationId); assert.equal(action, 'manage');
    } },
    '@/lib/gbpAdmin': { target: (profile: string, location: string) => ({ profile, location }), readLocation: async () => ({
      title: scan.targetBusiness, websiteUri: 'https://example.test/?secret', metadata: { placeId: opts.place ?? 'place-1' },
      categories: { primaryCategory: { displayName: 'Plumber' } }, storefrontAddress: { addressLines: ['secret-office'], postalCode: 'secret-postal' }, serviceArea: { businessType: 'CUSTOMER_LOCATION_ONLY', places: { placeInfos: [{ placeName: 'Albany' }] } },
    }) },
    '@/lib/gbpExtras': { serviceTypesOf: async () => [{ typeId: 'unused', name: 'secret-suggested' }] },
    './conversationScanAccess': { loadWorkspaceConversationScan: async (_: string, id: string) => { assert.equal(id, user.id); return scan; } },
    './conversationEvidence': { readConversationObservations: async () => ({ readFailureCount: 1 }) },
    './conversationShareSnapshot': { buildConversationShareSnapshot: () => ({
      keyword: 'best plumber', targetBusiness: scan.targetBusiness, createdAt: scan.createdAt.toISOString(),
      branchTotals: { plannedTurns: 2 }, branchGroups: [],
      points: [{ turns: [{ turn: 1, submitted: true, matrixStatus: 'Read', prompt: 'plumber', excerpt: 'secret-excerpt',
        competitors: [{ name: 'Another firm' }], rank: { kind: 'recommendation', rank: 1 } },
        { turn: 2, submitted: true, matrixStatus: 'Error', rank: null }] }],
    }) },
  };
  const module = { exports: {} as { collectBlueprintEvidence: typeof collectBlueprintEvidence } };
  runInNewContext((await bundle).outputFiles[0].text, { module, exports: module.exports, require: createRequire(import.meta.url),
    mocks, Date, URL, Request, Response, TextEncoder, setTimeout, clearTimeout, console });
  return { calls, collect: module.exports.collectBlueprintEvidence };
}

test('manual mode performs no provider reads and rejects invalid or unauthorized inputs', async () => {
  const { collect, calls } = await harness();
  const manual = await collect(user, selection);
  assert.equal(manual.subject, ''); assert.equal(manual.metrics.length, 0); assert.equal(manual.listing, null);
  await assert.rejects(collect({ ...user, role: 'BLOCKED' }, selection), /unavailable/);
  await assert.rejects(collect(user, { ...selection, profileId: 'profile-a' }), /both/);
  await assert.rejects(collect(user, { ...selection, scanId: 'outside' }), /not available/);
  await assert.rejects(collect(user, { ...selection, ...web, confirmSources: false }), /Confirm/);
  assert.equal(calls.length, 0);
});

test('Google-only inputs keep page filters, zero baselines and real query–page pairs', async () => {
  const { collect, calls } = await harness();
  const out = await collect(user, { ...selection, ...web });
  assert.equal(out.website, web.pageUrl);
  assert.equal(out.metrics.find(m => m.id === 'gsc.clicks')?.previous, 0);
  assert.equal(out.metrics.find(m => m.id === 'ga4.sessions')?.value, 60);
  const pair = out.tables.find(t => t.id === 'gsc-query-pages')?.rows[0];
  assert.equal(pair?.query, 'plumber'); assert.equal(pair?.page, web.pageUrl);
  assert.ok(calls.find(c => c.body?.dimensions?.length === 2)?.body.dimensionFilterGroups);
  for (const call of calls.filter(c => c.body?.requests)) assert.ok(call.body.requests.every((r: any) => JSON.stringify(r.dimensionFilter).includes('hostName')));
  assert.doesNotMatch(JSON.stringify(out), /secret/);
  await assert.rejects(collect(user, { ...selection, ...web, pageUrl: 'https://wrong.test/' }), /outside/);
  await assert.rejects(collect(user, { ...selection, ...web, gaPropertyId: 'properties/404' }), /not available/);
});

test('GBP and grid reads share one verified place and remove review, recording and credential data', async () => {
  const { collect } = await harness();
  const out = await collect(user, { ...selection, ...listing, scanId: scan.id });
  assert.equal(out.subject, scan.targetBusiness); assert.equal(out.industry, 'Plumber');
  assert.equal((out.listing?.services as any[])[0].name, 'Repair');
  assert.equal((out.listing?.links as any[])[0].uri, 'https://example.test/book');
  assert.equal(out.metrics.find(m => m.id === 'gbp.calls')?.value, 0);
  assert.equal(out.metrics.find(m => m.id === 'gbp.views')?.value, null);
  assert.equal(out.metrics.find(m => m.id === 'reviews.new')?.value, 1);
  assert.equal(out.metrics.find(m => m.id === 'scan.local_top3')?.value, 100);
  assert.equal(out.tables.find(t => t.id === 'scan-competitors')?.rows[0].count, 1);
  assert.equal(out.tables.find(t => t.id === 'ai-citation-domains')?.rows[0].domain, 'example.test');
  assert.doesNotMatch(JSON.stringify(out), /secret|accounts\/123|reviews-period/);
  for (const opts of [{ place: 'other' }, { conflict: true }]) {
    const h = await harness(opts);
    await assert.rejects(h.collect(user, { ...selection, ...listing, scanId: scan.id }), /place ID|different clients/);
  }
});

test('independent failures leave usable aggregates and explicit unavailable fields', async () => {
  const { collect } = await harness({ noServices: true, noPairs: true });
  const out = await collect(user, { ...selection, ...web, ...listing });
  assert.equal(out.listing?.services, null);
  assert.equal(out.sources.find(s => s.id === 'listing')?.status, 'partial');
  assert.equal(out.sources.find(s => s.id === 'gsc')?.status, 'partial');
  assert.equal(out.metrics.find(m => m.id === 'gsc.clicks')?.value, 4);
  assert.equal(out.tables.some(t => t.id === 'gsc-query-pages'), false);
  assert.doesNotMatch(JSON.stringify(out), /secret/);
});

test('conversation aggregates count verified recommendations separately and require confirmed matching targets', async () => {
  const { collect } = await harness();
  const request = { ...selection, conversationScanId: 'conversation' };
  const out = await collect(user, request);
  const rows = out.tables.find(t => t.id === 'conversation-turns')!.rows;
  assert.equal(rows[0].recommended, 1); assert.equal(rows[0].named, 1); assert.equal(rows[1].recommended, null);
  assert.equal(out.sources.find(s => s.id === 'conversation')?.status, 'partial');
  assert.doesNotMatch(JSON.stringify(out), /secret/);
  await assert.rejects(collect(user, { ...request, ...listing, confirmSources: false }), /Confirm/);
  const other = await harness({ otherBusiness: true });
  await assert.rejects(other.collect(user, { ...request, ...listing }), /different business/);
  const distant = await harness({ distant: true });
  await assert.rejects(distant.collect(user, { ...request, scanId: scan.id }), /different business or market/);
});
