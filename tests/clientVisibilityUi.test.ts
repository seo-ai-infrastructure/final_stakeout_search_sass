import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Exercise the helpers shipped inside the self-contained report, not a separate test implementation.
const html = readFileSync(join(__dirname, '../apps/nextjs/public/reports/visibility.html'), 'utf8');
const block = (name: string) => html.split(`/* ${name}:start */`)[1].split(`/* ${name}:end */`)[0];
const summary = new Function(block('report-summary') + '\nreturn { reportSeries, currentTotals, packTotals, packRankOf, citationTotals, readPin, comparisonKey, keywordKey };')();
const loadReportPages = new Function(block('report-pages') + '\nreturn loadReportPages;')();
const offlineReportData = new Function(block('offline-report-data') + '\nreturn offlineReportData;')();
const { pointEvidenceLink, pointEvidenceLabel } = new Function(block('point-evidence-link') + '\nreturn { pointEvidenceLink, pointEvidenceLabel };')();
const organic = new Function(block('organic-report-data') + '\nreturn { organicEndpoint, organicExplicitUrl, validateOrganicSnapshot, loadOrganicPages, loadOrganicCohorts, organicSummary, organicCsv };')();
const pin = (overrides: Record<string, unknown> = {}) => ({ r: 0, c: 0, pack: true, rank: 2, aiShown: false, state: 'none', first: [], sources: [], ...overrides });
const scan = (id: string, overrides: Record<string, unknown> = {}) => ({ id, at: '2026-12-01T12:00:00.000Z', kw: 'plumber near me', comparisonKey: 'plumber-lakeland-local-home', center: [-81.95, 28.04], size: 5, km: 2, targetType: 'mobile_search', network: 'home', pins: [pin()], ...overrides });

test('client overview retains all history, but sums only the latest scan per comparable grid', () => {
  const history = Array.from({ length: 12 }, (_, i) => scan(`history-${i}`, { at: `2026-11-${String(i + 1).padStart(2, '0')}T12:00:00.000Z`, pins: Array.from({ length: 20 }, () => pin({ rank: 1 })) }));
  const latest = scan('latest', { pins: [pin({ rank: 2 }), pin({ rank: 7 }), pin({ rank: null, packRank: { kind: 'outside' } }), pin({ pack: false, rank: null })] });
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

const pinStyles = 'function packPinStyle(p) {' + html.split('function packPinStyle(p) {')[1].split('\nfunction legend()')[0];
const styleFor = new Function('packRankOf', 'DATA', 'state', pinStyles + '\nreturn pinStyle;').bind(null, summary.packRankOf, { business: 'Target' });
const extract = (start: string, end: string) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));

test('pack markers use evidence to distinguish a missing result, a rival OneBox and an unknown rank', () => {
  const style = styleFor({ mode: 'rank' });
  const miss = style(pin({ rank: null, oneBox: 'other', packRank: { kind: 'outside' } }));
  assert.equal(miss.txt, '20+');
  assert.equal(miss.bg, 'var(--red)');
  assert.match(miss.tip, /No top-20 rank recorded in the captured local results/);
  const rival = style(pin({ rank: null, first: ['Rival'], packRank: { kind: 'other_onebox' } }));
  assert.equal(rival.txt, '1-Box');
  assert.equal(rival.beacon, 'other');
  assert.match(rival.tip, /Another business held the OneBox.*Panel holder: Rival/);
  assert.doesNotMatch(rival.tip, /Not found/);
  const own = style(pin({ packRank: { kind: 'own_onebox' } }));
  assert.equal(own.txt, '1-Box');
  assert.equal(own.bg, 'var(--green)');
  assert.equal(own.beacon, 'own');
  assert.match(own.tip, /This business held the OneBox.*Panel holder: Target/);
  assert.notEqual(own.bg, rival.bg);
  assert.equal(own.bd, '#fde047');
  assert.equal(rival.bd, own.bd);
  assert.equal(rival.small, true);
  for (const kind of ['none', 'unknown']) {
    const neutral = style(pin({ rank: null, packRank: { kind } }));
    assert.equal(neutral.txt, kind === 'none' ? '–' : '?');
    assert.notEqual(neutral.bg, miss.bg);
  }
  for (const rank of [1, 3, 9, 20]) {
    assert.equal(style(pin({ rank: null, packRank: { kind: 'ranked', rank } })).txt, String(rank));
  }
});

test('inline offline icons retain the shared Reporting 2.0 crown and shield geometry', () => {
  const shared = readFileSync(join(__dirname, '../apps/nextjs/src/components/OneBoxBeacon.tsx'), 'utf8');
  const shapes = (markup: string) => [...markup.matchAll(/<path d="([^"]+)"|<(circle|rect) ([^>]+)\/>/g)].map(m => m[1] ?? m[0]).sort();
  const expected = shapes(shared);
  assert.equal(expected.length, 7);
  assert.deepEqual(shapes(extract('function panelCrown(size)', 'function pinStyle(p)')), expected);
});

test('the offline grid and MapLibre buttons show the same Reporting 2.0 shields and projected owners', async () => {
  const owned = pin({ oneBox: 'other', packRank: { kind: 'own_onebox' }, first: ['Original client'] });
  const rival = pin({ c: 1, oneBox: 'won', packRank: { kind: 'other_onebox' }, first: ['Rival & <Co>'] });
  const pins = [owned, rival, pin({ r: 1, rank: 1 }), pin({ r: 1, c: 1, rank: null, oneBox: 'other' })];
  const projected = scan('prospect', { size: 2, targetType: 'mobile_chrome', pins });
  const data = offlineReportData({ business: 'Prospect', scans: [projected] }, 'https://example.org');
  const state = { mode: 'rank', view: 'map', scan: data.scans[0], pin: owned };
  const grid = { style: {}, innerHTML: '', querySelectorAll: () => [] };
  const buttons: any[] = [];
  const document = { createElement: (tag: string) => {
    const el = { style: {}, setAttribute(key: string, value: string) { Object.assign(this, { [key]: value }); }, addEventListener() {} };
    if (tag === 'button') buttons.push(el);
    return el;
  } };
  const map = { resize() {}, fitBounds() {}, getSource: () => ({ setData() {} }) };
  const lib = { Marker: class { setLngLat() { return this; } addTo() { return this; } remove() {} } };
  const run = new Function('state', 'DATA', '$', 'document', 'ensureMap', 'lib', [
    block('report-summary'), pinStyles, extract('const esc =', '\n'),
    'const label = () => "Point", area = () => "City", STORE = ""; let markers = [], fitted;',
    extract('function grid()', 'function flagRow('),
    extract('async function drawMap()', '/* ---- Priority actions:'),
    extract('function packText(p)', '/* point-evidence-link:start */'),
    'return { grid, drawMap, packText };',
  ].join('\n'));
  const report = run(state, data, () => grid, document, () => map, lib);
  report.grid();
  await report.drawMap();
  assert.equal(buttons.length, 4);
  for (const [index, role, text] of [[0, 'ov-you', 'YOU'], [1, 'ov-them', 'RIVAL']] as const) {
    const button = buttons[index];
    assert.equal(button.className, 'mpin ov-panel');
    assert.ok(grid.innerHTML.includes(button.innerHTML));
    assert.ok(button.innerHTML.includes('ov-beacon ' + role));
    assert.ok(button.innerHTML.includes('<b>' + text + '</b>'));
    assert.match(button.innerHTML, /viewBox="0 0 56 59"/);
    assert.match(button.innerHTML, /viewBox="0 0 26 24"/);
    assert.doesNotMatch(button.innerHTML, /Prospect|Rival|<img|href=/);
  }
  assert.match(buttons[0]['aria-label'], /Panel holder: Prospect/);
  assert.match(buttons[1].title, /Panel holder: Rival & <Co>/);
  assert.match(grid.innerHTML, /aria-label="[^"]*Panel holder: Rival &amp; &lt;Co&gt;"/);
  assert.match(report.packText(owned), /Prospect held the panel/);
  assert.match(report.packText(rival), /Rival &amp; &lt;Co&gt; held the panel/);
  assert.doesNotMatch(grid.innerHTML + report.packText(owned), /Original client/);
  assert.equal(buttons[2].textContent, '1');
  assert.equal(buttons[3].textContent, '?');
  state.mode = 'ai';
  report.grid();
  await report.drawMap();
  assert.doesNotMatch(grid.innerHTML, /ov-beacon/);
  assert.ok(buttons.slice(4).every(b => b.className === 'mpin' && b.textContent === '–'));
});

test('client legend, summary, point details and receipt rows agree on confirmed panels only', () => {
  const owned = pin({ packRank: { kind: 'own_onebox' } });
  const rival = pin({ packRank: { kind: 'other_onebox' }, first: ['Rival'] });
  const mixed = scan('mixed', { targetType: 'mobile_chrome', pins: [
    owned, rival, rival,
    pin({ rank: 1 }), pin({ rank: null, oneBox: 'other' }),
    pin({ oneBox: 'other', packRank: { kind: 'outside' } }),
  ] });
  const element = { innerHTML: '' };
  const run = new Function('state', '$', 'DATA', 'short', 'esc', [
    block('report-summary'), pinStyles,
    extract('function legend()', 'function grid()'),
    extract('function packText(p)', '/* point-evidence-link:start */'),
    extract('function packCell(p)', 'function receiptRows(scan)'),
    'legend(); return { focusLine, packText, packCell };',
  ].join('\n'));
  const render = () => run({ mode: 'rank', scan: mixed }, () => element, { business: 'Target' }, String, String);
  const report = render();
  assert.match(element.innerHTML, /1-Box · Own panel \(1\)/);
  assert.match(element.innerHTML, /1-Box · Other business \(2\)/);
  assert.match(element.innerHTML, /class="ov-you"><svg/);
  assert.match(element.innerHTML, /class="ov-them"><svg/);
  assert.match(report.focusLine(), /This business held 1 of 3 OneBox panels/);
  assert.match(report.packText(rival), /1-Box · Other business.*Rival/);
  assert.match(report.packText(owned), /1-Box · Own panel/);
  assert.equal(report.packCell(rival), '1-Box · Other business');
  assert.equal(report.packCell(owned), '1-Box · Own panel');
  assert.doesNotMatch(element.innerHTML + report.focusLine() + report.packText(rival), /\bNF\b/);
  mixed.pins = [pin({ rank: 1 }), pin({ rank: null, oneBox: 'other' })];
  assert.doesNotMatch(render().focusLine() + element.innerHTML, /1-Box|OneBox/);
});

test('local visibility totals and average rank follow the confirmed pin outcomes', () => {
  const mixed = scan('mixed', { pins: [
    pin({ packRank: { kind: 'ranked', rank: 2 } }),
    pin({ packRank: { kind: 'ranked', rank: 20 } }),
    pin({ packRank: { kind: 'own_onebox' }, rank: null }),
    pin({ packRank: { kind: 'other_onebox' } }),
    pin({ packRank: { kind: 'outside' } }),
    pin({ packRank: { kind: 'none' } }),
    pin({ packRank: { kind: 'unknown' } }),
    pin({ rank: 21 }),
    pin({ rank: -1 }),
  ] });
  const map = summary.packTotals(mixed);
  assert.deepEqual(map, { points: 6, top3: 2, ranked: 3, ones: 1, rankSum: 23, arp: 23 / 3, outside: 2, legacyMiss: 0, oneBoxOther: 1, oneBoxWon: 1 });
  const total = summary.currentTotals([mixed]);
  assert.equal(total.points, 9);
  assert.equal(total.pack, map.points);
  assert.equal(total.top3, map.top3);
  assert.equal(total.rankSum, map.rankSum);
  assert.equal(total.ranked, map.ranked);
});

test('other local surfaces preserve their original labels and measured rank range', () => {
  const style = styleFor({ mode: 'rank' });
  for (const surface of ['mobile_maps', 'mobile_apple', 'desktop_aimode', 'mobile_conversational']) {
    const read = (overrides: Record<string, unknown>) => summary.readPin(pin(overrides), () => false, surface);
    const misses = [read({ rank: null }), read({ rank: null, oneBox: 'other' })];
    assert.deepEqual(misses.map((p) => style(p).txt), ['NF', '1-Box']);
    const ranked = read({ rank: 21 });
    assert.equal(style(ranked).txt, '21');
    assert.equal(summary.packTotals(scan('other', { pins: [...misses, ranked] })).arp, 21);
  }
});

test('legacy pack defaults cannot manufacture a missing rank or a rival OneBox', () => {
  const style = styleFor({ mode: 'rank' });
  assert.equal(style(pin({ rank: null, first: ['A', 'B'] })).txt, '?');
  assert.equal(style(pin({ rank: null, oneBox: 'other' })).txt, '?');
  assert.equal(style(pin({ pack: false, rank: 9 })).txt, '–');
  assert.equal(style(pin({ rank: 9 })).txt, '9');
  assert.equal(style(pin({ rank: 1, oneBox: 'won' })).txt, '1-Box');
  assert.equal(style(pin({ rank: 1, oneBox: 'won' })).beacon, 'own');
  assert.equal(style(pin({ rank: null, oneBox: 'other' })).beacon, undefined);
});

test('AI map markers distinguish no AIO, unreadable answers, recorded rank and confirmed absence', () => {
  const style = styleFor({ mode: 'ai' });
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

const organicPin = (id: string, c: number, options: { state?: string; domain?: string | null; foundAt?: number | null; depth?: number } = {}) => {
  const state = options.state || 'captured', domain = options.domain === undefined ? 'client.example' : options.domain;
  const depth = state === 'captured' ? options.depth ?? 3 : 0;
  const foundAt = options.foundAt ?? null;
  const results = Array.from({ length: depth }, (_, i) => ({ position: i + 1, domain: foundAt === i + 1 ? 'www.' + domain : 'rival-' + i + '.example', url: foundAt === i + 1 ? 'www.' + domain : 'rival-' + i + '.example', title: foundAt === i + 1 ? 'Client website' : 'Rival website ' + i }));
  return {
    id, r: 0, c, area: 'Lakeland', at: '2026-12-01T12:00:00.000Z',
    organic: { v: 1, state, source: state === 'unsupported' || state === 'not_captured' ? null : 'serp.xml', positionBasis: 'captured_web_results', depth, results },
    target: { domain, status: domain === null ? 'domain_missing' : !depth ? 'unavailable' : foundAt ? 'found' : 'not_found_in_capture', position: domain && depth ? foundAt : null, depth },
  };
};
const organicScan = (id: string, pins: any[], overrides: any = {}) => scan(id, { link: '/share/approved-' + id, pins: pins.map((p) => pin({ id: p.id, r: p.r, c: p.c })), ...overrides });
const organicPage = (s: any, pins: any[], index: number, nextPage: number | null, overrides: any = {}) => ({ scanId: s.id, keyword: s.kw, domain: 'client.example', domainSource: 'scan', targetType: s.targetType, totalPoints: s.pins.length, page: index, nextPage, revision: 'a'.repeat(64), pins, ...overrides });

test('organic endpoints preserve the exact authorized share or owner path, origin and base path', () => {
  assert.equal(organic.organicEndpoint('/share/approved-token?pin=point&tab=evidence#receipt', 'https://www.stakeoutsearch.com'), 'https://www.stakeoutsearch.com/api/share/approved-token/organic');
  assert.equal(organic.organicEndpoint('/scans/private-scan', 'https://www.stakeoutsearch.com'), 'https://www.stakeoutsearch.com/api/scans/private-scan/organic');
  assert.equal(organic.organicEndpoint('https://agency.example/portal/share/customer-token?x=1', 'https://www.stakeoutsearch.com'), 'https://agency.example/portal/api/share/customer-token/organic');
  for (const link of ['/reports/visibility.html?scan=private', '/share/', '/share/token/other', 'file:///share/private', 'javascript:alert(1)', 'https://user:password@example.com/scans/private']) assert.equal(organic.organicEndpoint(link, 'https://www.stakeoutsearch.com'), null);
});

test('organic pages are loaded sequentially with a revision and appear only as a complete matching scan', async () => {
  const pins = [organicPin('one', 0, { foundAt: 2 }), organicPin('two', 1), organicPin('three', 2, { state: 'unreadable' })];
  const s = organicScan('one', pins), calls: string[] = [], progress: number[] = [];
  const loaded = await organic.loadOrganicPages(s, 'https://example.test/api/share/approved/organic', async (url: string, options: any) => {
    calls.push(url);
    assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store');
    const page = Number(new URL(url).searchParams.get('page'));
    return ok(organicPage(s, page === 0 ? pins.slice(0, 2) : pins.slice(2), page, page === 0 ? 1 : null));
  }, (count: number) => progress.push(count));
  assert.equal(loaded.complete, true); assert.equal(loaded.nextPage, null); assert.equal(loaded.pins.length, 3);
  assert.deepEqual(progress, [2, 3]);
  assert.equal(calls[0], 'https://example.test/api/share/approved/organic?page=0');
  assert.equal(calls[1], 'https://example.test/api/share/approved/organic?page=1&revision=' + 'a'.repeat(64));
  assert.equal(organic.validateOrganicSnapshot(loaded, s), loaded);
});

test('organic loading rejects changed domain, evidence revision, identity and total point count', async () => {
  const pins = [organicPin('one', 0), organicPin('two', 1)], s = organicScan('one', pins);
  for (const change of [{ domain: 'different.example' }, { revision: 'b'.repeat(64) }, { scanId: 'different-scan' }, { keyword: 'another keyword' }, { totalPoints: 3 }, { targetType: 'maps' }]) {
    let requestNumber = 0;
    await assert.rejects(organic.loadOrganicPages(s, 'https://example.test/organic', async () => ok(requestNumber++ === 0 ? organicPage(s, pins.slice(0, 1), 0, 1) : organicPage(s, pins.slice(1), 1, null, change))), /changed|metadata/);
  }
});

test('missing, duplicated, reordered-page and mismatched organic point evidence cannot masquerade as complete', async () => {
  const pins = [organicPin('one', 0), organicPin('two', 1)], s = organicScan('one', pins);
  await assert.rejects(organic.loadOrganicPages(s, '/organic', async () => ok(organicPage(s, [pins[0]], 0, null))), /Incomplete organic results/);
  await assert.rejects(organic.loadOrganicPages(s, '/organic', async () => ok(organicPage(s, [pins[0], pins[0]], 0, null))), /Repeated organic point/);
  await assert.rejects(organic.loadOrganicPages(s, '/organic', async () => ok(organicPage(s, [pins[0]], 0, 0))), /continuation/);
  await assert.rejects(organic.loadOrganicPages(s, '/organic', async () => ok(organicPage(s, [pins[0]], 1, null))), /continuation/);
  await assert.rejects(organic.loadOrganicPages(s, '/organic', async () => ok(organicPage(s, [pins[0], { ...pins[1], id: 'unrelated-point' }], 0, null))), /points changed/);
  const partial = { ...organicPage(s, [pins[0]], 0, null), complete: true };
  assert.throws(() => organic.validateOrganicSnapshot(partial, s), /Incomplete organic results/);
});

test('organic metrics keep no capture, no domain and observed absence separate without inventing ranks', async () => {
  const pins = [organicPin('one', 0, { foundAt: 1 }), organicPin('two', 1, { foundAt: 3, depth: 5 }), organicPin('three', 2), organicPin('four', 3, { state: 'unreadable' }), organicPin('five', 4, { state: 'unsupported' })];
  const s = organicScan('one', pins), snapshot = await organic.loadOrganicPages(s, '/organic', async () => ok(organicPage(s, pins, 0, null)));
  assert.deepEqual(organic.organicSummary(snapshot), { total: 5, captured: 3, found: 2, notFound: 1, unavailable: 2, average: 2, best: 1, minDepth: 3, maxDepth: 5, assessed: 3 });
  const unknownPins = [organicPin('unknown', 0, { state: 'not_captured' })], unknown = organicScan('unknown', unknownPins);
  const summaryUnknown = organic.organicSummary(await organic.loadOrganicPages(unknown, '/organic', async () => ok(organicPage(unknown, unknownPins, 0, null))));
  assert.equal(summaryUnknown.assessed, 0); assert.equal(summaryUnknown.average, null); assert.equal(summaryUnknown.best, null); assert.equal(summaryUnknown.notFound, 0); assert.equal(summaryUnknown.unavailable, 1);
  const missingPins = [organicPin('missing', 0, { domain: null })], missing = organicScan('missing', missingPins);
  const missingSnapshot = await organic.loadOrganicPages(missing, '/organic', async () => ok(organicPage(missing, missingPins, 0, null, { domain: null, domainSource: 'missing' })));
  const missingSummary = organic.organicSummary(missingSnapshot);
  assert.equal(missingSummary.captured, 1); assert.equal(missingSummary.assessed, 0); assert.equal(missingSummary.average, null); assert.equal(missingSummary.unavailable, 1);
});

test('tracked-domain positions must be supported by the captured unpaid result list', async () => {
  const p = organicPin('one', 0), s = organicScan('one', [p]);
  const unsupportedRank = { ...p, target: { ...p.target, status: 'found', position: 2 } };
  await assert.rejects(organic.loadOrganicPages(s, '/organic', async () => ok(organicPage(s, [unsupportedRank], 0, null))), /does not match/);
  const fakeDepth = { ...p, organic: { ...p.organic, depth: 10 } };
  await assert.rejects(organic.loadOrganicPages(s, '/organic', async () => ok(organicPage(s, [fakeDepth], 0, null))), /Incomplete organic capture/);
  const emptyPin = organicPin('empty', 0, { depth: 0 }), empty = organicScan('empty', [emptyPin]);
  const snapshot = await organic.loadOrganicPages(empty, '/organic', async () => ok(organicPage(empty, [emptyPin], 0, null)));
  assert.equal(organic.organicSummary(snapshot).assessed, 0);
  assert.equal(organic.organicSummary(snapshot).unavailable, 1);
});

test('organic cohort loading uses at most two concurrent requests and keeps each scan’s pages sequential', async () => {
  const pinsByScan = new Map(Array.from({ length: 5 }, (_, i) => [String(i), [organicPin('a' + i, 0), organicPin('b' + i, 1)]]));
  const scans = [...pinsByScan].map(([id, pins]) => organicScan(id, pins));
  let active = 0, peak = 0;
  const pagesByScan = new Map<string, number[]>(), completeEvents: string[] = [];
  const result = await organic.loadOrganicCohorts(scans, async (address: string) => {
    active++; peak = Math.max(peak, active);
    const url = new URL(address), id = url.pathname.split('/')[3].replace('approved-', ''), page = Number(url.searchParams.get('page'));
    const previous = pagesByScan.get(id) || []; previous.push(page); pagesByScan.set(id, previous);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    const scan = scans.find((s) => s.id === id)!;
    return ok(organicPage(scan, [pinsByScan.get(id)![page]], page, page === 0 ? 1 : null));
  }, 'https://example.test', (event: any) => { if (event.type === 'loaded') completeEvents.push(event.scanId); });
  assert.equal(peak, 2); assert.equal(result.results.size, 5); assert.equal(result.errors.size, 0); assert.equal(completeEvents.length, 5);
  for (const pages of pagesByScan.values()) assert.deepEqual(pages, [0, 1]);
});

test('a failed organic continuation never publishes a partial snapshot and does not block other cohorts', async () => {
  const pins = [organicPin('one', 0), organicPin('two', 1)], failed = organicScan('failed', pins), good = organicScan('good', [pins[0]]);
  const events: any[] = [];
  const result = await organic.loadOrganicCohorts([failed, good], async (address: string) => {
    const url = new URL(address), bad = url.pathname.includes('failed'), page = Number(url.searchParams.get('page'));
    if (bad && page === 1) return { ok: false, status: 503 };
    return ok(organicPage(bad ? failed : good, [pins[0]], page, bad ? 1 : null));
  }, 'https://example.test', (event: any) => events.push(event));
  assert.deepEqual([...result.results.keys()], ['good']);
  assert.equal(result.errors.has('failed'), true);
  assert.equal(events.some((event) => event.type === 'loaded' && event.scanId === 'failed'), false);
});

test('offline organic data is saved with existing authorization paths, and its loader makes no network calls', async () => {
  const pins = [organicPin('one', 0, { foundAt: 2 })], s = organicScan('saved', pins, { link: '/scans/private-scan' });
  const snapshot = { ...organicPage(s, pins, 0, null), complete: true };
  const saved = offlineReportData({ scans: [s], organic: { v: 1, scans: [snapshot] } }, 'https://www.stakeoutsearch.com');
  assert.deepEqual(saved.organic.scans, [snapshot]);
  assert.equal(organic.validateOrganicSnapshot(saved.organic.scans[0], saved.scans[0]), snapshot);
  assert.equal(pointEvidenceLink(saved.scans[0].link, 'one'), 'https://www.stakeoutsearch.com/scans/private-scan?pin=one&tab=evidence');
  let calls = 0;
  await assert.rejects(organic.loadOrganicCohorts([s], async () => { calls++; }, 'file:///Downloads/report.html', () => {}, true), /saved copy/);
  assert.equal(calls, 0);
});

test('organic result display links require explicit HTTP URLs; display domains and breadcrumbs stay plaintext', () => {
  assert.equal(organic.organicExplicitUrl('https://client.example/services?x=1'), 'https://client.example/services?x=1');
  for (const value of ['client.example', 'client.example › services', 'https://client.example › services', 'javascript:alert(1)', '//client.example', 'https://user:pass@client.example']) assert.equal(organic.organicExplicitUrl(value), null);
});

test('organic CSV exports only complete loaded grids and leaves unknown positions blank with explicit states', () => {
  const pins = [organicPin('one', 0, { foundAt: 2 }), organicPin('two', 1, { state: 'unreadable' })], s = organicScan('loaded', pins), absent = organicScan('not-loaded', pins);
  const snapshots = new Map([[s.id, { ...organicPage(s, pins, 0, null), complete: true }]]);
  const csv = organic.organicCsv([s, absent], snapshots, pointEvidenceLink, 'https://www.stakeoutsearch.com');
  assert.equal(csv.split('\n').length, 3);
  assert.match(csv, /"unreadable","unavailable","",""/);
  assert.match(csv, /"captured","found","2","3"/);
  assert.match(csv, /https:\/\/www.stakeoutsearch.com\/share\/approved-loaded\?pin=one&tab=evidence/);
  assert.equal(csv.includes('not-loaded'), false);
});

const momentumHelpers=new Function(block('visibility-momentum')+'\nreturn {momentumEndpoint,momentumRows,momentumSegments,momentumPath};')();
test('visibility moves heavy tables below intelligence and preserves collapsed details and print expansion',()=>{
 assert.ok(html.indexOf('id="coverage"')<html.indexOf('id="momentum"'));
 assert.ok(html.indexOf('id="momentum"')<html.indexOf('id="comps"'));
 assert.ok(html.indexOf('id="actions"')<html.indexOf('<details id="keywords"'));
 assert.ok(html.indexOf('<details id="keywords"')<html.indexOf('<details id="organic"'));
 assert.ok(html.indexOf('<details id="organic"')<html.indexOf('id="history"'));
 assert.match(html,/<details id="keywords" class="card vr-detail" data-needs-data>/);
 assert.match(html,/<details id="organic" class="card vr-detail" data-needs-data/);
 assert.ok(html.includes('printState.detailOpen'));
});
test('momentum endpoint follows the authorized source path and cannot switch share to private scan',()=>{
 const o='https://stakeoutsearch.com';
 assert.equal(momentumHelpers.momentumEndpoint('/share/abc',o,true),'/api/share/abc/momentum');
 assert.equal(momentumHelpers.momentumEndpoint('/scans/abc',o,false),'/api/scans/abc/momentum');
 assert.equal(momentumHelpers.momentumEndpoint('/scans/abc',o,true),null);
 assert.equal(momentumHelpers.momentumEndpoint('/share/abc',o,false),null);
 assert.equal(momentumHelpers.momentumEndpoint('https://other.test/share/abc',o,true),null);
});
test('momentum paths preserve measured zero and split unknown history',()=>{
 const a={x:0,y:100},b={x:5,y:0},c={x:10,y:70};assert.deepEqual(momentumHelpers.momentumSegments([a,b,null,c]),[[a,b],[c]]);assert.equal(momentumHelpers.momentumPath([c]),'M10,70');
});
