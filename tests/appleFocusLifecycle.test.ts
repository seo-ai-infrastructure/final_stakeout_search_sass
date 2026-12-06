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
function harness(scenario: Scenario) {
  const commands: string[] = [], events: string[] = [], uploads: string[] = [];
  let status = scenario === 'cancel_before' ? 'FAILED' : 'PENDING', owned = true, setupCalls = 0, remoteCalls = 0, commandsAtLeaseLoss = 0;
  const noop = async () => {};
  const d = { imageId: 'SAPtq', adbAddr: 'phone:5555', assertOwned: async () => {
    if (!owned) throw new Error('DEVICE_LEASE_LOST');
  } };
  const module = { exports: null as any };
  const context = {
    module, exports: {}, Error, Date, Promise, Buffer,
    console: { log() {}, warn() {}, info() {} },
    process: { env: { DATA_MEASURE: 'false' } },
    randomBytes: () => ({ toString: () => 'abcdef123456' }),
    captureStarted() {}, captureEnded() {}, bootstrappedInMemory: new Set(),
    ensureRunnerInstalled: noop, provision: async () => ({}), ensureObserverInstalled: noop,
    transportFor: () => 'adb', searchMode: () => 'rpa',
    rpaTemplate: async () => ({ vars: [{ key: 'record_start' }, { key: 'template_version', value: '1.0' }] }),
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
  const runner = { surface: scenario === 'google' ? 'chrome' : 'apple',
    ...(scenario === 'google' ? {} : { beforeRemote: async () => {
      setupCalls++; events.push('setup_started');
      if (scenario === 'setup_error') throw new Error('APPLE_FOCUS_UNEXPECTED_SCREEN');
      if (scenario === 'cancel_after') status = 'FAILED';
      if (scenario === 'lease_after') { owned = false; commandsAtLeaseLoss = commands.length; }
      return { status: 'ready' };
    } }),
  };
  const run = { marks: {}, capAt: Date.now() + (scenario === 'time_cap' ? 30_000 : 600_000) };
  return { run: () => module.exports(p, d, run, runner), commands, events, uploads,
    counts: () => ({ setupCalls, remoteCalls }), afterLeaseLoss: () => commands.slice(commandsAtLeaseLoss) };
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
