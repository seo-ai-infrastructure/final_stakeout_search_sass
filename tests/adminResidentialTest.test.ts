import { meteredOnlyRecovery } from '../packages/core/mobileRecovery';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {
  adminTestAttempts, adminTestNetwork, isAdminResidentialTest, readResidentialReservation,
  residentialComparisonReceipt, residentialReservationKey, reserveResidentialComparison,
} from '../packages/core/adminResidentialTest';
import { Prisma } from '@prisma/client';
import { CONVERSATION_RERUN_PENDING } from '../packages/core/rerun';
import { conversationJobMatches, mayRunConversationPin } from '../apps/worker/src/conversationRetryJob';
import { CONVERSATION_SURFACE, conversationRetryKey } from '../packages/core/conversationCapture';
import { assertAdminTestReplay } from '../packages/core/adminTest';
import { homeHasRoom } from '../packages/core/networkChoice';

const now = Date.UTC(2026, 11, 6, 4, 28);
const health = {
  at: new Date(now).toISOString(), appleMaps: { ready: true, captureMode: 'adb_chrome', adminResidentialComparison: true },
  proxySellerKey: true, proxyProviders: ['proxyseller', 'decodo'],
  traffic: { at: new Date(now - 8 * 60_000).toISOString(), leftBytes: 388_723_829, expires: '22.12.2026 23:59:59' },
};
const scan = {
  id: 'scan', userId: 'admin1', requestKey: 'admin1:test:12345678-test-key', network: 'residential',
  targetType: 'mobile_apple', totalPins: 1, creditsCharged: 0, scheduleType: 'once', scheduleCron: null,
  laneOnly: false, gridSize: 3, spacingKm: 1.60934, proxyRegion: 'new-york', phoneModel: 'device:SAPtq',
};

test('residential selection is explicit and limited to one Apple admin test point', () => {
  assert.equal(adminTestNetwork('mobile_apple', 1, undefined), 'mobile');
  assert.equal(adminTestNetwork('mobile_apple', 1, 'residential'), 'residential');
  for (const target of ['mobile_chrome', 'mobile_maps', 'mobile_google', 'desktop_aimode'])
    assert.throws(() => adminTestNetwork(target, 1, 'residential'), /one Apple Maps/);
  assert.throws(() => adminTestNetwork('mobile_apple', 9, 'residential'), /one Apple Maps/);
  for (const value of ['mix', null, true, {}]) assert.throws(() => adminTestNetwork('mobile_apple', 1, value));
  assert.throws(() => assertAdminTestReplay({ totalPins: 1, phoneModel: 'ANY', network: 'mobile' }, 1, 'ANY', 'residential'), /different test/);
});

test('persisted comparison identity and one-attempt options reject other scan classes', () => {
  assert.equal(isAdminResidentialTest(scan), true);
  assert.equal(adminTestAttempts(scan), 1);
  for (const change of [
    { userId: 'customer' }, { requestKey: 'admin1:scan:12345678' }, { requestKey: 'other:test:12345678' },
    { targetType: 'mobile_chrome' }, { network: 'mobile' }, { totalPins: 9 }, { creditsCharged: 1 },
    { scheduleType: 'daily' }, { scheduleCron: '* * * * *' }, { laneOnly: true }, { gridSize: 5 }, { spacingKm: 3 },
  ]) {
    assert.equal(isAdminResidentialTest({ ...scan, ...change }), false);
    assert.equal(adminTestAttempts({ ...scan, ...change }), 3);
  }
});

test('60 MB allowance preserves 300 MB reserve without loosening normal overflow rules', () => {
  const receipt = residentialComparisonReceipt(health, now);
  assert.equal(receipt.allowanceBytes, 60_000_000);
  assert.equal(receipt.reserveBytes, 300_000_000);
  assert.equal(receipt.attempts, 1);
  assert.equal(receipt.balanceBytes - receipt.allowanceBytes, 328_723_829);
  assert.equal(homeHasRoom(health.traffic, now), false, 'the existing 500 MB overflow gate stays closed');
  assert.doesNotThrow(() => residentialComparisonReceipt({ ...health, traffic: { ...health.traffic, leftBytes: 360_000_000 } }, now));
  for (const traffic of [
    { ...health.traffic, leftBytes: 359_999_999 }, { ...health.traffic, leftBytes: null },
    { ...health.traffic, leftBytes: Number.NaN }, { ...health.traffic, at: new Date(now - 16 * 60_000).toISOString() },
    { ...health.traffic, at: new Date(now + 31_000).toISOString() }, { ...health.traffic, expires: 'bad' },
    { ...health.traffic, expires: '01.12.2026 23:59:59' },
  ]) assert.throws(() => residentialComparisonReceipt({ ...health, traffic }, now));
  for (const change of [
    { at: new Date(now - 121_000).toISOString() }, { proxySellerKey: false }, { proxyProviders: ['decodo'] },
    { appleMaps: { ready: true, captureMode: 'rpa' } },
    { appleMaps: { ready: true, captureMode: 'adb_chrome' } },
  ]) assert.throws(() => residentialComparisonReceipt({ ...health, ...change }, now));
});

test('budget reservations use one atomic operation and missing/undersized receipts fail closed', async () => {
  const receipt = residentialComparisonReceipt(health, now);
  const reserved = { ...receipt, budgetBefore: 388_723_829, budgetAfter: 328_723_829 };
  let calls = 0;
  const store = { eval: async (_script: string, count: number, ...args: (string | number)[]) => {
    calls++;
    assert.equal(count, 2);
    assert.equal(args[1], residentialReservationKey(scan.requestKey));
    assert.deepEqual(args.slice(2, 5), [388_723_829, 60_000_000, 300_000_000]);
    return JSON.stringify(reserved);
  } };
  assert.deepEqual(await reserveResidentialComparison(store, scan.requestKey, receipt, now), reserved);
  assert.equal(calls, 1);
  await assert.rejects(reserveResidentialComparison({ eval: async () => null }, 'second-test', receipt, now), /already reserved/);
  assert.deepEqual(readResidentialReservation(JSON.stringify(reserved), receipt), reserved);
  for (const invalid of [null, '{}', 'invalid', JSON.stringify({ ...reserved, attempts: 3 }), JSON.stringify({ ...reserved, budgetAfter: 299_999_999 })])
    assert.throws(() => readResidentialReservation(invalid, receipt), /RESERVATION_MISSING/);
});

// Execute the actual worker function in an isolated dependency harness: no worker startup,
// external queues, phone operations, or production data is used by these regression checks.
const workerSource = readFileSync(new URL('../apps/worker/src/index.ts', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('index.ts', workerSource, ts.ScriptTarget.Latest, true);
const executeSource = parsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === 'execute')!.getText(parsed);
const executable = ts.transpileModule(executeSource + '\nmodule.exports = execute;', { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;

function workerHarness(options: { role?: string; comparison?: boolean; started?: boolean; conversation?: boolean; retryKey?: string } = {}) {
  const point = { id: 'pin', scanId: 'scan', status: options.retryKey ? CONVERSATION_RERUN_PENDING : 'PENDING', insights:{conversation:{retryKey:options.retryKey}}, rowIdx: 1, colIdx: 1, startedAt: options.started ? new Date() : null,
    scan: { ...scan, status: 'RUNNING', ...(options.comparison === false ? { requestKey: 'ordinary-scan' } : {}), ...(options.conversation ? { targetType: CONVERSATION_SURFACE, network: 'mobile', requestKey: 'conversation-canary' } : {}) } };
  const h = { ...health, at: new Date().toISOString(), traffic: { ...health.traffic, at: new Date().toISOString(), expires: '22.12.2099 23:59:59' } };
  const receipt = { ...residentialComparisonReceipt(h), budgetBefore: 388_723_829, budgetAfter: 328_723_829 };
  let roleReads = 0, captures = 0, releases = 0;
  const settlements: unknown[] = [], routed: string[] = [];
  class DelayedError extends Error {}
  class UnrecoverableError extends Error {}
  const db = {
    user: { findUnique: async () => { roleReads++; return { role: options.role ?? 'ADMIN' }; } },
    gridPin: {
      findUnique: async () => point,
      updateMany: async ({ where, data }: any) => {
        if (where.startedAt === null && point.startedAt) return { count: 0 };
        if (data.startedAt) point.startedAt = data.startedAt;
        return { count: 1 };
      },
    },
    $executeRaw: async () => 1,
  };
  const device = { imageId: 'SAPtq', assertOwned: async () => {}, release: async () => { releases++; } };
  const noop = async () => {};
  const module = { exports: null as any };
  const context = {
    module, console: { log() {}, warn() {} }, setTimeout, clearTimeout, Date, Promise, Error,
    db, Prisma, CONVERSATION_SURFACE, CONVERSATION_RERUN_PENDING, conversationJobMatches, conversationRetryKey,
    mayRunConversationPin, conversationRetryPaid:async()=>false, labConversationScanPaid:async()=>false, isAdminResidentialTest, residentialComparisonReceipt, residentialReservationKey, readResidentialReservation,
    redis: () => ({ get: async (key: string) => JSON.stringify(key === 'stakeout:health' ? h : receipt), set: noop }),
    listsEnabled: () => true, pinOutageKey: (p: any) => { routed.push(p.scan.network); if (options.comparison === false) throw new Error('TEST_ROUTE_ONLY'); return null; },
    listsForPin: async () => [], proxyPlace: () => ({ city: 'Huntington', stateCode: 'NY' }),
    meteredOnlyRecovery, lanesOn: () => false, pinNetwork: (network: string) => network, closing: false,
    acquireDeviceLease: async () => ({ device }), held: new Map(), leftIdle: noop, phoneTails: new Map(),
    phonePowerStatus: async () => ({ on: true }), POINT_CAP_MS: 10000, restPhone: noop, leaveLane: noop,
    isAppleScan: () => true, measureApple: async () => { captures++; throw new Error('PROXY_GATE_REJECTED test preflight failure'); },
    appleStillFitting: () => true, searched: () => false, adbUnreachable: () => false,
    failureCode: (e: Error) => e.message.split(' ')[0], failureKind: () => 'test', noteTiming: noop,
    settlePin: async (_id: string, data: unknown) => { settlements.push(data); },
    isProxyProblem: () => false, DelayedError, UnrecoverableError,
  };
  vm.runInNewContext(executable, context);
  const delays: number[] = [];
  const job = { moveToDelayed: async (at: number) => { delays.push(at); }, data: { pinId: 'pin' }, timestamp: Date.now(), attemptsMade: 0, opts: { attempts: 3 }, updateData: noop };
  return { delays, DelayedError, execute: (key?:string) => module.exports({...job,data:{...job.data,conversationRetryKey:key}}), point, settlements, routed, counts: () => ({ roleReads, captures, releases }), UnrecoverableError };
}

test('queued and stopped scans cannot take a phone from a stale job', async () => {
  const h = workerHarness();
  h.point.scan.status = 'QUEUED';
  const now = Date.now();
  await assert.rejects(h.execute(), h.DelayedError);
  assert.equal(h.delays.length, 1);
  assert.ok(h.delays[0] > now);
  h.point.scan.status = 'PARTIAL';
  await h.execute();
  assert.equal(h.delays.length, 1);
  assert.deepEqual(h.counts(), { roleReads: 0, captures: 0, releases: 0 });
  assert.equal(h.settlements.length, 0);
});

test('worker uses a fresh admin role and preserves ordinary phone mobile routing', async () => {
  const forbidden = workerHarness({ role: 'CUSTOMER' });
  await assert.rejects(forbidden.execute(), /ADMIN_RESIDENTIAL_FORBIDDEN/);
  assert.deepEqual(forbidden.counts(), { roleReads: 1, captures: 0, releases: 0 });
  assert.equal(forbidden.settlements.length, 1);
  const normal = workerHarness({ comparison: false });
  // Stop before mobile connection logic; the actual worker already applied its normal rewrite.
  await assert.rejects(normal.execute(), /TEST_ROUTE_ONLY/);
  assert.equal(normal.routed[0], 'mobile');
  assert.equal(normal.counts().roleReads, 0);
});

test('worker makes one persistent comparison claim and terminally settles even a proxy failure', async () => {
  const h = workerHarness();
  await assert.rejects(h.execute(), (e: unknown) => e instanceof h.UnrecoverableError && /PROXY_GATE_REJECTED/.test(e.message));
  assert.equal(h.routed[0], 'residential');
  assert.deepEqual(h.counts(), { roleReads: 1, captures: 1, releases: 1 });
  assert.equal(h.settlements.length, 1);
  assert.ok(h.point.startedAt);
  await assert.rejects(h.execute(), /ADMIN_RESIDENTIAL_ATTEMPT_USED/);
  assert.equal(h.counts().captures, 1, 'stalled or manually reopened jobs cannot make a second capture');
});

test('conversation capture requires an admin before any device action', async () => {
  const h = workerHarness({ conversation: true, role: 'CUSTOMER' });
  await assert.rejects(h.execute(), /CONVERSATION_CANARY_ONLY/);
  assert.deepEqual(h.counts(), { roleReads: 1, captures: 0, releases: 0 });
  assert.equal(h.settlements.length, 1);
});


test('worker ignores old jobs for a paid slot; its current generation requires a matching debit before any phone action',async()=>{
  const key='a'.repeat(64);
  const h=workerHarness({conversation:true,retryKey:key});
  await h.execute();
  await h.execute('b'.repeat(64));
  assert.deepEqual(h.counts(),{roleReads:0,captures:0,releases:0});
  assert.equal(h.settlements.length,0);
  await assert.rejects(h.execute(key),/CONVERSATION_CANARY_ONLY/);
  assert.deepEqual(h.counts(),{roleReads:1,captures:0,releases:0});
  assert.equal(h.settlements.length,1);
});
