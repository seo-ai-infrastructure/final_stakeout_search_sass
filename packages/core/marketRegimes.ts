export type MarketRegimeMetric = 'top3_share' | 'aio_visibility';

export type MarketRegime = {
  id: string;
  kind: 'expansion' | 'shock' | 'plateau';
  startDate: string;
  endDate: string;
  snapshotDates: string[];
  scanCount: number;
  gridSizes: number[];
  matchedCells: number;
  originCells: number;
  outcomeCells: number;
  addedCells: number;
  lostCells: number;
  changePp: number | null;
  observedStart: number | null;
  observedEnd: number | null;
  note: string;
};

/** One already pooled UTC-date snapshot. Scan IDs and grids must contribute to this metric. */
export type MarketRegimeSnapshot = {
  date: string;
  scanIds: string[];
  gridSizes: number[];
  eligibleLocations: number;
  cells: ReadonlyMap<string, number>;
};

const round = (value: number) => Math.round(value * 100) / 100;
const mean = (snapshot: MarketRegimeSnapshot, cells: string[]) =>
  cells.reduce((sum, cell) => sum + snapshot.cells.get(cell)!, 0) / cells.length;
const shared = (snapshots: MarketRegimeSnapshot[]) =>
  [...snapshots[0].cells.keys()].filter(cell => snapshots.every(snapshot => snapshot.cells.has(cell)));
const supported = (snapshots: MarketRegimeSnapshot[], cells: string[]) =>
  cells.length >= Math.min(3, ...snapshots.map(snapshot => snapshot.cells.size)) &&
  snapshots.every(snapshot => cells.length / snapshot.cells.size >= .5);
const eligible = (snapshot: MarketRegimeSnapshot) =>
  snapshot.eligibleLocations >= 3 && snapshot.cells.size > 0 &&
  [...snapshot.cells.values()].every(value => Number.isFinite(value) && value >= 0 && value <= 100);

function describe(
  metric: MarketRegimeMetric,
  kind: MarketRegime['kind'],
  snapshots: MarketRegimeSnapshot[],
  cells: string[],
  note: string,
): MarketRegime {
  const first = snapshots[0], last = snapshots[snapshots.length - 1];
  const measured = supported(snapshots, cells);
  const start = measured ? mean(first, cells) : null;
  const end = measured ? mean(last, cells) : null;
  return {
    id: `${metric}:${kind}:${first.date}:${last.date}`,
    kind, startDate: first.date, endDate: last.date,
    snapshotDates: snapshots.map(snapshot => snapshot.date),
    scanCount: new Set(snapshots.flatMap(snapshot => snapshot.scanIds)).size,
    gridSizes: [...new Set(snapshots.flatMap(snapshot => snapshot.gridSizes))].sort((a, b) => a - b),
    matchedCells: cells.length, originCells: first.cells.size, outcomeCells: last.cells.size,
    addedCells: [...last.cells.keys()].filter(cell => !first.cells.has(cell)).length,
    lostCells: [...first.cells.keys()].filter(cell => !last.cells.has(cell)).length,
    changePp: start === null || end === null ? null : round(end - start),
    observedStart: start === null ? null : round(start),
    observedEnd: end === null ? null : round(end),
    note,
  };
}

/** Descriptive history only: changing coverage cannot create a matched-area ranking shock. */
export function detectMarketRegimes(
  metric: MarketRegimeMetric,
  snapshots: MarketRegimeSnapshot[],
  anchorDate?: string | null,
): MarketRegime[] {
  if (anchorDate === null) return [];
  const anchor = anchorDate === undefined ? Infinity : Date.parse(anchorDate);
  if (Number.isNaN(anchor)) return [];
  const observed = [...snapshots].filter(snapshot => {
    const time = Date.parse(snapshot.date);
    return Number.isFinite(time) && time <= anchor;
  }).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  // The caller pools by UTC date. Ambiguous duplicate dates cannot count as extra time samples.
  const dateCounts = new Map<string, number>();
  for (const snapshot of observed) {
    const day = new Date(snapshot.date).toISOString().slice(0, 10);
    dateCounts.set(day, (dateCounts.get(day) ?? 0) + 1);
  }
  const usable = (snapshot: MarketRegimeSnapshot) => eligible(snapshot) &&
    dateCounts.get(new Date(snapshot.date).toISOString().slice(0, 10)) === 1;
  const regimes: MarketRegime[] = [];
  let previous: MarketRegimeSnapshot | null = null;
  let run: MarketRegimeSnapshot[] = [];
  let runCells: string[] = [];
  let runValues: number[] = [];

  const finishPlateau = () => {
    if (run.length < 3) return;
    const range = Math.max(...runValues) - Math.min(...runValues);
    regimes.push(describe(metric, 'plateau', run, runCells,
      `Visibility across ${runCells.length} shared measured cells stayed within ${round(range).toFixed(2)} percentage points over ${run.length} observed snapshot dates. The same cells support every date in this period.`));
  };

  for (const current of observed) {
    if (!usable(current)) {
      finishPlateau();
      run = []; runCells = []; runValues = [];
      continue;
    }
    if (previous) {
      const pair = [previous, current], common = shared(pair);
      const previousGrid = Math.max(0, ...previous.gridSizes);
      const broader = current.gridSizes.filter(size => (size === 7 || size === 9) && size > previousGrid);
      if (broader.length && current.cells.size > previous.cells.size) {
        regimes.push(describe(metric, 'expansion', pair, common,
          `A broader ${broader.map(size => `${size}×${size}`).join(' / ')} grid entered and measured coverage grew from ${previous.cells.size} to ${current.cells.size} spatial cells. This marks a change in sampled area; it does not attribute a ranking change to the grid.`));
      }
      if (supported(pair, common)) {
        const change = mean(current, common) - mean(previous, common);
        if (Math.abs(change) > 15) regimes.push(describe(metric, 'shock', pair, common,
          `Measured visibility ${change > 0 ? 'rose' : 'fell'} by ${round(Math.abs(change)).toFixed(2)} percentage points across ${common.length} shared cells. Shared cells cover at least half of each observed footprint; no cause is inferred.`));
      }
    }
    previous = current;

    if (!run.length) {
      run = [current]; runCells = [...current.cells.keys()]; runValues = [mean(current, runCells)];
      continue;
    }
    const candidate = [...run, current];
    const common = runCells.filter(cell => current.cells.has(cell));
    // Recalculate every prior value if the common footprint shrinks. Pairwise stability
    // on different cells or small adjacent changes cannot establish a stable full run.
    const values = common.length === runCells.length
      ? [...runValues, mean(current, common)]
      : candidate.map(snapshot => common.length ? mean(snapshot, common) : NaN);
    const withinRange = supported(candidate, common) && Math.max(...values) - Math.min(...values) <= 2;
    if (withinRange) {
      run = candidate; runCells = common; runValues = values;
    } else {
      finishPlateau();
      const pair = [run[run.length - 1], current], pairCells = shared(pair);
      const pairValues = pairCells.length ? pair.map(snapshot => mean(snapshot, pairCells)) : [];
      if (supported(pair, pairCells) && Math.abs(pairValues[1] - pairValues[0]) <= 2) {
        run = pair; runCells = pairCells; runValues = pairValues;
      } else {
        run = [current]; runCells = [...current.cells.keys()]; runValues = [mean(current, runCells)];
      }
    }
  }
  finishPlateau();
  return regimes.sort((a, b) => Date.parse(a.startDate) - Date.parse(b.startDate) ||
    Date.parse(a.endDate) - Date.parse(b.endDate) || a.kind.localeCompare(b.kind));
}
