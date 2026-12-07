import test from 'node:test';
import assert from 'node:assert/strict';
import { sameOfficeOrigin, scanClientIdentity, validOfficeRequestKey } from '../packages/core/platformIdentity';

test('shared client binding uses source identities and never a matching name', () => {
  assert.equal(scanClientIdentity({ id: 'a', campaignId: 'c', targetPlaceId: 'place' }), 'google-place:place');
  assert.equal(scanClientIdentity({ id: 'b', campaignId: 'd', targetPlaceId: 'place' }), 'google-place:place');
  assert.notEqual(scanClientIdentity({ id: 'a', campaignId: 'c' }), scanClientIdentity({ id: 'b', campaignId: 'd' }));
  assert.equal(scanClientIdentity({ id: 'a', campaignId: 'c', targetKgmid: '/g/one' }), 'google-entity:/g/one');
});

test('Office mutation requests reject a different browser origin', () => {
  const url = 'https://www.stakeoutsearch.com/api/office';
  assert.equal(sameOfficeOrigin(new Request(url, { headers: { origin: 'https://www.stakeoutsearch.com' } })), true);
  assert.equal(sameOfficeOrigin(new Request(url, { headers: { origin: 'https://elsewhere.example' } })), false);
  assert.equal(sameOfficeOrigin(new Request(url, { headers: { 'sec-fetch-site': 'cross-site' } })), false);
});

test('Office idempotency keys are bounded and contain no query or path fragments', () => {
  assert.equal(validOfficeRequestKey('2d336049-ea89-42d2-87a1-38906ab25e37'), true);
  for (const value of ['', 'short', 'x'.repeat(101), 'x'.repeat(20) + '/other', null, {}]) assert.equal(validOfficeRequestKey(value), false);
});
