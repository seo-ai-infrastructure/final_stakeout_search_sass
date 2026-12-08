import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONVERSATION_COUNTS, CONVERSATION_SHAPES, conversationDemoPoints,
  type ConversationCount, type ConversationShape,
} from '../apps/nextjs/src/lib/aiConversationDemo';

const markets = [
  { lat: 28.0395, lng: -81.9498 }, // Lakeland
  { lat: 40.7128, lng: -74.0060 }, // New York
  { lat: 34.0522, lng: -118.2437 }, // Los Angeles
  { lat: 61.2181, lng: -149.9003 }, // Anchorage
  { lat: 19.7074, lng: -155.0885 }, // Hawaii
  { lat: 64.5, lng: 179.95 }, // Date-line wrapping
];

function measuredMiles(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const chord = Math.sin((a.lat - b.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((a.lng - b.lng) * r / 2) ** 2;
  return 3958.7613 * 2 * Math.atan2(Math.sqrt(chord), Math.sqrt(1 - chord));
}

test('every shape returns the promised number of unique geographic locations at different latitudes', () => {
  for (const shape of CONVERSATION_SHAPES) {
    for (const count of CONVERSATION_COUNTS) {
      for (const center of markets) {
        for (const radius of [0.1, 6, 30]) {
          const points = conversationDemoPoints(shape.id, count, center, radius);
          assert.equal(points.length, count);
          assert.equal(new Set(points.map((p) => p.id)).size, count);
          assert.equal(new Set(points.map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`)).size, count);
          assert.deepEqual(points.map((p) => p.number), Array.from({ length: count }, (_, i) => i + 1));
          assert.equal(points.filter((p) => p.role === 'reference').length, 1);
          assert.equal(points.filter((p) => p.role === 'gap').length, count === 1 ? 0 : 3);
          assert.equal(points[0].lat, center.lat);
          assert.equal(points[0].lng, center.lng);
          assert.equal(points[0].distanceMiles, 0);
          for (const point of points) {
            assert.ok(Number.isFinite(point.lat) && Number.isFinite(point.lng));
            assert.ok(point.lng >= -180 && point.lng <= 180);
            assert.ok(measuredMiles(center, point) <= radius + 1e-8);
            assert.ok(Math.abs(measuredMiles(center, point) - point.distanceMiles) < 1e-8);
          }
        }
      }
    }
  }
});

test('geometry is deterministic and changing the radius scales distance without changing the point budget', () => {
  for (const shape of CONVERSATION_SHAPES) {
    const first = conversationDemoPoints(shape.id, 48, markets[0], 4);
    assert.deepEqual(conversationDemoPoints(shape.id, 48, markets[0], 4), first);
    const wider = conversationDemoPoints(shape.id, 48, markets[0], 8);
    assert.equal(wider.length, first.length);
    for (let i = 0; i < first.length; i++) {
      assert.equal(wider[i].id, first[i].id);
      assert.ok(Math.abs(wider[i].distanceMiles - first[i].distanceMiles * 2) < 1e-8);
    }
  }
});

test('spokes preserve equal-radius comparisons across four directions and retain the original radii', () => {
  for (const count of CONVERSATION_COUNTS.filter(n => n !== 1)) {
    const points = conversationDemoPoints('spokes', count, markets[3], 8);
    const radii = new Map<number, number>();
    for (const point of points.filter((p) => p.role === 'sample')) {
      const radius = Number(point.distanceMiles.toFixed(6));
      radii.set(radius, (radii.get(radius) ?? 0) + 1);
    }
    assert.equal(radii.size, (count - 4) / 4);
    assert.ok([...radii.values()].every((n) => n === 4));
    for (const original of [2, 4, 8]) assert.ok(radii.has(original));
  }
});

test('preview points do not claim Census income classifications and keep four hubs at every size', () => {
  for (const count of CONVERSATION_COUNTS) {
    const balance = conversationDemoPoints('balance', count, markets[0], 6);
    assert.ok(balance.every((point) => !/income|census|lower third|upper third/i.test(point.label)));
    const multi = conversationDemoPoints('multi', count, markets[0], 6);
    assert.equal(multi.filter((point) => point.role === 'hub').length, count === 1 ? 0 : 4);
  }
});

test('invalid settings fail explicitly instead of quietly changing the promised locations', () => {
  assert.throws(() => conversationDemoPoints('square' as ConversationShape, 16, markets[0], 6), RangeError);
  assert.throws(() => conversationDemoPoints('hex', 19 as ConversationCount, markets[0], 6), RangeError);
  for (const radius of [0, -1, 0.09, 31, NaN, Infinity]) {
    assert.throws(() => conversationDemoPoints('balance', 16, markets[0], radius), RangeError);
  }
  for (const center of [{ lat: NaN, lng: 0 }, { lat: 0, lng: Infinity }, { lat: 86, lng: 0 }, { lat: 0, lng: -181 }]) {
    assert.throws(() => conversationDemoPoints('balance', 16, center, 6), RangeError);
  }
});

test('single point always preserves the chosen map center, independent of the sampling layout and radius', () => {
  for (const shape of CONVERSATION_SHAPES) {
    for (const center of markets) {
      const [point] = conversationDemoPoints(shape.id, 1, center, 0.5);
      assert.equal(point.id, 'location-01');
      assert.equal(point.role, 'reference');
      assert.equal(point.lat, center.lat);
      assert.equal(point.lng, center.lng);
      assert.equal(point.distanceMiles, 0);
      assert.deepEqual(conversationDemoPoints(shape.id, 1, center, 20), [point]);
    }
  }
});
