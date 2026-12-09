import {aiForecastObservation, AI_FORECAST_SURFACES} from './aiForecast';
import {pinAi} from './aiFlags';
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
  market: {centerLat: number; centerLng: number; radiusKm: number; cellSizeKm: number; city?: string; stateCode?: string};
};
export type ClientKeywordMetricValue = {value: number | null; eligibleObservations: number; eligibleLocations: number; eligibleCells: number};
export type ClientKeywordSnapshot = {
  day: string; date: string; scanIds: string[]; scanCount: number; pinCaptureCount: number;
  distinctLocationCount: number; occupiedCellCount: number; addedCells: number; lostCells: number;
  sharedCells: number; coverageChanged: boolean; marketSnapshotEligible: boolean; sparseUpdate: boolean;
  metrics: Record<ForecastSeriesMetric, ClientKeywordMetricValue>;
};
export type ClientKeywordForecastSource = {
  id: string; completedAt: string; gridSize: number; network: string; totalPins: number; pooledPins: number;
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
    snapshotCount: number; gridSizes: number[]; networks: string[]; weighting: 'equal_spatial_cell'; snapshotWindow: 'utc_day'};
  snapshots: ClientKeywordSnapshot[];
  series: Record<ForecastSeriesMetric, GridForecastSeriesResponse | null>;
  trends: Record<ForecastSeriesMetric, ClientKeywordTrend>;
  competitors: ClientKeywordCompetitor[];
  sources: ClientKeywordForecastSource[];
  methodology: string[];
};

const MODEL = 'client-keyword-market-v2';
const EARTH_KM = 6371.0088;
const round = (v: number) => Math.round(v * 100) / 100;
const mean = (values: number[]) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
const clamp = (v: number, bounds: Bounds) => round(Math.max(bounds.min, Math.min(bounds.max, v)));
const normalized = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
const radians = (v: number) => v * Math.PI / 180;
const longitudeDelta = (lng: number, center: number) => ((lng - center + 540) % 360) - 180;
const locationKey = (p: ClientKeywordForecastPin) => `${p.lat.toFixed(5)}:${p.lng.toFixed(5)}`;

/** A global spherical equal-area lattice is shared by every market, grid and date.
 * The selected scan anchors the inclusion circle, never the cell partition. */
function spatialKey(p: ClientKeywordForecastPin, market: ClientKeywordForecastScope['market']): string | null {
  if (![p.lat, p.lng].every(Number.isFinite) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  const dy = radians(p.lat - market.centerLat), dx = radians(longitudeDelta(p.lng, market.centerLng));
  const a = Math.sin(dy / 2) ** 2 + Math.cos(radians(market.centerLat)) * Math.cos(radians(p.lat)) * Math.sin(dx / 2) ** 2;
  const distance = 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(Math.max(0, a))));
  if (distance > market.radiusKm) return null;
  const standardParallel = Math.cos(radians(30));
  const x = EARTH_KM * standardParallel * radians(longitudeDelta(p.lng, 0));
  const y = EARTH_KM * Math.sin(radians(p.lat)) / standardParallel;
  return `${Math.floor(x / market.cellSizeKm)}:${Math.floor(y / market.cellSizeKm)}`;
}

type Rank = {name: string; rank: number};
type Reading = {
  pin: ClientKeywordForecastPin; scanId: string; time: number; cell: string; location: string;
  values: Record<ForecastSeriesMetric, number | null>;
  ranks: Map<string, Rank>; rankDepth: number; named: Map<string, string> | null;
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
  return {pin, scanId: scan.id, time, cell, location: locationKey(pin), values, ranks, rankDepth, named};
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
type MarketBacktest = {
  origin: number; outcome: number; prediction: number; actual: number; baseline: number; error: number; baselineError: number;
  inner: number | null; outer: number | null; method: ClientKeywordTrend['method']; sameFootprint: boolean;
};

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
    tests.push({origin, outcome: Date.parse(later.snapshot.date), prediction, actual, baseline,
      error: Math.abs(actual - prediction), baselineError: Math.abs(actual - baseline),
      inner: empiricalRadius(errors, .5), outer: empiricalRadius(errors, .8), method: fit.method,
      sameFootprint: common.length === before.size && common.length === after.size});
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

function buildSeries(scope: ClientKeywordForecastScope, snapshots: InternalSnapshot[], metric: ForecastSeriesMetric, trend: ClientKeywordTrend): GridForecastSeriesResponse | null {
  const observed = forecastSnapshots(snapshots, metric);
  const latest = observed[observed.length - 1];
  if (!latest) return null;
  const actual = latest.snapshot.metrics[metric].value!, asOf = Date.parse(latest.snapshot.date), bounds = metricBounds(metric);
  const replay = new Map(backtests(observed, metric, 7).filter(test => test.sameFootprint).map(test => [test.outcome, test]));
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
    const calibration = calibratedRange(backtests(observed, metric, horizon), trend.method);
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

/** Owner, client identity, exact keyword and capture-regime admission are performed by the
 * authenticated store. This pure layer pools every admitted grid in one fixed market. */
export function buildClientKeywordForecast(scope: ClientKeywordForecastScope, scans: ClientKeywordForecastScan[]): ClientKeywordForecastReport {
  const market = scope.market;
  if (![market.centerLat, market.centerLng, market.radiusKm, market.cellSizeKm].every(Number.isFinite) || Math.abs(market.centerLat) > 90 || Math.abs(market.centerLng) > 180 || market.radiusKm <= 0 || market.cellSizeKm <= 0) throw new Error('Invalid forecast market.');
  const seenScans = new Set<string>(), seenPins = new Set<string>();
  const prepared: PreparedScan[] = [];
  for (const scan of [...scans].sort((a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime() || a.id.localeCompare(b.id))) {
    const time = new Date(scan.completedAt).getTime();
    if (!Number.isFinite(time) || scan.targetType !== scope.targetType || seenScans.has(scan.id)) continue;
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
  const trends = Object.fromEntries(SERIES_METRICS.map(metric => [metric, fitTrend(snapshots, metric)])) as ClientKeywordForecastReport['trends'];
  const series = Object.fromEntries(SERIES_METRICS.map(metric => [metric, buildSeries(scope, snapshots, metric, trends[metric])])) as ClientKeywordForecastReport['series'];
  const sources = prepared.map(({scan, time, readings}) => {
    const measured = metricAggregates(groupCells(readings));
    return {id: scan.id, completedAt: new Date(time).toISOString(), gridSize: scan.gridSize, network: scan.network ?? scope.network, totalPins: scan.totalPins ?? scan.pins.length, pooledPins: readings.length,
      metrics: Object.fromEntries(SERIES_METRICS.map(metric => [metric, measured[metric].summary])) as ClientKeywordForecastSource['metrics']};
  });
  return {scope, pooling: {scanCount: prepared.length, pinCaptureCount: allReadings.length,
    distinctLocationCount: new Set(allReadings.map(reading => reading.location)).size, occupiedCellCount: new Set(allReadings.map(reading => reading.cell)).size,
    snapshotCount: snapshots.length, gridSizes: [...new Set(prepared.map(entry => entry.scan.gridSize))].sort((a, b) => a - b), networks: [...new Set(prepared.map(entry => entry.scan.network ?? scope.network))].sort(), weighting: 'equal_spatial_cell', snapshotWindow: 'utc_day'},
    snapshots: snapshots.map(point => point.snapshot), series, trends,
    competitors: competitorRows(snapshots, new Set([scope.clientName, ...prepared.map(entry => entry.scan.targetBusiness)].map(normalized))), sources,
    methodology: [
      'All admitted grid sizes contribute to the same client, exact keyword and market. Capture surface stays consistent; mobile, residential and mixed networks are pooled. Source network remains available for auditing.',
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
