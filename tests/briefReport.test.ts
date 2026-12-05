import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { briefAverage, briefComparisonGroups, briefFinancialScans, briefPointArea, briefDisplayScore, briefMapSplit, briefPointSummary } from '../apps/nextjs/src/lib/brief';
import { scorePoints, type Scored } from '../apps/nextjs/src/lib/briefScore';
import { reportComparisonKey } from '../apps/nextjs/src/lib/visibilityHistory';

const scan = (id: string, overrides: Record<string, unknown> = {}) => {
  const base = { keyword: 'plumber near me', targetBusiness: 'Example Plumbing', targetPlaceId: 'place-a', centerLat: 28, centerLng: -82, gridSize: 5, spacingKm: 1, targetType: 'mobile_chrome', network: 'mobile', ...overrides };
  return { id, kw: base.keyword, at: '2026-12-01T12:00:00Z', market: 'Tampa, FL', ...overrides, comparisonKey: reportComparisonKey(base) };
};

test('brief comparisons keep every cohort and never compare different grids, markets, entities, surfaces or networks', () => {
  const anchor = scan('old');
  const newer = scan('new', { at: '2026-12-04T12:00:00Z' });
  const other = [
    scan('grid', { gridSize: 7 }), scan('market', { centerLat: 27, market: 'Sarasota, FL' }),
    scan('entity', { targetPlaceId: 'place-b' }), scan('surface', { targetType: 'mobile_maps' }),
    scan('network', { network: 'wifi' }), scan('keyword', { keyword: 'drain cleaning', kw: 'drain cleaning' }),
  ];
  const groups = briefComparisonGroups([anchor, ...other, newer]);
  assert.equal(groups.length, 7);
  assert.equal(groups.reduce((n, rows) => n + rows.length, 0), 8, 'every input scan remains represented');
  assert.deepEqual(groups.find((rows) => rows.length === 2)?.map((s) => s.id), ['new', 'old']);
  assert.equal(briefComparisonGroups([{ id: 'a', kw: 'x', at: '2026-12-01' }, { id: 'b', kw: 'x', at: '2026-12-02' }]).length, 2, 'unknown comparison metadata never invents a match');
});

test('brief financial demand is counted once per normalized keyword in the anchor market and entity', () => {
  const anchor = scan('anchor');
  const rows = [
    anchor, scan('new-grid', { gridSize: 7, at: '2026-12-04T12:00:00Z' }),
    scan('other-market', { market: 'Sarasota, FL', centerLat: 27, at: '2026-12-05T12:00:00Z' }),
    scan('other-entity', { targetPlaceId: 'place-b', at: '2026-12-05T12:00:00Z' }),
    scan('drains', { keyword: 'drain cleaning', kw: 'drain cleaning' }),
    scan('different-network', { network: 'wifi', keyword: ' PLUMBER   near me ', kw: ' PLUMBER   near me ', at: '2026-12-03T12:00:00Z' }),
  ];
  assert.deepEqual(briefFinancialScans(rows, anchor).map((s) => s.id), ['new-grid', 'drains']);
});

test('brief headline leaves unavailable groups out rather than turning them into observed zero', () => {
  assert.equal(briefAverage([80, null, undefined, NaN]), 80);
  assert.equal(briefAverage([80, 0, null]), 40, 'an observed zero still counts');
  assert.equal(briefAverage([null, undefined]), null);
});

test('brief area names use only the existing conservative ZIP fallback', () => {
  assert.equal(briefPointArea({ area: 'Abmps', zip: '11721' }), 'ZIP 11721');
  assert.equal(briefPointArea({ area: ' ABMPS ', zip: null }), 'this point');
  assert.equal(briefPointArea({ area: null, zip: '11721' }), 'ZIP 11721');
  assert.equal(briefPointArea({ area: 'Centerport', zip: '11721' }), 'Centerport');
  assert.equal(briefPointArea({ area: 'A place we have not corrected', zip: '11721' }), 'A place we have not corrected', 'does not guess or broadly rewrite cities');
});

test('a citation-only AI result does not get described as absent from the whole answer', () => {
  const point = scorePoints([{
    r: 0, c: 0, lat: 28, lng: -82, area: 'Tampa', rank: null, pack: false, oneBox: null,
    aiShown: true, old: false, state: 'parsed', featured: null, named: false,
    listing: { links: 1 }, website: 'confirmed', first: [], aiFirst: [],
  }])[0];
  const score = point.score;
  const summary = briefPointSummary(point, 'Example Plumbing');
  assert.match(summary, /Not named or featured in the AI answer/);
  assert.match(summary, /listing cited, website cited/);
  assert.doesNotMatch(summary, /Not in the AI answer/);
  assert.equal(point.score, score, 'wording does not alter scoring or independent citation flags');
  assert.deepEqual(point.listing, { links: 1 });
  assert.equal(point.website, 'confirmed');
});

test('excluded map observations have no displayed score and do not depress geographic split averages', () => {
  assert.equal(briefDisplayScore({ score: 0, excluded: true }), null);
  assert.equal(briefDisplayScore({ score: 0, excluded: false }), 0);
  const point = (r: number, c: number, score: number, excluded = false) => ({ r, c, score, excluded } as Scored);
  const missing = Array.from({ length: 4 }, (_, c) => point(1, c, 0, true));
  const split = briefMapSplit([
    ...Array.from({ length: 3 }, (_, c) => point(0, c, 80)),
    ...missing,
    ...Array.from({ length: 3 }, (_, c) => point(3, c, 20)),
  ], 4)!;
  assert.equal(split.axis, 'rows');
  assert.deepEqual([split.a.score, split.a.points, split.b.score, split.b.points], [80, 3, 20, 3]);
  assert.equal(briefMapSplit(Array.from({ length: 16 }, (_, i) => point(Math.floor(i / 4), i % 4, 0, true)), 4), null);
});

const html = readFileSync(new URL('../apps/nextjs/public/reports/brief.html', import.meta.url), 'utf8');
const googleSummarySource = html.split('/* brief-google-summary:start */')[1].split('/* brief-google-summary:end */')[0];
const googleSummary = new Function(googleSummarySource + '\nreturn briefGoogleSummary;')() as (actions: Record<string, unknown>, google: Record<string, unknown>) => { headline: string; sources: string[] };

test('brief Google summary distinguishes unavailable sources from measured zero activity', () => {
  const zero = { now: 0, was: 2 }, seven = { now: 7, was: 5 };
  const partial = googleSummary({ calls: null, visits: null, clicks: seven }, { clicks: seven });
  assert.equal(partial.headline, 'Google recorded 7 search clicks.');
  assert.deepEqual(partial.sources, ['Search Console']);
  const knownZero = googleSummary({ calls: zero, visits: null, clicks: seven }, { calls: zero, clicks: seven });
  assert.match(knownZero.headline, /0 call-button clicks/);
  assert.ok(!knownZero.headline.includes('site visits'));
  assert.deepEqual(knownZero.sources, ['Google Business Profile', 'Search Console']);
  assert.equal(googleSummary({}, {}).headline, 'Google activity totals are not available in this report.');
});

const demandSummarySource = html.split('/* brief-demand-summary:start */')[1].split('/* brief-demand-summary:end */')[0];
const demandSummary = new Function(demandSummarySource + '\nreturn briefDemandSummary;')() as (rows: { searches: number | null }[]) => { total: number | null; count: number; keywords: number; complete: boolean };

test('brief market demand keeps unavailable and partial counts separate from genuine zeroes', () => {
  assert.deepEqual(demandSummary([{ searches: null }, { searches: null }]), { total: null, count: 0, keywords: 2, complete: false });
  assert.deepEqual(demandSummary([{ searches: 0 }]), { total: 0, count: 1, keywords: 1, complete: true });
  assert.deepEqual(demandSummary([{ searches: 120 }, { searches: null }, { searches: 0 }]), { total: 120, count: 2, keywords: 3, complete: false });
  assert.deepEqual(demandSummary([]), { total: null, count: 0, keywords: 0, complete: false });
});

test('brief comparison exhibit safely skips matched scans with neither a local nor AI result surface', () => {
  const source = 'function exhibitB()' + html.split('function exhibitB()')[1].split('function exhibitC()')[0];
  const draw = new Function('D', '$', source + '\nexhibitB();');
  const section = { hidden: false };
  const select = (id: string) => { assert.equal(id, '#exb'); return section; };
  assert.doesNotThrow(() => draw({ exB: { ai: null, map: null, counts: { ai: null, map: null }, points: 4, width: 2 } }, select));
  assert.equal(section.hidden, true);
});

const calendarSource = html.split('/* brief-calendar:start */')[1].split('/* brief-calendar:end */')[0];
const calendarDate = new Function(calendarSource + '\nreturn calendarDate;')() as (value: string) => Date;

test('Google reporting dates keep their calendar day in Eastern time while capture timestamps retain their actual time', () => {
  const display = (value: string) => calendarDate(value).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  assert.equal(display('2026-11-05'), '2026-11-05');
  assert.equal(display('2026-12-02'), '2026-12-02');
  assert.equal(display('2026-07-01'), '2026-07-01');
  assert.equal(display('2026-11-05T00:00:00Z'), '2026-11-04', 'a recorded instant still follows the Eastern time zone');
});

const layoutSource = html.split('/* brief-map-layout:start */')[1].split('/* brief-map-layout:end */')[0];
const layout = new Function(layoutSource + '\nreturn briefMapLayout;')() as (pins: { lat: number | null; lng: number | null; r: number; c: number }[], center: number[], spacing: number) => null | { aspect: number; bounds: number[][]; points: { p: { r: number; c: number }; x: number; y: number }[] };

test('brief fallback map follows recorded geography, not row labels, with north up and aspect preserved', () => {
  const points = [
    { r: 10, c: 10, lat: 28.1, lng: -82.1 },
    { r: 0, c: 0, lat: 28, lng: -82 },
  ];
  const result = layout(points, [-82, 28], 1)!;
  assert.ok(result.points[0].x < result.points[1].x);
  assert.ok(result.points[0].y < result.points[1].y);
  assert.ok(result.aspect > .85 && result.aspect < .95, 'Mercator latitude scaling is preserved');
  assert.deepEqual(result.points.map((x) => x.p), points, 'evidence identifiers stay attached to the same coordinates');
  assert.ok(result.points.every((x) => x.x > 0 && x.x < 1 && x.y > 0 && x.y < 1));
});

test('brief fallback handles missing coordinates, a single point and a grid crossing the dateline', () => {
  assert.equal(layout([{ r: 0, c: 0, lat: null, lng: null }], [0, 0], 1), null);
  const single = layout([{ r: 0, c: 0, lat: 28, lng: -82 }, { r: 1, c: 1, lat: NaN, lng: -82 }], [-82, 28], 1)!;
  assert.equal(single.points.length, 1);
  assert.ok(Number.isFinite(single.aspect) && single.aspect > 0);
  assert.ok(Math.abs(single.points[0].x - .5) < .001 && Math.abs(single.points[0].y - .5) < .001);
  const crossing = layout([{ r: 0, c: 0, lat: 30, lng: 179.9 }, { r: 0, c: 1, lat: 30, lng: -179.9 }], [179.9, 30], 1)!;
  assert.ok(crossing.bounds[1][0] - crossing.bounds[0][0] < 1, 'does not stretch nearby points across the whole world');
});
