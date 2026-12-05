import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { briefAverage, briefComparisonGroups, briefFinancialScans } from '../apps/nextjs/src/lib/brief';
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

const html = readFileSync(new URL('../apps/nextjs/public/reports/brief.html', import.meta.url), 'utf8');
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
