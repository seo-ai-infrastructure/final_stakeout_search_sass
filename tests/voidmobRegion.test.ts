import test from 'node:test';
import assert from 'node:assert/strict';
import { geoReader } from '../apps/worker/src/voidmobGeo';

const florida = { name: 'Florida', sd_id: '42', available_nodes: '17' };
const nevada = { region: 'US-NV', sd_id: 10, available_nodes: 4 };

test('nine pins share a single US region lookup, without loading city lists', async () => {
  const urls: string[] = [];
  const geo = geoReader(async url => {
    urls.push(String(url));
    return Response.json({ success: true, data: { regions: [nevada, florida] } });
  });
  const ids = await Promise.all(Array.from({ length: 9 }, () => geo.subdivision('FL', 'test')));
  assert.deepEqual(ids, Array(9).fill(42));
  assert.equal(await geo.subdivision('NV', 'test'), 10);
  assert.equal(await geo.subdivision('WI', 'test'), null);
  assert.deepEqual(urls, ['https://dashboard.voidmob.com/api/v1/geo?country=us']);
});

test('subdivision requires an unambiguous positive ID and advertised state capacity', async () => {
  for (const regions of [
    [], [nevada], [{ ...florida, sd_id: null }], [{ ...florida, sd_id: -1 }],
    [{ ...florida, sd_id: '0' }], [{ ...florida, sd_id: '42.3' }],
    [{ ...florida, sd_id: '9007199254740992' }], [{ ...florida, available_nodes: 0 }],
    [{ name: 'FL', sd_id: 42 }], [{ ...florida, available_nodes: 'many' }],
    [florida, { ...florida, name: 'FL', sd_id: 99 }],
    [florida, { ...nevada, sd_id: 42 }],
  ]) {
    const geo = geoReader(async () => Response.json({ data: regions }));
    assert.equal(await geo.subdivision('FL', 'test'), null, JSON.stringify(regions));
  }
});

test('missing credentials and unsupported states cannot request a subdivision', async () => {
  let calls = 0;
  const geo = geoReader(async () => {
    calls++;
    return Response.json({ data: [florida] });
  });
  assert.equal(await geo.subdivision('FL', ''), null);
  for (const state of ['', 'XX', 'constructor', '__proto__']) {
    assert.equal(await geo.subdivision(state, 'test'), null);
  }
  assert.equal(calls, 0);
});

test('a rate limit or failed geo request never supplies a subdivision or leaks across credentials', async () => {
  let calls = 0;
  const geo = geoReader(async () => {
    calls++;
    if (calls === 1) return Response.json({}, { status: 429, headers: { 'Retry-After': '60' } });
    if (calls === 2) return Response.json({ data: [florida] });
    throw new Error('offline');
  });
  assert.equal(await geo.subdivision('FL', 'first'), null);
  assert.equal(await geo.subdivision('NV', 'first'), null);
  assert.equal(calls, 1);
  assert.equal(await geo.subdivision('FL', 'second'), 42);
  assert.equal(await geo.subdivision('FL', 'third'), null);
  assert.equal(calls, 3);
});
