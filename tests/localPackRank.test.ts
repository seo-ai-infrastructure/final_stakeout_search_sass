import test from 'node:test';
import assert from 'node:assert/strict';
import { isLocalPackSurface, packMetricRank, packRankReading } from '../packages/core/localRank';

const pack = { rankSource: 'local_pack_full', localPack: { onPage: true, opened: true, moreButton: true } };
const solo = { finderShown: false, rankFrom: 'single_business', rankSource: 'none', localPack: { onPage: false, opened: false, moreButton: false } };
const finder = [{ name: 'A listed firm', ad: false, pos: 1 }];

test('a saved Finder or pack result can establish a rank or a top-20 miss, including older pins', () => {
  for (const proxyMeta of [pack, { finderShown: true }, { finderShown: false, rankFrom: 'map_pack' }]) {
    assert.deepEqual(packRankReading({ proxyMeta, rankFound: null }), { kind: 'outside' });
    assert.deepEqual(packRankReading({ proxyMeta, rankFound: 20 }), { kind: 'ranked', rank: 20 });
    assert.deepEqual(packRankReading({ proxyMeta, rankFound: 21 }), { kind: 'outside' });
  }
  assert.deepEqual(packRankReading({ rankFound: null, insights: { finder } }), { kind: 'outside' });
  assert.deepEqual(packRankReading({ rankFound: null, insights: { finder, you: { pos: 6 } } }), { kind: 'ranked', rank: 6 });
  assert.deepEqual(packRankReading({ rankFound: 8 }), { kind: 'ranked', rank: 8 });
});

test('only a confirmed rival panel without a pack receives other_onebox', () => {
  const pin = { proxyMeta: solo, rankFound: null, topCompetitors: ['Panel owner'] };
  assert.deepEqual(packRankReading(pin, 'Rival business'), { kind: 'other_onebox' });
  assert.deepEqual(packRankReading(pin, 'Panel owner'), { kind: 'own_onebox' });
  assert.deepEqual(packRankReading({ ...pin, rankFound: 1 }), { kind: 'own_onebox' });
  for (const topCompetitors of [undefined, [], [''], ['One', 'Two']]) {
    assert.deepEqual(packRankReading({ ...pin, topCompetitors }), { kind: 'unknown' });
  }
  assert.deepEqual(packRankReading({ ...pin, rankFound: 5 }), { kind: 'unknown' });
  assert.deepEqual(packRankReading({ ...pin, status: 'FAILED' }), { kind: 'unknown' });
  assert.deepEqual(packRankReading({ ...pin, proxyMeta: null }), { kind: 'unknown' });
});

test('mixed captures use the independent Finder result and never import an AI or panel rank into the pack', () => {
  for (const rankFrom of ['single_business', 'ai_overview_list']) {
    const pin = { proxyMeta: { ...solo, rankFrom, localPack: { onPage: true } }, rankFound: 1 };
    assert.deepEqual(packRankReading(pin), { kind: 'unknown' });
    assert.deepEqual(packRankReading({ ...pin, insights: { finder, you: { pos: 7 } } }), { kind: 'ranked', rank: 7 });
    assert.deepEqual(packRankReading({ ...pin, insights: { finder, you: { pos: null } } }), { kind: 'outside' });
  }
  assert.deepEqual(packRankReading({ proxyMeta: { finderShown: false, rankFrom: 'ai_overview_list' }, rankFound: 3 }), { kind: 'none' });
  assert.deepEqual(packRankReading({ proxyMeta: { finderShown: false, rankFrom: 'none' }, rankFound: null }), { kind: 'none' });
});

test('Google Search scoring separates measured misses, OneBoxes, and unmeasured points', () => {
  assert.equal(packMetricRank({ kind: 'ranked', rank: 4 }), 4);
  assert.equal(packMetricRank({ kind: 'outside' }), null);
  assert.equal(packMetricRank({ kind: 'own_onebox' }), 1);
  assert.equal(packMetricRank({ kind: 'other_onebox' }), null);
  assert.equal(packMetricRank({ kind: 'none' }), undefined);
  assert.equal(packMetricRank({ kind: 'unknown' }), undefined);
  assert.ok(isLocalPackSurface('mobile_google') && isLocalPackSurface('mobile_chrome'));
  for (const surface of ['mobile_maps', 'mobile_apple', 'desktop_aimode', 'mobile_conversation']) assert.equal(isLocalPackSurface(surface), false);
});
