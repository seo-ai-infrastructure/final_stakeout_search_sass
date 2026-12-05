import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectHistory, historyPages, historyQuery, historyReportWhere, historyRevision, historyScope, hydrateHistory, reportComparisonKey, reportPageFromUrl, type HistoryCandidate, type HistoryScope } from '../apps/nextjs/src/lib/visibilityHistory';

const scope: HistoryScope = { userId: 'owner-account', business: 'Example Plumbing', anchorId: 'anchor', sharedOnly: false };
const snapshotAt = new Date('2026-12-05T17:00:00Z');
const scan = (id: string, extra: Partial<HistoryCandidate> = {}): HistoryCandidate => ({
  id, shareToken: 'share-' + id, createdAt: new Date('2026-12-01T12:00:00Z'), completedPins: 49,
  keyword: 'Plumber near me', targetBusiness: 'Example Plumbing', targetPlaceId: 'place-office-a',
  targetKgmid: null, centerLat: 28.04, centerLng: -81.95, gridSize: 7, spacingKm: 1.6,
  targetType: 'mobile_search', network: 'mobile', city: 'Lakeland', stateCode: 'FL', ...extra,
});

test('client history exhausts metadata pages beyond eight scans without losing keywords', async () => {
  const rows = Array.from({ length: 237 }, (_, i) => scan('scan-' + i, { keyword: 'service ' + i }));
  const queries: ReturnType<typeof historyQuery>[] = [];
  const out = await collectHistory(scope, snapshotAt, async (query) => {
    queries.push(query);
    const start = query.cursor ? rows.findIndex((row) => row.id === query.cursor.id) + query.skip! : 0;
    return rows.slice(start, start + query.take);
  });
  assert.equal(out.length, 237);
  assert.equal(new Set(out.map((row) => row.keyword)).size, 237);
  assert.equal(queries.length, 3);
  assert.deepEqual(out.map((row) => row.id), rows.map((row) => row.id));
  for (const query of queries) {
    assert.equal(query.where.userId, 'owner-account');
    assert.deepEqual(query.where.targetBusiness, { equals: 'Example Plumbing', mode: 'insensitive' });
    assert.equal(query.where.createdAt.lte, snapshotAt);
    assert.deepEqual(query.where.status.in, ['COMPLETED', 'PARTIAL']);
    assert.deepEqual(query.where.completedPins, { gt: 0 });
  }
});

test('public history selection and each hydration remain scoped to the owner and existing share token', () => {
  const shared = { ...scope, sharedOnly: true };
  assert.deepEqual(historyQuery(shared, snapshotAt).where.shareToken, { not: null });
  assert.equal('shareToken' in historyQuery(scope, snapshotAt).where, false);
  assert.deepEqual(historyReportWhere(shared, scan('other')), { id: 'other', userId: 'owner-account', shareToken: 'share-other' });
  assert.deepEqual(historyReportWhere(scope, scan('other', { shareToken: null })), { id: 'other', userId: 'owner-account' });
  assert.throws(() => historyReportWhere(shared, scan('private', { shareToken: null })), /unshared/);
});

test('hydration has bounded concurrency and explicitly reports failures without dropping later scans', async () => {
  let active = 0, peak = 0;
  const rows = Array.from({ length: 29 }, (_, i) => scan(String(i)));
  const out = await hydrateHistory(rows, async (row) => {
    active++; peak = Math.max(peak, active);
    await new Promise<void>((resolve) => setImmediate(resolve));
    active--;
    if (row.id === '8') throw new Error('Revoked during loading');
    return row.id;
  });
  assert.equal(peak, 4);
  assert.equal(out.loaded.length, 28);
  assert.deepEqual(out.loaded, rows.filter((row) => row.id !== '8').map((row) => row.id));
  assert.deepEqual(out.unavailable, [{ id: '8', reason: 'unavailable' }]);
});

test('comparison series normalize keyword whitespace but never mix entities, grids, surfaces or networks', () => {
  const base = scan('a');
  assert.equal(reportComparisonKey(base), reportComparisonKey(scan('b', { keyword: '  plumber   NEAR me  ' })));
  for (const extra of [
    { targetPlaceId: 'place-office-b' }, { centerLat: 28.040001 }, { centerLng: -81.950001 },
    { gridSize: 5 }, { spacingKm: 3.2 }, { targetType: 'mobile_maps' }, { network: 'residential' },
  ]) assert.notEqual(reportComparisonKey(base), reportComparisonKey(scan('other', extra)));
  assert.deepEqual(JSON.parse(reportComparisonKey(base))[1], ['place', 'place-office-a']);
  assert.deepEqual(JSON.parse(reportComparisonKey(scan('kg', { targetPlaceId: null, targetKgmid: '/g/entity' })))[1], ['kg', '/g/entity']);
});

test('transport pages respect the scan and point budgets without truncating a large scan', () => {
  const rows = [scan('large', { completedPins: 1600 }), ...Array.from({ length: 13 }, (_, i) => scan('small-' + i, { completedPins: 300 }))];
  const pages = historyPages(rows);
  assert.deepEqual(pages.flat().map((row) => row.id), rows.map((row) => row.id));
  assert.equal(pages[0].length, 1);
  for (const page of pages.slice(1)) {
    assert.ok(page.length <= 4);
    assert.ok(page.reduce((total, row) => total + row.completedPins, 0) <= 1000);
  }
  assert.deepEqual(historyPages(Array.from({ length: 9 }, (_, i) => scan(String(i)))).map((page) => page.length), [4, 4, 1]);
});

test('coverage metadata describes all historical rows while failures remain explicit', () => {
  const rows = [scan('later', { createdAt: new Date('2026-12-04T12:00:00Z') }), scan('earlier', { createdAt: new Date('2026-11-01T12:00:00Z') }), scan('another-grid', { gridSize: 5 })];
  const out = historyScope(rows, true, [{ id: 'earlier', reason: 'unavailable' }]);
  assert.equal(out.scanCount, 3);
  assert.equal(out.keywordCount, 1);
  assert.equal(out.comparisonGroupCount, 2);
  assert.equal(out.pointCount, 147);
  assert.equal(out.from, '2026-11-01T12:00:00.000Z');
  assert.equal(out.to, '2026-12-04T12:00:00.000Z');
  assert.equal(out.sharedOnly, true);
  assert.equal(out.unavailableScans.length, 1);
});

test('history revision catches same-count share changes and page-boundary drift without exposing tokens', () => {
  const rows = [scan('one'), scan('two')];
  const revision = historyRevision(rows);
  assert.match(revision, /^[a-f0-9]{64}$/);
  assert.equal(revision, historyRevision(rows.map((row) => ({ ...row }))));
  assert.notEqual(revision, historyRevision([scan('one'), scan('newly-shared')]));
  assert.notEqual(revision, historyRevision([scan('one'), scan('two', { shareToken: 'rotated-share-token' })]));
  assert.notEqual(revision, historyRevision([scan('one'), scan('two', { completedPins: 1000 })]));
  assert.notEqual(revision, historyRevision([...rows].reverse()));
  assert.equal(revision.includes('share-'), false);
});

test('later transport pages require the initial snapshot and malformed page inputs fail', () => {
  assert.equal(reportPageFromUrl('https://example.test/visibility'), undefined);
  assert.deepEqual(reportPageFromUrl('https://example.test/visibility?page=0'), { page: 0, snapshotAt: undefined });
  assert.deepEqual(reportPageFromUrl('https://example.test/visibility?page=2&snapshotAt=' + snapshotAt.toISOString()), { page: 2, snapshotAt });
  for (const query of ['page=-1', 'page=1.5', 'page=1', 'page=wat', 'page=0&snapshotAt=bad', 'page=99999999999999999']) {
    assert.throws(() => reportPageFromUrl('https://example.test/visibility?' + query));
  }
});
