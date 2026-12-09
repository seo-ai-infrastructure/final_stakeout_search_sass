import {aiForecastObservation, AI_FORECAST_SURFACES} from './aiForecast';
import {pinAi,presenceOf} from './aiFlags';
import {describeMarketValidation,type MarketReplayFold,type MarketValidation} from './marketValidation';
import {detectMarketRegimes,type MarketRegime,type MarketRegimeMetric} from './marketRegimes';
import {HISTORICAL_DRAWS,resampleHistorical,type HistoricalMarketSnapshot,type HistoricalMetric,type DailyMeasurement} from './historicalMarketSnapshot';
import {localRankOf, noLocalResults, oneBoxOf} from './localRank';
import type {PinInsights} from './pinInsights';
import {DAY, type Bounds} from './temporalForecast';
import {SERIES_HORIZONS, SERIES_METRICS, metricBounds, type ForecastSeriesMetric, type GridForecastSeriesResponse, type ForwardForecastPoint} from './gridForecastSeries';

export type ClientKeywordForecastPin = {
  id: string; rowIdx: number; colIdx: number; lat: number; lng: number;
  rankFound: number | null; hasAiOverview: boolean; targetCitedInAi: boolean;
  proxyMeta: unknown; insights: unknown;
};
export type ClientKeywordForecastScan = {
  id: string; gridSize: number; completedAt: Date | string; targetBusiness: string;
  targetType: string; network?: string; trackAiOverviews: boolean; totalPins?: number;
  pins: ClientKeywordForecastPin[];
};
export type ClientKeywordForecastScope = {
  anchorScanId: string; clientKey: string; clientName: string; keyword: string;
  targetType: string; network: string;
  market: {centerLat: number; centerLng: number; radiusKm: number | null; cellSizeKm: number; city?: string; stateCode?: string};
};
export type ClientKeywordMetricValue = {value: number | null; eligibleObservations: number; eligibleLocations: number; eligibleCells: number};
export type ClientKeywordSnapshot = {
  day: string; date: string; scanIds: string[]; scanCount: number; pinCaptureCount: number;
  distinctLocationCount: number; occupiedCellCount: number; addedCells: number; lostCells: number;
  sharedCells: number; coverageChanged: boolean; marketSnapshotEligible: boolean; sparseUpdate: boolean;
  metrics: Record<ForecastSeriesMetric, ClientKeywordMetricValue>;
};
export type ClientKeywordForecastSource = {
  id: string; completedAt: string; gridSize: number; network: string; targetType: string; totalPins: number; pooledPins: number;
  metrics: Record<ForecastSeriesMetric, ClientKeywordMetricValue>;
};
export type ClientKeywordTrend = {
  method: 'persistence' | 'within_cell_trend'; snapshotCount: number; spanDays: number;
  repeatedCells: number; latestCells: number; supportPercent: number; slopePerDay: number;
  anchorDate: string | null; excludedSnapshots: number; reason: string;
};
export type ClientKeywordCompetitorPoint = {date: string; top3Share: number | null; top10Share: number | null; aiNamedShare: number | null};
export type ClientKeywordCompetitor = {
  key: string; name: string; top3Share: number | null; top10Share: number | null; aiNamedShare: number | null;
  top3Change: number | null; top10Change: number | null; aiNamedChange: number | null;
  averageRank: number | null; rankMovement: number | null; rankComparedCells: number;
  asOf: string; comparisonStartDate: string | null;
  sharedCells: {top3: number; top10: number; aiNamed: number};
  history: ClientKeywordCompetitorPoint[];
  latestEvidence: {scanId: string; pinId: string; rowIdx: number; colIdx: number}[];
};
export type ClientKeywordForecastReport = {
  scope: ClientKeywordForecastScope;
  pooling: {scanCount: number; pinCaptureCount: number; distinctLocationCount: number; occupiedCellCount: number;
    snapshotCount: number; gridSizes: number[]; networks: string[]; surfaces: string[]; weighting: 'equal_spatial_cell'; snapshotWindow: 'utc_day'};
  snapshots: ClientKeywordSnapshot[];
  series: Record<ForecastSeriesMetric, GridForecastSeriesResponse | null>;
  trends: Record<ForecastSeriesMetric, ClientKeywordTrend>;
  competitors: ClientKeywordCompetitor[];
  sources: ClientKeywordForecastSource[];
  historicalMarket: HistoricalMarketSnapshot | null;
  validation?: Partial<Record<ForecastSeriesMetric,Record<number,MarketValidation>>>;
  regimes?: Partial<Record<MarketRegimeMetric,MarketRegime[]>>;
  methodology: string[];
};

const MODEL = 'client-keyword-market-v3';
const EARTH_KM = 6371.0088;
const round = (v: number) => Math.round(v * 100) / 100;
const mean = (values: number[]) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
const clamp = (v: number, bounds: Bounds) => round(Math.max(bounds.min, Math.min(bounds.max, v)));
const normalized = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
const radians = (v: number) => v * Math.PI / 180;
const longitudeDelta = (lng: number, center: number) => ((lng - center + 540) % 360) - 180;
const locationKey = (p: ClientKeywordForecastPin) => `${p.lat.toFixed(5)}:${p.lng.toFixed(5)}`;

/** A global spherical equal-area lattice is shared by every market, grid and date.
 * The selected scan identifies the client and keyword, never the cell partition. */
function spatialKey(p: ClientKeywordForecastPin, market: ClientKeywordForecastScope['market']): string | null {
  if (![p.lat, p.lng].every(Number.isFinite) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  const standardParallel = Math.cos(radians(30));
  const x = EARTH_KM * standardParallel * radians(longitudeDelta(p.lng, 0));
  const y = EARTH_KM * Math.sin(radians(p.lat)) / standardParallel;
  return `${Math.floor(x / market.cellSizeKm)}:${Math.floor(y / market.cellSizeKm)}`;
}

type Rank = {name: string; rank: number};
type Reading = {
  pin: ClientKeywordForecastPin; scanId: string; time: number; cell: string; location: string;
  values: Record<ForecastSeriesMetric, number | null>;
  ranks: Map<string, Rank>; rankDepth: number; named: Map<string, string> | null; aiEligible: boolean;
};
type Cells = Map<string, Map<string, Reading[]>>;
type InternalSnapshot = {snapshot: ClientKeywordSnapshot; cells: Cells; metricCells: Record<ForecastSeriesMetric, Map<string, number>>; readings: Reading[]};
type PreparedScan = {scan: ClientKeywordForecastScan; time: number; readings: Reading[]};
type CellHistory = {time: number; value: number}[];

function readPin(pin: ClientKeywordForecastPin, scan: ClientKeywordForecastScan, time: number, cell: string): Reading {
  const localEligible = !noLocalResults(pin.proxyMeta);
  const rank = localRankOf(pin.proxyMeta, pin.rankFound);
  const aiEligible = scan.trackAiOverviews && AI_FORECAST_SURFACES.includes(scan.targetType);
  const ai = aiEligible ? aiForecastObservation(pin) : null;
  const values: Reading['values'] = {
    top3_share: localEligible ? Number(rank !== null && rank >= 1 && rank <= 3) * 100 : null,
    avg_rank: localEligible && rank !== null && Number.isFinite(rank) && rank >= 1 && rank <= 20 ? rank : null,
    aio_visibility: !ai ? null : ai.values.trigger === false ? 0 : ai.values.visible === null ? null : Number(ai.values.visible) * 100,
  };
  const ranks = new Map<string, Rank>(), positions = new Map<number, Set<string>>(), duplicates = new Set<string>();
  const insights = pin.insights as PinInsights | null;
  // A rival's absence is measurable only behind a complete, unambiguous observed prefix.
  if (localEligible && oneBoxOf(pin.proxyMeta, pin.rankFound) === null && insights?.v === 1 && Array.isArray(insights.finder)) {
    for (const result of insights.finder) {
      if (result.ad || typeof result.pos !== 'number' || !Number.isInteger(result.pos) || result.pos < 1 || result.pos > 20 || typeof result.name !== 'string' || !normalized(result.name)) continue;
      const key = normalized(result.name);
      if (ranks.has(key)) duplicates.add(key);
      ranks.set(key, {name: result.name, rank: result.pos});
      const at = positions.get(result.pos) ?? new Set<string>();
      at.add(key); positions.set(result.pos, at);
    }
    for (const key of duplicates) ranks.delete(key);
    for (const [key, result] of ranks) if (positions.get(result.rank)?.size !== 1) ranks.delete(key);
  }
  let rankDepth = 0;
  for (let rank = 1; rank <= 20; rank++) {
    const at = positions.get(rank);
    if (!at || at.size !== 1 || !ranks.has([...at][0])) break;
    rankDepth = rank;
  }
  const named = !aiEligible ? null : !pin.hasAiOverview ? new Map<string, string>()
    : insights?.v === 1 && insights.ai?.shown && pinAi(pin).state === 'parsed' && Array.isArray(insights.ai.named)
      ? new Map(insights.ai.named.filter(name => typeof name === 'string' && normalized(name)).map(name => [normalized(name), name])) : null;
  return {pin, scanId: scan.id, time, cell, location: locationKey(pin), values, ranks, rankDepth, named, aiEligible};
}

function groupCells(readings: Reading[]): Cells {
  const cells: Cells = new Map();
  for (const reading of readings) {
    const locations = cells.get(reading.cell) ?? new Map<string, Reading[]>();
    const captures = locations.get(reading.location) ?? [];
    captures.push(reading); locations.set(reading.location, captures); cells.set(reading.cell, locations);
  }
  return cells;
}

/** Duplicate captures are averaged at a location, then locations at a cell, then cells.
 * More captures or more tightly spaced pins cannot buy extra spatial weight. */
function aggregate(cells: Cells, value: (reading: Reading) => number | null): {summary: ClientKeywordMetricValue; values: Map<string, number>} {
  const values = new Map<string, number>();
  let eligibleObservations = 0, eligibleLocations = 0;
  for (const [cell, locations] of cells) {
    const locationValues: number[] = [];
    for (const captures of locations.values()) {
      const observed = captures.flatMap(reading => {const v = value(reading); return v !== null && Number.isFinite(v) ? [v] : [];});
      eligibleObservations += observed.length;
      const average = mean(observed);
      if (average !== null) {eligibleLocations++; locationValues.push(average);}
    }
    const average = mean(locationValues);
    if (average !== null) values.set(cell, average);
  }
  const average = mean([...values.values()]);
  return {summary: {value: average === null ? null : round(average), eligibleObservations, eligibleLocations, eligibleCells: values.size}, values};
}

function metricAggregates(cells: Cells) {
  return Object.fromEntries(SERIES_METRICS.map(metric => [metric, aggregate(cells, reading => reading.values[metric])])) as Record<ForecastSeriesMetric, ReturnType<typeof aggregate>>;
}

function fitTrend(history: InternalSnapshot[], metric: ForecastSeriesMetric): ClientKeywordTrend {
  const observed = forecastSnapshots(history, metric);
  const latest = observed[observed.length - 1];
  const count = observed.length;
  const spanDays = count > 1 ? (Date.parse(latest.snapshot.date) - Date.parse(observed[0].snapshot.date)) / DAY : 0;
  const latestCells = latest?.metricCells[metric].size ?? 0;
  const excludedSnapshots = history.filter(point => point.snapshot.metrics[metric].eligibleLocations > 0 && point.snapshot.metrics[metric].eligibleLocations < 3).length;
  const note = excludedSnapshots ? ` ${excludedSnapshots} sparse update${excludedSnapshots === 1 ? '' : 's'} with fewer than three measured locations remain in the scan evidence; the forecast uses the latest broader snapshot${latest ? ` on ${latest.snapshot.day}` : ''}.` : '';
  const empty: ClientKeywordTrend = {method: 'persistence', snapshotCount: count, spanDays: round(spanDays), repeatedCells: 0, latestCells, supportPercent: 0, slopePerDay: 0,
    anchorDate: latest?.snapshot.date ?? null, excludedSnapshots,
    reason: (count < 3 ? 'At least three separate market snapshot dates are needed to estimate a direction.' : 'The latest footprint needs repeated observations before a direction can be estimated.') + note};
  if (!latest) return {...empty, reason: history.some(point => point.snapshot.metrics[metric].eligibleLocations > 0) ? 'At least three measured locations on one date are needed for a market forecast. Sparse updates remain in the scan evidence.' : 'No eligible observations for this metric.'};
  const lastTime = Date.parse(latest.snapshot.date);
  const repeated = new Map<string, CellHistory>();
  for (const cell of latest.metricCells[metric].keys()) {
    const values = observed.flatMap(point => {
      const value = point.metricCells[metric].get(cell);
      return value === undefined ? [] : [{time: Date.parse(point.snapshot.date), value}];
    });
    if (values.length >= 3 && values[values.length - 1].time - values[0].time >= 2 * DAY) repeated.set(cell, values);
  }
  const supportPercent = latestCells ? 100 * repeated.size / latestCells : 0;
  const support = {...empty, repeatedCells: repeated.size, supportPercent: round(supportPercent)};
  if (count < 3 || spanDays < 2 || repeated.size < Math.min(3, latestCells) || supportPercent < 50) return support;
  let xx = 0, xy = 0;
  for (const values of repeated.values()) {
    const points = values.map(point => ({x: (point.time - lastTime) / DAY, y: point.value, w: Math.exp((point.time - lastTime) / (30 * DAY))}));
    const weight = points.reduce((sum, point) => sum + point.w, 0);
    const xMean = points.reduce((sum, point) => sum + point.w * point.x, 0) / weight;
    const yMean = points.reduce((sum, point) => sum + point.w * point.y, 0) / weight;
    // Each spatial cell has equal total regression weight, irrespective of capture density.
    xx += points.reduce((sum, point) => sum + point.w * (point.x - xMean) ** 2, 0) / weight;
    xy += points.reduce((sum, point) => sum + point.w * (point.x - xMean) * (point.y - yMean), 0) / weight;
  }
  const slope = xx > 0 ? xy / (xx + 4) * count / (count + 4) * spanDays / (spanDays + 7) : 0;
  return {...support, method: 'within_cell_trend', slopePerDay: slope, reason: `Direction compares ${repeated.size} repeated geographic cells; newly sampled cells do not set the slope.` + note};
}

const forecastSnapshots = (history: InternalSnapshot[], metric: ForecastSeriesMetric) => history.filter(point => point.snapshot.metrics[metric].eligibleLocations >= 3);

const projected = (actual: number, slope: number, horizon: number, bounds: Bounds) => clamp(actual + slope * 14 * (1 - Math.exp(-horizon / 14)), bounds);
const empiricalRadius = (errors: number[], probability: number) => {
  if (errors.length < 20) return null;
  const sorted = [...errors].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((sorted.length + 1) * probability) - 1)];
};
type MarketBacktest = MarketReplayFold;

function backtests(history: InternalSnapshot[], metric: ForecastSeriesMetric, horizon: number): MarketBacktest[] {
  const observed = forecastSnapshots(history, metric);
  const bounds = metricBounds(metric), tolerance = Math.min(3, Math.ceil(horizon * .1)) * DAY;
  const tests: MarketBacktest[] = [];
  let lastOutcome = -Infinity;
  for (let i = 0; i < observed.length; i++) {
    const origin = Date.parse(observed[i].snapshot.date);
    if (origin < lastOutcome) continue;
    const target = origin + horizon * DAY;
    const later = observed.find((point, j) => j > i && Date.parse(point.snapshot.date) >= target && Date.parse(point.snapshot.date) <= target + tolerance);
    if (!later) continue;
    const before = observed[i].metricCells[metric], after = later.metricCells[metric];
    const common = [...before.keys()].filter(cell => after.has(cell));
    if (common.length < Math.min(3, before.size, after.size) || common.length / before.size < .5 || common.length / after.size < .5) continue;
    const fit = fitTrend(observed.slice(0, i + 1), metric);
    const baseline = mean(common.map(cell => before.get(cell)!))!;
    const actual = mean(common.map(cell => after.get(cell)!))!;
    const prediction = projected(baseline, fit.slopePerDay, horizon, bounds);
    // Only earlier completed, non-overlapping windows from the same forecast method train a range.
    const errors = tests.filter(test => test.method === fit.method && test.sameFootprint).map(test => test.error);
    const trainingScans = new Set(observed.slice(0, i + 1).flatMap(point =>
      point.readings.filter(reading => reading.values[metric] !== null).map(reading => reading.scanId))).size;
    tests.push({origin, outcome: Date.parse(later.snapshot.date), prediction, actual, baseline,
      error: Math.abs(actual - prediction), baselineError: Math.abs(actual - baseline),
      inner: empiricalRadius(errors, .5), outer: empiricalRadius(errors, .8), method: fit.method,
      sameFootprint: common.length === before.size && common.length === after.size,
      trainingFrom:Date.parse(observed[0].snapshot.date),trainingDates:i+1,trainingScans,matchedCells:common.length,originCells:before.size,outcomeCells:after.size,target});
    lastOutcome = Date.parse(later.snapshot.date);
  }
  return tests;
}

function calibratedRange(tests: MarketBacktest[], method: ClientKeywordTrend['method']) {
  const sameMethod = tests.filter(test => test.method === method && test.sameFootprint);
  const holdout = sameMethod.filter(test => test.outer !== null && test.inner !== null);
  const innerCoverage = mean(holdout.map(test => Number(test.error <= test.inner!) * 100));
  const outerCoverage = mean(holdout.map(test => Number(test.error <= test.outer!) * 100));
  const mae = mean(holdout.map(test => test.error)), baselineMae = mean(holdout.map(test => test.baselineError));
  const calibrated = holdout.length >= 10 && innerCoverage !== null && innerCoverage >= 50 && outerCoverage !== null && outerCoverage >= 80 && mae !== null && baselineMae !== null && mae <= baselineMae;
  if (!calibrated) return null;
  return {inner: empiricalRadius(sameMethod.map(test => test.error), .5)!, outer: empiricalRadius(sameMethod.map(test => test.error), .8)!,
    aggregate: {trainingCount: sameMethod.length - holdout.length, holdoutCount: holdout.length,
      innerCoverage: round(innerCoverage), outerCoverage: round(outerCoverage), mae: round(mae), baselineMae: round(baselineMae)}};
}

function buildSeries(scope: ClientKeywordForecastScope, snapshots: InternalSnapshot[], metric: ForecastSeriesMetric, trend: ClientKeywordTrend, testsByHorizon:Record<number,MarketBacktest[]>): GridForecastSeriesResponse | null {
  const observed = forecastSnapshots(snapshots, metric);
  const latest = observed[observed.length - 1];
  if (!latest) return null;
  const actual = latest.snapshot.metrics[metric].value!, asOf = Date.parse(latest.snapshot.date), bounds = metricBounds(metric);
  const replay = new Map(testsByHorizon[7].filter(test => test.sameFootprint).map(test => [test.outcome, test]));
  const historical = observed.map((point, index) => {
    const test = replay.get(Date.parse(point.snapshot.date));
    const lower = test?.outer == null ? null : clamp(test.prediction - test.outer, bounds);
    const upper = test?.outer == null ? null : clamp(test.prediction + test.outer, bounds);
    return {date: point.snapshot.date, scanId: point.snapshot.scanIds[point.snapshot.scanIds.length - 1], actual: point.snapshot.metrics[metric].value!,
      baselinePersistence: index ? observed[index - 1].snapshot.metrics[metric].value : null,
      fittedQ50: test?.prediction ?? null, fittedQ10: lower, fittedQ90: upper,
      isOutlier: !test || lower === null || upper === null ? null : test.actual < lower || test.actual > upper,
      fittedOriginDate: test ? new Date(test.origin).toISOString() : null};
  });
  const forecast: ForwardForecastPoint[] = [{date: new Date(asOf).toISOString(), horizonDays: 0,
    q10: actual, q25: actual, q50: actual, q75: actual, q90: actual, persistenceBaseline: actual,
    scenarioLower: actual, scenarioUpper: actual, rangeKind: 'anchor', calibration: null}];
  for (const horizon of SERIES_HORIZONS) {
    const center = projected(actual, trend.slopePerDay, horizon, bounds);
    const calibration = calibratedRange(testsByHorizon[horizon], trend.method);
    // Explicit sensitivity assumptions are independent of grid size and capture count.
    const sensitivity = (metric === 'avg_rank' ? 1 : 5) * horizon / 7;
    forecast.push({date: new Date(asOf + horizon * DAY).toISOString(), horizonDays: horizon,
      q10: calibration ? clamp(center - calibration.outer, bounds) : null,
      q25: calibration ? clamp(center - calibration.inner, bounds) : null, q50: center,
      q75: calibration ? clamp(center + calibration.inner, bounds) : null,
      q90: calibration ? clamp(center + calibration.outer, bounds) : null, persistenceBaseline: actual,
      scenarioLower: calibration ? null : clamp(center - sensitivity, bounds),
      scenarioUpper: calibration ? null : clamp(center + sensitivity, bounds),
      rangeKind: calibration ? 'campaign_calibrated' : 'scenario', calibration: calibration?.aggregate ?? null});
  }
  return {meta: {campaignId: scope.clientKey, scanId: latest.snapshot.scanIds[latest.snapshot.scanIds.length - 1], keyword: scope.keyword,
    targetBusiness: scope.clientName, metric, unit: metric === 'avg_rank' ? 'rank' : 'percent',
    // Compatibility field only: observations in the latest footprint, never a model stratum.
    gridSize: latest.snapshot.metrics[metric].eligibleLocations, anchorDate: latest.snapshot.date,
    comparableScans: new Set(observed.flatMap(point => point.snapshot.scanIds)).size, modelVersion: MODEL,
    calibrationStatus: forecast.slice(1).every(point => point.rangeKind === 'campaign_calibrated') ? 'campaign_calibrated' : observed.length === 1 ? 'cold_start' : 'directional',
    historyMode: 'retrospective_reconstruction', pointEstimate: 'damped_temporal_center',
    scenarioDefinition: metric === 'avg_rank' ? 'Sensitivity: ±1 rank position per 7 days; not a prediction interval.' : 'Sensitivity: ±5 percentage points per 7 days; not a prediction interval. Capture count does not establish forecast calibration.'},
    historical, forecast};
}

type RivalMetric = 'top3' | 'top10' | 'aiNamed' | 'rank';
function rivalValue(reading: Reading, key: string, metric: RivalMetric): number | null {
  if (metric === 'aiNamed') return reading.named === null ? null : Number(reading.named.has(key)) * 100;
  if (metric === 'rank') return reading.ranks.get(key)?.rank ?? null;
  const depth = metric === 'top3' ? 3 : 10;
  if (reading.rankDepth < depth) return null;
  const rank = reading.ranks.get(key)?.rank;
  return Number(rank !== undefined && rank <= depth) * 100;
}

function competitorRows(snapshots: InternalSnapshot[], clientNames: Set<string>): ClientKeywordCompetitor[] {
  snapshots = snapshots.filter(point => point.snapshot.marketSnapshotEligible);
  const rivals = new Map<string, string>();
  for (const snapshot of snapshots) for (const reading of snapshot.readings) {
    for (const [key, rank] of reading.ranks) if (!clientNames.has(key)) rivals.set(key, rank.name);
    for (const [key, name] of reading.named ?? []) if (!clientNames.has(key)) rivals.set(key, name);
  }
  return [...rivals].map(([key, name]) => {
    const values = snapshots.map(snapshot => Object.fromEntries((['top3', 'top10', 'aiNamed', 'rank'] as const).map(metric => [metric, aggregate(snapshot.cells, reading => rivalValue(reading, key, metric))])) as Record<RivalMetric, ReturnType<typeof aggregate>>);
    const latest = values[values.length - 1];
    const marketValue = (value: ReturnType<typeof aggregate>) => value.summary.eligibleLocations >= 3 ? value.summary.value : null;
    const comparison = (metric: RivalMetric) => {
      if (values.length < 2 || marketValue(latest[metric]) === null) return {delta: null, cells: 0};
      const baseline = values.slice(0, -1).find(point => marketValue(point[metric]) !== null);
      if (!baseline) return {delta: null, cells: 0};
      const common = [...baseline[metric].values.keys()].filter(cell => latest[metric].values.has(cell));
      return {delta: common.length ? round(mean(common.map(cell => latest[metric].values.get(cell)! - baseline[metric].values.get(cell)!))!) : null, cells: common.length};
    };
    const top3 = comparison('top3'), top10 = comparison('top10'), aiNamed = comparison('aiNamed'), rank = comparison('rank');
    const seenEvidence = new Set<string>();
    const latestEvidence = snapshots[snapshots.length - 1].readings.filter(reading => {
      if (!reading.ranks.has(key) && !reading.named?.has(key)) return false;
      if (seenEvidence.has(reading.location)) return false;
      seenEvidence.add(reading.location); return true;
    }).slice(0, 6).map(reading => ({scanId: reading.scanId, pinId: reading.pin.id, rowIdx: reading.pin.rowIdx, colIdx: reading.pin.colIdx}));
    return {key, name, top3Share: marketValue(latest.top3), top10Share: marketValue(latest.top10), aiNamedShare: marketValue(latest.aiNamed),
      top3Change: top3.delta, top10Change: top10.delta, aiNamedChange: aiNamed.delta,
      averageRank: marketValue(latest.rank), rankMovement: rank.delta === null ? null : rank.delta === 0 ? 0 : -rank.delta, rankComparedCells: rank.cells,
      asOf: snapshots[snapshots.length - 1].snapshot.date, comparisonStartDate: snapshots.length > 1 ? snapshots[0].snapshot.date : null,
      sharedCells: {top3: top3.cells, top10: top10.cells, aiNamed: aiNamed.cells},
      history: values.map((point, index) => ({date: snapshots[index].snapshot.date, top3Share: marketValue(point.top3), top10Share: marketValue(point.top10), aiNamedShare: marketValue(point.aiNamed)})), latestEvidence};
  }).sort((a, b) => (b.top3Change ?? -Infinity) - (a.top3Change ?? -Infinity) || (b.top3Share ?? -Infinity) - (a.top3Share ?? -Infinity) || (b.top10Share ?? -Infinity) - (a.top10Share ?? -Infinity) || a.name.localeCompare(b.name));
}


/** Aggregate many categorical appearances in one pass per date. A complete
 * measured list establishes absence; an unreadable list contributes no denominator. */
function aggregateAppearances(cells:Cells,read:(r:Reading)=>Set<string>|null){
 const totals=new Map<string,number>();let eligibleObservations=0,eligibleLocations=0,eligibleCells=0;
 for(const locations of cells.values()){
  const cell=new Map<string,number>();let locationCount=0;
  for(const captures of locations.values()){
   const lists=captures.map(read).filter((v):v is Set<string>=>v!==null);
   if(!lists.length)continue;locationCount++;eligibleObservations+=lists.length;eligibleLocations++;
   for(const names of lists)for(const k of names)cell.set(k,(cell.get(k)??0)+1/lists.length);
  }
  if(!locationCount)continue;eligibleCells++;
  for(const [k,n] of cell)totals.set(k,(totals.get(k)??0)+n/locationCount);
 }
 return {totals,eligibleObservations,eligibleLocations,eligibleCells};
}
type AppearanceDay=ReturnType<typeof aggregateAppearances>;
function appearanceDistribution(days:AppearanceDay[],key:string){
 return resampleHistorical(days.map(d=>({value:d.eligibleCells?100*(d.totals.get(key)??0)/d.eligibleCells:null,eligibleObservations:d.eligibleObservations,eligibleLocations:d.eligibleLocations})));
}
function historicalMarketSnapshot(snapshots:InternalSnapshot[],clientNames:Set<string>,includeRoles:boolean):HistoricalMarketSnapshot{
 const flag=(value:boolean|null|undefined)=>typeof value==='boolean'?Number(value)*100:null;
 const role=(r:Reading,key:string):number|null=>{
  if(!r.aiEligible||!r.pin.hasAiOverview)return null;
  const a=presenceOf(r.pin);if(a?.status!=='parsed')return null;
  const f=a.featured;
  const listing=a.listingCitedAsSource||typeof a.listingInSources==='number'?true:a.listingCitedAsSource===false?false:null;
  const website=a.websiteCited==='verified'?true:a.websiteCited===false?false:null;
  switch(key){
   case 'featured':return flag(f!==undefined?Boolean(f):null);
   case 'listing':return flag(listing);
   case 'website':return flag(website);
   case 'anyCitation':return flag(listing===true||website===true?true:listing===false&&website===false?false:null);
   case 'card1':return f?.kind==='card'&&Number.isInteger(f.card_position)&&f.card_position>0?flag(f.card_position===1):null;
   case 'card5':return f?.kind==='card'&&Number.isInteger(f.card_position)&&f.card_position>0?flag(f.card_position<=5):null;
   case 'source1':return typeof a.listingInSources==='number'&&a.listingInSources>0?flag(a.listingInSources===1):null;
   case 'source5':return typeof a.listingInSources==='number'&&a.listingInSources>0?flag(a.listingInSources<=5):null;
   default:return null;
  }
 };
 const metrics:HistoricalMetric[]=[];
 const add=(key:string,label:string,denominator:string,read:(r:Reading)=>number|null,unit:'percent'|'rank'='percent',isRole=false)=>{
  const values=snapshots.map(s=>aggregate(s.cells,read).summary);
  metrics.push({key,label,unit,denominator,distribution:resampleHistorical(values),...(isRole?{role:true}:{})});
 };
 const local='Measured local results';
 add('top3','Top-3 presence',local,r=>r.values.top3_share);
 add('near','Near wins · #4–6',local,r=>r.values.top3_share===null?null:flag(r.values.avg_rank!==null&&r.values.avg_rank>=4&&r.values.avg_rank<=6));
 add('rank7to10','Ranks #7–10',local,r=>r.values.top3_share===null?null:flag(r.values.avg_rank!==null&&r.values.avg_rank>=7&&r.values.avg_rank<=10));
 add('rank11to20','Ranks #11–20',local,r=>r.values.top3_share===null?null:flag(r.values.avg_rank!==null&&r.values.avg_rank>=11&&r.values.avg_rank<=20));
 add('notFound','Not found / other OneBox',local,r=>r.values.top3_share===null?null:flag(r.values.avg_rank===null));
 add('averageRank','Average rank when found','Observed positions 1–20',r=>r.values.avg_rank,'rank');
 add('trigger','AIO trigger rate','AIO-capable tracked searches',r=>r.aiEligible?flag(r.pin.hasAiOverview):null);
 add('visibility','Overall AI visibility','Measured AIO-capable searches',r=>r.values.aio_visibility);
 if(includeRoles){
  for(const [key,label,denominator] of [
   ['featured','Featured recommendation','Parsed AIOs with measured featured role'],
   ['listing','Google listing cited','Parsed AIOs with measured listing citation'],
   ['website','Verified website cited','Parsed AIOs with measured website citation'],
   ['anyCitation','Any verified citation','Parsed AIOs with known citation outcome'],
   ['card1','Featured card #1','Observed card positions'],
   ['card5','Featured card Top 5','Observed card positions'],
   ['source1','Listing source #1','Observed listing source positions'],
   ['source5','Listing source Top 5','Observed listing source positions']
  ])add(key,label,denominator,r=>role(r,key),'percent',true);
 }
 const rivals=new Map<string,string>();
 for(const s of snapshots)for(const r of s.readings){
  for(const [key,v] of r.ranks)if(!clientNames.has(key))rivals.set(key,v.name);
  for(const [key,name] of r.named??[])if(!clientNames.has(key))rivals.set(key,name);
 }
 const keys=(r:Reading,min:number,max:number)=>r.rankDepth>=max?new Set([...r.ranks].filter(([,v])=>v.rank>=min&&v.rank<=max).map(([k])=>k)):null;
 const top=snapshots.map(s=>aggregateAppearances(s.cells,r=>keys(r,1,3)));
 const border=snapshots.map(s=>aggregateAppearances(s.cells,r=>keys(r,4,5)));
 const named=snapshots.map(s=>aggregateAppearances(s.cells,r=>r.pin.hasAiOverview&&r.named!==null?new Set(r.named.keys()):null));
 const together=snapshots.map(s=>aggregateAppearances(s.cells,r=>r.pin.hasAiOverview&&r.named!==null&&pinAi(r.pin).visible===true?new Set(r.named.keys()):null));
 const rows=[...rivals].map(([key,name])=>({key,name,top3:appearanceDistribution(top,key),border:appearanceDistribution(border,key),aiNamed:appearanceDistribution(named,key),alongside:appearanceDistribution(together,key)}));
 // Show a union of leaders for each measured signal; never imply all competitors
 // have been tied to a verified website or assigned an unsupported placement order.
 const leaders=new Map<string,typeof rows[number]>();
 for(const metric of ['top3','border','aiNamed','alongside'] as const){
  for(const r of [...rows].filter(r=>(r[metric].mean??0)>0).sort((a,b)=>(b[metric].mean??0)-(a[metric].mean??0)||a.name.localeCompare(b.name)).slice(0,8))leaders.set(r.key,r);
 }
 const domainDays=snapshots.map(s=>aggregateAppearances(s.cells,r=>{
  if(!r.aiEligible||!r.pin.hasAiOverview)return null;
  const i=r.pin.insights as PinInsights|null;if(i?.v!==1||!i.ai?.shown||!Array.isArray(i.ai.sources)||!i.ai.sources.length)return null;
  const domains=new Set(i.ai.sources.flatMap(v=>{if(typeof v!=='string')return [];const d=v.toLowerCase().trim().replace(/^https?:\/\//,'').replace(/^www\./,'').split(/[/?#]/)[0];return /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(d)?[d]:[];}));
  return domains.size?domains:null;
 }));
 const domains=[...new Set(domainDays.flatMap(d=>[...d.totals.keys()]))];
 const sources=domains.map(domain=>({domain,distribution:appearanceDistribution(domainDays,domain)})).sort((a,b)=>(b.distribution.mean??0)-(a.distribution.mean??0)||a.domain.localeCompare(b.domain)).slice(0,12);
 return {method:'equal_date_resampling',draws:HISTORICAL_DRAWS,scanCount:snapshots.reduce((n,s)=>n+s.snapshot.scanCount,0),pinCount:snapshots.reduce((n,s)=>n+s.snapshot.pinCaptureCount,0),days:snapshots.length,from:snapshots[0]?.snapshot.date??null,to:snapshots.at(-1)?.snapshot.date??null,metrics,rivals:[...leaders.values()],rivalCount:rows.length,sources,sourceCount:domains.length,rolesAvailable:includeRoles,notes:[
 'Each draw resamples a measured UTC date with replacement. Daily rates use equal spatial-cell weights after averaging repeated locations and captures. Each metric samples its own eligible dates; these are marginal distributions, not joint probabilities.',
 'P10–P90 is the empirical spread of historical daily outcomes, not a prediction or a confidence interval for the mean. One eligible date has no measured between-date spread.',
 'All completed eligible observations enter, including sparse dates. An individual day may cover a different footprint or surface mix; that is part of the measured distribution. Pin and location counts do not establish independent time samples.',
 'AIO roles are conditional on readable, measured fields. Roles overlap; do not add the shares. Card and source positions are distinct, and a named competitor is not necessarily cited.',
 'Rival Top-3 and border shares require readable ranks 1–3 and 1–5 respectively. Alongside means named in a captured AIO in which the target is visible. Citation domains are observed sources, not verified rival identities.'
 ]};
}

/** Owner, client identity, exact keyword and capture-regime admission are performed by the
 * authenticated store. This pure layer pools every admitted grid in one fixed market. */
function prepareClientKeywordMarket(scope: ClientKeywordForecastScope, scans: ClientKeywordForecastScan[]) {
  const market = scope.market;
  if (!Number.isFinite(market.cellSizeKm) || market.cellSizeKm <= 0) throw new Error('Invalid forecast market.');
  const seenScans = new Set<string>(), seenPins = new Set<string>();
  const prepared: PreparedScan[] = [];
  for (const scan of [...scans].sort((a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime() || a.id.localeCompare(b.id))) {
    const time = new Date(scan.completedAt).getTime();
    if (!Number.isFinite(time) || !['mobile_chrome','mobile_google','mobile_maps'].includes(scan.targetType) || seenScans.has(scan.id)) continue;
    seenScans.add(scan.id);
    const readings = scan.pins.flatMap(pin => {
      if (seenPins.has(pin.id)) return [];
      const cell = spatialKey(pin, market);
      if (cell === null) return [];
      seenPins.add(pin.id);
      return [readPin(pin, scan, time, cell)];
    });
    if (readings.length) prepared.push({scan, time, readings});
  }
  const byDay = new Map<string, PreparedScan[]>();
  for (const entry of prepared) {
    const key = new Date(entry.time).toISOString().slice(0, 10), list = byDay.get(key) ?? [];
    list.push(entry); byDay.set(key, list);
  }
  const snapshots: InternalSnapshot[] = [];
  for (const [day, entries] of byDay) {
    const readings = entries.flatMap(entry => entry.readings), cells = groupCells(readings), measured = metricAggregates(cells);
    const previous = snapshots[snapshots.length - 1]?.cells;
    const addedCells = previous ? [...cells.keys()].filter(cell => !previous.has(cell)).length : 0;
    const lostCells = previous ? [...previous.keys()].filter(cell => !cells.has(cell)).length : 0;
    const metrics = Object.fromEntries(SERIES_METRICS.map(metric => [metric, measured[metric].summary])) as ClientKeywordSnapshot['metrics'];
    const metricCells = Object.fromEntries(SERIES_METRICS.map(metric => [metric, measured[metric].values])) as InternalSnapshot['metricCells'];
    const distinctLocationCount = new Set(readings.map(reading => reading.location)).size;
    snapshots.push({readings, cells, metricCells, snapshot: {day, date: new Date(Math.max(...entries.map(entry => entry.time))).toISOString(),
      scanIds: entries.map(entry => entry.scan.id), scanCount: entries.length, pinCaptureCount: readings.length,
      distinctLocationCount, occupiedCellCount: cells.size, marketSnapshotEligible: distinctLocationCount >= 3, sparseUpdate: distinctLocationCount < 3,
      addedCells, lostCells, sharedCells: previous ? [...cells.keys()].filter(cell => previous.has(cell)).length : 0,
      coverageChanged: addedCells > 0 || lostCells > 0, metrics}});
  }
  const allReadings = prepared.flatMap(entry => entry.readings);
  return {prepared,snapshots,allReadings};
}

/** Same competitor calculation as the full Forecast Intelligence Report; no forecasts, Monte Carlo or replay computations. */
export function buildClientKeywordMomentum(scope: ClientKeywordForecastScope, scans: ClientKeywordForecastScan[]) {
  const {prepared,snapshots,allReadings}=prepareClientKeywordMarket(scope,scans);
  const clientNames=new Set([scope.clientName,...prepared.map(entry=>entry.scan.targetBusiness)].map(normalized));
  return {keyword:scope.keyword,clientName:scope.clientName,scanCount:prepared.length,pinCount:allReadings.length,
    snapshotCount:snapshots.length,from:snapshots[0]?.snapshot.date??null,to:snapshots.at(-1)?.snapshot.date??null,
    competitors:competitorRows(snapshots,clientNames),sources:prepared.map(({scan,time})=>({id:scan.id,gridSize:scan.gridSize,completedAt:new Date(time).toISOString()}))};
}
export function buildClientKeywordForecast(scope: ClientKeywordForecastScope, scans: ClientKeywordForecastScan[], options:{includeHistorical?:boolean;includeRoles?:boolean}={}): ClientKeywordForecastReport {
  const {prepared,snapshots,allReadings}=prepareClientKeywordMarket(scope,scans);
  const trends = Object.fromEntries(SERIES_METRICS.map(metric => [metric, fitTrend(snapshots, metric)])) as ClientKeywordForecastReport['trends'];
  const testsByMetric=Object.fromEntries(SERIES_METRICS.map(metric=>[metric,Object.fromEntries(SERIES_HORIZONS.map(horizon=>[horizon,backtests(snapshots,metric,horizon)]))])) as Record<ForecastSeriesMetric,Record<number,MarketBacktest[]>>;
  const series = Object.fromEntries(SERIES_METRICS.map(metric => [metric, buildSeries(scope, snapshots, metric, trends[metric],testsByMetric[metric])])) as ClientKeywordForecastReport['series'];
  const validation=options.includeHistorical===false?undefined:Object.fromEntries(SERIES_METRICS.map(metric=>[metric,Object.fromEntries(SERIES_HORIZONS.map(h=>[h,describeMarketValidation(metric,h,forecastSnapshots(snapshots,metric).map(s=>Date.parse(s.snapshot.date)),testsByMetric[metric][h])]))])) as ClientKeywordForecastReport['validation'];
  const gridByScan = new Map(prepared.map(entry => [entry.scan.id, entry.scan.gridSize]));
  const regimes = options.includeHistorical === false ? undefined : Object.fromEntries((['top3_share', 'aio_visibility'] as const).map(metric => [metric,
    detectMarketRegimes(metric, snapshots.map(point => {
      const scanIds = [...new Set(point.readings.filter(reading => reading.values[metric] !== null).map(reading => reading.scanId))];
      return {date: point.snapshot.date, scanIds, gridSizes: [...new Set(scanIds.map(id => gridByScan.get(id)!))],
        eligibleLocations: point.snapshot.metrics[metric].eligibleLocations, cells: point.metricCells[metric]};
    }), series[metric]?.meta.anchorDate ?? null),
  ])) as ClientKeywordForecastReport['regimes'];
  const sources = prepared.map(({scan, time, readings}) => {
    const measured = metricAggregates(groupCells(readings));
    return {id: scan.id, completedAt: new Date(time).toISOString(), gridSize: scan.gridSize, network: scan.network ?? scope.network, targetType: scan.targetType, totalPins: scan.totalPins ?? scan.pins.length, pooledPins: readings.length,
      metrics: Object.fromEntries(SERIES_METRICS.map(metric => [metric, measured[metric].summary])) as ClientKeywordForecastSource['metrics']};
  });
  const clientNames=new Set([scope.clientName,...prepared.map(entry=>entry.scan.targetBusiness)].map(normalized));
  return {scope, pooling: {scanCount: prepared.length, pinCaptureCount: allReadings.length,
    distinctLocationCount: new Set(allReadings.map(reading => reading.location)).size, occupiedCellCount: new Set(allReadings.map(reading => reading.cell)).size,
    snapshotCount: snapshots.length, gridSizes: [...new Set(prepared.map(entry => entry.scan.gridSize))].sort((a, b) => a - b), networks: [...new Set(prepared.map(entry => entry.scan.network ?? scope.network))].sort(), surfaces: [...new Set(prepared.map(entry => entry.scan.targetType))].sort(), weighting: 'equal_spatial_cell', snapshotWindow: 'utc_day'},
    snapshots: snapshots.map(point => point.snapshot), series, trends,
    competitors: options.includeHistorical===false?[]:competitorRows(snapshots,clientNames), sources,
    historicalMarket: options.includeHistorical===false?null:historicalMarketSnapshot(snapshots,clientNames,options.includeRoles===true),validation,regimes,
    methodology: [
      'All eligible Google Search and Maps scans for the same client and exact keyword are pooled, without a geographic radius, grid-size or network restriction. Source surface and network are retained. Changes in the mix of capture surfaces or networks may affect measured trends; AIO metrics use only supported, tracked AIO captures.',
      'Each UTC date is one market snapshot. Repeated captures are averaged at a location, then locations within fixed global equal-area cells; cells receive equal weight.',
      'Historical actuals describe the observed footprint on each date. Coverage additions and losses are reported, and missing cells are never imputed as zero.',
      'A forecast anchor needs at least three measured locations on its date. Smaller point refreshes remain in the evidence and counts, but cannot replace a market snapshot.',
      'Direction uses changes within repeatedly observed cells, requires at least three dates and support in at least half of the latest footprint, and is damped over the forward horizon.',
      'Cell adjustment reduces changes caused by a shifting footprint. Sampling different locations within a cell can still affect its average; it does not remove every spatial sampling difference.',
      'Future projections describe the latest observed footprint. They do not claim to measure unobserved portions of the market circle.',
      'Sensitivity ranges are explicit scenarios until non-overlapping future snapshot holdouts support empirical error intervals. Additional pin captures do not become extra time periods.',
      'Competitor changes compare the first and latest eligible dates on shared observed cells. AI naming is separate from verified citations.',
      'Competitor average rank is conditional on an unambiguous captured organic position. Rank movement compares shared observed cells; positive movement means a lower, better position, and missing ranks are never assigned 20.',
    ]};
}
