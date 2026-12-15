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
  for (const key of ['1_0', '0_0', 'bad']) assert.equal(placement(map, opt, [key]), null);
  for (const mode of ['density', 'boundaries', 'competitors', 'corridor'] as const)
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

import {
  bounds,
  clip,
  inside,
  lattice,
  sample,
  excludeWater,
} from '../apps/nextjs/src/app/admin/new-map-scan/geometry';
import type { LL } from '../apps/nextjs/src/app/admin/new-map-scan/plan';
const square: LL[] = [
  [30.98, -81.02],
  [31.02, -81.02],
  [31.02, -80.98],
  [30.98, -80.98],
  [30.98, -81.02],
];
test('clip supports holes and excludes Census water points', () => {
  const outer = clip(square, [-81.01, 30.99, -80.99, 31.01]);
  assert.deepEqual(bounds(outer), [-81.01, 30.99, -80.99, 31.01]);
  assert(!inside([square, outer])([31, -81]));
  assert(inside([square, outer])([31.015, -81]));
  assert.deepEqual(lattice(snap, 0, 0), [31, -81]);
  const fixture = sample(snap, 'boundaries', [{ polys: [[square]] }]);
  const point = fixture.dots.find((d) => d[0] === 1 && d[1] === 0)!;
  const x = point[5],
    y = point[4];
  excludeWater(fixture.dots, [
    {
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [x - 0.001, y - 0.001],
            [x + 0.001, y - 0.001],
            [x + 0.001, y + 0.001],
            [x - 0.001, y + 0.001],
            [x - 0.001, y - 0.001],
          ],
        ],
      },
    },
  ]);
  assert.equal(point[2], -1);
  const area = build(site, fixture, { ...opt, mode: 'boundaries' });
  assert.equal(area.water.length, 1);
  assert(!area.pins.some((p) => p.key === '1_0'));
});
test('all advanced masks dispatch only their own approved interior coordinates', () => {
  for (const mode of ['density', 'boundaries', 'corridor', 'competitors', 'drive'] as const) {
    const data = sample(snap, mode, [{ polys: [[square]] }]);
    const o = { ...opt, mode };
    const layout = build(site, data, o);
    const pins = placement(layout, o, ['1_0'])?.points;
    assert(pins);
    assert.equal(pins.length, layout.pins.length - 2);
    assert(!pins.some((p) => p.lat === snap.lat && p.lng === snap.lng));
    assert.throws(() => build(site, data, { ...o, mode: mode === 'drive' ? 'density' : 'drive' }));
  }
});
test('extended time bands do not collide with water exclusion codes', () => {
  const data = sample(
    snap,
    'drive',
    [0, 1, 2, 3, 4].map((n) => ({ polys: [[square]], test: ([lat, lng]: LL) => n >= 3 || lng === snap.lng })),
  );
  const layout = build(site, data, { ...opt, band: 3 });
  assert(layout.pins.some((p) => p.band === 3));
  assert.equal(layout.water.length, 0);
});
