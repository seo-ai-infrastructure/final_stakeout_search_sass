import { createHash } from 'node:crypto';

/** Complete, account-scoped history selection and bounded loading for client reports. */
export type ComparisonScan = {
  keyword: string;
  targetBusiness: string;
  targetPlaceId?: string | null;
  targetKgmid?: string | null;
  targetDomain?: string | null;
  centerLat: number;
  centerLng: number;
  gridSize: number;
  spacingKm: number;
  targetType: string;
  network: string;
};
export type HistoryCandidate = ComparisonScan & {
  id: string;
  shareToken: string | null;
  createdAt: Date;
  completedPins: number;
  city: string;
  stateCode: string;
};
export type HistoryScope = { userId: string; business: string; anchorId: string; sharedOnly: boolean; /** Every name the listing was scanned as, when the owner merged them. */ names?: string[] };
export type UnavailableScan = { id: string; reason: 'unavailable' | 'no_completed_points' };
export type ReportPage = { page: number; snapshotAt?: Date };

export const normalizedKeyword = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/** Different locations, grids, search surfaces and networks are never one comparison series. */
export function reportComparisonKey(scan: ComparisonScan) {
  const entity = scan.targetPlaceId?.trim()
    ? ['place', scan.targetPlaceId.trim()]
    : scan.targetKgmid?.trim()
      ? ['kg', scan.targetKgmid.trim()]
      : ['name', normalizedKeyword(scan.targetBusiness)];
  return JSON.stringify([normalizedKeyword(scan.keyword), entity, scan.centerLat, scan.centerLng, scan.gridSize, scan.spacingKm, scan.targetType, scan.network]);
}

export function historyQuery(scope: HistoryScope, snapshotAt: Date, cursor?: string) {
  return {
    where: {
      userId: scope.userId,
      id: { not: scope.anchorId },
      targetBusiness: scope.names && scope.names.length > 1 ? { in: scope.names, mode: 'insensitive' as const } : { equals: scope.business, mode: 'insensitive' as const },
      status: { in: ['COMPLETED', 'PARTIAL'] },
      completedPins: { gt: 0 },
      createdAt: { lte: snapshotAt },
      ...(scope.sharedOnly ? { shareToken: { not: null } } : {}),
    },
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    take: 100,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  };
}

/** Metadata is paged until exhausted; there is no arbitrary history or keyword cap. */
export async function collectHistory(
  scope: HistoryScope,
  snapshotAt: Date,
  read: (query: ReturnType<typeof historyQuery>) => Promise<HistoryCandidate[]>,
) {
  const rows: HistoryCandidate[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await read(historyQuery(scope, snapshotAt, cursor));
    rows.push(...page);
    if (page.length < 100) return rows;
    const next = page[page.length - 1].id;
    if (next === cursor) throw new Error('Report history pagination did not advance.');
    cursor = next;
  }
}

/** Recheck ownership and the exact public token when hydrating metadata, including after revocation. */
export function historyReportWhere(scope: HistoryScope, row: Pick<HistoryCandidate, 'id' | 'shareToken'>) {
  if (scope.sharedOnly && !row.shareToken) throw new Error('An unshared scan cannot enter a client share.');
  return { id: row.id, userId: scope.userId, ...(scope.sharedOnly ? { shareToken: row.shareToken! } : {}) };
}

/** At most four expensive report reads run together; a failed read is explicit in the response. */
export async function hydrateHistory<T>(rows: HistoryCandidate[], read: (row: HistoryCandidate) => Promise<T>) {
  const results: ({ value: T } | { unavailable: UnavailableScan })[] = new Array(rows.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= rows.length) return;
      const row = rows[index];
      try { results[index] = { value: await read(row) }; }
      catch { results[index] = { unavailable: { id: row.id, reason: 'unavailable' } }; }
    }
  }));
  return {
    loaded: results.flatMap((result) => 'value' in result ? [result.value] : []),
    unavailable: results.flatMap((result) => 'unavailable' in result ? [result.unavailable] : []),
  };
}

/** Bound each HTTP payload by scans and point count; an unusually large single scan gets its own page. */
export function historyPages(rows: HistoryCandidate[]) {
  const pages: HistoryCandidate[][] = [];
  let page: HistoryCandidate[] = [], points = 0;
  for (const row of rows) {
    if (page.length && (page.length >= 4 || points + row.completedPins > 1000)) {
      pages.push(page); page = []; points = 0;
    }
    page.push(row); points += row.completedPins;
  }
  if (page.length) pages.push(page);
  return pages;
}

/** Detect changed membership or page boundaries without exposing share tokens in metadata. */
export function historyRevision(rows: HistoryCandidate[]) {
  return createHash('sha256').update(JSON.stringify(rows.map((row) => [row.id, row.completedPins, row.shareToken]))).digest('hex');
}

export function historyScope(rows: HistoryCandidate[], sharedOnly: boolean, unavailable: UnavailableScan[]) {
  const included = rows.filter((row) => row.completedPins > 0);
  const dates = included.map((row) => row.createdAt.toISOString()).sort();
  return {
    kind: 'business_history' as const,
    sharedOnly,
    matchedScanCount: rows.length,
    scanCount: included.length,
    keywordCount: new Set(included.map((row) => normalizedKeyword(row.keyword))).size,
    comparisonGroupCount: new Set(included.map(reportComparisonKey)).size,
    pointCount: included.reduce((total, row) => total + row.completedPins, 0),
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    unavailableScans: unavailable,
  };
}

/** Optional transport paging; it does not change the selected reporting history. */
export function reportPageFromUrl(url: string): ReportPage | undefined {
  const params = new URL(url).searchParams;
  if (!params.has('page')) return undefined;
  const raw = params.get('page')!;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new Error('Invalid report page.');
  const page = Number(raw), snapshot = params.get('snapshotAt');
  if (page > 0 && !snapshot) throw new Error('A report snapshot is required for later pages.');
  const snapshotAt = snapshot ? new Date(snapshot) : undefined;
  if (snapshotAt && (!Number.isFinite(snapshotAt.getTime()) || snapshotAt.getTime() > Date.now() + 60_000)) throw new Error('Invalid report snapshot.');
  return { page, snapshotAt };
}
