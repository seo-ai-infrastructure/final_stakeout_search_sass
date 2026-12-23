import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlace, placeOf } from '../packages/core/placeCheck';
import { describeFixes, settledFixProof } from '../packages/core/locationProof';
import { kindLabel } from '../packages/core/runLog';

const mead = { lat: 40.217, lng: -105.047, city: 'Mead', stateCode: 'CO', zips: ['80542'] };
const erie = { lat: 40.072, lng: -105.047 };
const device = ' - From your device';

test('a line left over from the phone’s last search is caught, at the bottom or at the top', () => {
  const r = checkPlace(mead, { top: 'Longmont, CO 80504', bottom: 'Erie, Colorado' + device }, erie);
  assert.deepEqual([r.verdict, r.line], ['leftover', 'Erie, Colorado' + device]);
  assert.equal(checkPlace(mead, { top: 'Erie, CO', bottom: '80504, Colorado' + device }, erie).verdict, 'leftover');
  assert.equal(checkPlace(mead, { top: 'Erie, CO', bottom: 'Erie, Colorado' + device }, erie).verdict, 'elsewhere');
});

test('neighbouring towns are normal, wherever the phone was before', () => {
  for (const line of ['Longmont, CO 80504', 'Mead, CO', 'Platteville, CO 80651', 'Firestone, CO', 'Hilltop Village, Longmont, CO'])
    for (const before of [null, erie, { lat: 40.2, lng: -105.1 }, { lat: 28, lng: -82 }])
      assert.equal(checkPlace(mead, { top: line, bottom: line + device }, before).verdict, 'ok', line);
  // The previous point's town, when this point is in it or beside it.
  assert.equal(checkPlace(erie, { top: 'Erie, CO', bottom: 'Erie, Colorado' + device }, { lat: 40.03, lng: -105.05 }).verdict, 'ok');
});

test('far ZIP centres, shared names and the point’s own ZIP are not mismatches', () => {
  const vegas = { lat: 36.33, lng: -115.3, city: 'Las Vegas', stateCode: 'NV', zips: ['89166'] };
  assert.equal(checkPlace(vegas, { top: 'Las Vegas, NV', bottom: '89161, Nevada' + device }).verdict, 'ok');
  const redding = { lat: 40.587, lng: -122.39, city: 'Redding', stateCode: 'CA', zips: ['96003'] };
  assert.equal(checkPlace(redding, { top: 'Columbia, Redding, CA', bottom: 'Columbia, California' + device }).verdict, 'ok');
  const dc = { lat: 38.93, lng: -77.1, city: 'Washington', stateCode: 'DC', zips: ['20016'] };
  assert.equal(checkPlace(dc, { top: 'Palisades, Washington', bottom: 'Palisades, Washington, DC' + device }).verdict, 'ok');
  assert.equal(checkPlace({ ...mead, zips: ['80542', '89161'] }, { bottom: '89161, Nevada' + device }).verdict, 'ok');
});

test('another state or a far town is refused; an unknown place says nothing', () => {
  assert.equal(checkPlace(mead, { top: 'Orlando, FL', bottom: 'Mead, Colorado' + device }).verdict, 'leftover');
  assert.equal(checkPlace(mead, { bottom: 'Orlando, Florida' + device }).verdict, 'elsewhere');
  assert.equal(checkPlace(mead, { top: 'Pueblo, CO' }).verdict, 'elsewhere');
  assert.equal(checkPlace(mead, { top: 'Nowhere At All, CO', bottom: 'From your device' }).verdict, 'ok');
  assert.equal(checkPlace(mead, {}).verdict, 'ok');
  assert.equal(placeOf('Longmont, CO 80504 (top of the results)')?.zip, '80504');
  assert.equal(kindLabel('LOCATION_OTHER_PLACE'), 'Google named a place away from the point');
});

test('a refused point says how far and how old Android’s positions were', () => {
  const meta = ['gps_capture_start_elapsed_ms=1000000', 'gps_search_started_elapsed_ms=1050000', 'gps_search_fix=last location=Location[fused 40.217000,-105.047000 hAcc=20.0 et=+15m0s0ms]'].join('\n');
  assert.equal(describeFixes(mead, meta), 'at the keyword fused: 0 m from the point, 150 s old, taken 100 s before the run, ±20 m');
  assert.equal(describeFixes(mead, ''), 'no position in the run');
});

test('an older position counts only when the phone came from elsewhere and it is on this point', () => {
  const line = '80504, Colorado' + device;
  const meta = (lat: number, at: string, extra = '') => ['gps_capture_start_elapsed_ms=1000000', 'gps_observed_elapsed_ms=1090000', `gps_search_fix=last location=Location[fused ${lat.toFixed(6)},-105.047000 hAcc=20.0 et=${at}]`, extra].join('\n');
  const fresh = meta(40.217, '+15m0s0ms');
  assert.equal(settledFixProof(mead, line, fresh, erie, true)?.fixAgeMs, 190000);
  const refused: [string, ReturnType<typeof settledFixProof>][] = [
    ['still on the previous point', settledFixProof(mead, line, meta(40.072, '+15m0s0ms'), erie, true)],
    ['previous point is the same place', settledFixProof(mead, line, fresh, { lat: 40.2171, lng: -105.047 }, true)],
    ['previous point unknown', settledFixProof(mead, line, fresh, null, true)],
    ['older than ten minutes', settledFixProof(mead, line, meta(40.217, '+5m0s0ms'), erie, true)],
    ['Google used the IP address', settledFixProof(mead, 'Longmont, Colorado - From your IP address', fresh, erie, true)],
    ['another search', settledFixProof(mead, line, fresh, erie, false)],
    ['the script reported a failure', settledFixProof(mead, line, meta(40.217, '+15m0s0ms', 'done_status=failed'), erie, true)],
    ['a newer position elsewhere', settledFixProof(mead, line, meta(40.217, '+15m0s0ms', 'gps_fix=last location=Location[gps 40.072000,-105.047000 hAcc=5.0 et=+17m0s0ms]'), erie, true)],
  ];
  for (const [why, r] of refused) assert.equal(r, null, why);
});
