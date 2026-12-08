import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildOfficeScanSnapshot, validateOfficeSnapshot, type OfficePinInput, type OfficeScanInput, type OfficeScanSnapshot } from '../packages/core/officeAnalysis';
import { buildOfficeAdvancedReport, buildOfficeAdvancedSnapshot, collectOfficeMapObservations, validateOfficeAdvancedSnapshot, type OfficeAdvancedSnapshot } from '../packages/core/officeAdvancedSpecialists';
import { officeReportingPeriod, officeSpecialistReportHtml, officeSpecialistReportMarkdown, type OfficeReportingSnapshot } from '../packages/core/officeReporting';
import { buildOfficeSpecialistReport, specialistWorkflow, validateOfficeSpecialistInput, validOfficeSpecialistReport, type OfficeSpecialistInput } from '../packages/core/officeSpecialists';
import { OFFICE_ADVANCED_SPECIALISTS, officeSpecialistForWorkflow, officeSpecialistLabel, type OfficeAdvancedSpecialist, type OfficeSpecialistReport } from '../packages/core/officeSpecialistTypes';

const capturedAt = '2026-12-08T16:00:00.000Z';
const account = 'account-1';
const subject = 'Example Plumbing';
const presence = (overrides: Record<string, unknown> = {}) => ({ status: 'parsed', named: false, featured: null, listingCitedAsSource: false, websiteCited: false, citedSites: [], ...overrides });
const pin = (index: number, overrides: Partial<OfficePinInput> = {}): OfficePinInput => ({
  id: 'pin-' + index, scanId: 'scan-current', rowIdx: Math.floor(index / 3), colIdx: index % 3,
  lat: 28 + Math.floor(index / 3) / 100, lng: -82 + index % 3 / 100, city: 'Lakeland',
  status: 'COMPLETED', rankFound: 1, hasAiOverview: true, insights: { ai: { presence: presence({ named: true, websiteCited: 'verified' }) } },
  verifiedCapturedAt: '2026-12-05T12:05:00Z', evidenceSha256: 'a'.repeat(64),
  videoUrl: `scans/scan-current/pin_${index}/recording.mp4`, dumpsTarUrl: `scans/scan-current/pin_${index}/raw.tar.gz`,
  ...overrides,
});
const rawScan = (pins: OfficePinInput[] = [pin(0)], overrides: Partial<OfficeScanInput> = {}): OfficeScanInput => ({
  id: 'scan-current', userId: account, keyword: 'plumber near me', targetBusiness: subject, targetType: 'mobile_chrome', status: 'COMPLETED',
  targetPlaceId: 'place-1', targetDomain: 'example.test', totalPins: pins.length, gridSize: 3, spacingKm: 1,
  centerLat: 28, centerLng: -82, trackAiOverviews: true, network: 'mobile', phoneModel: 'Galaxy S23', ispMode: 'any', isps: [],
  createdAt: '2026-12-05T12:00:00Z', completedAt: '2026-12-05T12:10:00Z', pins, ...overrides,
});
const freeze = (scan: OfficeScanInput) => buildOfficeScanSnapshot(scan, capturedAt);
const reporting = (overrides: Partial<OfficeReportingSnapshot> = {}): OfficeReportingSnapshot => ({
  schemaVersion: 1, specialist: 'reporting', userId: account, capturedAt, subject, scanId: 'scan-current', profileId: null, locationId: null, placeId: 'place-1', website: 'https://example.test/',
  period: officeReportingPeriod({ from: '2026-12-02', to: '2026-12-04' }, new Date(capturedAt)),
  sources: [
    { id: 'gsc', label: 'Search Console', kind: 'gsc', status: 'available', capturedAt, scope: 'sc-domain:example.test', note: 'Recorded property scope.' },
    { id: 'ga4', label: 'Analytics', kind: 'ga4', status: 'available', capturedAt, scope: 'properties/123', note: 'Explicitly selected property.' },
  ],
  metrics: [
    { id: 'gsc.clicks', label: 'Organic search clicks', value: 0, previous: 0, unit: 'count', note: 'Actual zero observations.', sourceIds: ['gsc'] },
    { id: 'ga4.sessions', label: 'Sessions', value: 20, previous: 10, unit: 'count', note: 'Recorded sessions.', sourceIds: ['ga4'] },
    { id: 'ga4.engagedSessions', label: 'Engaged sessions', value: 5, previous: 4, unit: 'count', note: 'Recorded engagement.', sourceIds: ['ga4'] },
    { id: 'ga4.keyEvents', label: 'Key-event occurrences', value: 200, previous: 90, unit: 'count', note: 'Occurrences, not leads.', sourceIds: ['ga4'] },
    { id: 'ga4.sessionKeyEventRate', label: 'Native session key-event rate', value: 10, previous: 8, unit: 'percent', note: 'Google native ratio multiplied by 100.', sourceIds: ['ga4'] },
  ],
  tables: [
    { id: 'gsc-pages', title: 'Search pages', columns: [{ key: 'page', label: 'Page' }], rows: [{ page: '/services', clicks: 0, previous: null, impressions: 50, position: 4 }], sourceIds: ['gsc'] },
    { id: 'gsc-daily', title: 'Daily search', columns: [{ key: 'date', label: 'Date' }], rows: [
      { date: '2026-12-02', previousDate: '2026-11-29', clicks: 0, previousClicks: 0, impressions: 10, previousImpressions: 8 },
      { date: '2026-12-03', previousDate: '2026-11-30', clicks: null, previousClicks: 0, impressions: null, previousImpressions: 10 },
      { date: '2026-12-04', previousDate: '2026-12-01', clicks: 0, previousClicks: null, impressions: 20, previousImpressions: null },
    ], sourceIds: ['gsc'] },
    { id: 'ga4-pages', title: 'Landing pages', columns: [{ key: 'name', label: 'Page' }], rows: [{ name: '/services', sessions: 20, previous: 10, engaged: 5, previousEngaged: 4, keyEvents: 200, previousKeyEvents: 90, sessionKeyEventRate: 10, previousSessionKeyEventRate: 8 }], sourceIds: ['ga4'] },
    { id: 'ga4-channels', title: 'Channels', columns: [{ key: 'name', label: 'Channel' }], rows: [{ name: 'Organic Search', sessions: 20, previous: 10, engaged: 5, keyEvents: 200, sessionKeyEventRate: 10 }], sourceIds: ['ga4'] },
    { id: 'ga4-events', title: 'Events', columns: [{ key: 'name', label: 'Event' }], rows: [{ name: 'scroll', count: 500, previous: 300, keyEvents: 200 }], sourceIds: ['ga4'] },
  ], limitations: [], ...overrides,
});

function advanced(role: OfficeAdvancedSpecialist, overrides: Partial<Omit<OfficeAdvancedSnapshot, 'hash'>> = {}): OfficeAdvancedSnapshot {
  const current = freeze(rawScan());
  return buildOfficeAdvancedSnapshot({ schemaVersion: 1, specialist: role, userId: account, subject, capturedAt,
    scanId: 'scan-current', profileId: null, locationId: null, placeId: 'place-1',
    ...(role === 'data-science' || role === 'conversion' ? { performance: reporting() } : { current }), ...overrides });
}
const input = (snapshot: OfficeAdvancedSnapshot): OfficeSpecialistInput => ({ kind: 'specialist', specialist: snapshot.specialist, userId: account, clientId: 'client-1', locationId: null, selectionHash: 'a'.repeat(64), snapshot });
const metric = (report: OfficeSpecialistReport, id: string) => report.metrics.find(item => item.id === id)!;
const table = (report: OfficeSpecialistReport, id: string) => report.tables.find(item => item.id === id)!;
const reordered = (value: unknown): unknown => Array.isArray(value) ? value.map(reordered) : value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reordered(item)])) : value;

test('the four new registry names dispatch distinct deterministic reports with no publishable drafts', () => {
  const workflows = ['data_scientist.v1', 'conversion_optimization.v1', 'ai_visibility_strategist.v1', 'map_onebox.v1'];
  const reports: OfficeSpecialistReport[] = [];
  for (const [index, role] of OFFICE_ADVANCED_SPECIALISTS.entries()) {
    const frozen = advanced(role), assignment = input(frozen), report = buildOfficeSpecialistReport(assignment);
    assert.equal(specialistWorkflow(role), workflows[index]);
    assert.equal(officeSpecialistForWorkflow(workflows[index]), role);
    assert.notEqual(officeSpecialistLabel(role), 'Visibility Analyst');
    assert.equal(validateOfficeSpecialistInput(assignment, account, workflows[index]), true);
    assert.equal(validOfficeSpecialistReport(report, role), true);
    assert.deepEqual(report, buildOfficeAdvancedReport(frozen));
    assert.equal(report.generatedAt, capturedAt);
    assert.deepEqual(report.drafts, []);
    reports.push(report);
  }
  assert.equal(new Set(reports.map(report => report.title)).size, 4);
  assert.equal(officeSpecialistForWorkflow('gbp_specialist.v1'), 'gbp');
  assert.equal(officeSpecialistForWorkflow('reporting_specialist.v1'), 'reporting');
  assert.equal(officeSpecialistForWorkflow('visibility_analyst.v1'), 'visibility');
});

test('advanced manifests bind ownership, workflow, selected source identities and the complete frozen content', () => {
  const original = advanced('data-science');
  for (const mutate of [
    (snapshot: OfficeAdvancedSnapshot) => { snapshot.userId = 'foreign-account'; },
    (snapshot: OfficeAdvancedSnapshot) => { snapshot.subject = 'Different business'; },
    (snapshot: OfficeAdvancedSnapshot) => { snapshot.performance!.metrics[0].value = 100; },
    (snapshot: OfficeAdvancedSnapshot) => { snapshot.specialist = 'conversion'; },
  ]) {
    const tampered = structuredClone(original); mutate(tampered);
    assert.equal(validateOfficeAdvancedSnapshot(tampered), false);
    assert.throws(() => buildOfficeAdvancedReport(tampered), /changed or is invalid/);
  }
  assert.equal(validateOfficeSpecialistInput({ ...input(original), specialist: 'conversion' }, account, specialistWorkflow('conversion')), false);
  assert.equal(validateOfficeSpecialistInput(input(original), 'foreign-account', specialistWorkflow('data-science')), false);
  assert.equal(validateOfficeSpecialistInput(input(original), account, specialistWorkflow('reporting')), false);
  assert.throws(() => advanced('data-science', { performance: reporting({ userId: 'foreign-account' }) }), /invalid/);
  assert.throws(() => advanced('conversion', { performance: reporting({ scanId: 'other-scan' }) }), /invalid/);
  assert.throws(() => advanced('ai-visibility', { current: freeze(rawScan(undefined, { userId: 'foreign-account' })) }), /invalid/);
  assert.throws(() => advanced('maps-onebox', { placeId: 'different-place' }), /invalid/);
  assert.throws(() => advanced('maps-onebox', { subject: 'Different business' }), /invalid/);
  const identical = freeze(rawScan());
  assert.throws(() => advanced('ai-visibility', { current: identical, baseline: identical }), /invalid/);
  assert.throws(() => advanced('data-science', { performance: undefined }), /invalid/);
  assert.throws(() => advanced('ai-visibility', { current: undefined }), /invalid/);
  assert.throws(() => advanced('data-science', { accessToken: 'private' } as never), /invalid/);
  assert.throws(() => advanced('data-science', { performance: { ...reporting(), accessToken: 'private' } as never }), /invalid/);
});

test('advanced manifests remain detached and valid after JSONB property reordering', () => {
  const performance = reporting(), frozen = advanced('data-science', { performance });
  const report = buildOfficeAdvancedReport(frozen);
  performance.metrics[0].value = 999;
  assert.equal(frozen.performance!.metrics[0].value, 0);
  const fromDb = JSON.parse(JSON.stringify(reordered(frozen))) as OfficeAdvancedSnapshot;
  assert.equal(validateOfficeAdvancedSnapshot(fromDb), true);
  assert.deepEqual(buildOfficeAdvancedReport(fromDb), report);
});

test('Data Scientist retains observed zero, unknown prior rows, daily missingness and statistical limits', () => {
  const performance = reporting(); performance.metrics[1].previous = null;
  const report = buildOfficeAdvancedReport(advanced('data-science', { performance }));
  const changes = table(report, 'data-performance-changes').rows;
  const zero = changes.find(row => row.metric === 'Organic search clicks')!;
  assert.equal(zero.current, 0); assert.equal(zero.previous, 0); assert.equal(zero.change, 0); assert.equal(zero.relative, null);
  const sessions = changes.find(row => row.metric === 'Sessions')!;
  assert.equal(sessions.change, null);
  const page = table(report, 'data-recorded-drivers').rows.find(row => row.dimension === 'Search landing page')!;
  assert.equal(page.current, 0); assert.equal(page.previous, null); assert.equal(page.change, null);
  const daily = table(report, 'data-daily-variation').rows.find(row => row.metric === 'Search Console clicks')!;
  assert.equal(daily.expected, 3); assert.equal(daily.observed, 2); assert.equal(daily.paired, 1); assert.equal(daily.mean, 0);
  assert.equal(report.hasGaps, true);
  assert.ok(report.limitations.some(note => /No significance test/.test(note)));
  assert.ok(report.limitations.some(note => /not added together as leads/.test(note)));
  assert.ok(!JSON.stringify(report).includes('Infinity'));
});

test('duplicate or incorrectly paired daily rows cannot become authoritative time-series evidence', () => {
  const duplicate = reporting(); const daily = duplicate.tables.find(item => item.id === 'gsc-daily')!;
  daily.rows.push({ ...daily.rows[0] });
  assert.throws(() => advanced('data-science', { performance: duplicate }), /invalid/);
  const misaligned = reporting(); misaligned.tables.find(item => item.id === 'gsc-daily')!.rows[0].previousDate = '2026-11-28';
  assert.throws(() => advanced('data-science', { performance: misaligned }), /invalid/);
  const outside = reporting(); outside.tables.find(item => item.id === 'gsc-daily')!.rows[0].date = '2026-12-01';
  assert.throws(() => advanced('data-science', { performance: outside }), /invalid/);
});

test('Data Scientist usable-source counts exclude empty partial sections and retain observed zero', () => {
  const performance = reporting();
  performance.sources.push({ id: 'gbp', label: 'GBP', kind: 'gbp', status: 'partial', capturedAt, note: 'No daily values returned.' });
  performance.metrics.push({ id: 'gbp.calls', label: 'Call interactions', value: null, previous: null, unit: 'count', sourceIds: ['gbp'], note: 'No observed values.' });
  const report = buildOfficeAdvancedReport(advanced('data-science', { performance }));
  assert.equal(metric(report, 'data.usableSources').value, 2, 'GSC observed zero counts, empty GBP does not');
  assert.match(report.summary, /2\/3 source sections returned usable readings/);
  performance.metrics.find(item => item.id === 'gbp.calls')!.value = 0;
  assert.equal(metric(buildOfficeAdvancedReport(advanced('data-science', { performance })), 'data.usableSources').value, 3);
});

test('CRO separates native session outcomes from repeat event intensity and proposes measurable experiments', () => {
  const report = buildOfficeAdvancedReport(advanced('conversion'));
  const page = table(report, 'conversion-pages').rows[0];
  assert.equal(page.eventIntensity, 10);
  assert.equal(page.sessionKeyEventRate, 10, 'native rate is used, not 200 occurrences / 20 sessions');
  assert.equal(metric(report, 'conversion.engagementRate').value, 25);
  assert.ok(String(table(report, 'conversion-event-audit').rows[0].review).includes('Broad interaction event'));
  const experiment = table(report, 'conversion-experiments').rows[0];
  assert.ok(String(experiment.primary).includes('event-specific'));
  assert.ok(String(experiment.decision).includes('minimum detectable effect'));
  assert.ok(report.findings.some(finding => finding.text.includes('not unique converting sessions or verified leads')));
  assert.ok(report.limitations.some(note => note.includes('not conversion probability')));
});

test('CRO never manufactures a conversion rate when native rates or denominators are missing', () => {
  const performance = reporting(); performance.metrics = performance.metrics.filter(item => item.id !== 'ga4.sessionKeyEventRate');
  for (const item of performance.tables.filter(item => ['ga4-pages', 'ga4-channels'].includes(item.id))) for (const row of item.rows) {
    delete row.sessionKeyEventRate; delete row.previousSessionKeyEventRate; row.sessions = 0; row.engaged = 0;
  }
  const report = buildOfficeAdvancedReport(advanced('conversion', { performance }));
  assert.equal(table(report, 'conversion-pages').rows[0].sessionKeyEventRate, null);
  assert.equal(table(report, 'conversion-pages').rows[0].eventIntensity, null);
  assert.equal(table(report, 'conversion-pages').rows[0].engagement, null);
  assert.ok(report.findings.some(finding => finding.text.includes('will not be substituted')));
  assert.equal(report.hasGaps, true);
});

test('AI visibility uses distinct known-outcome denominators and deduplicates source domains per pin', () => {
  const source = rawScan([
    pin(0, { insights: { ai: { presence: presence({ named: true, featured: { position: 1 }, listingCitedAsSource: {}, websiteCited: 'verified', citedSites: ['example.test', 'https://source.test/page', 'source.test'] }) } } }),
    pin(1, { insights: { ai: { presence: presence({ citedSites: ['source.test', 'unparseable citation label'] }) } } }),
    pin(2, { insights: { ai: { presence: presence({ named: null, featured: undefined, listingCitedAsSource: null, websiteCited: 'unverified' }) } } }),
    pin(3, { hasAiOverview: false, insights: { ai: { presence: presence({ status: 'no_overview' }) } } }),
    pin(4, { insights: { ai: { presence: presence({ status: 'unparsed' }) } } }),
    pin(5, { insights: {} }),
    pin(6, { status: 'FAILED', rankFound: null }),
  ], { status: 'PARTIAL' });
  const report = buildOfficeAdvancedReport(advanced('ai-visibility', { current: freeze(source) }));
  assert.equal(metric(report, 'ai.trigger').value, 83.33);
  for (const id of ['named', 'featured', 'listingCited', 'websiteCited']) assert.equal(metric(report, 'ai.' + id).value, 50, id);
  assert.equal(metric(report, 'ai.recordedDomains').value, 2);
  assert.equal(table(report, 'ai-citation-domains').rows.find(row => row.domain === 'source.test')!.pins, 2);
  assert.equal(report.evidence!.find(receipt => receipt.pinId === 'pin-2')!.websiteCited, null);
  const ownership = report.findings.find(finding => finding.id === 'ai-ownership')!;
  assert.deepEqual(ownership.evidenceIds, [report.evidence!.find(receipt => receipt.pinId === 'pin-2')!.id]);
  assert.ok(report.limitations.some(note => note.includes('not recognizable domains')));
  assert.equal(validOfficeSpecialistReport(report, 'ai-visibility'), true);
});

test('legacy or unread AI cannot create fabricated zero detail metrics or a domain-citation claim', () => {
  const current = freeze(rawScan([pin(0, { insights: {}, targetCitedInAi: true })]));
  const report = buildOfficeAdvancedReport(advanced('ai-visibility', { current }));
  assert.equal(metric(report, 'ai.trigger').value, 100);
  for (const id of ['named', 'featured', 'listingCited', 'websiteCited', 'recordedDomains']) assert.equal(metric(report, 'ai.' + id).value, null, id);
  assert.ok(report.summary.includes('No parsed citation-domain data is available'));
  assert.equal(report.hasGaps, true);
});

function baselineFor(source: OfficeScanInput, overrides: Partial<OfficeScanInput> = {}): OfficeScanSnapshot {
  return freeze({ ...source, id: 'scan-baseline', createdAt: '2026-12-01T12:00:00Z', completedAt: '2026-12-01T12:10:00Z',
    pins: source.pins.map(pin => ({ ...pin, id: 'old-' + pin.id, scanId: 'scan-baseline', videoUrl: null, dumpsTarUrl: null })), ...overrides });
}

test('AI comparisons use matched known-outcome points and reject incompatible baseline claims', () => {
  const source = rawScan([pin(0), pin(1)]);
  const baselineSource = { ...source, pins: source.pins.map((point, index) => ({ ...point, insights: { ai: { presence: presence({ named: index ? null : false }) } } })) };
  const current = freeze(source), baseline = baselineFor(baselineSource);
  const report = buildOfficeAdvancedReport(advanced('ai-visibility', { current, baseline }));
  const named = table(report, 'ai-matched-comparison').rows.find(row => row.signal === 'Business named in answer')!;
  assert.equal(named.pairs, 1); assert.equal(named.current, 1); assert.equal(named.previous, 0); assert.equal(named.change, 100);
  const mismatch = buildOfficeAdvancedReport(advanced('ai-visibility', { current, baseline: baselineFor(source, { keyword: 'electrician near me' }) }));
  assert.equal(mismatch.tables.some(item => item.id === 'ai-matched-comparison'), false);
  assert.ok(mismatch.limitations.some(note => note.includes('not comparable')));
  assert.throws(() => advanced('ai-visibility', { current, baseline: baselineFor(source, { userId: 'foreign-account' }) }), /invalid/);
});

test('an ordinary rank-one result never becomes an observed OneBox panel', () => {
  const source = rawScan([pin(0)]), current = freeze(source);
  const observations = collectOfficeMapObservations(current, source.pins);
  assert.deepEqual(observations.map(item => [item.format, item.oneBox]), [['unknown', null]]);
  const report = buildOfficeAdvancedReport(advanced('maps-onebox', { current, mapObservations: observations }));
  assert.equal(metric(report, 'maps.localTop3').value, 100);
  assert.equal(metric(report, 'maps.oneboxObserved').value, null);
  assert.equal(metric(report, 'maps.oneboxTarget').value, null);
  assert.equal(metric(report, 'maps.oneboxShare').value, null);
  assert.ok(report.summary.includes('OneBox occurrence is unavailable'));
  assert.equal(report.findings.some(finding => finding.id === 'maps-explicit-onebox'), false);
});

test('explicit map packs, finder lists, single-business wins/losses, no-local and failed results remain distinct', () => {
  const source = rawScan([
    pin(0, { proxyMeta: { finderShown: false, rankFrom: 'map_pack' } }),
    pin(1, { rankFound: 2, proxyMeta: { finderShown: true } }),
    pin(2, { proxyMeta: { finderShown: false, rankFrom: 'single_business' } }),
    pin(3, { rankFound: null, proxyMeta: { finderShown: false, rankFrom: 'single_business' } }),
    pin(4, { rankFound: 4, proxyMeta: { finderShown: false, rankFrom: 'ai_overview_list' } }),
    pin(5, { status: 'FAILED', rankFound: null }),
  ], { status: 'PARTIAL' });
  const current = freeze(source), observations = collectOfficeMapObservations(current, source.pins);
  assert.equal(current.pins[2].resultFormat, 'single_business'); assert.equal(current.pins[2].oneBox, 'won');
  assert.equal(current.pins[3].oneBox, 'other'); assert.equal(current.pins[4].rank, null);
  const report = buildOfficeAdvancedReport(advanced('maps-onebox', { current, mapObservations: observations }));
  assert.equal(metric(report, 'maps.localTop3').value, 100);
  assert.equal(metric(report, 'maps.packPresence').value, 100);
  assert.equal(metric(report, 'maps.oneboxObserved').value, 2);
  assert.equal(metric(report, 'maps.oneboxTarget').value, 1);
  assert.equal(metric(report, 'maps.oneboxShare').value, 50);
  assert.equal(table(report, 'maps-rank-distribution').rows.reduce((sum, row) => sum + Number(row.points), 0), 6);
  assert.equal(table(report, 'maps-rank-distribution').rows.find(row => row.outcome === 'Rank 1')!.points, 1);
  assert.equal(table(report, 'maps-rank-distribution').rows.find(row => row.outcome === 'OneBox: another business')!.points, 1);
  assert.ok(report.findings.find(finding => finding.id === 'maps-explicit-onebox')!.evidenceIds!.includes(current.pins[2].id));
  assert.ok(report.limitations.some(note => note.includes('service-area boundaries')));
});

test('map observations cannot be rebound to foreign pins, fabricated formats or changed raw captures', () => {
  const source = rawScan([pin(0, { proxyMeta: { finderShown: false, rankFrom: 'map_pack' } })]), current = freeze(source);
  const mapObservations = collectOfficeMapObservations(current, source.pins);
  assert.throws(() => advanced('maps-onebox', { current, mapObservations: [{ ...mapObservations[0], evidenceId: 'foreign-receipt' }] }), /invalid/);
  assert.throws(() => advanced('maps-onebox', { current, mapObservations: [{ ...mapObservations[0], format: 'single_business', oneBox: 'won' }] }), /invalid/);
  assert.throws(() => collectOfficeMapObservations(current, [{ ...source.pins[0], id: 'foreign-pin' }]), /selected frozen scan/);
  assert.throws(() => collectOfficeMapObservations(current, [{ ...source.pins[0], proxyMeta: { finderShown: false, rankFrom: 'single_business' } }]), /result format changed/);
  assert.throws(() => collectOfficeMapObservations(current, [{ ...source.pins[0], rankFound: 9 }]), /capture changed/);
});

test('legacy frozen hashes remain valid without the newly optional format fields', () => {
  const current = freeze(rawScan());
  const { id: _id, hash: _hash, frozenAt, ...content } = current;
  const legacyPins = content.pins.map(point => { const { resultFormat: _format, oneBox: _oneBox, ...old } = point; return { ...old, id: '' }; });
  const canonical = JSON.stringify({ ...content, pins: legacyPins }, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  const hash = createHash('sha256').update(canonical).digest('hex'), id = 'snapshot_' + hash;
  const legacy: OfficeScanSnapshot = { ...content, frozenAt, hash, id, pins: legacyPins.map(point => ({ ...point, id: id + ':' + point.pinId })) };
  assert.equal(validateOfficeSnapshot(legacy), true);
  const report = buildOfficeAdvancedReport(advanced('maps-onebox', { current: legacy }));
  assert.equal(metric(report, 'maps.oneboxObserved').value, null);
});

test('every report citation resolves, pin references are public projections, and forged evidence is rejected', () => {
  for (const role of OFFICE_ADVANCED_SPECIALISTS) {
    const report = buildOfficeAdvancedReport(advanced(role));
    const sources = new Set(report.sources.map(source => source.id));
    for (const item of [...report.metrics, ...report.findings, ...report.tables]) {
      assert.ok(item.sourceIds.length > 0);
      assert.ok(item.sourceIds.every(id => sources.has(id)));
    }
    const text = JSON.stringify(report);
    assert.ok(!text.includes('raw.tar.gz')); assert.ok(!text.includes('recording.mp4'));
    assert.ok(!text.includes('videoKey')); assert.ok(!text.includes('artifacts'));
    const fabricated = structuredClone(report); fabricated.findings[0].evidenceIds = ['foreign-pin'];
    assert.equal(validOfficeSpecialistReport(fabricated, role), false);
    const publish = structuredClone(report); publish.drafts = [{ id: 'unsafe' } as never];
    assert.equal(validOfficeSpecialistReport(publish, role), false);
  }
});

test('large legal grids keep report tables bounded while retaining every frozen public receipt', () => {
  const source = rawScan(Array.from({ length: 225 }, (_, index) => pin(index, { rowIdx: Math.floor(index / 15), colIdx: index % 15, lat: 28 + Math.floor(index / 15) / 100, lng: -82 + index % 15 / 100 })), { gridSize: 15 });
  const report = buildOfficeAdvancedReport(advanced('ai-visibility', { current: freeze(source) }));
  assert.equal(report.evidence!.length, 225);
  assert.ok(report.tables.every(item => item.rows.length <= 100));
  assert.ok(report.findings.length <= 100 && report.metrics.length <= 100 && report.sources.length <= 100);
  assert.equal(validOfficeSpecialistReport(report, 'ai-visibility'), true);
});

test('all four specialist exports identify their role and retain metric, finding and table source references', () => {
  for (const role of OFFICE_ADVANCED_SPECIALISTS) {
    const report = buildOfficeAdvancedReport(advanced(role));
    const html = officeSpecialistReportHtml(report), markdown = officeSpecialistReportMarkdown(report);
    assert.ok(html.includes(officeSpecialistLabel(role).toUpperCase().replace(/&/g, '&amp;')));
    assert.ok(markdown.includes('Specialist: ' + officeSpecialistLabel(role)));
    assert.ok(html.includes('<th>Sources</th>'));
    assert.ok(markdown.includes('| Coverage and meaning | Sources |'));
    assert.ok(markdown.includes('\n## Performance scorecard\n'), 'Markdown keeps actual newlines');
    for (const source of report.sources) {
      assert.ok(html.includes('Source ID: ' + source.id));
      assert.ok(markdown.includes('Source ID: ' + source.id));
    }
    for (const finding of report.findings) for (const id of finding.evidenceIds ?? []) {
      assert.ok(html.includes(id)); assert.ok(markdown.includes(id.replace(/_/g, '\\_')));
    }
  }
});

test('exports include every current and baseline receipt beyond bounded summary tables without private locators', () => {
  const source = rawScan(Array.from({ length: 225 }, (_, index) => pin(index, { rowIdx: Math.floor(index / 15), colIdx: index % 15, lat: 28 + Math.floor(index / 15) / 100, lng: -82 + index % 15 / 100 })), { gridSize: 15 });
  const current = freeze(source), baseline = baselineFor(source);
  const report = buildOfficeAdvancedReport(advanced('ai-visibility', { current, baseline }));
  const html = officeSpecialistReportHtml(report), markdown = officeSpecialistReportMarkdown(report);
  assert.equal(report.evidence!.length, 450);
  assert.equal((html.match(/<article id="receipt-/g) ?? []).length, 450);
  assert.equal((markdown.match(/\| Frozen evidence ID \|/g) ?? []).length, 450);
  for (const receipt of report.evidence!) {
    assert.ok(html.includes(receipt.id)); assert.ok(markdown.includes(receipt.id.replace(/_/g, '\\_')));
  }
  assert.ok(html.includes('Current · Pin')); assert.ok(html.includes('Baseline · Pin'));
  assert.ok(html.includes('scan-current')); assert.ok(html.includes('scan-baseline'));
  assert.ok(markdown.includes('https://www.stakeoutsearch.com/scans/scan-current'));
  assert.ok(!/raw\.tar\.gz|recording\.mp4|videoKey|rawEvidenceKey/.test(html + markdown));
});

test('exported receipt text and links cannot introduce executable HTML, Markdown images or unsafe destinations', () => {
  const source = rawScan([pin(0, { aiOverviewText: '<script>alert(1)</script> ![image](https://tracking.test/pixel)',
    topCompetitors: ['<svg onload=alert(1)>'], insights: { ai: { presence: presence({ citedSites: ['<img src=x onerror=alert(1)>'] }) } } })]);
  const report = buildOfficeAdvancedReport(advanced('ai-visibility', { current: freeze(source) }));
  report.sources[0].href = 'javascript:alert(1)';
  const html = officeSpecialistReportHtml(report), markdown = officeSpecialistReportMarkdown(report);
  assert.ok(html.includes('&lt;script&gt;')); assert.ok(html.includes('&lt;svg'));
  assert.ok(!/<script|<img|<svg|<iframe|href="javascript:/i.test(html));
  assert.ok(markdown.includes('\\!\\[image\\]\\(https://tracking.test/pixel\\)'));
  assert.ok(!markdown.includes('](javascript:'));
  report.sources[0].href = 'https://example.test/)[injected](javascript:alert(1))';
  const safe = officeSpecialistReportMarkdown(report);
  assert.ok(safe.includes('https://example.test/%29%5Binjected%5D%28javascript:alert%281%29%29'));
  assert.ok(!safe.includes(')[injected]('));
});
