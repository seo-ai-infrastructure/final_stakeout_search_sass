import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { c as pack } from 'tar';
import { readBundleFile } from '../apps/worker/src/bundle';
import { join } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

// Run the actual capture and recovery logic with isolated phone, database and storage dependencies.
function declaration(file: string, name: string) {
  const source = readFileSync(new URL('../apps/worker/src/' + file, import.meta.url), 'utf8');
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  return parsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === name)!.getText(parsed);
}
const executable = ts.transpileModule([
  declaration('appleFailureBundle.ts', 'recoverAppleFailureBundle'),
  declaration('mobile.ts', 'capturePoint'),
  'module.exports = capturePoint;',
].join('\n'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

type Scenario = 'setup_error' | 'cancel_before' | 'cancel_after' | 'lease_after' | 'time_cap' | 'ready' | 'google' | 'archive_on_exit' | 'xml_fallback' | 'archived_verdict';
function harness(scenario: Scenario, executeMode?: 'adb_focus' | 'adb_chrome', recoveryDir?: string) {
  const commands: string[] = [], events: string[] = [], uploads: string[] = [];
  const updates: unknown[] = [], pulls: string[] = [];
  const frame = '<hierarchy><node text="Unexpected Firefox URL"/></hierarchy>';
  const archiveReason = 'Unexpected Firefox URL, app, browser error or interstitial';
  const raw = Buffer.from('completed archive with failed verdict');
  const deviceFrame = '/sdcard/stakeout/abcdef123456_1_1_error.xml';
  let status = scenario === 'cancel_before' ? 'FAILED' : 'PENDING', owned = true, setupCalls = 0, remoteCalls = 0, commandsAtLeaseLoss = 0;
  let actionCalls = 0, templateReads = 0, warmupCalls = 0;
  let statusReads = 0;
  const proof: Record<string, any> = {};
  const noop = async () => {};
  const d = { imageId: 'SAPtq', adbAddr: 'phone:5555', assertOwned: async () => {
    if (!owned) throw new Error('DEVICE_LEASE_LOST');
  } };
  const module = { exports: null as any };
  const context = {
    module, exports: {}, Error, Date, Promise, Buffer, createHash, mkdir, writeFile, stat, pack,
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
      if (scenario === 'xml_fallback') {
        if (command.startsWith('cat ') && command.includes('/status')) return '';
        if (command.startsWith('kill -0 ')) return 'exited';
        if (command.startsWith('for f in ') && command.includes("'" + deviceFrame + "'")) return deviceFrame;
      }
      if (command.startsWith('cat ') && command.includes('/status')) {
        statusReads++;
        return scenario === 'archive_on_exit' && statusReads === 1 ? '' : 'done';
      }
      if (scenario === 'archive_on_exit' && command.startsWith('kill -0 ')) return 'exited';
      return '';
    },
    sleep: noop, mkdtemp: async () => recoveryDir ?? '/test/capture', tmpdir: () => '/test', join, rm: noop,
    readsAioSources: async () => false,
    db: { gridPin: {
      findUnique: async () => ({ status }),
      updateMany: async (data: unknown) => { updates.push(structuredClone(data)); return { count: 1 }; },
    } },
    runRpaSearch: async () => {
      remoteCalls++;
      events.push('remote_started');
      if (scenario === 'archived_verdict') return { templateId: 'AZF81', taskId: 'example-task' };
      throw new Error('RPA_TASK_FAILED test terminator');
    },
    pull: async (_d: unknown, remote: string, local: string) => {
      pulls.push(remote);
      if (recoveryDir) await writeFile(local, frame);
    },
    put: async (key: string) => { uploads.push(key); }, readFile: recoveryDir ? readFile : async () => Buffer.from('bundle'),
    readBundleFile: recoveryDir ? readBundleFile : async () => ({
      meta: scenario === 'archived_verdict' ? 'done_status=failed\nsurface_error=' + archiveReason + '\n' : '',
      scroll: [], final: scenario === 'archived_verdict' ? null : '<hierarchy/>', flags: '', video: Buffer.from('video'),
      raw, fingerprints: { 'raw.tar.gz': createHash('sha256').update(raw).digest('hex') },
    }),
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
    phoneDone: async () => { if (scenario !== 'archived_verdict') throw new Error('TEST_CAPTURE_COMPLETE'); } };
  return { run: () => module.exports(p, d, run, runner), commands, events, uploads, updates, pulls, frame, deviceFrame, raw, archiveReason,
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

test('a failed Apple RPA attempt keeps the archive published between status and recorder exit checks', async () => {
  const h = harness('archive_on_exit');
  await assert.rejects(h.run(), (e: any) => {
    assert.match(e.message, /RPA_TASK_FAILED/);
    assert.match(e.evidence.bundle, /raw\.tar\.gz$/);
    assert.match(e.evidence.video, /video\.mp4$/);
    return true;
  });
  assert.equal(h.uploads.length, 2);
});

test('a failed Apple RPA links the original XML and its archive digest when the recorder exited without a bundle', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'apple-receipt-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const h = harness('xml_fallback', undefined, dir);
  const bundle = 'scans/scan/pin_1_1/abcdef123456/raw.tar.gz';
  await assert.rejects(h.run(), (e: any) => {
    assert.match(e.message, /RPA_TASK_FAILED/);
    assert.equal(e.evidence.bundle, bundle);
    assert.equal(e.evidence.video, null);
    return true;
  });
  assert.deepEqual(h.pulls, [h.deviceFrame]);
  assert.deepEqual(h.uploads, [bundle]);
  const archive = await readFile(join(dir, 'salvage.tgz'));
  const unpacked = join(dir, 'abcdef123456_1_1');
  assert.equal(await readFile(join(unpacked, 'error.xml'), 'utf8'), h.frame);
  assert.match(await readFile(join(unpacked, 'meta.txt'), 'utf8'), /^done_status=failed$/m);
  assert.deepEqual(h.updates, [{
    where: { id: 'pin', status: 'PENDING' },
    data: { dumpsTarUrl: bundle, videoUrl: null, evidenceSha256: createHash('sha256').update(archive).digest('hex') },
  }]);
});

test('a completed Apple archive reports its Firefox failure and links its video before parsing absent result lists', async () => {
  const h = harness('archived_verdict');
  const prefix = 'scans/scan/pin_1_1/abcdef123456/';
  const bundle = prefix + 'raw.tar.gz', video = prefix + 'video.mp4';
  await assert.rejects(h.run(), (e: any) => {
    assert.equal(e.message, 'RPA_SURFACE_ERROR ' + h.archiveReason);
    assert.equal(e.evidence.bundle, bundle);
    assert.equal(e.evidence.video, video);
    return true;
  });
  assert.deepEqual(h.events, ['observer_started', 'setup_started', 'remote_started']);
  assert.deepEqual(h.uploads, [bundle, video]);
  assert.deepEqual(h.updates, [{
    where: { id: 'pin', status: 'PENDING' },
    data: { dumpsTarUrl: bundle, videoUrl: video, evidenceSha256: createHash('sha256').update(h.raw).digest('hex') },
  }]);
});
