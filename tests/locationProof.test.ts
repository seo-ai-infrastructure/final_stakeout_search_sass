import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateBackedLocation } from '../packages/core/locationProof';

const point = { lat: 40.744582, lng: -74.015976 };
const footer = '10011, New York, NY - From your device';
const fix = 'gps_fix=last location=Location[gps 40.744582,-74.015976 hAcc=15.0 et=+1h1m1s250ms]';
const meta = ['location_refreshed=1','gps_capture_start_uptime=3650.00','gps_observed_uptime=3662.00',fix].join('\n');

test('Hoboken ZIP mismatch is acceptable only with current nearby precise device fix', () => {
  const proof = coordinateBackedLocation(point, footer, meta);
  assert.ok(proof);
  assert.equal(proof.observedZip, '10011');
  assert.equal(proof.observedState, 'NY');
  assert.equal(proof.fixDistanceM, 0);
  assert.equal(proof.fixAgeMs, 750);
});
test('original recordings without GPS proof cannot be promoted to verified', () => {
  assert.equal(coordinateBackedLocation(point, footer, 'location_refreshed=1'), null);
});
test('missing refresh, IP-derived footer, missing footer and distant ZIP remain refused', () => {
  assert.equal(coordinateBackedLocation(point, footer, meta.replace('location_refreshed=1','location_refreshed=0')), null);
  assert.equal(coordinateBackedLocation(point, footer.replace('From your device','From your IP address'), meta), null);
  assert.equal(coordinateBackedLocation(point, null, meta), null);
  assert.equal(coordinateBackedLocation(point, '90210, Beverly Hills, CA - From your device', meta), null);
  assert.equal(coordinateBackedLocation(point, '10011, New York, CA - From your device', meta), null);
  assert.equal(coordinateBackedLocation(point, '10011 - From your device', meta + '\nblocked=failed'), null);
});
test('stale, pre-run, future, inaccurate and wrong-coordinate device fixes do not pass', () => {
  for (const broken of [
    meta.replace('gps_capture_start_uptime=3650.00','gps_capture_start_uptime=3661.50'),
    meta.replace('gps_observed_uptime=3662.00','gps_observed_uptime=3800.00'),
    meta.replace('gps_observed_uptime=3662.00','gps_observed_uptime=3661.00'),
    meta.replace('hAcc=15.0','hAcc=500.0'),
    meta.replace('40.744582,-74.015976','40.730109,-74.015976'),
    meta.replace('40.744582,-74.015976','40******,-74******'),
    meta.replace('et=+1h1m1s250ms','et=missing'),
  ]) assert.equal(coordinateBackedLocation(point, footer, broken), null, broken);
});
test('a conflicting fresh precise fix fails closed', () => {
  assert.equal(coordinateBackedLocation(point, footer, meta + '\n' + fix.replace('gps ', 'fused ').replace('40.744582','40.730109')), null);
});
test('accepts newer Android fused providers and multi-day elapsed realtime', () => {
  const multi = meta.replace('3650.00','90050.00').replace('3662.00','90062.00')
    .replace('Location[gps','Location[fused').replace('+1h1m1s250ms','+1d1h1m1s250ms');
  const proof = coordinateBackedLocation(point, footer, multi);
  assert.ok(proof);
  assert.equal(proof.deviceFix.provider, 'fused');
  assert.equal(proof.fixAgeMs, 750);
});

test('framework elapsed clock repairs incompatible virtual device uptime without trusting a cached coordinate', () => {
  const frameworkFix = fix.replace('+1h1m1s250ms', '+328d16h55m53s396ms');
  const at = (((328 * 24 + 16) * 60 + 55) * 60 + 53) * 1000 + 396;
  const legacy = meta.replace(fix, frameworkFix).replace('3650.00','158808.25').replace('3662.00','158927.67');
  assert.equal(coordinateBackedLocation(point, footer, legacy), null);
  const sameClock = legacy + '\ngps_capture_start_elapsed_ms=' + (at - 100000) + '\ngps_observed_elapsed_ms=' + (at + 1000);
  const result = coordinateBackedLocation(point, footer, sameClock);
  assert.ok(result);
  assert.equal(result.clockSource, 'android_framework_elapsed');
  assert.equal(result.fixAgeMs, 1000);
  assert.equal(result.fixDistanceM, 0);
  assert.equal(coordinateBackedLocation(point, footer, sameClock.replace(''+(at+1000), ''+(at+121000))), null);
  assert.equal(coordinateBackedLocation(point, footer, sameClock.replace(''+(at-100000), ''+(at+1))), null);
  assert.equal(coordinateBackedLocation(point, footer, sameClock.replace('gps_observed_elapsed_ms=', 'missing_clock=')), null);
  assert.equal(coordinateBackedLocation(point, footer, sameClock + '\ngps_observed_elapsed_ms=' + (at+1000)), null);
  assert.equal(coordinateBackedLocation(point, footer, sameClock.replace('hAcc=15.0','hAcc=200.0')), null);
});
test('partial framework clock cannot silently fall back to matching kernel uptime', () => {
  assert.equal(coordinateBackedLocation(point, footer, meta + '\ngps_capture_start_elapsed_ms=3650000'), null);
  assert.equal(coordinateBackedLocation(point, footer, meta + '\ngps_observed_elapsed_ms=3662000'), null);
});
