import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankDistribution, reportSummary, bandOf, verdictFor } from '../apps/nextjs/src/lib/reportSummary';

const pin = (id: string, rank: number | null, extra: Record<string, unknown> = {}) =>
  ({ id, status: 'COMPLETED', rankFound: rank, lat: 28.04, lng: -81.95, topCompetitors: ['Rival Co', "Stuart's Plumbing", 'Third LLC'], ...extra }) as any;

test('rank distribution: completed points split into the five bands, failed points left out', () => {
  const d = rankDistribution([pin('a', 1), pin('b', 2), pin('c', 3), pin('d', 7), pin('e', 14), pin('f', null), { ...pin('g', 1), status: 'FAILED' }]);
  assert.equal(d.total, 6);
  assert.deepEqual(d.buckets.map((b) => [b.key, b.count]), [['first', 1], ['top3', 2], ['top10', 1], ['beyond', 1], ['absent', 1]]);
  assert.equal(Math.round(d.buckets[1].pct), 33);
  assert.deepEqual(rankDistribution([]).buckets.map((b) => b.pct), [0, 0, 0, 0, 0], 'no points: no division by zero');
});

test('summary: headline numbers and plain-language findings come from the scan data', () => {
  const s = reportSummary({ targetBusiness: "Stuart's Plumbing", centerLat: 28.04, centerLng: -81.95, pins: [pin('a', 1), pin('b', 2), pin('c', 5), pin('d', null)] });
  assert.equal(s.completed, 4);
  assert.equal(s.top3, 2);
  assert.equal(s.found, 3);
  assert.equal(Math.round((s.avgRank ?? 0) * 100), 267);
  assert.match(s.findings[0], /in the top 3 at 2 of 4 points \(50%\), and #1 at 1\./);
  assert.match(s.findings[1], /does not appear in the results at 1 point\./);
  assert.ok(s.findings.some((f) => /Rival Co/.test(f)), 'the leading competitor is named');
  assert.ok(!s.findings.some((f) => /AI Overview|Ads appear|buying power/.test(f)), 'no finding without data behind it');
  const none = reportSummary({ targetBusiness: 'X', centerLat: 0, centerLng: 0, pins: [pin('a', null), pin('b', 9)] });
  assert.match(none.findings[0], /not in the top 3 at any of the 2 points/);
  const all = reportSummary({ targetBusiness: 'X', centerLat: 0, centerLng: 0, pins: [pin('a', 1), pin('b', 3)] });
  assert.match(all.findings[0], /top 3 at every point \(2 of 2\), and #1 at 1\./);
  assert.deepEqual(s.leaders, [{ name: 'Rival Co', points: 4, isYou: false }], 'who holds #1: the first name at each point');
  assert.deepEqual(reportSummary({ targetBusiness: 'X', centerLat: 0, centerLng: 0, pins: [] }).findings, []);
});

test('rank bands and the headline verdict', () => {
  assert.deepEqual([1, 2, 3, 4, 10, 11, null, undefined].map((r) => bandOf(r)), ['first', 'top3', 'top3', 'top10', 'top10', 'beyond', 'absent', 'absent']);
  assert.deepEqual([100, 70, 69.9, 40, 39.9, 0, null].map((v) => verdictFor(v).label), ['Strong', 'Strong', 'Patchy', 'Patchy', 'Weak', 'Weak', 'No result yet']);
});

test('local KPIs follow captured pack readings and preserve the combined and AI scores', () => {
  const pins = [
    pin('ranked', 9, { packRank: { kind: 'ranked', rank: 2 }, proxyMeta: { noLocal: true } }),
    pin('own', null, { packRank: { kind: 'own_onebox' } }),
    pin('outside', 3, { packRank: { kind: 'outside' } }),
    pin('rival', 1, { packRank: { kind: 'other_onebox' } }),
    pin('unread', 1, { packRank: { kind: 'unknown' } }),
    pin('no-pack', 2, { packRank: { kind: 'none' }, hasAiOverview: true, proxyMeta: { noLocal: true, aiPosition: 2 } }),
    pin('legacy', 4),
    pin('failed', 1, { status: 'FAILED', packRank: { kind: 'ranked', rank: 1 } }),
  ];
  const args = { targetBusiness: 'Test business', centerLat: 28.04, centerLng: -81.95 };
  const summary = reportSummary({ ...args, pins });
  assert.equal(summary.completed, 7);
  assert.deepEqual(summary.share.local, { points: 5, top3: 2, first: 1, solv: 40 });
  assert.deepEqual([summary.localPoints, summary.top3, summary.found, summary.avgRank, summary.standard], [5, 2, 3, 7 / 3, 40]);
  assert.deepEqual(summary.distribution.buckets.map((b) => b.count), [1, 1, 1, 0, 2]);
  assert.deepEqual(rankDistribution(pins), summary.distribution);
  assert.ok(summary.findings.some((f) => f.includes('could not be determined at 1 point')));
  assert.ok(summary.findings.some((f) => f.includes('no map pack at 1 of 7 points')));
  const legacy = pins.map(({ packRank, ...pin }) => pin);
  for (const pageOne of [false, true]) {
    const { local, ...combined } = reportSummary({ ...args, pins, scoring: { pageOne } }).share;
    const { local: priorLocal, ...priorCombined } = reportSummary({ ...args, pins: legacy, scoring: { pageOne } }).share;
    assert.notDeepEqual(local, priorLocal);
    assert.deepEqual(combined, priorCombined);
  }
});

test('nine outside pins count in visibility and are excluded from average found rank', () => {
  const ranks = [1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 6, 6, 6, 7, 9, ...Array<null>(9).fill(null)];
  const pins = ranks.map((rank, i) => pin(String(i), rank, { packRank: rank === null ? { kind: 'outside' } : { kind: 'ranked', rank } }));
  const summary = reportSummary({ targetBusiness: 'Test business', centerLat: 0, centerLng: 0, pins });
  assert.deepEqual(summary.share.local, { points: 25, top3: 11, first: 2, solv: 44 });
  assert.equal(summary.found, 16);
  assert.equal(summary.avgRank, 55 / 16);
});
