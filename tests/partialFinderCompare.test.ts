import test from 'node:test';
import assert from 'node:assert/strict';
import { compareScans, type ComparedScan } from '../packages/core/scanCompare';

test('a partial Finder miss cannot cause a rank loss or gain and preserves observed rivals', () => {
  const first = { row: 0, col: 0, status: 'COMPLETED', rank: 1, top3: ['Shop'] };
  const unknown = { ...first, rank: null, rankUnknown: true, top3: ['Rival'] };
  const miss = { ...first, col: 1, rank: null, top3: [] };
  const before: ComparedScan = { id: 'a', keyword: 'test', business: 'Shop', gridSize: 3, spacingKm: 1,
    centerLat: 28, centerLng: -81, targetType: 'mobile_chrome', createdAt: new Date('2026-12-10'),
    pins: [first, miss, { ...unknown, col: 2 }] };
  const after = { ...before, id: 'b', createdAt: new Date('2026-12-17'), pins: [unknown, miss, { ...first, col: 2 }] };
  const result = compareScans(before, after);
  assert.deepEqual([result.moved.lost, result.moved.gained, result.moved.same], [0, 0, 1]);
  assert.deepEqual([result.after.pointsRead, result.after.notFound, result.after.shareOfLocalVoice], [2, 1, 50]);
  assert.equal(result.points[0].after, undefined);
  assert.equal(result.points[2].before, undefined);
  assert.equal(result.rivalsInTheTopThree.list[0].inTopThreeAfter, 1);
});
