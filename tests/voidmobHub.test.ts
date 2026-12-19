import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingHubError, updateHub } from '../apps/worker/src/voidmobHub';
import { failureKind } from '../packages/core/runLog';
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

test('a definitive refusal cools only that city for 30 seconds, without extending on hits', async () => {
  const store = new Store();
  await assert.rejects(updateHub(store, madison, true, async () => { throw refused; }), refused);
  assert.equal(await store.get(key), 'unavailable');
  store.now = 29;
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
    store.now = 31;
    assert.equal(await updateHub(store, madison, true, async () => {}), 'updated');
    throw refused;
  }), refused);
  assert.equal(await store.get(key), 'ready');
});

test('only a live owner renews its 30s lease, and even a hung probe expires by two minutes', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1000 });
  const store = new Store();
  await updateHub(store, madison, true, async () => {
    const token = await store.get(key);
    assert.match(token!, /^checking:/);
    for (let n = 1; n <= 12; n++) {
      store.now = n * 10;
      t.mock.timers.tick(10_000);
      await new Promise<void>(resolve => setImmediate(resolve));
      if (n <= 9) {
        assert.equal(await store.get(key), token);
        assert.equal(store.entries.get(key)!.until, store.now + 30);
      }
      if (n === 4) assert.equal(await updateHub(store, madison, true, unexpected), 'checking');
    }
    assert.equal(await store.get(key), null);
  });
  assert.equal(await store.get(key), null);
});

test('busy city alone is deferred, but a partial failure retains carrier counts for the attempt log', () => {
  assert.equal(failureKind(pendingHubError([])), 'PROXY_HUB_PENDING');
  const mixed = pendingHubError([
    'MOBILE_CARRIER_FALLBACK:secret1:UPDATE_FAILED',
    'MOBILE_CARRIER_FALLBACK:secret2:MOBILE_CARRIER_UNVERIFIED',
    'MOBILE_CARRIER_FALLBACK:secret3:UPDATE_FAILED',
  ]);
  assert.equal(failureKind(mixed), 'PROXY_HUB_PARTIAL');
  assert.equal(isProxyProblem(mixed.message), true);
  assert.match(mixed.message, /UPDATE_FAILED=2/);
  assert.match(mixed.message, /MOBILE_CARRIER_UNVERIFIED=1/);
  assert.doesNotMatch(mixed.message, /secret/);
  assert.equal(circuitReason(failureKind(mixed)), 'PROXY_HUB_PENDING');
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
