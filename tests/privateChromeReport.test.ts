import assert from 'node:assert/strict';
import test from 'node:test';
import { mapPrivateChromeReport, privateReportJson, type ChromePinInput, type ChromeReportInput } from '../apps/nextjs/src/lib/private-reports/mapChromeReport';
import { assembleChromeHtml } from '../apps/nextjs/src/lib/private-reports/assembleChromeHtml';

// Synthetic fixtures only: real scan data must never enter this public repository.
const pin = (id: number, rank: number | null, kind: ChromePinInput['packRank']) => ({
  id: `fixture-point-${id}`, rowIdx: 0, colIdx: id, lat: 40, lng: -100 + id * 0.001,
  city: 'Example City', status: 'COMPLETED', rankFound: rank, packRank: kind,
  hasAiOverview: true, targetCitedInAi: true, aiOverviewText: 'Example captured text',
  aiCitations: ['https://example.org/a'], topCompetitors: ['Example Competitor'], videoUrl: 'PRIVATE_STORAGE_KEY',
});
const report = (pins: ChromePinInput[]): ChromeReportInput => ({
  id: 'fixture-scan', keyword: 'example query', targetBusiness: 'Example Business', targetDomain: 'example.test',
  targetType: 'mobile_chrome', city: 'Example City', stateCode: 'EX', status: 'COMPLETED',
  createdAt: '2020-01-02T18:00:00Z', gridSize: pins.length, spacingKm: 1, centerLat: 40, centerLng: -100,
  totalPins: pins.length, completedPins: pins.length, failedPins: 0, pins,
});
const details = (pins: ChromePinInput[]) => pins.map(p => ({
  id: p.id,
  insights: {
    ai: { presence: { websiteCited: 'verified' } },
    finder: [{ name: 'Example Business', pos: 1, ad: false, rawPrivateField: 'DO_NOT_EXPORT' }],
    secret: 'DO_NOT_EXPORT',
  },
}));

test('local misses, other OneBoxes, own OneBoxes and observed rank remain distinct', () => {
  const pins = [
    pin(0, 1, { kind: 'ranked', rank: 1 }),
    pin(1, 4, { kind: 'ranked', rank: 4 }),
    { ...pin(2, null, { kind: 'outside' }), hasAiOverview: false, targetCitedInAi: false },
    { ...pin(3, null, { kind: 'other_onebox' }), targetCitedInAi: false },
    pin(4, null, { kind: 'own_onebox' }),
    pin(5, 7, { kind: 'ranked', rank: 7 }),
  ];
  const { data } = mapPrivateChromeReport(report(pins), details(pins));
  assert.equal(data.metrics.localTop3.count, 2);
  assert.equal(data.metrics.localNotFound.count, 1);
  assert.equal(data.metrics.otherOneBox.count, 1);
  assert.equal(data.metrics.localUnranked.count, 2);
  assert.equal(data.metrics.averageObservedRank.denominator, 4);
  assert.equal(data.metrics.averageObservedRank.value, 3.25);
  assert.equal(data.metrics.averageObservedRank.display, '3.3');
  assert.equal(data.metrics.noMapPackAt, 2);
  assert.equal(data.metrics.businessCitationGivenAio.denominator, 5);
  assert.equal(data.metrics.businessCitationGivenAio.count, 4);
  assert.equal(data.rankBands.reduce((sum, x) => sum + x.count, 0), 6);
  assert.equal(data.overlap.reduce((sum, x) => sum + x.count, 0), 6);
});

test('decimal rank means use explicit decimal rounding', () => {
  const pins = Array.from({ length: 20 }, (_, i) => pin(i, i < 11 ? 3 : 2, { kind: 'ranked', rank: i < 11 ? 3 : 2 }));
  const { data } = mapPrivateChromeReport(report(pins), details(pins));
  assert.equal(data.metrics.averageObservedRank.value, 2.55);
  assert.equal(data.metrics.averageObservedRank.display, '2.6');
});

test('the payload whitelists evidence and constructs authenticated recording routes', () => {
  const pins = [pin(0, 1, { kind: 'ranked', rank: 1 })];
  const result = mapPrivateChromeReport(report(pins), details(pins));
  const serialized = JSON.stringify(result);
  assert.doesNotMatch(serialized, /PRIVATE_STORAGE_KEY|DO_NOT_EXPORT|rawPrivateField/);
  assert.equal(result.evidence.pins[0].authenticatedVideoUrl, '/api/proof/fixture-point-0?kind=video');
  assert.equal(result.evidence.pins[0].originalEvidenceUrl, '/scans/fixture-scan?tab=evidence&pin=fixture-point-0');
});

test('partial or unknown observations are never silently reported as zero', () => {
  const pins = [pin(0, 1, { kind: 'ranked', rank: 1 })];
  assert.throws(() => mapPrivateChromeReport({ ...report(pins), status: 'RUNNING' }, details(pins)), /COMPLETED_SCAN/);
  assert.throws(() => mapPrivateChromeReport(report(pins), []), /MISSING_LOCATION_DETAILS/);
  assert.throws(() => mapPrivateChromeReport(report(pins), [{ id: pins[0].id, insights: { ai: { presence: { status: 'unparsed' } } } }]), /UNPARSED_AI_OUTCOME/);
});

test('captured markup cannot escape the JSON scripts or acquire a script nonce', () => {
  const attack = '</script><script src="https://invalid.example/steal">&\u2028\u2029';
  const payload = { text: attack, business: '<img src=x onerror=alert(1)>' };
  const json = privateReportJson(payload);
  assert.doesNotMatch(json, /[<>&\u2028\u2029]/);
  assert.deepEqual(JSON.parse(json), payload);
  const template = '<script id="data" type="application/json">__DATA__</script><script id="evidence" type="application/json">__EVIDENCE__</script><script>/* application */</script>';
  const html = assembleChromeHtml(template, payload, { pins: [] }, 'safeNonce123');
  assert.equal((html.match(/<script/g) ?? []).length, 3);
  assert.equal((html.match(/nonce="safeNonce123"/g) ?? []).length, 3);
  assert.doesNotMatch(html, /<script src=|<img src=/);
  assert.throws(() => assembleChromeHtml(template, payload, {}, '"invalid'), /nonce/);
  const literal = assembleChromeHtml(template, { text: '__EVIDENCE__ __CSS__' }, { ok: true }, 'safeNonce123');
  assert.ok(literal.includes('"text":"__EVIDENCE__ __CSS__"'));
  assert.ok(literal.includes('"ok":true'));
});
