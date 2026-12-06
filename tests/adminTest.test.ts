import test from 'node:test';
import assert from 'node:assert/strict';
import { adminTestPins, assertAppleTestReady, assertAdminTestReplay } from '../packages/core/adminTest';
import { parseSpec, InputError } from '../packages/core/grid';

const spec = parseSpec({
  targetType: 'mobile_apple', keyword: 'personal injury attorneys near me',
  targetBusiness: 'Brandon J. Broderick, Personal Injury Attorney at Law',
  centerLat: 40.882097, centerLng: -73.393673, gridSize: 3, spacingKm: 1.60934,
  scheduleType: 'once', network: 'mobile',
});

test('admin Apple demo builds nine real points and preserves the centre-only default', () => {
  const pins = adminTestPins(spec, 9);
  assert.equal(pins.length, 9);
  assert.equal(new Set(pins.map((p) => `${p.lat},${p.lng}`)).size, 9);
  assert.deepEqual(pins.map((p) => [p.rowIdx, p.colIdx]), [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]]);
  assert.deepEqual(adminTestPins(spec, undefined), [pins[4]]);
  assert.deepEqual(adminTestPins(spec, 1), [pins[4]]);
  assert.equal(pins[4].lat, spec.centerLat);
  assert.equal(pins[4].lng, spec.centerLng);
});

test('admin test cannot expand to other surfaces, sizes, spacing, or recurring scans', () => {
  for (const value of [0, 2, 25, '9', null, {}, true]) assert.throws(() => adminTestPins(spec, value), InputError);
  for (const targetType of ['mobile_chrome', 'mobile_maps', 'mobile_google']) {
    assert.equal(adminTestPins({ ...spec, targetType }, 1).length, 1);
    assert.throws(() => adminTestPins({ ...spec, targetType }, 9), InputError);
  }
  assert.throws(() => adminTestPins({ ...spec, gridSize: 5 }, 9), InputError);
  assert.throws(() => adminTestPins({ ...spec, spacingKm: 3.21868 }, 9), InputError);
  assert.throws(() => adminTestPins({ ...spec, scheduleType: 'weekly' }, 9), InputError);
});

test('Apple launch requires fresh, explicitly ready worker health', () => {
  const now = Date.parse('2026-12-06T03:00:00Z');
  const health = { at: new Date(now - 30_000).toISOString(), appleMaps: { ready: true, reason: null } };
  assert.doesNotThrow(() => assertAppleTestReady(health, now));
  for (const unavailable of [null, {}, { ...health, at: 'bad' }, { ...health, at: new Date(now - 121_000).toISOString() }, { ...health, at: new Date(now + 31_000).toISOString() }, { at: health.at }])
    assert.throws(() => assertAppleTestReady(unavailable, now), (e: unknown) => e instanceof InputError && e.status === 503);
  assert.throws(() => assertAppleTestReady({ ...health, appleMaps: { ready: false, reason: 'Apple template is missing start_url.' } }, now), /missing start_url/);
});

test('a retry cannot change its point count or chosen phone', () => {
  assert.doesNotThrow(() => assertAdminTestReplay({ totalPins: 9, phoneModel: 'ANY' }, 9, 'ANY'));
  assert.throws(() => assertAdminTestReplay({ totalPins: 1, phoneModel: 'ANY' }, 9, 'ANY'), (e: unknown) => e instanceof InputError && e.status === 409);
  assert.throws(() => assertAdminTestReplay({ totalPins: 9, phoneModel: 'device:abc12' }, 9, 'ANY'), InputError);
});
