import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

// Run the actual capture lifecycle with isolated dependencies. No queue, network, phone,
// production database, or filesystem mutation is used by this harness.
const source = readFileSync(new URL('../apps/worker/src/mobile.ts', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('mobile.ts', source, ts.ScriptTarget.Latest, true);
const fn = parsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === 'capturePoint')!.getText(parsed);
const executable = ts.transpileModule(fn + '\nmodule.exports = capturePoint;', {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

type Scenario = 'setup_error' | 'cancel_before' | 'cancel_after' | 'lease_after' | 'time_cap' | 'ready' | 'google';
function harness(scenario: Scenario, executeMode?: 'adb_focus' | 'adb_chrome') {
  const commands: string[] = [], events: string[] = [], uploads: string[] = [];
  let status = scenario === 'cancel_before' ? 'FAILED' : 'PENDING', owned = true, setupCalls = 0, remoteCalls = 0, commandsAtLeaseLoss = 0;
  let actionCalls = 0, templateReads = 0, warmupCalls = 0;
  const proof: Record<string, any> = {};
  const noop = async () => {};
  const d = { imageId: 'SAPtq', adbAddr: 'phone:5555', assertOwned: async () => {
    if (!owned) throw new Error('DEVICE_LEASE_LOST');
  } };
  const module = { exports: null as any };
  const context = {
    module, exports: {}, Error, Date, Promise, Buffer,
    console: { log() {}, warn() {}, info() {} },
    process: { env: { DATA_MEASURE: 'false', ...(executeMode ? { DUOPLUS_RPA_TEMPLATE_WARMUP: 'enabled' } : {}) } },
    randomBytes: () => ({ toString: () => 'abcdef123456' }),
    captureStarted() {}, captureEnded() {}, bootstrappedInMemory: new Set(),
    ensureRunnerInstalled: noop, provision: async () => proof, ensureObserverInstalled: noop,
    transportFor: () => 'adb', searchMode: () => 'rpa',
    rpaTemplate: async () => { templateReads++; return { vars: [{ key: 'record_start' }, { key: 'template_version', value: '1.0' }] }; },
    redis: () => ({ get: async () => null, set: noop }), warmKey: () => 'warmup',
    runWarmup: async () => { warmupCalls++; },
    shellQuote: (value: string) => "'" + value.replace(/'/g, "'\\''") + "'", RT_DIR: '/data/local/tmp/rt',
    shell: async (_device: unknown, command: string) => {
      commands.push(command);
      if (command.startsWith('nohup ')) events.push('observer_started');
      if (command.includes("/abort'")) events.push('observer_abort');
      if (command.startsWith('cat ') && command.includes('/status')) return 'done';
      return '';
    },
    sleep: noop, mkdtemp: async () => '/test/capture', tmpdir: () => '/test', join, rm: noop,
    readsAioSources: async () => false,
    db: { gridPin: { findUnique: async () => ({ status }) } },
    runRpaSearch: async () => { remoteCalls++; events.push('remote_started'); throw new Error('RPA_TASK_FAILED test terminator'); },
    pull: noop, put: async (key: string) => { uploads.push(key); }, readFile: async () => Buffer.from('bundle'),
    readBundleFile: async () => ({ meta: '', scroll: [], final: '<hierarchy/>', video: Buffer.from('video') }),
    locationPathOf: () => null, screenDigest: () => 'test screen',
    errMsg: (e: unknown) => e instanceof Error ? e.message : String(e),
    withEvidence: (e: Error, evidence: unknown) => Object.assign(e, { evidence }),
  };
  vm.runInNewContext(executable, context);
  const p = { id: 'pin', scanId: 'scan', rowIdx: 1, colIdx: 1, lat: 40.882097, lng: -73.393673,
    scan: { keyword: 'personal injury attorneys near me', targetBusiness: 'B Law', trackAiOverviews: false } };
  const action = async () => {
      if (executeMode) { actionCalls++; events.push('action_started'); }
      else { setupCalls++; events.push('setup_started'); }
      if (scenario === 'setup_error') throw new Error('APPLE_FOCUS_UNEXPECTED_SCREEN');
      if (scenario === 'cancel_after') status = 'FAILED';
      if (scenario === 'lease_after') { owned = false; commandsAtLeaseLoss = commands.length; }
      return { status: 'ready' };
  };
  const runner = { surface: scenario === 'google' ? 'chrome' : 'apple',
    ...(executeMode ? { execute: {
      provenance: { kind: executeMode, version: '1.0.0', sha256: 'test-digest', browserPackage: executeMode === 'adb_focus' ? 'org.mozilla.focus' : 'com.android.chrome' },
      run: action,
    } } : scenario === 'google' ? {} : { beforeRemote: action }),
  };
  const run = { marks: {}, capAt: Date.now() + (scenario === 'time_cap' ? 30_000 : 600_000),
    phoneDone: async () => { throw new Error('TEST_CAPTURE_COMPLETE'); } };
  return { run: () => module.exports(p, d, run, runner), commands, events, uploads,
    counts: () => ({ setupCalls, remoteCalls }), afterLeaseLoss: () => commands.slice(commandsAtLeaseLoss),
    actionCounts: () => ({ actionCalls, templateReads, warmupCalls }), proof };
}

test('a failed recorded Focus setup prevents remote RPA and preserves its failed capture', async () => {
  const h = harness('setup_error');
  await assert.rejects(h.run(), (e: any) => {
    assert.match(e.message, /APPLE_FOCUS_UNEXPECTED_SCREEN/);
    assert.match(e.evidence.bundle, /raw\.tar\.gz$/);
    assert.match(e.evidence.video, /video\.mp4$/);
    return true;
  });
  assert.deepEqual(h.counts(), { setupCalls: 1, remoteCalls: 0 });
  assert.deepEqual(h.events, ['observer_started', 'setup_started', 'observer_abort']);
  assert.equal(h.uploads.length, 2);
  assert.match(h.commands.find((c) => c.startsWith('nohup '))!, /'apple_rpa'/);
});

for (const scenario of ['cancel_before', 'cancel_after', 'time_cap'] as const)
  test(`${scenario} prevents remote RPA and aborts the Apple recorder`, async () => {
    const h = harness(scenario);
    await assert.rejects(h.run(), scenario === 'time_cap' ? /POINT_TIME_CAP/ : /CANCELLED/);
    assert.equal(h.counts().remoteCalls, 0);
    assert.equal(h.counts().setupCalls, scenario === 'cancel_after' ? 1 : 0);
    assert.ok(h.events.includes('observer_abort'));
  });

test('lease loss after setup prevents remote RPA and further phone commands', async () => {
  const h = harness('lease_after');
  await assert.rejects(h.run(), /DEVICE_LEASE_LOST/);
  assert.deepEqual(h.counts(), { setupCalls: 1, remoteCalls: 0 });
  assert.deepEqual(h.afterLeaseLoss(), [], 'ownership loss prevents even diagnostic marker probing');
  assert.equal(h.uploads.length, 0);
});

test('a completed setup reaches remote RPA only after the observer and setup', async () => {
  const h = harness('ready');
  await assert.rejects(h.run(), /RPA_TASK_FAILED test terminator/);
  assert.deepEqual(h.counts(), { setupCalls: 1, remoteCalls: 1 });
  assert.deepEqual(h.events, ['observer_started', 'setup_started', 'remote_started', 'observer_abort']);
});

test('ordinary Google capture uses its existing remote path without a Focus setup hook', async () => {
  const h = harness('google');
  await assert.rejects(h.run(), /RPA_TASK_FAILED test terminator/);
  assert.deepEqual(h.counts(), { setupCalls: 0, remoteCalls: 1 });
  assert.match(h.commands.find((c) => c.startsWith('nohup '))!, /'rpa'/);
  assert.ok(!h.commands.some((c) => /apple_rpa|focus/i.test(c)));
});

for (const mode of ['adb_focus', 'adb_chrome'] as const) test(`${mode} records truthful provenance without reading or launching a remote template`, async () => {
  const h = harness('ready', mode);
  await assert.rejects(h.run(), /TEST_CAPTURE_COMPLETE/);
  assert.deepEqual(h.counts(), { setupCalls: 0, remoteCalls: 0 });
  assert.deepEqual(h.actionCounts(), { actionCalls: 1, templateReads: 0, warmupCalls: 0 });
  assert.deepEqual(h.events, ['observer_started', 'action_started']);
  assert.match(h.commands.find((c) => c.startsWith('nohup '))!, new RegExp("'" + mode + "'"));
  assert.equal(h.proof.captureRunner.kind, mode);
  assert.equal(h.proof.captureRunner.browserPackage, mode === 'adb_focus' ? 'org.mozilla.focus' : 'com.android.chrome');
  assert.equal(h.proof.rpaTemplate, undefined);
  assert.ok(h.commands.some((c) => c.includes("/stop'")));
});

test('a failed Focus action aborts the observer and retains failed XML/video evidence', async () => {
  const h = harness('setup_error', 'adb_focus');
  await assert.rejects(h.run(), (e: any) => {
    assert.match(e.message, /APPLE_FOCUS_UNEXPECTED_SCREEN/);
    assert.equal(e.evidence.template, 'adb_focus@1.0.0');
    assert.match(e.evidence.bundle, /raw\.tar\.gz$/);
    assert.match(e.evidence.video, /video\.mp4$/);
    return true;
  });
  assert.deepEqual(h.counts(), { setupCalls: 0, remoteCalls: 0 });
  assert.deepEqual(h.actionCounts(), { actionCalls: 1, templateReads: 0, warmupCalls: 0 });
  assert.deepEqual(h.events, ['observer_started', 'action_started', 'observer_abort']);
  assert.equal(h.uploads.length, 2);
});

for (const scenario of ['cancel_before', 'cancel_after', 'time_cap'] as const)
  test(`${scenario} aborts Focus execution before any follow-up diagnostic interaction`, async () => {
    const h = harness(scenario, 'adb_focus');
    await assert.rejects(h.run(), scenario === 'time_cap' ? /POINT_TIME_CAP/ : /CANCELLED/);
    assert.deepEqual(h.counts(), { setupCalls: 0, remoteCalls: 0 });
    assert.equal(h.actionCounts().actionCalls, scenario === 'cancel_after' ? 1 : 0);
    assert.ok(h.events.includes('observer_abort'));
    assert.ok(!h.commands.some((c) => c.includes('for f in blocked surface_error')));
  });

test('lease loss at the end of a Focus action prevents diagnostics, stop signals, and evidence pulls', async () => {
  const h = harness('lease_after', 'adb_focus');
  await assert.rejects(h.run(), /DEVICE_LEASE_LOST/);
  assert.equal(h.actionCounts().actionCalls, 1);
  assert.equal(h.counts().remoteCalls, 0);
  assert.deepEqual(h.afterLeaseLoss(), []);
  assert.equal(h.uploads.length, 0);
});
