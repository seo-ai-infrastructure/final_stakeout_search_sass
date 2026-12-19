import test from 'node:test';
import assert from 'node:assert/strict';
import { updateHub } from '../apps/worker/src/voidmobHub';
import { carrierAttemptAllowed, hubCooldownKey } from '../packages/core/mobileTargets';
import { circuitReason, claimCircuit, finishCircuit } from '../apps/worker/src/mobileCircuitState';
import { isProxyProblem } from '../packages/core/proxyWait';

const madison = { rung: 'MOBILE_HUB', place: 'Madison, WI' };
const key = hubCooldownKey(madison)!;
const refused = new Error('DuoPlus rejected /api/v1/proxy/update: The proxy must detect availability (code 405)');
const unexpected = async (): Promise<void> => { throw new Error('unexpected update'); };

// Model Redis SET NX and atomic compare-and-publish with a controllable clock.
class Store {
  now = 0;
  entries = new Map<string, { value: string; until: number }>();
  async get(k: string) {
    const entry = this.entries.get(k);
    return entry && entry.until > this.now ? entry.value : null;
  }
  async set(k: string, token: string, _ex: 'EX', ttl: number, _nx: 'NX') {
    if ((this.entries.get(k)?.until ?? 0) > this.now) return null;
    this.entries.set(k, { value: token, until: this.now + ttl });
    return 'OK';
  }
  async eval(_script: string, count: 1, k: string, token: string, value: string, ttl: number) {
    assert.equal(count, 1);
    if (this.entries.get(k)?.value !== token || this.entries.get(k)!.until <= this.now) return 0;
    if (value) this.entries.set(k, { value, until: this.now + ttl });
    else this.entries.delete(k);
    return 1;
  }
}

test('nine simultaneous pins share a cold city, then each successful phone must do its own update', async () => {
  const store = new Store();
  let calls = 0;
  const run = () => updateHub(store, madison, true, async () => { calls++; });
  const statuses = await Promise.all(Array.from({ length: 9 }, run));
  assert.equal(calls, 1);
  assert.equal(statuses.filter(s => s === 'checking').length, 8);
  assert.equal(statuses.filter(s => s === 'updated').length, 1);
  assert.equal(await store.get(key), 'ready');
  assert.deepEqual(await Promise.all([run(), run()]), ['updated', 'updated']);
  assert.equal(calls, 3);
  store.now = 30;
  assert.equal(await store.get(key), null);
  assert.equal(isProxyProblem('PROXY_HUB_PENDING another phone is checking'), true);
});

test('a definitive refusal cools only that city for five minutes, without extending on hits', async () => {
  const store = new Store();
  await assert.rejects(updateHub(store, madison, true, async () => { throw refused; }), refused);
  assert.equal(await store.get(key), 'unavailable');
  store.now = 299;
  assert.equal(await updateHub(store, madison, true, unexpected), 'cooling');
  // A city-only plan still has access when there is no eligible US carrier.
  assert.equal(await updateHub(store, madison, false, async () => {}), 'updated');
  assert.equal(await updateHub(store, { ...madison, place: 'Madison, AL' }, true, async () => {}), 'updated');
  store.now++;
  assert.equal(await updateHub(store, madison, true, async () => {}), 'updated');
  // One failed warm session must not suppress concurrent successes.
  await assert.rejects(updateHub(store, madison, true, async () => { throw refused; }), refused);
  assert.equal(await store.get(key), 'ready');
});

test('lease loss and transient failures release the probe without recording a city refusal', async () => {
  const store = new Store();
  for (const error of [new Error('DEVICE_LEASE_LOST'), new Error('DuoPlus 429'), new Error('timeout')]) {
    await assert.rejects(updateHub(store, madison, true, async () => { throw error; }), error);
    assert.equal(await store.get(key), null);
  }
});

test('a slow, expired probe cannot overwrite a newer verdict', async () => {
  const store = new Store();
  await assert.rejects(updateHub(store, madison, true, async () => {
    store.now = 121;
    assert.equal(await updateHub(store, madison, true, async () => {}), 'updated');
    throw refused;
  }), refused);
  assert.equal(await store.get(key), 'ready');
});

test('a busy local check cannot expand an operator grant or keep using a revoked customer plan', () => {
  const us = { rung: 'MOBILE_CARRIER_FALLBACK' };
  assert.equal(carrierAttemptAllowed('off', false, [us]), false);
  assert.equal(carrierAttemptAllowed('scan', true, [madison, us]), false);
  assert.equal(carrierAttemptAllowed('scan', false, [madison, us]), true);
  assert.equal(carrierAttemptAllowed('scan', false, [us, madison]), false);
  assert.equal(carrierAttemptAllowed('scan', false, [us]), true);
  assert.equal(carrierAttemptAllowed('customer', false, [us, madison]), true);
});

test('pending city releases only the matching recovery probe without counting a failure', () => {
  const event = { token: 'mine', phone: 'a', started: 10, reason: circuitReason('PROXY_HUB_PENDING') };
  const initial = { attempts: [], hold: { reason: 'LOCATION_FROM_IP', retryAt: 10 } };
  const probe = claimCircuit(initial, 'mine', 10).state;
  assert.deepEqual(finishCircuit(probe, event, 30), { state: initial, transition: null });
  assert.equal(finishCircuit(probe, { ...event, token: 'other' }, 30).state, probe);
  const open = { attempts: [] };
  assert.equal(finishCircuit(open, event, 30).state, open);
});

test('non-hubs and Redis errors cannot suppress verification or swallow update errors', async () => {
  const store = new Store();
  let writes = 0;
  store.set = async () => { writes++; throw new Error('unreachable'); };
  for (const rung of ['MOBILE_CARRIER_FALLBACK', 'MOBILE_ZIP', 'MOBILE_STATE_FALLBACK']) {
    assert.equal(await updateHub(store, { ...madison, rung }, true, async () => {}), 'updated');
  }
  assert.equal(writes, 0);
  await assert.rejects(updateHub(store, madison, true, async () => { throw refused; }), refused);
  assert.equal(writes, 1);
  assert.equal(await updateHub(store, madison, true, async () => {}), 'updated');
  assert.equal(writes, 2);
});
