import assert from 'node:assert/strict';
import test from 'node:test';
import {
  build,
  canUse,
  placement,
  recommend,
  type Options,
  type Snapshot,
} from '../apps/nextjs/src/app/admin/new-map-scan/plan';
const site = {
  id: 'sample',
  name: 'Example',
  centerLat: 30,
  centerLng: -80,
  centerLabel: 'Profile',
  keywords: [],
  kgmid: null,
  domain: null,
};
const snap: Snapshot = {
  lat: 31,
  lng: -81,
  label: 'Street',
  zones: [{ rings: [], bounds: [-2, 2, -2, 2] }],
  dots: [
    [0, 0, 0, 1, 31, -81],
    [1, 0, 0, 1, 31, -80.99],
    [0, 1, 0, 1, 30.99, -81],
    [-1, 0, 3, 1, 31, -81.01],
    [0, -1, 1, 2, 31.01, -81],
  ],
};
const opt: Options = { mode: 'drive', band: 0, miles: 0.5, size: 5 };
test('only the configured direct admin session can enter', () => {
  const user = { id: 'a', role: 'ADMIN' };
  assert.equal(canUse('a', user, false), true);
  for (const flag of [
    canUse(undefined, user, false),
    canUse('b', user, false),
    canUse('a', user, true),
    canUse('a', { ...user, teamOf: 'b' }, false),
    canUse('a', { ...user, role: 'USER' }, false),
  ])
    assert.equal(flag, false);
});
test('only land inside the time contour is sent, minus the automatic center', () => {
  const map = build(site, snap, opt);
  assert.deepEqual(map.center, [31, -81]);
  assert.equal(map.water.length, 1);
  assert.equal(map.outside.length, 21);
  assert.deepEqual(placement(map, opt, []), {
    gridSize: 3,
    points: [
      { lat: 31, lng: -80.99 },
      { lat: 30.99, lng: -81 },
    ],
  });
  for (const key of ['1_0', '0_0', 'bad'])
    assert.equal(placement(map, opt, [key]), null);
  for (const mode of [
    'density',
    'boundaries',
    'competitors',
    'corridor',
  ] as const)
    assert.equal(placement(map, { ...opt, mode }, []), null);
  const grid = { ...opt, mode: 'grid' as const };
  assert.deepEqual(placement(build(site, snap, grid), grid, ['0_0']), {
    gridSize: 5,
    skip: ['0_0'],
  });
});
test('auto respects the service cap, number of terms and available sessions', () => {
  assert.equal(recommend([611, 153, 38], 3000, 1), 2);
  assert.equal(recommend([70, 20, 6], 100, 1), 0);
  assert.equal(recommend([70, 20, 6], 100, 3), 1);
  assert.equal(recommend([70, 20, 6], 30, 3), 2);
});
