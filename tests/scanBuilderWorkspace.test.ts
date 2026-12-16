import test from 'node:test';
import assert from 'node:assert/strict';
import { usesClassic, pendingSetup } from '../apps/nextjs/src/app/admin/new-map-scan/routing';
import { historyWhere } from '../apps/nextjs/src/app/admin/new-map-scan/businessRules';
test('ordinary Chrome scans open the new builder and explicit classic handoffs are preserved', () => {
  assert(!usesClassic({}));
  assert(!usesClassic({ surface: 'mobile_chrome', utm_source: 'test' }));
  for (const params of [
    { builder: 'classic' },
    { surface: 'mobile_conversation' },
    { surface: 'mobile_maps' },
    { kw: ['one', 'two'] },
    { from: 'scan' },
    { business: 'existing' },
    { near: 'town' },
  ])
    assert(usesClassic(params));
});
test('only a recent saved checkout handoff uses the original wizard', () => {
  const now = 5000000;
  assert(pendingSetup(JSON.stringify({ at: now - 1000, q: 'kw=test' }), now));
  assert(!pendingSetup(JSON.stringify({ at: now - 3600001, q: 'kw=test' }), now));
  for (const s of [null, '{', '{}']) assert(!pendingSetup(s, now));
});
test('an ordinary workspace has no pilot origin and history stays scoped even with matching locations', () => {
  const site = {
    id: 'business',
    name: 'Example',
    centerLat: 31,
    centerLng: -80,
    centerLabel: 'Town',
    domain: null,
    kgmid: null,
    keywords: [],
  };
  for (const owner of ['A', 'B']) {
    const where = historyWhere({ owner, siteId: '', snapshot: null }, site);
    assert.equal(where.userId, owner);
    assert.equal(where.OR.length, 1);
    assert.equal(where.status, 'COMPLETED');
  }
});
