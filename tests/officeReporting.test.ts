import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOfficeReportingReport, defaultOfficeReportingPeriod, officeReportingChange, officeReportingGaScope, officeReportingGscRequest, officeReportingPeriod, officeSpecialistReportHtml, officeSpecialistReportMarkdown, summarizeOfficeGbpDays, validateOfficeReportingSnapshot, type OfficeReportingSnapshot } from '../packages/core/officeReporting';
import { gaEventsRequest, gaRequest } from '../packages/core/googleExplore';

const now = new Date('2026-12-07T20:00:00.000Z');
const snapshot = (overrides: Partial<OfficeReportingSnapshot> = {}): OfficeReportingSnapshot => ({
  schemaVersion: 1, specialist: 'reporting', userId: 'account-1', capturedAt: now.toISOString(), subject: 'Example Dental', scanId: 'scan-1', profileId: null, locationId: null, placeId: null, website: 'https://example.com',
  period: defaultOfficeReportingPeriod(now),
  sources: [{ id: 'gsc', label: 'Google Search Console', kind: 'gsc', status: 'available', capturedAt: now.toISOString(), scope: 'sc-domain:example.com', note: 'Aggregate property totals.', href: 'https://search.google.com/search-console/' }],
  metrics: [{ id: 'gsc.clicks', label: 'Organic search clicks', value: 80, previous: 100, unit: 'count', note: 'Aggregate clicks.', sourceIds: ['gsc'] }],
  tables: [], limitations: [], ...overrides,
});

test('report periods are strict inclusive calendar windows with a real equal-length baseline', () => {
  assert.deepEqual(defaultOfficeReportingPeriod(now), { from: '2026-11-07', to: '2026-12-04', previousFrom: '2026-10-10', previousTo: '2026-11-06', days: 28 });
  assert.deepEqual(officeReportingPeriod({ from: '2024-02-29', to: '2024-03-01' }, new Date('2024-03-07T00:00:00Z')), { from: '2024-02-29', to: '2024-03-01', previousFrom: '2024-02-27', previousTo: '2024-02-28', days: 2 });
  for (const from of ['2026-02-29', '2026-02-31', '2026-13-01', '12/01/2026']) assert.throws(() => officeReportingPeriod({ from, to: '2026-12-01' }, now), /valid start/);
  assert.throws(() => officeReportingPeriod({ from: '2026-12-05', to: '2026-12-04' }, now), /follow/);
  assert.throws(() => officeReportingPeriod({ from: '2026-12-05', to: '2026-12-08' }, now), /future/);
  assert.throws(() => officeReportingPeriod({ from: '2026-08-01', to: '2026-12-01' }, now), /92 days/);
  assert.throws(() => officeReportingPeriod({ from: '2025-08-01', to: '2025-08-30' }, now), /history/);
});

test('zero baselines and unavailable values never become infinite or invented growth', () => {
  assert.deepEqual(officeReportingChange(10, 0), { absolute: 10, percent: null });
  assert.deepEqual(officeReportingChange(0, 10), { absolute: -10, percent: -100 });
  assert.deepEqual(officeReportingChange(null, 10), { absolute: null, percent: null });
  const s = snapshot(); s.metrics[0].previous = 0;
  const r = buildOfficeReportingReport(s);
  assert.ok(r.findings[0].text.includes('zero baseline'));
  assert.ok(!/Infinity|100%/.test(r.summary));
});

test('GBP missing dates and missing metrics are distinct from observed zero', () => {
  const period = officeReportingPeriod({ from: '2026-12-03', to: '2026-12-04' }, now);
  const r = summarizeOfficeGbpDays([
    { date: '2026-12-01', call_clicks: 3, website_clicks: 4 },
    { date: '2026-12-02', call_clicks: 2, website_clicks: 4 },
    { date: '2026-12-03', call_clicks: 0, website_clicks: 1 },
    { date: '2026-12-04', website_clicks: 0 },
  ], period);
  assert.equal(r.metrics.find(m => m.id === 'gbp.calls')!.value, 0);
  assert.equal(r.metrics.find(m => m.id === 'gbp.calls')!.previous, null, 'missing current call day suppresses false decline');
  assert.equal(r.metrics.find(m => m.id === 'gbp.websiteClicks')!.previous, 8);
  assert.equal(r.metrics.find(m => m.id === 'gbp.websiteClicks')!.value, 1);
  assert.equal(r.metrics.find(m => m.id === 'gbp.directions')!.value, null);
  assert.deepEqual(r.coverage.calls, { current: 1, previous: 2, expected: 2 });
  assert.equal(r.complete, false);
});

test('GBP repeated dates do not inflate totals and incomplete impression components do not invent views', () => {
  const period = officeReportingPeriod({ from: '2026-12-04', to: '2026-12-04' }, now);
  const r = summarizeOfficeGbpDays([
    { date: '2026-12-03', platform_stats: { call_clicks: 3 } },
    { date: '2026-12-04', platform_stats: { call_clicks: 5, business_impressions_mobile_maps: 10 } },
    { date: '2026-12-04', platform_stats: { call_clicks: 5, website_clicks: 2 } },
    { date: '2026-12-99', call_clicks: 900 },
    { date: '2026-12-05', call_clicks: 900 },
  ], period);
  assert.equal(r.metrics.find(m => m.id === 'gbp.calls')!.value, 5);
  assert.equal(r.metrics.find(m => m.id === 'gbp.calls')!.previous, 3);
  assert.equal(r.metrics.find(m => m.id === 'gbp.views')!.value, null);
  assert.equal(r.rows.length, 1);
});

test('reports preserve independent source failures and do not invent zero for unavailable sources', () => {
  const s = snapshot();
  s.sources.push({ id: 'ga4', label: 'Google Analytics 4', kind: 'ga4', status: 'not_selected', capturedAt: s.capturedAt, note: 'No property selected.' });
  const report = buildOfficeReportingReport(s);
  assert.equal(report.hasGaps, true);
  assert.equal(report.metrics.length, 1);
  assert.ok(report.summary.includes('1 of 2'));
  assert.ok(report.findings.some(f => f.id === 'source-coverage'));
  assert.equal(report.sources.find(source => source.id === 'ga4')!.status, 'not_selected');
});

test('usable source summaries count observed zero but exclude empty partial sections', () => {
  const s = snapshot(); s.metrics[0].value = 0;
  s.sources.push({ id: 'gbp', label: 'GBP', kind: 'gbp', status: 'partial', capturedAt: s.capturedAt, note: 'No daily values returned.' });
  s.metrics.push({ id: 'gbp.calls', label: 'Call interactions', value: null, previous: null, unit: 'count', sourceIds: ['gbp'], note: 'No observed values.' });
  const report = buildOfficeReportingReport(s);
  assert.match(report.summary, /1 of 2 source sections returned usable data/);
  s.metrics[1].value = 0;
  assert.match(buildOfficeReportingReport(s).summary, /2 of 2 source sections returned usable data/);
});

test('comparative findings require comparable numeric values and do not claim causes', () => {
  const report = buildOfficeReportingReport(snapshot());
  const finding = report.findings.find(f => f.id === 'change-gsc.clicks')!;
  assert.equal(finding.priority, 'high');
  assert.ok(finding.text.includes('-20%'));
  assert.ok(finding.text.includes('not evidence of its cause'));
  const missing = snapshot(); missing.metrics[0].previous = null;
  assert.ok(!buildOfficeReportingReport(missing).findings.some(f => f.id === 'change-gsc.clicks'));
});

test('snapshot validation rejects tampered periods, foreign source references, negative counts and missing anchors', () => {
  assert.equal(validateOfficeReportingSnapshot(snapshot()), true);
  const invalid: OfficeReportingSnapshot[] = [];
  const date = snapshot(); date.period.previousFrom = '2026-01-01'; invalid.push(date);
  const refs = snapshot(); refs.metrics[0].sourceIds = ['another-source']; invalid.push(refs);
  const count = snapshot(); count.metrics[0].value = -1; invalid.push(count);
  const nan = snapshot(); nan.metrics[0].value = Number.NaN; invalid.push(nan);
  const duplicate = snapshot(); duplicate.metrics.push({ ...duplicate.metrics[0] }); invalid.push(duplicate);
  const noAnchor = snapshot(); noAnchor.scanId = null; invalid.push(noAnchor);
  const unsafeLink = snapshot(); unsafeLink.sources[0].href = 'javascript:alert(1)'; invalid.push(unsafeLink);
  for (const item of invalid) { assert.equal(validateOfficeReportingSnapshot(item), false); assert.throws(() => buildOfficeReportingReport(item), /invalid/); }
});

test('GBP-only reports have a valid explicit anchor and input mutation cannot change a built report', () => {
  const s = snapshot({ scanId: null, profileId: 'profile-1', locationId: 'accounts/123/locations/456' });
  const report = buildOfficeReportingReport(s);
  s.metrics[0].value = 999; s.sources[0].note = 'Changed';
  assert.equal(report.metrics[0].value, 80);
  assert.equal(report.sources[0].note, 'Aggregate property totals.');
});

test('HTML export includes all source evidence, escapes untrusted text, and has no executable or remote assets', () => {
  const s = snapshot({ subject: 'Client <script>alert(1)</script>' });
  s.sources[0].note = '![remote image](https://outside.example/tracking.png)';
  s.tables.push({ id: 'queries', title: 'Searches <img src=x onerror=alert(1)>', columns: [{ key: 'q', label: 'Query' }], rows: [{ q: '<svg onload=alert(1)> & "hello"' }], sourceIds: ['gsc'] });
  const report = buildOfficeReportingReport(s);
  const html = officeSpecialistReportHtml(report);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;svg onload=alert(1)&gt;'));
  assert.ok(html.includes('Source ledger'));
  assert.ok(html.includes('sc-domain:example.com'));
  assert.ok(!/<script|<img|<svg|<iframe/i.test(html));
  assert.ok(!/javascript:/.test(html));
  const markdown = officeSpecialistReportMarkdown(report);
  assert.ok(markdown.includes('Coverage and limitations'));
  assert.ok(markdown.includes('&lt;script&gt;'));
  assert.ok(markdown.includes('\\!\\[remote image\\]\\(https://outside.example/tracking.png\\)'));
  assert.ok(markdown.includes('Current period: 2026-11-07 through 2026-12-04'));
});

test('percentage changes are presented as percentage points and source periods are retained', () => {
  const s = snapshot(); s.metrics.push({ id: 'gsc.ctr', label: 'Click-through rate', value: 5, previous: 4, unit: 'percent', note: 'Aggregate CTR.', sourceIds: ['gsc'] });
  const report = buildOfficeReportingReport(s), html = officeSpecialistReportHtml(report);
  assert.ok(html.includes('+1 percentage points'));
  assert.deepEqual(report.period, s.period);
  assert.ok(report.limitations.some(note => note.includes('must not be added together as leads')));
});

test('GSC exact-page scope survives query, page, and aggregate breakdowns', () => {
  const range = { from: '2026-11-01', to: '2026-11-28' };
  for (const dimension of ['query', 'page', null] as const) {
    const request = officeReportingGscRequest(range, 'https://example.com/locations/lakeland', dimension);
    const filters = request.dimensionFilterGroups![0].filters;
    assert.equal(filters.length, 1);
    assert.equal(filters[0].dimension, 'page');
    const pattern = new RegExp(filters[0].expression);
    assert.ok(pattern.test('https://www.example.com/locations/lakeland/'));
    assert.ok(!pattern.test('https://example.com/locations/tampa/'));
    assert.ok(!pattern.test('https://unrelated.example/locations/lakeland/'));
  }
  const longPage = 'https://example.com/' + 'a'.repeat(600) + '/contact';
  const request = officeReportingGscRequest(range, longPage, 'page');
  const pattern = new RegExp(request.dimensionFilterGroups![0].filters[0].expression);
  assert.ok(pattern.test(longPage), 'the selected page is not silently truncated');
  assert.ok(!pattern.test(longPage.slice(0, 500)));
});

test('GA4 exact-page scope also restricts hostname and preserves the original page restriction', () => {
  const request = gaRequest({ from: '2026-11-01', to: '2026-11-28' }, { website: 'https://example.com/contact', scope: 'page' }, null);
  const original = JSON.stringify(request);
  const scoped = officeReportingGaScope(request, 'https://example.com/contact');
  const expressions = (scoped.dimensionFilter as { andGroup: { expressions: { filter: { fieldName: string; stringFilter: { value: string } } }[] } }).andGroup.expressions;
  assert.equal(expressions[0].filter.fieldName, 'landingPage');
  assert.equal(expressions[1].filter.fieldName, 'hostName');
  assert.ok(new RegExp(expressions[1].filter.stringFilter.value).test('www.example.com'));
  assert.ok(!new RegExp(expressions[1].filter.stringFilter.value).test('example.com.evil.invalid'));
  assert.equal(JSON.stringify(request), original);
});

test('GA4 exact page paths keep their case in traffic and event reports without changing other filters', () => {
  const range = { from: '2026-11-01', to: '2026-11-28' };
  const filters = { website: 'https://example.com/Contact', scope: 'page', device: 'mobile' };
  for (const request of [gaRequest(range, filters, null), gaEventsRequest(range, filters)]) {
    const original = JSON.stringify(request);
    const scoped = officeReportingGaScope(request, filters.website);
    const findFilter = (value: unknown, field: string): { value: string; caseSensitive: boolean } | undefined => {
      if (!value || typeof value !== 'object') return undefined;
      const row = value as Record<string, unknown>;
      if (row.fieldName === field) return row.stringFilter as { value: string; caseSensitive: boolean };
      return Object.values(row).map(child => findFilter(child, field)).find(Boolean);
    };
    const page = findFilter(scoped.dimensionFilter, 'landingPage')!;
    const pattern = new RegExp(page.value, page.caseSensitive ? '' : 'i');
    assert.equal(page.caseSensitive, true);
    assert.ok(pattern.test('/Contact'));
    assert.ok(pattern.test('/Contact/'));
    assert.ok(!pattern.test('/contact'));
    assert.equal(findFilter(scoped.dimensionFilter, 'hostName')!.caseSensitive, false);
    assert.equal(findFilter(scoped.dimensionFilter, 'deviceCategory')!.value, 'mobile');
    assert.equal(JSON.stringify(request), original);
  }
});
