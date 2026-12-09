import test from 'node:test';
import assert from 'node:assert/strict';
import {buildClientKeywordForecast, buildClientKeywordMomentum, type ClientKeywordForecastPin, type ClientKeywordForecastScan, type ClientKeywordForecastScope} from '../packages/core/clientKeywordForecast';
import {DAY} from '../packages/core/temporalForecast';

const scope: ClientKeywordForecastScope = {anchorScanId: 'anchor', clientKey: 'target', clientName: 'Target', keyword: 'personal injury attorney near me', targetType: 'mobile_chrome', network: 'mobile', market: {centerLat: 0, centerLng: 0, radiusKm: 25, cellSizeKm: 2, city: 'Test market', stateCode: 'FL'}};
const origin = Date.parse('2026-01-01T12:00:00Z');
// Invert the production global equal-area projection to give fixtures stable, known cells.
function pin(id: string, x: number, y = 0, rank: number | null = 8, offset = .5): ClientKeywordForecastPin {
  const radius = 6371.0088, parallel = Math.cos(Math.PI / 6);
  return {id, rowIdx: y + 8, colIdx: x + 8, lat: Math.asin((2 * y + offset) * parallel / radius) * 180 / Math.PI,
    lng: (2 * x + offset) / (radius * parallel) * 180 / Math.PI, rankFound: rank,
    hasAiOverview: false, targetCitedInAi: false, proxyMeta: null, insights: null};
}
function scan(id: string, day: number, pins: ClientKeywordForecastPin[], gridSize = 3, extra: Partial<ClientKeywordForecastScan> = {}): ClientKeywordForecastScan {
  return {id, completedAt: new Date(origin + day * DAY), targetBusiness: 'Target', targetType: 'mobile_chrome', trackAiOverviews: true, gridSize, totalPins: pins.length, pins, ...extra};
}
function grid(id: string, side: number, day = 0) {
  const half = Math.floor(side / 2);
  return scan(id, day, Array.from({length: side * side}, (_, index) => {
    const x = index % side - half, y = Math.floor(index / side) - half;
    return pin(`${id}-${index}`, x, y, x > 0 ? 1 : 8);
  }), side);
}
function finder(p: ClientKeywordForecastPin, rivalRank: number): ClientKeywordForecastPin {
  return {...p, insights: {v: 1, finder: Array.from({length: 10}, (_, index) => ({name: index + 1 === rivalRank ? 'Rival' : `Business ${index + 1}`, pos: index + 1, ad: false})), ai: {shown: false, named: []}}};
}

test('five 5×5 and nine 3×3 grids form one 206-capture market snapshot', () => {
  const inputs = [...Array.from({length: 5}, (_, index) => grid(`large-${index}`, 5)), ...Array.from({length: 9}, (_, index) => grid(`small-${index}`, 3))];
  const report = buildClientKeywordForecast(scope, inputs);
  assert.equal(report.pooling.scanCount, 14);
  assert.equal(report.pooling.pinCaptureCount, 206);
  assert.equal(report.pooling.distinctLocationCount, 25);
  assert.equal(report.pooling.occupiedCellCount, 25);
  assert.equal(report.pooling.snapshotCount, 1);
  assert.deepEqual(report.pooling.gridSizes, [3, 5]);
  assert.equal(report.snapshots[0].metrics.top3_share.value, 40);
  assert.equal(report.trends.top3_share.method, 'persistence');
  assert.equal(report.series.top3_share!.historical.length, 1);
  assert.deepEqual(report.series.top3_share!.forecast.map(point => point.horizonDays), [0, 7, 14, 21, 30]);
  assert.ok(report.series.top3_share!.forecast.every(point => point.q50 === 40));
  assert.equal(report.series.top3_share!.forecast[1].q10, null);
  assert.equal(report.series.top3_share!.forecast[1].scenarioLower, 35);
});

test('duplicate scans, duplicate pin IDs and dense sampling do not buy spatial weight', () => {
  const dense = [pin('a', 0, 0, 1, .2), pin('b', 0, 0, 1, .4), pin('c', 0, 0, 1, .6), pin('d', 0, 0, 1, .8), pin('loss', 1, 0, 8)];
  const input = scan('density', 0, [...dense, dense[0]]);
  const report = buildClientKeywordForecast(scope, [input, input]);
  assert.equal(report.pooling.pinCaptureCount, 5);
  assert.equal(report.pooling.scanCount, 1);
  assert.equal(report.snapshots[0].metrics.top3_share.value, 50);
  const repeated = scan('repeat', 0, dense.map(p => ({...p, id: `${p.id}-repeat`})));
  const both = buildClientKeywordForecast(scope, [input, repeated]);
  assert.equal(both.snapshots[0].metrics.top3_share.value, 50);
  assert.equal(both.pooling.distinctLocationCount, 5);
  assert.equal(both.pooling.pinCaptureCount, 10);
  assert.deepEqual(both.series.top3_share!.forecast, report.series.top3_share!.forecast);
});

test('tracking off, unreadable AIO and no local result remain missing; explicit absence is zero', () => {
  const unread = {...pin('unread', 1), hasAiOverview: true, insights: {ai: {presence: {status: 'unparsed'}}}};
  const visible = {...pin('visible', 2), hasAiOverview: true, insights: {v: 1, ai: {shown: true, named: ['Target'], presence: {status: 'parsed', named: true}}}};
  const noLocal = {...pin('no-local', 3, 0, 1), proxyMeta: {finderShown: false, rankFrom: 'none'}};
  const tracked = buildClientKeywordForecast(scope, [scan('tracked', 0, [pin('absent', 0), unread, visible, noLocal])]);
  const ai = tracked.snapshots[0].metrics.aio_visibility;
  assert.equal(ai.eligibleObservations, 3);
  assert.equal(ai.value, 33.33);
  assert.equal(tracked.snapshots[0].metrics.top3_share.eligibleObservations, 3);
  assert.equal(tracked.snapshots[0].metrics.top3_share.value, 0);
  const untracked = buildClientKeywordForecast(scope, [scan('off', 0, [pin('off-pin', 0)], 3, {trackAiOverviews: false})]);
  assert.equal(untracked.snapshots[0].metrics.aio_visibility.value, null);
  assert.equal(untracked.series.aio_visibility, null);
  const noLocalOnly = buildClientKeywordForecast(scope, [scan('no-local-only', 0, [noLocal])]);
  assert.equal(noLocalOnly.series.top3_share, null);
  assert.equal(noLocalOnly.series.avg_rank, null);
  assert.equal(noLocalOnly.snapshots[0].metrics.aio_visibility.value, 0);
  assert.equal(noLocalOnly.series.aio_visibility, null);
});

test('all days survive coverage changes, while newly sampled cells cannot set the direction', () => {
  const same = (id: string) => [0, 1, 2].map(x => pin(`${id}-${x}`, x, 0, 1));
  const inputs = [scan('day-1', 0, same('one')), scan('day-2', 7, same('two')), scan('day-3', 14, [...same('three'), ...[3, 4, 5].map(x => pin(`new-${x}`, x, 0, 8))], 5)];
  const report = buildClientKeywordForecast(scope, inputs);
  assert.deepEqual(report.series.top3_share!.historical.map(point => point.actual), [100, 100, 50]);
  assert.equal(report.snapshots[2].addedCells, 3);
  assert.equal(report.snapshots[2].coverageChanged, true);
  assert.equal(report.trends.top3_share.method, 'within_cell_trend');
  assert.equal(report.trends.top3_share.supportPercent, 50);
  assert.equal(report.trends.top3_share.slopePerDay, 0);
  assert.ok(report.series.top3_share!.forecast.every(point => point.q50 === 50));
});

test('a shared market slope learns repeated-cell lift across mixed grids and anchors to the latest actual', () => {
  const inputs = [0, 1, 2].map(day => scan(`lift-${day}`, day * 7, [0, 1, 2].flatMap(x => [0, 1, 2, 3].map(location => pin(`${day}-${x}-${location}`, x, 0, location <= day ? 1 : 8, .2 + location * .2))), day === 1 ? 5 : 3));
  const report = buildClientKeywordForecast(scope, inputs), series = report.series.top3_share!;
  assert.deepEqual(series.historical.map(point => point.actual), [25, 50, 75]);
  assert.equal(report.trends.top3_share.method, 'within_cell_trend');
  assert.ok(report.trends.top3_share.slopePerDay > 0);
  assert.equal(series.forecast[0].date, series.historical[2].date);
  assert.equal(series.forecast[0].q10, 75);
  assert.equal(series.forecast[0].q50, 75);
  assert.ok(series.forecast[1].q50 > 75);
  assert.equal(series.forecast[1].q10, null);
  assert.ok(series.forecast.every(point => point.q50 >= 0 && point.q50 <= 100));
});

test('global spatial cells are stable when a different scan anchors the same included footprint', () => {
  const inputs = [grid('one', 5, 0), grid('two', 3, 7), grid('three', 5, 14)];
  const a = buildClientKeywordForecast(scope, inputs);
  const b = buildClientKeywordForecast({...scope, anchorScanId: 'different', market: {...scope.market, centerLat: .004, centerLng: .007}}, inputs);
  assert.deepEqual(a.snapshots, b.snapshots);
  assert.deepEqual(a.series, b.series);
  assert.deepEqual(a.trends, b.trends);
});

test('competitor footprint changes compare common cells, with complete observed rank prefixes', () => {
  const first = scan('rival-first', 0, [0, 1, 2].map(x => finder(pin(`old-${x}`, x), 4)));
  const last = scan('rival-last', 7, [...[0, 1, 2].map(x => finder(pin(`latest-${x}`, x), 4)), ...[3, 4, 5].map(x => finder(pin(`expanded-${x}`, x), 1))], 5);
  const rival = buildClientKeywordForecast(scope, [first, last]).competitors.find(item => item.key === 'rival')!;
  assert.equal(rival.top3Share, 50);
  assert.equal(rival.top3Change, 0);
  assert.equal(rival.sharedCells.top3, 3);
  assert.equal(rival.top10Share, 100);
  assert.equal(rival.history.length, 2);
  assert.equal(rival.latestEvidence[0].scanId, 'rival-last');
  const sparse = [0, 1, 2].map(x => ({...pin(`sparse-${x}`, x), insights: {v: 1, finder: [{name: 'Rival', pos: 4, ad: false}], ai: {shown: false, named: []}}}));
  const unknown = buildClientKeywordForecast(scope, [scan('sparse', 0, sparse)]).competitors.find(item => item.key === 'rival')!;
  assert.equal(unknown.top3Share, null);
  assert.equal(unknown.top10Share, null);
  assert.equal(unknown.top3Change, null);
  const partial = scan('partial-prefix', 0, [finder(pin('partial-1', 0), 2), finder(pin('partial-2', 1), 2), pin('partial-3', 2)]);
  const tooFew = buildClientKeywordForecast(scope, [partial]).competitors.find(item => item.key === 'rival')!;
  assert.equal(tooFew.top3Share, null);
  assert.equal(tooFew.top10Share, null);
});

test('all valid coordinates and source counts stay auditable without exposing raw pin rows', () => {
  const input = scan('bounded', 0, [pin('inside', 0, 0, 1), pin('outside', 100, 0, 8), {...pin('invalid', 1), lat: NaN}], 5, {totalPins: 25});
  const report = buildClientKeywordForecast(scope, [input]);
  assert.equal(report.pooling.pinCaptureCount, 2);
  assert.equal(report.sources[0].pooledPins, 2);
  assert.equal(report.sources[0].totalPins, 25);
  assert.equal('pins' in report.sources[0], false);
  assert.equal(report.sources[0].gridSize, 5);
  const empty = buildClientKeywordForecast(scope, []);
  assert.equal(empty.pooling.snapshotCount, 0);
  assert.equal(empty.series.top3_share, null);
  assert.deepEqual(empty.competitors, []);
});

test('competitor rank movement uses shared observed cells and never imputes missing or ambiguous ranks', () => {
  const earlier = scan('rank-before', 0, [0, 1, 2].map(x => finder(pin(`rank-before-${x}`, x), 6)));
  const ambiguous = finder(pin('rank-ambiguous', 7), 4);
  const ambiguousInsights = ambiguous.insights as {finder: {name: string; pos: number; ad: boolean}[]};
  ambiguousInsights.finder.push({name: 'Conflicting listing', pos: 4, ad: false});
  const later = scan('rank-after', 7, [
    ...[0, 1, 2].map(x => finder(pin(`rank-after-${x}`, x), 4)),
    ...[3, 4, 5].map(x => finder(pin(`rank-expanded-${x}`, x), 1)),
    finder(pin('rank-absent', 6), 99), ambiguous,
  ], 5);
  const rival = buildClientKeywordForecast(scope, [earlier, later]).competitors.find(item => item.key === 'rival')!;
  assert.equal(rival.averageRank, 2.5);
  assert.equal(rival.rankMovement, 2);
  assert.equal(rival.rankComparedCells, 3);
  const onlyTwo = scan('two-ranks', 7, [finder(pin('known-a', 0), 1), finder(pin('known-b', 1), 1), finder(pin('missing-c', 2), 99)]);
  const insufficient = buildClientKeywordForecast(scope, [earlier, onlyTwo]).competitors.find(item => item.key === 'rival')!;
  assert.equal(insufficient.averageRank, null);
  assert.equal(insufficient.rankMovement, null);
  assert.equal(insufficient.rankComparedCells, 0);
});

test('a later one-pin refresh remains evidence without replacing the market or competitor anchor', () => {
  const earlier = scan('market', 0, [0, 1, 2].map(x => finder(pin(`market-${x}`, x, 0, x === 0 ? 1 : 8), 2)), 3);
  const later = scan('refresh', 7, [pin('refresh-win', 0, 0, 1)], 3);
  const report = buildClientKeywordForecast(scope, [earlier, later]);
  assert.equal(report.pooling.scanCount, 2);
  assert.equal(report.pooling.snapshotCount, 2);
  assert.equal(report.pooling.pinCaptureCount, 4);
  assert.equal(report.snapshots[1].sparseUpdate, true);
  assert.equal(report.snapshots[1].metrics.top3_share.value, 100);
  assert.equal(report.series.top3_share!.historical.length, 1);
  assert.equal(report.series.top3_share!.forecast[0].q50, 33.33);
  assert.equal(report.trends.top3_share.anchorDate, new Date(origin).toISOString());
  assert.equal(report.trends.top3_share.excludedSnapshots, 1);
  const rival = report.competitors.find(item => item.key === 'rival')!;
  assert.equal(rival.top3Share, 100);
  assert.equal(rival.asOf, new Date(origin).toISOString());
  const onlySparse = buildClientKeywordForecast(scope, [later]);
  assert.equal(onlySparse.series.top3_share, null);
  assert.match(onlySparse.trends.top3_share.reason, /three measured locations/);
  assert.deepEqual(onlySparse.competitors, []);
});

test('a dense three-location market snapshot is eligible even inside one spatial cell', () => {
  const report = buildClientKeywordForecast(scope, [scan('dense', 0, [.2, .4, .6].map((offset, index) => pin(`dense-${index}`, 0, 0, 1, offset)))]);
  assert.equal(report.snapshots[0].occupiedCellCount, 1);
  assert.equal(report.snapshots[0].marketSnapshotEligible, true);
  assert.equal(report.series.top3_share!.forecast[0].q50, 100);
});

test('calibration replays the market estimator on distinct future windows and refuses changing footprints', () => {
  const fixed = Array.from({length: 45}, (_, day) => scan(`fixed-${day}`, day * 7, [-8, -7, -6].map(x => pin(`fixed-${day}-${x}`, x, 0, 1))));
  const report = buildClientKeywordForecast(scope, fixed);
  const week = report.series.top3_share!.forecast.find(point => point.horizonDays === 7)!;
  assert.equal(week.rangeKind, 'campaign_calibrated');
  assert.ok(week.calibration!.holdoutCount >= 10);
  assert.equal(week.calibration!.outerCoverage, 100);
  assert.equal(week.q10, 100);
  const newCells = Array.from({length: 169}, (_, i) => ({x: i % 13 - 5, y: Math.floor(i / 13) - 6}));
  const shifting = fixed.map((source, day) => ({...source, pins: [...source.pins, ...newCells.slice(day * 3, day * 3 + 3).map(({x, y}) => pin(`new-${day}-${x}-${y}`, x, y, 8))]}));
  const changed = buildClientKeywordForecast(scope, shifting).series.top3_share!;
  assert.equal(changed.forecast[1].rangeKind, 'scenario');
  assert.equal(changed.forecast[1].q10, null);
});

test('mixed capture networks contribute to one market history and retain source metadata', () => {
 const scans = [grid('residential-grid',5,0),grid('mixed-grid',3,7),grid('mobile-grid',3,14)].map((s,i)=>({...s, network:['residential','mix','mobile'][i]}));
 const report=buildClientKeywordForecast(scope,scans);
 assert.equal(report.pooling.scanCount,3);
 assert.equal(report.pooling.pinCaptureCount,43);
 assert.deepEqual(report.pooling.networks,['mix','mobile','residential']);
 assert.equal(report.series.top3_share!.historical.length,3);
 assert.deepEqual(report.sources.map(s=>s.network),['residential','mix','mobile']);
});

test('all supported surfaces and distant coordinates contribute, but Maps does not create AI zeros',()=>{
 const chrome=grid('chrome',3,0),maps={...grid('maps',3,7),targetType:'mobile_maps'},google={...grid('app',3,14),targetType:'mobile_google',pins:grid('app',3,14).pins.map(p=>({...p,lng:p.lng+1}))};
 const r=buildClientKeywordForecast(scope,[chrome,maps,google]);
 assert.equal(r.pooling.scanCount,3);assert.equal(r.pooling.pinCaptureCount,27);
 assert.deepEqual(r.pooling.surfaces,['mobile_chrome','mobile_google','mobile_maps']);
 assert.equal(r.series.top3_share!.historical.length,3);assert.equal(r.series.aio_visibility!.historical.length,2);
 assert.equal(r.snapshots[1].metrics.aio_visibility.value,null);
});

test('historical snapshot includes observed ranks and tracked AIO only, with role access gated',()=>{
 const a=scan('mc-a',0,[pin('mc-1',0,0,1),pin('mc-2',1,0,5),pin('mc-3',2,0,10)]);
 const b=scan('mc-b',7,[pin('mc-4',0,0,5),pin('mc-5',1,0,5),pin('mc-6',2,0,5)],3,{targetType:'mobile_maps'});
 const r=buildClientKeywordForecast(scope,[a,b]);const m=r.historicalMarket!;
 assert.equal(m.scanCount,2);assert.equal(m.pinCount,6);assert.equal(m.days,2);
 assert.equal(m.metrics.find(x=>x.key==='trigger')!.distribution.days,1);
 assert.equal(m.metrics.find(x=>x.key==='trigger')!.distribution.p50,0);
 assert.equal(m.metrics.find(x=>x.key==='near')!.distribution.p90,100);
 assert.equal(m.metrics.some(x=>x.role),false);
 assert.equal(buildClientKeywordForecast(scope,[a,b],{includeHistorical:false}).historicalMarket,null);
});
test('parsed roles are conditional on known fields and ranked cards, not inferred from names',()=>{
 const p={...pin('parsed-mc',0),hasAiOverview:true,insights:{v:1,ai:{shown:true,named:['Target','Rival'],presence:{status:'parsed',featured:{kind:'card',card_position:1},named:true,listingCitedAsSource:false,websiteCited:null}}}};
 const r=buildClientKeywordForecast(scope,[scan('parsed-mc',0,[p,pin('no-aio-mc',1)])],{includeRoles:true}).historicalMarket!;
 assert.equal(r.metrics.find(x=>x.key==='card1')!.distribution.p50,100);
 assert.equal(r.metrics.find(x=>x.key==='website')!.distribution.p50,null);
 assert.deepEqual(r.metrics.filter(x=>['readable','card','inline','named','presentNoCitation'].includes(x.key)),[]);
 assert.deepEqual(r.metrics.filter(x=>x.role).map(x=>x.key),['featured','listing','website','anyCitation','card1','card5','source1','source5']);
 assert.equal(r.metrics.find(x=>x.key==='featured')!.distribution.pins,1);
 assert.equal(r.rivals.find(x=>x.key==='rival')!.alongside.p50,100);
});

test('walk-forward telemetry preserves measured folds and summary skips detailed validation',()=>{
 const inputs=Array.from({length:6},(_,i)=>scan('replay-'+i,i*7,[pin('r'+i+'a',0,0,i%2?1:8),pin('r'+i+'b',1,0,1),pin('r'+i+'c',2,0,8)]));
 const report=buildClientKeywordForecast(scope,inputs),v=report.validation!.top3_share![7];
 assert.equal(v.matched,5);assert.equal(v.eligibleDates,6);assert.equal(v.intervalTests,0);assert.equal(v.outerCoverage,null);assert.equal(v.folds[0].trainingDates,1);assert.equal(v.folds[0].matchedCells,3);assert.equal(v.folds[0].outcome-v.folds[0].origin,7*DAY);assert.equal(v.folds[0].lower,null);assert.equal(v.folds.at(-1)!.trainingDates,5);assert.ok(Math.abs(v.folds[0].baseline-v.folds[0].prediction)<=0.005+Number.EPSILON);assert.equal(buildClientKeywordForecast(scope,inputs,{includeHistorical:false}).validation,undefined);
});

test('replay training scan counts include only sources measured for the selected metric', () => {
  const search = grid('tracked-search', 3, 0);
  const maps = {...grid('maps-source', 3, 0), targetType: 'mobile_maps'};
  const untracked = {...grid('untracked-search', 3, 0), trackAiOverviews: false};
  const outcome = grid('tracked-outcome', 3, 7);
  const report = buildClientKeywordForecast(scope, [search, maps, untracked, outcome]);
  const aiFold = report.validation!.aio_visibility![7].folds[0];
  const localFold = report.validation!.top3_share![7].folds[0];
  assert.equal(aiFold.trainingDates, 1);
  assert.equal(aiFold.trainingScans, 1);
  assert.equal(localFold.trainingDates, 1);
  assert.equal(localFold.trainingScans, 3);
  assert.equal(aiFold.prediction, 0);
  assert.equal(aiFold.actual, 0);
  assert.equal(aiFold.matchedCells, 9);
});

test('Visibility momentum reuses the same competitor calculation without forecast or Monte Carlo fields',()=>{
 const a=scan('vis-a',0,[0,1,2].map(x=>finder(pin('va'+x,x),4))),b=scan('vis-b',7,[0,1,2].map(x=>finder(pin('vb'+x,x),2)),5);
 const m=buildClientKeywordMomentum(scope,[a,b]),full=buildClientKeywordForecast(scope,[a,b]);
 assert.deepEqual(m.competitors,full.competitors);assert.equal(m.scanCount,2);assert.equal(m.pinCount,6);assert.equal('series' in m,false);assert.equal('historicalMarket' in m,false);assert.equal('pins' in m.sources[0],false);
});
