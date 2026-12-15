import test from 'node:test';
import assert from 'node:assert/strict';
import {
  coordinatePair,
  keywordsForSetup,
  historyWhere,
} from '../apps/nextjs/src/app/admin/new-map-scan/businessRules';

const data = { owner: 'owner', siteId: 'main', snapshot: { lat: 30, lng: -81 } };
const site = {
  id: 'other',
  name: 'Sample',
  centerLat: 32,
  centerLng: -83,
  centerLabel: 'Sample',
  keywords: [],
  kgmid: null,
  domain: null,
};

test('location history is owner-scoped and only completed mobile Chrome scans qualify', () => {
  const filter = historyWhere(data, site);
  assert.equal(filter.userId, 'owner');
  assert.equal(filter.targetType, 'mobile_chrome');
  assert.equal(filter.status, 'COMPLETED');
  assert.equal(filter.targetBusiness.equals, site.name);
  assert.equal(filter.OR.length, 1);
  assert.equal(historyWhere(data, { ...site, id: 'main' }).OR.length, 2);
});
test('listing IDs match the specific listing, with a coordinate check for legacy scans', () => {
  const filter = historyWhere(data, { ...site, kgmid: '/g/test01' });
  assert.deepEqual(filter.OR[0], { targetKgmid: '/g/test01' });
  assert.deepEqual(filter.OR[1], { targetKgmid: null, OR: historyWhere(data, site).OR });
});
test('address and keyword parsing never silently defaults to a prior business', () => {
  assert.equal(coordinatePair(''), null);
  assert.equal(coordinatePair('120 High Street'), null);
  assert.equal(coordinatePair('29, -320'), null);
  assert.deepEqual(coordinatePair(' 28.123, -81.54 '), {
    lat: 28.123,
    lng: -81.54,
    label: '28.123, -81.54',
    kind: 'Coordinates',
  });
  assert.deepEqual(keywordsForSetup(' Roof  repair,roof repair\n new roof , '), ['Roof repair', 'new roof']);
});
