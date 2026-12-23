import test from 'node:test';
import assert from 'node:assert/strict';
import { placeOnPoint, WATER_ASKS } from '../apps/worker/src/waterPoint';
import { circuitReason, emptyCircuit, finishCircuit } from '../apps/worker/src/mobileCircuitState';
import { failureCode, isDeviceAttributable, refusedOnWater } from '../packages/core/fleetHealth';
import { failureKind, kindLabel } from '../packages/core/runLog';

// DuoPlus's own words for a grid point in a river (23 Dec 2026).
const refusal = () => new Error('DuoPlus rejected /api/v1/cloudPhone/update: Success {"phone1":"Countries in the current geographic location are not supported at the moment."} (code 200)');

test('a point refused as water is asked for again on the same phone, and used once DuoPlus takes it', async () => {
  let asked = 0, pauses = 0;
  await placeOnPoint(async () => { if (++asked <= 3) throw refusal(); }, async () => void pauses++);
  assert.deepEqual([asked, pauses], [4, 3]);
});

test('a point refused every time fails as a point on water, never as a phone fault', async () => {
  let asked = 0;
  const e = await placeOnPoint(async () => { asked++; throw refusal(); }, async () => {}).then(() => null, (x) => x as Error);
  assert.equal(asked, WATER_ASKS + 1);
  assert.equal(failureCode(e), 'DUOPLUS_POINT_ON_WATER');
  assert.equal(isDeviceAttributable(failureCode(e)), false, 'a good phone is not paused for it');
  assert.equal(isDeviceAttributable(failureCode(refusal())), false);
  assert.equal(kindLabel(failureKind(e)), 'The grid point is on water');
  assert.ok(refusedOnWater(e!.message), 'still recognised as the same refusal');
});

test('any other refusal is passed on at once', async () => {
  let asked = 0;
  await assert.rejects(placeOnPoint(async () => { asked++; throw new Error('DuoPlus rejected /api/v1/cloudPhone/update: the device is being configured (code 400)'); }, async () => assert.fail('no pause')), /being configured/);
  assert.equal(asked, 1);
});

test('losing the phone while waiting to ask again ends the try', async () => {
  await assert.rejects(placeOnPoint(async () => { throw refusal(); }, async () => { throw new Error('DEVICE_LEASE_LOST'); }), /DEVICE_LEASE_LOST/);
});

test('water points never put the rest of the scan on hold', () => {
  let state = emptyCircuit();
  const now = Date.UTC(2026, 11, 23, 13, 56);
  for (const [i, phone] of ['a', 'b', 'c', 'a', 'b'].entries()) {
    const e = i % 2 ? refusal() : new Error('DUOPLUS_POINT_ON_WATER this point is on open water (Countries in the current geographic location are not supported at the moment)');
    const r = finishCircuit(state, { token: 't' + i, phone, started: now + i * 1000, reason: circuitReason(failureKind(e), e.message) }, now + i * 1000);
    state = r.state;
    assert.equal(r.transition, null);
  }
  assert.equal(state.hold, undefined);
  // The hold itself still works for what it is for.
  let gps = emptyCircuit();
  for (const [i, phone] of ['a', 'b', 'c'].entries()) gps = finishCircuit(gps, { token: 't' + i, phone, started: now, reason: circuitReason('LOCATION_GPS_STALE') }, now).state;
  assert.equal(gps.hold?.reason, 'LOCATION_GPS_STALE');
});
