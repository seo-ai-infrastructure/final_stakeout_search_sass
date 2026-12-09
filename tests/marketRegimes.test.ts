import test from 'node:test';
import assert from 'node:assert/strict';
import {detectMarketRegimes, type MarketRegimeSnapshot} from '../packages/core/marketRegimes';
import {buildClientKeywordForecast, type ClientKeywordForecastPin, type ClientKeywordForecastScan, type ClientKeywordForecastScope} from '../packages/core/clientKeywordForecast';

const DAY = 86_400_000;
const origin = Date.parse('2026-01-01T12:00:00Z');
const snapshot = (day: number, values: Record<string, number>, gridSizes = [5], eligibleLocations = Math.max(3, Object.keys(values).length)): MarketRegimeSnapshot => ({
  date: new Date(origin + day * DAY).toISOString(), scanIds: [`scan-${day}`], gridSizes, eligibleLocations, cells: new Map(Object.entries(values)),
});
const level = (day: number, value: number) => snapshot(day, {a: value, b: value, c: value});

test('broader coverage is an expansion, not a shock caused by new low-ranking cells', () => {
  const before = snapshot(0, {a: 100, b: 100, c: 100});
  const after = snapshot(7, {a: 100, b: 100, c: 100, d: 0, e: 0, f: 0}, [7]);
  const result = detectMarketRegimes('top3_share', [before, after]);
  assert.equal(result.length, 1);
  const expansion = result[0];
  assert.equal(expansion.kind, 'expansion');
  assert.equal(expansion.changePp, 0);
  assert.equal(expansion.observedStart, 100);
  assert.equal(expansion.observedEnd, 100);
  assert.equal(expansion.matchedCells, 3);
  assert.equal(expansion.addedCells, 3);
  assert.equal(expansion.lostCells, 0);
  assert.equal(expansion.scanCount, 2);
  assert.deepEqual(expansion.gridSizes, [5, 7]);
  assert.deepEqual(expansion.snapshotDates, [before.date, after.date]);
});

test('an expansion with insufficient shared coverage has no invented visibility comparison', () => {
  const result = detectMarketRegimes('aio_visibility', [
    snapshot(0, {a: 100, b: 100, c: 100}),
    snapshot(7, {a: 100, b: 100, c: 100, d: 0, e: 0, f: 0, g: 0}, [9]),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].kind, 'expansion');
  assert.equal(result[0].changePp, null);
  assert.equal(result[0].observedStart, null);
  assert.equal(result[0].observedEnd, null);
});

test('grid shape changes require both a broader 7×7 or 9×9 grid and net measured cell growth', () => {
  const before = snapshot(0, {a: 50, b: 50, c: 50}, [7]);
  const sameGrid = snapshot(7, {a: 50, b: 50, c: 50, d: 50}, [7]);
  assert.deepEqual(detectMarketRegimes('top3_share', [before, sameGrid]), []);
  const sameCoverage = snapshot(7, {a: 50, b: 50, c: 50}, [9]);
  assert.deepEqual(detectMarketRegimes('top3_share', [before, sameCoverage]), []);
  assert.deepEqual(detectMarketRegimes('top3_share', [snapshot(0, {a: 50, b: 50, c: 50}, [9]), sameGrid]), []);
});

test('shocks require more than 15 percentage points on supported shared cells', () => {
  assert.deepEqual(detectMarketRegimes('top3_share', [level(0, 30), level(7, 45)]), []);
  const rise = detectMarketRegimes('top3_share', [level(0, 30), level(7, 45.01)]);
  assert.equal(rise.length, 1);
  assert.equal(rise[0].kind, 'shock');
  assert.equal(rise[0].changePp, 15.01);
  const fall = detectMarketRegimes('aio_visibility', [level(0, 75), level(7, 25)]);
  assert.equal(fall[0].changePp, -50);
  assert.equal(fall[0].observedStart, 75);
  assert.equal(fall[0].observedEnd, 25);
});

test('shocks cannot be inferred from footprint contraction or weak shared support', () => {
  const before = snapshot(0, {a: 100, b: 100, c: 100, d: 0, e: 0, f: 0});
  assert.deepEqual(detectMarketRegimes('top3_share', [before, snapshot(7, {a: 100, b: 100, c: 100})]), []);
  assert.deepEqual(detectMarketRegimes('top3_share', [
    snapshot(0, {a: 0, b: 0, c: 0}), snapshot(7, {a: 100, b: 100, z: 100}),
  ]), []);
  assert.deepEqual(detectMarketRegimes('top3_share', [
    snapshot(0, {a: 0, b: 0, c: 0}), snapshot(7, {a: 100, b: 100, c: 100, d: 100, e: 100, f: 100, g: 100}),
  ]), []);
});

test('plateaus measure the same supported cells over at least three actual dates', () => {
  const inputs = [level(0, 50), level(4, 52), level(12, 51), level(20, 50.5)];
  const result = detectMarketRegimes('top3_share', inputs);
  assert.equal(result.length, 1);
  assert.equal(result[0].kind, 'plateau');
  assert.equal(result[0].matchedCells, 3);
  assert.equal(result[0].changePp, .5);
  assert.deepEqual(result[0].snapshotDates, inputs.map(point => point.date));
  assert.equal(result[0].scanCount, 4);
});

test('small adjacent changes cannot turn a drifting full run into a plateau', () => {
  assert.deepEqual(detectMarketRegimes('top3_share', [level(0, 10), level(1, 11.5), level(2, 13), level(3, 14.5)]), []);
  const result = detectMarketRegimes('top3_share', [level(0, 10), level(1, 11), level(2, 12), level(3, 13)]);
  assert.equal(result.length, 1);
  assert.equal(result[0].snapshotDates.length, 3);
  assert.equal(result[0].endDate, level(2, 12).date);
});

test('pairwise overlap does not establish common support for an entire plateau', () => {
  const result = detectMarketRegimes('top3_share', [
    snapshot(0, {a: 50, b: 50, c: 50, d: 50}),
    snapshot(7, {b: 50, c: 50, d: 50, e: 50}),
    snapshot(14, {c: 50, d: 50, e: 50, f: 50}),
  ]);
  assert.deepEqual(result, []);
});

test('plateau values are recomputed on the common support when the footprint shrinks', () => {
  const result = detectMarketRegimes('top3_share', [
    snapshot(0, {a: 20, b: 20, c: 20, d: 80, e: 80, f: 80}),
    snapshot(7, {a: 50, b: 50, c: 50, d: 50, e: 50, f: 50}),
    snapshot(14, {a: 50, b: 50, c: 50}),
  ]);
  assert.equal(result.filter(regime => regime.kind === 'plateau').length, 0);
});

test('sparse or unsupported snapshots break plateaus and cannot add time samples', () => {
  for (const gap of [snapshot(2, {}, [9], 0), snapshot(2, {a: 50}, [9], 1)]) {
    const result = detectMarketRegimes('aio_visibility', [level(0, 50), level(1, 50), gap, level(3, 50)]);
    assert.deepEqual(result, []);
  }
  const duplicate = {...level(1, 50), date: new Date(origin + DAY + 60_000).toISOString(), scanIds: ['same-day']};
  assert.deepEqual(detectMarketRegimes('top3_share', [level(0, 50), level(1, 50), duplicate, level(2, 50)]), []);
});

test('legitimate dense coverage can compare fewer spatial cells while requiring three measured locations', () => {
  const result = detectMarketRegimes('aio_visibility', [0, 1, 2].map(day => snapshot(day, {a: 50}, [3], 3)));
  assert.equal(result[0].kind, 'plateau');
  assert.equal(result[0].matchedCells, 1);
  assert.equal(detectMarketRegimes('aio_visibility', [snapshot(0, {a: 10}, [3], 3), snapshot(1, {a: 50}, [3], 3)])[0].kind, 'shock');
});

test('detector stays within the observed anchor and does not mutate input ordering', () => {
  const inputs = [level(3, 100), level(2, 50), level(1, 50), level(0, 50)];
  const order = inputs.map(point => point.date);
  const result = detectMarketRegimes('top3_share', inputs, level(2, 50).date);
  assert.equal(result.length, 1);
  assert.equal(result[0].kind, 'plateau');
  assert.equal(result[0].endDate, level(2, 50).date);
  assert.deepEqual(inputs.map(point => point.date), order);
  assert.deepEqual(detectMarketRegimes('top3_share', inputs, null), []);
});

const scope: ClientKeywordForecastScope = {
  anchorScanId: 'anchor', clientKey: 'target', clientName: 'Target', keyword: 'example near me', targetType: 'mobile_chrome', network: 'mobile',
  market: {centerLat: 0, centerLng: 0, radiusKm: null, cellSizeKm: 2},
};
function pin(id: string, cell: number, rank: number): ClientKeywordForecastPin {
  const radius = 6371.0088, parallel = Math.cos(Math.PI / 6);
  return {id, rowIdx: 0, colIdx: cell, lat: Math.asin(.5 * parallel / radius) * 180 / Math.PI,
    lng: (2 * cell + .5) / (radius * parallel) * 180 / Math.PI, rankFound: rank,
    hasAiOverview: false, targetCitedInAi: false, proxyMeta: null, insights: null};
}
function scan(id: string, day: number, gridSize: number, ranks: number[], targetType = 'mobile_chrome'): ClientKeywordForecastScan {
  return {id, completedAt: new Date(origin + day * DAY), targetBusiness: 'Target', targetType, trackAiOverviews: true,
    gridSize, pins: ranks.map((rank, cell) => pin(`${id}-${cell}`, cell, rank))};
}

test('report regimes use internal cell evidence, preserve forecast math, and omit summary telemetry', () => {
  const inputs = [scan('small', 0, 5, [1, 1, 1]), scan('large', 7, 7, [1, 1, 1, 8, 8, 8])];
  const report = buildClientKeywordForecast(scope, inputs);
  assert.deepEqual(report.series.top3_share!.historical.map(point => point.actual), [100, 50]);
  assert.equal(report.regimes!.top3_share!.length, 1);
  assert.equal(report.regimes!.top3_share![0].kind, 'expansion');
  assert.equal(report.regimes!.top3_share![0].changePp, 0);
  const summary = buildClientKeywordForecast(scope, inputs, {includeHistorical: false});
  assert.equal(summary.regimes, undefined);
  assert.deepEqual(summary.series, report.series);
});

test('unsupported Maps captures cannot supply AI regime grids or scans', () => {
  const inputs = [scan('search-0', 0, 5, [1, 1, 1]), scan('search-7', 7, 5, [1, 1, 1]), scan('maps-7', 7, 9, [1, 1, 1, 8, 8, 8])];
  inputs[2].targetType = 'mobile_maps';
  const report = buildClientKeywordForecast(scope, inputs);
  assert.equal(report.regimes!.top3_share![0].kind, 'expansion');
  assert.deepEqual(report.regimes!.aio_visibility, []);
});
