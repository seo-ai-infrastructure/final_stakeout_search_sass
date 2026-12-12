import assert from 'node:assert/strict';
import test from 'node:test';
import { mapPrivateChromeReport, type ChromePinInput, type ChromePinDetail, type ChromeReportInput } from '../apps/nextjs/src/lib/private-reports/mapChromeReport';

// Synthetic contract fixtures only. Never embed an owner's scan or capture data here.
function fixture(size: number) {
  const pins: ChromePinInput[] = Array.from({ length: size * size }, (_, i) => ({
    id: 'preview-fixture-' + i, rowIdx: Math.floor(i / size), colIdx: i % size,
    lat: 51.5 - Math.floor(i / size) * 0.009, lng: -0.15 + (i % size) * 0.014,
    city: 'Synthetic validation city', status: 'COMPLETED', rankFound: i % 9 + 1,
    packRank: { kind: 'ranked', rank: i % 9 + 1 },
    hasAiOverview: true, targetCitedInAi: true,
  }));
  const report: ChromeReportInput = {
    id: 'preview-contract-fixture', keyword: 'synthetic validation query', targetBusiness: 'Fixture Business',
    targetType: 'mobile_chrome', city: 'Synthetic validation city', stateCode: 'TEST', status: 'COMPLETED',
    createdAt: '2020-01-02T18:00:00Z', gridSize: size, spacingKm: 1,
    centerLat: 51.5 - (size - 1) / 2 * 0.009, centerLng: -0.15 + (size - 1) / 2 * 0.014,
    totalPins: pins.length, completedPins: pins.length, failedPins: 0, pins,
  };
  const details: ChromePinDetail[] = pins.map(p => ({
    id: p.id, insights: { ai: { presence: { status: 'parsed' }, named: ['Fixture Business'] },
      finder: [{ name: 'Fixture Competitor', pos: 1, ad: false }] },
  }));
  return { report, details };
}

test('the 25-point benchmark retains the exact original counts and 4.4 rounding', () => {
  const f = fixture(5);
  const ranks = [1,1,1,2,2,2,3,3,3,4,5,6,6,6,6,6,7,7,8,8];
  f.report.pins.forEach((p, i) => {
    p.rankFound = ranks[i] ?? null;
    p.packRank = i < 20 ? { kind: 'ranked', rank: ranks[i] } : i < 23 ? { kind: 'outside' } : { kind: 'other_onebox' };
    p.targetCitedInAi = i < 8 || (i >= 9 && i <= 21);
    p.hasAiOverview = p.targetCitedInAi || i === 22;
  });
  const { metrics: m, overlap, rankBands } = mapPrivateChromeReport(f.report, f.details).data;
  assert.deepEqual([m.localTop3.percent, m.averageObservedRank.display, m.aiOverviewPresence.percent, m.businessAiCoverage.percent], [36, '4.4', 88, 84]);
  assert.deepEqual(Object.fromEntries(overlap.map(x => [x.id, x.count])), { both: 8, local_only: 1, ai_only: 13, neither: 3, unknown: 0 });
  assert.equal(m.averageObservedRank.rankSum, 87);
  assert.equal(m.averageObservedRank.denominator, 20);
  assert.equal(m.comparison.coverageDifferencePp, 48);
  assert.equal(m.eitherSurface.count, 22);
  assert.equal(rankBands.reduce((n, b) => n + b.count, 0), 25);
  assert.equal(rankBands.find(b => b.id === 'not_found')?.label, '20+ · outside captured list');
  assert.equal(rankBands.find(b => b.id === 'other_onebox')?.label, 'Single Business');
});

test('partial capture and unparsed citation use different measured denominators', () => {
  const f = fixture(3);
  const ranks: (number | null)[] = [1, 6, 2, null, null, 7, 3, 1, 2];
  f.report.pins.forEach((p, i) => {
    p.rankFound = ranks[i];
    p.packRank = i === 3 ? { kind: 'outside' } : i === 4 ? { kind: 'none' } : { kind: 'ranked', rank: ranks[i]! };
    p.hasAiOverview = [0, 1, 5, 7, 8].includes(i);
    p.targetCitedInAi = p.hasAiOverview;
    if (i === 7) p.status = 'FAILED';
    if (i === 8) p.status = 'PENDING';
  });
  f.report.status = 'PARTIAL';
  // Stale summary counts must not override actual terminal pin states.
  f.report.completedPins = 9;
  f.details[5].insights = { ai: { presence: { status: 'unparsed' } } };
  f.details.splice(6, 1);
  const { data, evidence } = mapPrivateChromeReport(f.report, f.details);
  const m = data.metrics;
  assert.equal(m.completed, 7);
  assert.equal(m.failed, 1);
  assert.deepEqual([m.localTop3.count, m.localTop3.denominator, m.localTop3.percent], [3, 7, 42.86]);
  assert.deepEqual([m.aiOverviewPresence.count, m.aiOverviewPresence.denominator, m.aiOverviewPresence.percent], [3, 6, 50]);
  assert.deepEqual([m.businessAiCoverage.count, m.businessAiCoverage.denominator, m.businessAiCoverage.percent], [2, 5, 40]);
  assert.deepEqual([m.comparison.denominator, m.comparison.localTop3.count, m.comparison.aiCitation.count, m.comparison.coverageDifferencePp], [5, 2, 2, 0]);
  assert.deepEqual(Object.fromEntries(data.overlap.map(x => [x.id, x.count])), { both: 1, local_only: 1, ai_only: 1, neither: 2, unknown: 4 });
  assert.equal(m.eitherSurface.denominator, 5);
  assert.equal(m.eitherSurface.count, 3);
  assert.equal(data.pins[4].localState, 'none');
  assert.equal(data.pins[4].localMeasured, true);
  assert.equal(data.pins[5].aiPresenceMeasured, true);
  assert.equal(data.pins[5].aiCitationMeasured, false);
  assert.equal(data.pins[6].localMeasured, true);
  assert.equal(data.pins[6].aiPresenceMeasured, false);
  for (const p of data.pins.slice(7)) {
    assert.equal(p.rank, null);
    assert.equal(p.localState, 'unknown');
    assert.equal(p.overlap, 'unknown');
    assert.equal(p.aiPresenceMeasured, false);
  }
  assert.equal(evidence.pins[7].localTop3.length, 0);
  assert.equal(evidence.pins[7].aiBusinesses.length, 0);
  assert.equal(evidence.pins[5].receiptStates.quote.state, 'unknown');
  assert.equal(data.rankBands.reduce((n, b) => n + b.count, 0), 9);
});

test('observed no-AIO is a valid zero; unknown outcomes never become no-AIO or gaps', () => {
  const f = fixture(3);
  f.report.pins.forEach(p => { p.hasAiOverview = false; p.targetCitedInAi = false; });
  const known = mapPrivateChromeReport(f.report, f.details).data;
  assert.equal(known.metrics.aiOverviewPresence.percent, 0);
  assert.equal(known.metrics.businessAiCoverage.percent, 0);
  assert.equal(known.metrics.noAio.count, 9);
  assert.equal(known.metrics.businessCitationGivenAio.percent, null);
  assert.equal(known.metrics.comparison.coverageDifferencePp, -33.33);
  const missing = mapPrivateChromeReport(f.report, []).data;
  assert.equal(missing.metrics.aiOverviewPresence.percent, null);
  assert.equal(missing.metrics.businessAiCoverage.percent, null);
  assert.equal(missing.metrics.noAio.count, 0);
  assert.equal(missing.metrics.eitherSurface.denominator, 0);
  assert.equal(missing.metrics.comparison.coverageDifferencePp, null);
  assert.equal(missing.overlap.find(x => x.id === 'neither')?.count, 0);
  assert.equal(missing.metrics.unavailable.count, 9);
});

test('no numeric ranks produce no average and preserve all nonnumeric local states', () => {
  const f = fixture(3);
  f.report.pins.forEach((p, i) => {
    p.rankFound = null;
    p.packRank = { kind: i % 3 === 0 ? 'outside' : i % 3 === 1 ? 'none' : 'unknown' };
    p.hasAiOverview = false; p.targetCitedInAi = false;
  });
  const d = mapPrivateChromeReport(f.report, f.details).data;
  assert.equal(d.metrics.averageObservedRank.value, null);
  assert.equal(d.metrics.averageObservedRank.display, '—');
  assert.equal(d.metrics.localTop3.denominator, 6);
  assert.equal(d.metrics.localUnranked.count, 6);
  assert.equal(d.metrics.localNotFound.count, 3);
  assert.equal(d.rankBands.find(b => b.id === 'not_applicable')?.count, 3);
  assert.equal(d.rankBands.find(b => b.id === 'unknown')?.count, 3);
});

test('large-grid projections and denominators scale to 11×11 and 15×15 without clipped coordinates', () => {
  for (const size of [11, 15]) {
    const f = fixture(size);
    const result = mapPrivateChromeReport(f.report, f.details);
    assert.equal(result.data.pins.length, size * size);
    assert.equal(result.data.metrics.localTop3.denominator, size * size);
    assert.equal(result.data.metrics.businessAiCoverage.denominator, size * size);
    assert.equal(result.data.metrics.eitherSurface.percent, 100);
    assert.equal(result.data.metrics.averageObservedRank.denominator, size * size);
    assert.ok(result.data.pins.every(p => p.xNormalized > 0 && p.xNormalized < 1 && p.yNormalized > 0 && p.yNormalized < 1));
    assert.equal(result.data.rankBands.reduce((n, b) => n + b.count, 0), size * size);
    assert.equal(result.data.overlap.reduce((n, b) => n + b.count, 0), size * size);
  }
});
