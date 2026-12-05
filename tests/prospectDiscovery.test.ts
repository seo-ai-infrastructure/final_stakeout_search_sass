import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoveryAreaId, discoveryAreas, discoveryCandidates, discoveryMidnight, discoveryWindow, type DiscoveryArea, type DiscoveryPoint, type DiscoveryScan } from '../apps/nextjs/src/lib/prospectDiscoveryCore';

const now = new Date('2026-12-05T17:30:00Z');
const area: DiscoveryArea = { id: discoveryAreaId('Lakeland', 'FL'), name: 'Lakeland, FL', city: 'Lakeland', stateCode: 'FL', lat: 28, lng: -82, points: 3, scans: 1, keywords: 1 };
const scan = (id: string, keyword = 'plumber near me', completedAt = '2026-12-04T17:00:00Z'): DiscoveryScan => ({ id, keyword, completedAt, targetBusiness: 'Our Plumbing' });
const pin = (scanId: string, index: number, city = 'Lakeland', rank = 4): DiscoveryPoint => ({ id: `${scanId}-${index}`, scanId, city, stateCode: 'FL', status: 'COMPLETED', businesses: [...Array.from({ length: rank - 1 }, (_, i) => `Other ${i}`), 'Prospect Plumbing'], ads: [{ name: 'Prospect Plumbing', where: 'results' }] });

test('discovery dates are inclusive ET calendar days and reject invalid or future dates', () => {
  const range = discoveryWindow({ range: '30' }, now);
  assert.equal(range.start, '2026-11-06');
  assert.equal(range.end, '2026-12-05');
  assert.equal(range.from?.toISOString(), '2026-11-06T05:00:00.000Z');
  assert.equal(range.until.toISOString(), '2026-12-06T05:00:00.000Z');
  assert.equal(discoveryWindow({ range: '7' }, now).start, '2026-11-29');
  assert.equal(discoveryWindow({ range: 'all' }, now).from, null);
  for (const options of [{ range: 'custom', start: '2026-12-06', end: '2026-12-05' }, { range: 'custom', start: '2026-02-30', end: '2026-12-05' }, { range: 'custom', start: '2026-12-05', end: '2026-12-06' }, { range: 'wrong' }]) assert.throws(() => discoveryWindow(options, now));
  const single = discoveryWindow({ range: 'custom', start: '2026-12-04', end: '2026-12-04' }, now);
  assert.equal(single.until.getTime() - single.from!.getTime(), 86400000);
});

test('discovery boundaries handle both DST changes without a fixed timezone offset', () => {
  assert.equal(discoveryMidnight('2026-03-08').toISOString(), '2026-03-08T05:00:00.000Z');
  assert.equal(discoveryMidnight('2026-03-09').getTime() - discoveryMidnight('2026-03-08').getTime(), 23 * 3600000);
  assert.equal(discoveryMidnight('2026-11-02').getTime() - discoveryMidnight('2026-11-01').getTime(), 25 * 3600000);
});

test('area coverage merges label spelling, counts observations, and preserves distinct source scans', () => {
  const areas = discoveryAreas([
    { scanId: 'a', city: 'Lakeland', stateCode: 'FL', points: 4, lat: 28, lng: -82 },
    { scanId: 'a', city: ' lakeland ', stateCode: 'fl', points: 2, lat: 29, lng: -81 },
    { scanId: 'b', city: 'Lakeland', stateCode: 'FL', points: 3, lat: 28, lng: -82 },
    { scanId: 'outside', city: 'Lakeland', stateCode: 'FL', points: 99, lat: 28, lng: -82 },
    { scanId: 'a', city: '', stateCode: 'FL', points: 1, lat: 28, lng: -82 },
  ], [scan('a'), scan('b', 'drain cleaning')]);
  assert.equal(areas[0].points, 9);
  assert.equal(areas[0].scans, 2);
  assert.equal(areas[0].keywords, 2);
  assert.equal(areas[0].lat, (28 * 7 + 29 * 2) / 9);
  assert.equal(areas[1].lat, null, 'unlabeled areas do not get an invented city centroid');
});

test('area candidates retain full-source eligibility and cannot offer an invalid paid unlock', () => {
  const pins = Array.from({ length: 9 }, (_, i) => pin('a', i, i === 0 ? 'Lakeland' : 'Tampa'));
  const rows = discoveryCandidates([scan('a')], pins, area, [], new Map());
  const candidate = rows.find((r) => r.key === 'prospect plumbing')!;
  assert.ok(candidate, 'one observation in an area still links to the eligible full scan');
  assert.equal(candidate.primarySource.points, 1);
  assert.equal(candidate.primarySource.fullScanPoints, 9);
  assert.equal(candidate.primarySource.scanAveragePosition, 4);
  const ineligible = Array.from({ length: 12 }, (_, i) => pin('b', i, i < 3 ? 'Lakeland' : 'Tampa', i < 3 ? 4 : 1));
  assert.equal(discoveryCandidates([scan('b')], ineligible, area, [], new Map()).some((r) => r.key === 'prospect plumbing'), false, 'an area subset does not bypass source-scan eligibility');
});

test('source grouping prefers an existing brief, never blends rankings, and respects explicit chain tags', () => {
  const a = scan('a', 'plumber near me', '2026-12-04T17:00:00Z');
  const b = scan('b', 'emergency plumbing', '2026-12-01T17:00:00Z');
  const pins = [...Array.from({ length: 4 }, (_, i) => pin('a', i, 'Lakeland', 4)), ...Array.from({ length: 4 }, (_, i) => pin('b', i, 'Lakeland', 9))];
  pins.push(pins[0], { ...pin('a', 20), status: 'FAILED' });
  const rows = discoveryCandidates([a, b], pins, area, [{ id: 'saved-before', scanId: 'b', key: 'prospect plumbing', status: 'replied' }], new Map([['prospect plumbing', true]]));
  const candidate = rows.find((r) => r.key === 'prospect plumbing')!;
  assert.equal(candidate.sourceCount, 2);
  assert.equal(candidate.adPoints, 8, 'duplicate/failed point rows do not inflate counts');
  assert.equal(candidate.averagePosition, null);
  assert.deepEqual(candidate.sources.map((s) => s.averagePosition), [4, 9]);
  assert.equal(candidate.primarySource.scanId, 'b');
  assert.equal(candidate.prospectId, 'saved-before');
  assert.equal(candidate.status, 'replied');
  assert.equal(candidate.chain, true);
  assert.equal(candidate.chainTagged, true);
});
