import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeOfficeSnapshot, buildOfficeScanSnapshot, validateOfficeAnalysis, validateOfficeSnapshot, type OfficePinInput, type OfficeScanInput } from '../packages/core/officeAnalysis';

const presence = (overrides: Record<string, unknown> = {}) => ({ v: 284, status: 'parsed', named: false, featured: null, listingCitedAsSource: false, listingInSources: null, websiteCited: false, citedSites: [], ...overrides });
const pin = (id: string, col: number, overrides: Partial<OfficePinInput> = {}): OfficePinInput => ({
  id, scanId: 'scan-current', rowIdx: 0, colIdx: col, lat: 28, lng: -82 + col / 100,
  city: 'Lakeland', status: 'COMPLETED', rankFound: 1, hasAiOverview: true,
  targetCitedInAi: true, insights: { ai: { presence: presence({ named: true, websiteCited: 'verified' }) } },
  evidenceSha256: 'a'.repeat(64), videoUrl: 'scans/scan-current/pin_0_' + col + '/abcdef/video.mp4',
  dumpsTarUrl: 'scans/scan-current/pin_0_' + col + '/abcdef/raw.tar.gz', metaJsonUrl: 'scans/scan-current/pin_0_' + col + '/abcdef/meta.json',
  aiOverviewText: 'Captured answer text', topCompetitors: ['Example Business', 'Another Business'],
  ...overrides,
});
const scan = (pins: OfficePinInput[] = [pin('pin-1', 0)], overrides: Partial<OfficeScanInput> = {}): OfficeScanInput => ({
  id: 'scan-current', userId: 'account-1', keyword: 'plumber near me', targetBusiness: 'Example Business', targetType: 'mobile_chrome',
  status: 'COMPLETED', totalPins: pins.length, gridSize: 3, spacingKm: 1.60934, centerLat: 28, centerLng: -82,
  trackAiOverviews: true, network: 'mobile', phoneModel: 'Galaxy S23 Ultra', ispMode: 'any', isps: [],
  createdAt: '2026-12-05T12:00:00.000Z', completedAt: '2026-12-05T12:10:00.000Z', pins, ...overrides,
});
const freeze = (s: OfficeScanInput) => buildOfficeScanSnapshot(s, '2026-12-07T15:00:00.000Z');
const metric = (report: ReturnType<typeof analyzeOfficeSnapshot>, key: string) => report.metrics.find((m) => m.key === key)!;

test('failed points, no-local-result points, unread AI, legacy flags, and unverified website matches have different denominators', () => {
  const source = scan([
    pin('parsed', 0),
    pin('failed', 1, { status: 'FAILED', rankFound: null }),
    pin('unread', 2, { rankFound: 4, insights: { ai: { presence: presence({ status: 'unparsed' }) } } }),
    pin('legacy', 3, { rankFound: null, insights: {}, targetCitedInAi: true }),
    pin('none', 4, { rankFound: null, hasAiOverview: false, insights: { ai: { presence: presence({ status: 'no_overview' }) } } }),
    pin('possible', 5, { proxyMeta: { finderShown: false, rankFrom: 'ai_overview_list' }, insights: { ai: { presence: presence({ websiteCited: 'unverified', named: false }) } } }),
  ], { status: 'PARTIAL' });
  const report = analyzeOfficeSnapshot(freeze(source));
  assert.deepEqual([metric(report, 'local_top3').numerator, metric(report, 'local_top3').denominator], [1, 4]);
  assert.deepEqual([metric(report, 'ai_overview').numerator, metric(report, 'ai_overview').denominator], [4, 5]);
  assert.deepEqual([metric(report, 'ai_named').numerator, metric(report, 'ai_named').denominator], [1, 2]);
  assert.deepEqual([metric(report, 'ai_website').numerator, metric(report, 'ai_website').denominator], [1, 1]);
  assert.equal(report.evidence.find((p) => p.pinId === 'possible')?.websiteCited, null);
  assert.equal(report.evidence.find((p) => p.pinId === 'possible')?.possibleWebsiteCitation, true);
  assert.equal(report.evidence.find((p) => p.pinId === 'unread')?.named, null);
  assert.equal(report.evidence.find((p) => p.pinId === 'legacy')?.listingCited, null);
  assert.equal(report.evidence.find((p) => p.pinId === 'failed')?.aiOverview, null);
  assert.equal(report.status, 'completed_with_gaps');
  assert.ok(report.limitations.some((s) => s.includes('legacy')));
  assert.ok(!report.findings.some((f) => /decline|gain|drop/.test(f.statement)));
});

test('snapshot captures detached bounded data, and record update time is never reported as search time', () => {
  const source = scan([pin('pin-1', 0, { aiOverviewText: 'x'.repeat(4000), videoUrl: 'scans/another-scan/private.mp4' })]);
  Object.assign(source.pins[0], { updatedAt: new Date('2026-12-07T14:00:00Z'), assignedDeviceId: 'secret-device', proxyPassword: 'secret' });
  const frozen = freeze(source), report = analyzeOfficeSnapshot(frozen);
  assert.equal(frozen.pins[0].capturedAt, null);
  assert.equal(frozen.pins[0].aiExcerpt?.length, 1800);
  assert.equal(frozen.pins[0].hasRecording, false);
  assert.equal(frozen.artifacts['pin-1'].videoKey, null);
  assert.equal(frozen.artifacts['pin-1'].recordingSha256, null);
  assert.equal(frozen.artifacts['pin-1'].rawEvidenceSha256, 'a'.repeat(64));
  assert.ok(!JSON.stringify(report).includes('raw.tar.gz'));
  assert.ok(!JSON.stringify(report).includes('secret'));
  source.pins[0].rankFound = 10;
  assert.equal(frozen.pins[0].rank, 1);
  assert.equal(validateOfficeSnapshot(frozen), true);
  const tampered = structuredClone(frozen); tampered.pins[0].rank = 10;
  assert.equal(validateOfficeSnapshot(tampered), false);
  assert.throws(() => analyzeOfficeSnapshot(tampered), /changed or is invalid/);
});

test('snapshot hashes and validators survive PostgreSQL JSONB property reordering', () => {
  const original = freeze(scan());
  const reorder = (value: unknown): unknown => Array.isArray(value) ? value.map(reorder) : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reorder(item)])) : value;
  const fromDb = JSON.parse(JSON.stringify(reorder(original))) as typeof original;
  assert.equal(validateOfficeSnapshot(fromDb), true);
  const report = analyzeOfficeSnapshot(fromDb);
  assert.equal(validateOfficeAnalysis(JSON.parse(JSON.stringify(reorder(report))), fromDb), true);
  assert.equal(freeze(scan()).hash, original.hash);
  const frozenLater = buildOfficeScanSnapshot(scan(), '2026-12-08T15:00:00Z');
  assert.equal(frozenLater.hash, original.hash, 'same result manifest has stable identity across assignments');
});

test('known capture time and recording fingerprints are retained separately from assignment time and bundle fingerprints', () => {
  const frozen = freeze(scan([pin('p', 0, { verifiedCapturedAt: '2026-12-05T12:05:00Z', verifiedRecordingSha256: 'b'.repeat(64) })]));
  assert.equal(frozen.pins[0].capturedAt, '2026-12-05T12:05:00.000Z');
  assert.equal(frozen.pins[0].captureTimeSource, 'verified_metadata');
  assert.equal(frozen.pins[0].recordingFingerprint, 'b'.repeat(64));
  assert.equal(frozen.pins[0].fingerprint, 'a'.repeat(64));
  assert.notEqual(frozen.pins[0].capturedAt, frozen.frozenAt);
});

test('all-failed, active, cross-scan and duplicate evidence cannot become a completed Office input', () => {
  assert.throws(() => freeze(scan([pin('bad', 0, { status: 'FAILED' })], { status: 'FAILED' })), /completed or partially/);
  assert.throws(() => freeze(scan(undefined, { status: 'RUNNING' })), /completed or partially/);
  assert.throws(() => freeze(scan([pin('bad', 0, { status: 'FAILED' })], { status: 'PARTIAL' })), /no completed points/);
  assert.throws(() => freeze(scan([pin('bad', 0, { scanId: 'other' })])), /different scan/);
  assert.throws(() => freeze(scan([pin('same', 0), pin('same', 1)])), /duplicate or missing/);
  assert.throws(() => freeze(scan([pin('a', 0), pin('b', 0)])), /duplicate point anchors/);
  assert.throws(() => freeze(scan(undefined, { totalPins: 226 })), /at most 225/);
});

function baselineFor(current: OfficeScanInput, overrides: Partial<OfficeScanInput> = {}) {
  return freeze({ ...current, id: 'scan-baseline', pins: current.pins.map((p) => ({ ...p, id: 'before-' + p.id, scanId: 'scan-baseline', videoUrl: null, dumpsTarUrl: null, metaJsonUrl: null })), createdAt: '2026-12-01T12:00:00Z', completedAt: '2026-12-01T12:10:00Z', ...overrides });
}

test('paired comparison uses the same valid cohort rather than independently completed scan totals', () => {
  const source = scan([pin('a', 0, { rankFound: 1 }), pin('b', 1, { rankFound: 2 }), pin('c', 2, { rankFound: 3 }), pin('d', 3, { rankFound: null, status: 'FAILED' })], { status: 'PARTIAL' });
  const baseline = baselineFor(source, { pins: [pin('before-a', 0, { scanId: 'scan-baseline', rankFound: 5 }), pin('before-b', 1, { scanId: 'scan-baseline', rankFound: 1 }), pin('before-c', 2, { scanId: 'scan-baseline', status: 'FAILED', rankFound: null }), pin('before-d', 3, { scanId: 'scan-baseline', rankFound: 1 })] });
  const current = freeze(source), report = analyzeOfficeSnapshot(current, baseline);
  assert.equal(report.comparison?.compatible, true);
  assert.equal(report.comparison?.pairedPoints, 2);
  assert.equal(report.comparison?.excludedPoints, 2);
  assert.deepEqual(report.comparison?.metrics[0], { key: 'local_top3', label: 'Local top 3 on matched points', before: 1, after: 2, denominator: 2, beforePercent: 50, afterPercent: 100, changePercentagePoints: 50 });
  const change = report.findings.find((f) => f.kind === 'comparison')!;
  assert.ok(change.statement.includes('percentage points'));
  assert.deepEqual(change.evidencePinIds, ['before-a', 'a', 'before-b', 'b']);
  assert.equal(validateOfficeAnalysis(report, current, baseline), true);
});

test('different surface, query, target, layout, network or chronology cannot produce a verified change', () => {
  const source = scan(), current = freeze(source);
  for (const patch of [
    { targetType: 'mobile_apple' }, { keyword: 'electrician near me' }, { targetBusiness: 'Other Business' },
    { centerLat: 28.0001 }, { network: 'residential' }, { targetKgmid: '/g/different-id' },
    { completedAt: '2026-12-06T12:10:00Z' },
  ]) {
    const report = analyzeOfficeSnapshot(current, baselineFor(source, patch));
    assert.equal(report.comparison?.compatible, false);
    assert.equal(report.comparison?.metrics.length, 0);
    assert.ok(!report.findings.some((f) => f.kind === 'comparison'));
    assert.ok(report.limitations.some((s) => s.startsWith('The selected baseline is not comparable:')));
  }
  assert.throws(() => analyzeOfficeSnapshot(current, baselineFor(source, { userId: 'other-account' })), /across accounts/);
});

test('publication rejects unsupported references and self-consistent but fabricated numeric metrics', () => {
  const frozen = freeze(scan()), report = analyzeOfficeSnapshot(frozen);
  const unrelated = structuredClone(report);
  unrelated.findings[0].evidenceIds = ['another-snapshot:private-pin'];
  assert.equal(validateOfficeAnalysis(unrelated, frozen), false);
  const fabricated = structuredClone(report);
  fabricated.metrics[0].numerator = 0; fabricated.metrics[0].percent = 0;
  assert.equal(validateOfficeAnalysis(fabricated, frozen), false);
  const alteredEvidence = structuredClone(report); alteredEvidence.evidence[0].aiExcerpt = 'Invented answer';
  assert.equal(validateOfficeAnalysis(alteredEvidence, frozen), false);
});

test('a Maps-only scan has unavailable AI metrics, never fabricated zero visibility', () => {
  const frozen = freeze(scan([pin('p', 0, { hasAiOverview: false, insights: {}, verifiedCapturedAt: '2026-12-05T12:05:00Z' })], { targetType: 'mobile_maps', trackAiOverviews: false }));
  const report = analyzeOfficeSnapshot(frozen);
  assert.equal(metric(report, 'ai_overview').denominator, 0);
  assert.equal(metric(report, 'ai_overview').percent, null);
  assert.equal(report.status, 'complete');
  assert.ok(report.limitations.some((s) => s.includes('capture was not requested')));
});

test('unknown parsed flags stay unknown, and unread capture does not prove an overview appeared', () => {
  const frozen = freeze(scan([
    pin('unknown', 0, { insights: { ai: { presence: presence({ named: null, listingCitedAsSource: null, websiteCited: null }) } } }),
    pin('unread', 1, { hasAiOverview: false, insights: { ai: { presence: presence({ status: 'unparsed' }) } } }),
    pin('source-row', 2, { insights: { ai: { presence: presence({ listingCitedAsSource: null, listingInSources: 2 }) } } }),
  ]));
  const report = analyzeOfficeSnapshot(frozen);
  assert.equal(frozen.pins[0].named, null);
  assert.equal(frozen.pins[0].listingCited, null);
  assert.equal(frozen.pins[0].featured, false, 'parsed null placement means no featured placement in the captured answer');
  assert.equal(frozen.pins[1].aiOverview, null);
  assert.equal(frozen.pins[2].listingCited, true, 'a known sources-row citation establishes listing-source presence');
  assert.deepEqual([metric(report, 'ai_listing').numerator, metric(report, 'ai_listing').denominator], [1, 1]);
});
