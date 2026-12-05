import test from 'node:test';
import assert from 'node:assert/strict';
import { nearWins, pointShares } from '../apps/nextjs/src/lib/buyingPower';
import { gridColumns } from '../apps/nextjs/src/lib/gridColumns';
import { includesMapPin, mapPinsForFocus, toggleMapFocus } from '../apps/nextjs/src/lib/mapFocus';

const location = (id: string, rankFound: number | null, income: number, status = 'COMPLETED') => ({
  id, status, rankFound, lat: 28, lng: -82,
  census: { v: 'acs2024', tract: { id: 'tract-' + id, inc: income, own: 1000, occ: 2000, own_pct: 50 } },
});
const pins = [location('rank4', 4, 100000), location('rank6', 6, 140000), location('won', 2, 140000), location('rank7', 7, 140000), location('lower-income', 5, 99000), location('failed', 5, 140000, 'FAILED')];

test('near-win selection keeps the existing eligibility and creates only those 2D markers and 3D click targets', () => {
  const near = nearWins(pins);
  assert.deepEqual(near.ids, ['rank4', 'rank6']);
  const focus = toggleMapFocus(null, { kind: 'near-wins', ids: near.ids });
  assert.deepEqual(mapPinsForFocus(pins, focus).map((p) => p.id), near.ids, 'nonselected marker objects are never created');
  const shares = pointShares(pins);
  const all = gridColumns(pins, shares, (p) => p.rankFound, 2);
  const selected = gridColumns(pins, shares, (p) => p.rankFound, 2, () => false, (p) => includesMapPin(focus, p.id));
  assert.deepEqual(selected.features.map((f) => f.id), near.ids, 'hidden columns are absent from the clickable GeoJSON source');
  for (const feature of selected.features) assert.deepEqual(feature, all.features.find((f) => f.id === feature.id), 'filtering preserves the original grid height, geometry and colour');
  const restored = toggleMapFocus(focus, { kind: 'near-wins', ids: near.ids });
  assert.equal(restored, null);
  assert.equal(mapPinsForFocus(pins, restored).length, pins.length);
  assert.equal(gridColumns(pins, shares, (p) => p.rankFound, 2, () => false, (p) => includesMapPin(restored, p.id)).features.length, pins.length);
});

test('AI and demographic selections replace one another, only their own toggle restores all, and clearing supports a competitor change', () => {
  const ai = toggleMapFocus(null, { kind: 'ai', key: 'named', ids: ['won'] });
  const near = toggleMapFocus(ai, { kind: 'near-wins', ids: ['rank4', 'rank6'] });
  assert.equal(near?.kind, 'near-wins', 'an unrelated AI focus does not make the near-win button toggle off');
  assert.deepEqual(mapPinsForFocus(pins, near).map((p) => p.id), ['rank4', 'rank6']);
  const otherAi = toggleMapFocus(near, { kind: 'ai', key: 'unread', ids: ['rank7'] });
  assert.equal(otherAi?.kind, 'ai');
  assert.deepEqual(mapPinsForFocus(pins, otherAi).map((p) => p.id), ['rank7']);
  assert.equal(toggleMapFocus(otherAi, { kind: 'ai', key: 'unread', ids: ['rank7'] }), null);
  assert.equal(mapPinsForFocus(pins, null).length, pins.length, 'clearing focus returns every point when the business changes');
  const empty = toggleMapFocus(null, { kind: 'ai', key: 'unread', ids: [] });
  assert.deepEqual(mapPinsForFocus(pins, empty), [], 'an empty selection never silently restores unrelated points');
});
