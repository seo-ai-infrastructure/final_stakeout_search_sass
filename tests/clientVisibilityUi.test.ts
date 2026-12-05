import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Exercise the helpers shipped inside the self-contained report, not a separate test implementation.
const html = readFileSync(join(__dirname, '../apps/nextjs/public/reports/visibility.html'), 'utf8');
const block = (name: string) => html.split(`/* ${name}:start */`)[1].split(`/* ${name}:end */`)[0];
const summary = new Function(block('report-summary') + '\nreturn { reportSeries, currentTotals, citationTotals, readPin, comparisonKey, keywordKey };')();
const loadReportPages = new Function(block('report-pages') + '\nreturn loadReportPages;')();
const offlineReportData = new Function(block('offline-report-data') + '\nreturn offlineReportData;')();
const { pointEvidenceLink, pointEvidenceLabel } = new Function(block('point-evidence-link') + '\nreturn { pointEvidenceLink, pointEvidenceLabel };')();
const pin = (overrides: Record<string, unknown> = {}) => ({ r: 0, c: 0, pack: true, rank: 2, aiShown: false, state: 'none', first: [], sources: [], ...overrides });
const scan = (id: string, overrides: Record<string, unknown> = {}) => ({ id, at: '2026-12-01T12:00:00.000Z', kw: 'plumber near me', comparisonKey: 'plumber-lakeland-local-home', center: [-81.95, 28.04], size: 5, km: 2, targetType: 'mobile_search', network: 'home', pins: [pin()], ...overrides });

test('client overview retains all history, but sums only the latest scan per comparable grid', () => {
  const history = Array.from({ length: 12 }, (_, i) => scan(`history-${i}`, { at: `2026-11-${String(i + 1).padStart(2, '0')}T12:00:00.000Z`, pins: Array.from({ length: 20 }, () => pin({ rank: 1 })) }));
  const latest = scan('latest', { pins: [pin({ rank: 2 }), pin({ rank: 7 }), pin({ rank: null }), pin({ pack: false, rank: null })] });
  const secondKeyword = scan('drain', { kw: 'drain cleaning', comparisonKey: 'drain-lakeland-local-home', pins: [pin({ rank: 1 }), pin({ rank: 4 })] });
  const secondMarket = scan('tampa', { comparisonKey: 'plumber-tampa-local-home', market: 'Tampa', pins: [pin({ rank: 3 })] });
  const all = [...history, latest, secondKeyword, secondMarket];
  const groups = summary.reportSeries(all);
  assert.equal(all.length, 15);
  assert.equal(groups.length, 3);
  assert.equal(groups.find((g: any) => g.key === latest.comparisonKey).runs.length, 13);
  assert.equal(groups.find((g: any) => g.key === latest.comparisonKey).latest.id, 'latest');
  const totals = summary.currentTotals(groups.map((g: any) => g.latest));
  assert.equal(totals.points, 7);
  assert.equal(totals.pack, 6);
  assert.equal(totals.top3, 3);
  assert.equal(totals.ranked, 5);
  assert.equal(totals.rankSum, 17);
});

test('comparable-grid fallback separates changed center, spacing, entity, surface and network', () => {
  const original = scan('a', { comparisonKey: undefined, targetPlaceId: 'entity-one' });
  const changed = [
    scan('center', { ...original, id: 'center', center: [-82.45, 27.95] }),
    scan('spacing', { ...original, id: 'spacing', km: 4 }),
    scan('size', { ...original, id: 'size', size: 7 }),
    scan('entity', { ...original, id: 'entity', targetPlaceId: 'entity-two' }),
    scan('surface', { ...original, id: 'surface', targetType: 'maps' }),
    scan('network', { ...original, id: 'network', network: 'mobile' }),
  ];
  assert.equal(summary.reportSeries([original, ...changed]).length, 7);
  const normalized = scan('later', { ...original, id: 'later', kw: '  PLUMBER   near me ', at: '2026-12-02T12:00:00.000Z' });
  const groups = summary.reportSeries([original, normalized]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].latest.id, 'later');
  assert.equal(summary.keywordKey('  PLUMBER   near me '), 'plumber near me');
});

test('older saved reports with unknown search setup cannot create false repeat-grid comparisons', () => {
  const a = scan('old-a', { comparisonKey: undefined, targetType: undefined });
  const b = scan('old-b', { comparisonKey: undefined, targetType: undefined });
  assert.equal(summary.reportSeries([a, b]).length, 2);
});

test('no-AIO evidence suppresses stale AI fields without changing local rank or competitors', () => {
  const normalized = summary.readPin(pin({ aiShown: false, state: 'parsed', featured: { card: 1 }, named: true, website: 'confirmed', listing: { links: 1 }, sources: ['example.com'], aiFirst: ['Client'], first: ['Rival'], rank: 4 }), () => false);
  assert.equal(normalized.state, 'none');
  assert.equal(normalized.appeared, false);
  assert.equal(normalized.rank, 4);
  assert.deepEqual(normalized.first, ['Rival']);
  assert.deepEqual(normalized.sources, []);
  const t = summary.currentTotals([scan('none', { pins: [normalized] })]);
  assert.equal(t.points, 1);
  assert.equal(t.ai, 0);
  assert.equal(t.read, 0);
  assert.equal(t.appeared, 0);
});

test('AI evidence flags overlap, each answer counts once, unreadable and older evidence stay outside the denominator', () => {
  const pins = [
    pin({ aiShown: true, state: 'parsed', featured: { card: 2 }, named: true, listing: { links: 1 }, website: 'confirmed' }),
    pin({ aiShown: true, state: 'parsed' }),
    pin({ aiShown: true, state: 'unparsed', named: true }),
    pin({ aiShown: true, state: 'legacy', old: true }),
    pin(),
  ];
  const totals = summary.currentTotals([scan('flags', { pins })]);
  assert.equal(totals.points, 5);
  assert.equal(totals.ai, 4);
  assert.equal(totals.read, 2);
  assert.equal(totals.appeared, 1);
  assert.equal(totals.featured, 1);
  assert.equal(totals.named, 1);
  assert.equal(totals.listing, 1);
  assert.equal(totals.website, 1);
  assert.equal(totals.unparsed, 1);
  assert.equal(totals.legacy, 1);
});

test('multiple own-domain citations in one readable answer count as one answer', () => {
  const result = summary.citationTotals([scan('citations', { pins: [
    pin({ aiShown: true, state: 'parsed', sources: ['example.com', 'blog.example.com', 'example.com', 'directory.com'] }),
    pin({ aiShown: true, state: 'parsed', sources: ['directory.com'] }),
    pin({ aiShown: true, state: 'unparsed', sources: ['example.com'] }),
  ] })], (domain: string) => domain === 'example.com' || domain.endsWith('.example.com'));
  assert.equal(result.read, 2);
  assert.equal(result.own, 1);
  assert.equal(result.counts.get('example.com'), 1);
  assert.equal(result.counts.get('directory.com'), 2);
});

test('AI map markers distinguish no AIO, unreadable answers, recorded rank and confirmed absence', () => {
  const body = 'function pinStyle(p) {' + html.split('function pinStyle(p) {')[1].split('\nfunction legend()')[0];
  const style = new Function('state', body + '\nreturn pinStyle;')({ mode: 'ai' });
  assert.equal(style(pin({ state: 'parsed', named: true })).txt, '–');
  assert.equal(style(pin({ aiShown: true, state: 'unparsed' })).txt, '?');
  assert.equal(style(pin({ aiShown: true, state: 'parsed', website: 'possible' })).txt, '?');
  assert.equal(style(pin({ aiShown: true, state: 'parsed', featured: { card: 2 } })).txt, '2');
  const absent = style(pin({ aiShown: true, state: 'parsed' }));
  assert.equal(absent.txt, '10+');
  assert.equal(absent.bg, '#b6402f');
  assert.match(absent.tip, /Not a measured rank/);
});

const snapshotAt = '2026-12-05T12:00:00.000Z';
const page = (index: number, scans: any[], total: number, pages: number, overrides: any = {}) => ({
  scans,
  scope: { matchedScanCount: total, sharedOnly: true, unavailableScans: [] },
  pagination: { page: index, nextPage: index + 1 < pages ? index + 1 : null, snapshotAt, totalScans: total, totalPages: pages, historyRevision: 'stable-membership' },
  google: { numbers: index === 0 ? { kept: true } : null },
  ...overrides,
});
const ok = (data: any) => ({ ok: true, status: 200, json: async () => data });

test('report fetch merges more than eight scans, keeps first-page Google metrics and pins subsequent requests to the snapshot', async () => {
  const data = Array.from({ length: 12 }, (_, i) => scan(`scan-${i}`));
  const calls: string[] = [];
  const progress: number[] = [];
  const loaded = await loadReportPages('/api/share/approved/visibility', async (url: string, options: any) => {
    calls.push(url);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'same-origin');
    const i = Number(new URL(url, 'https://example.test').searchParams.get('page'));
    return ok(page(i, data.slice(i * 4, (i + 1) * 4), 12, 3));
  }, (count: number) => progress.push(count));
  assert.equal(loaded.scans.length, 12);
  assert.deepEqual(progress, [4, 8, 12]);
  assert.equal(calls[0], '/api/share/approved/visibility?page=0');
  assert.match(calls[1], /page=1&snapshotAt=2026-12-05T12%3A00%3A00.000Z/);
  assert.deepEqual(loaded.google.numbers, { kept: true });
  assert.equal(loaded.pagination.nextPage, null);
  assert.equal(loaded.pagination.loadedPages, 3);
});

test('unavailable scan receipts are accounted for explicitly across pages', async () => {
  let i = 0;
  const pages = [
    page(0, [scan('one'), scan('two')], 4, 2),
    page(1, [scan('three')], 4, 2, { scope: { matchedScanCount: 4, sharedOnly: true, unavailableScans: [{ id: 'missing', reason: 'no_completed_points' }] } }),
  ];
  const loaded = await loadReportPages('/visibility', async () => ok(pages[i++]), () => {});
  assert.equal(loaded.scans.length, 3);
  assert.deepEqual(loaded.scope.unavailableScans, [{ id: 'missing', reason: 'no_completed_points' }]);
});

test('a later network failure cannot silently return a partial client overview', async () => {
  let i = 0;
  await assert.rejects(loadReportPages('/visibility', async () => i++ === 0 ? ok(page(0, [scan('one')], 2, 2)) : { ok: false, status: 503 }, () => {}), /Report page unavailable/);
});

test('sharing changes with the same scan count invalidate the paged report', async () => {
  let i = 0;
  const pages = [page(0, [scan('one')], 2, 2), page(1, [scan('replacement')], 2, 2)];
  pages[1].pagination.historyRevision = 'different-membership';
  await assert.rejects(loadReportPages('/visibility', async () => ok(pages[i++]), () => {}), /history changed/);
});

test('missing scans or repeated pages cannot pass as complete history', async () => {
  await assert.rejects(loadReportPages('/visibility', async () => ok(page(0, [scan('one')], 3, 1)), () => {}), /Incomplete report history/);
  const repeating = page(0, [scan('one')], 2, 2);
  repeating.pagination.nextPage = 0;
  await assert.rejects(loadReportPages('/visibility', async () => ok(repeating), () => {}), /Repeated report page/);
});

test('offline HTML retains online evidence links without changing live report data or authorization paths', () => {
  const data = { scans: [
    scan('shared', { link: '/share/existing-approved-token' }),
    scan('private', { link: '/scans/owned-scan' }),
    scan('absolute', { link: 'https://www.stakeoutsearch.com/share/existing-token#evidence' }),
  ], scope: { sharedOnly: false } };
  const saved = offlineReportData(data, 'https://www.stakeoutsearch.com');
  assert.equal(saved.scans[0].link, 'https://www.stakeoutsearch.com/share/existing-approved-token');
  assert.equal(saved.scans[1].link, 'https://www.stakeoutsearch.com/scans/owned-scan');
  assert.equal(saved.scans[2].link, 'https://www.stakeoutsearch.com/share/existing-token#evidence');
  assert.equal(new URL(saved.scans[0].link, 'file:///Downloads/report.html').protocol, 'https:');
  assert.equal(data.scans[0].link, '/share/existing-approved-token');
  assert.deepEqual(saved.scope, data.scope);
});

test('selected point evidence preserves authorized public/private paths and unrelated query or fragment state', () => {
  const publicLink = pointEvidenceLink('/share/existing-approved-token?client=customer&tab=overview#point-panel', 'pin-37');
  const parsed = new URL(publicLink, 'https://www.stakeoutsearch.com');
  assert.equal(parsed.pathname, '/share/existing-approved-token');
  assert.equal(parsed.searchParams.get('client'), 'customer');
  assert.equal(parsed.searchParams.get('pin'), 'pin-37');
  assert.equal(parsed.searchParams.get('tab'), 'evidence');
  assert.equal(parsed.hash, '#point-panel');
  assert.equal(pointEvidenceLink('/scans/owned-scan', 'pin-2'), '/scans/owned-scan?pin=pin-2&tab=evidence');
  const encoded = new URL(pointEvidenceLink('/scans/owned-scan?pin=old&pin=older&tab=overview', 'pin&tab=overview'), 'https://www.stakeoutsearch.com');
  assert.deepEqual(encoded.searchParams.getAll('pin'), ['pin&tab=overview']);
  assert.equal(encoded.searchParams.get('tab'), 'evidence');
});

test('point-specific links work in offline copies and older snapshots keep their existing scan fallback', () => {
  const original = '/share/approved-token?client=one#receipts';
  assert.equal(pointEvidenceLink(original, undefined), original);
  assert.equal(pointEvidenceLink(original, ''), original);
  const saved = offlineReportData({ scans: [scan('shared', { link: original })] }, 'https://www.stakeoutsearch.com');
  const link = new URL(pointEvidenceLink(saved.scans[0].link, 'selected-point'), 'file:///Downloads/report.html');
  assert.equal(link.origin, 'https://www.stakeoutsearch.com');
  assert.equal(link.pathname, '/share/approved-token');
  assert.equal(link.searchParams.get('pin'), 'selected-point');
  assert.equal(link.searchParams.get('tab'), 'evidence');
  assert.equal(link.searchParams.get('client'), 'one');
  assert.equal(link.hash, '#receipts');
  assert.equal(pointEvidenceLabel({ rec: true }), 'Open scan evidence');
  assert.equal(pointEvidenceLabel({ id: 'selected-point', rec: false }), 'Open this point’s evidence');
  assert.equal(pointEvidenceLabel({ id: 'selected-point', rec: true }), 'Open recording and point evidence');
});
