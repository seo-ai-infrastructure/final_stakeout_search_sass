import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishedBefore, keepResult } from '../packages/core/rerun';

test('re-run ISP: a proxy failure in "Mix of ISPs" moves to the next ISP; other cases keep theirs', async () => {
  const { rerunIsp } = await import('../packages/core/rerun');
  const mix = ['Spectrum Business', 'Spectrum', 'Tillman Fiberco', 'Frontier Communications'];
  const gate = 'PROXY_GATE_REJECTED LIST_CITY_ISP:10064:NOT_RESIDENTIAL_AS53366';
  assert.equal(rerunIsp('Tillman Fiberco', 'mix', mix, gate), 'Frontier Communications');
  assert.equal(rerunIsp('Frontier Communications', 'mix', mix, gate), 'Spectrum Business', 'wraps around');
  assert.equal(rerunIsp('Tillman Fiberco', 'mix', ['Tillman Fiberco'], gate), '', 'no other ISP: any ISP');
  assert.equal(rerunIsp('Tillman Fiberco', 'single', mix, gate), 'Tillman Fiberco', 'a single chosen ISP is kept');
  assert.equal(rerunIsp('Tillman Fiberco', 'mix', mix, 'LOCATION_UNVERIFIED'), 'Tillman Fiberco', 'other failures keep theirs');
  assert.equal(rerunIsp(null, 'mix', mix, gate), 'Spectrum Business');
});

test('a finished point searched again keeps its result, and the evidence behind it, when the new search fails', () => {
  const meta = { rankFrom: 'none', attempts: [{ reason: 'offline' }], finishedBefore: { bundle: 'scans/s/pin/first/raw.tar.gz', video: 'scans/s/pin/first/video.mp4', sha256: 'abc' } };
  const kept = finishedBefore(meta);
  assert.ok(kept);
  const back = keepResult(meta, kept, 'CANCELLED: stopped by the user');
  assert.deepEqual([back.status, back.lastError, back.dumpsTarUrl, back.videoUrl, back.evidenceSha256], ['COMPLETED', null, 'scans/s/pin/first/raw.tar.gz', 'scans/s/pin/first/video.mp4', 'abc']);
  const { rerunFailed, ...rest } = back.proxyMeta as Record<string, unknown>;
  assert.deepEqual(rest, { rankFrom: 'none', attempts: [{ reason: 'offline' }] }, 'the marker is gone, the rest is untouched');
  assert.equal((rerunFailed as { reason: string }).reason, 'CANCELLED: stopped by the user');
  // A point that failed before has no result to keep: it fails (and is refunded) as always.
  for (const m of [null, undefined, {}, { finishedBefore: true }, { attempts: [] }]) assert.equal(finishedBefore(m), null);
  assert.deepEqual(finishedBefore({ finishedBefore: { bundle: null, video: null } }), { bundle: null, video: null, sha256: null });
});
