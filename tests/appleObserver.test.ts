import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readBundleFile } from '../apps/worker/src/bundle';
import { OBSERVE_SH } from '../packages/core/observer';

async function observerFixture(t: TestContext, mode: string, record = 'for target do :; done\nprintf video > "$target"\n') {
  const root = await mkdtemp(join(tmpdir(), 'apple-observer-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = join(root, 'bin'), rt = join(root, 'rt'), marker = join(root, 'markers');
  await Promise.all([mkdir(bin), mkdir(rt), mkdir(marker)]);
  const stub = async (name: string, content: string) => writeFile(join(bin, name), '#!/bin/sh\n' + content, { mode: 0o755 });
  await Promise.all([
    stub('wm', 'echo "Physical size: 1080x1920"\n'),
    stub('screenrecord', record),
    stub('sleep', '/bin/sleep 0.02\n'),
    stub('uiautomator', 'printf \'<hierarchy><node text="diagnostic"/></hierarchy>\' > "$2"\n'),
    stub('input', 'echo "UNEXPECTED UI MUTATION" >> "$OBSERVER_INPUT_LOG"\nexit 99\n'),
  ]);
  const script = join(root, 'observe.sh');
  await writeFile(script, OBSERVE_SH.replace('T=/sdcard/stakeout', 'T=' + marker).replace('RT=/data/local/tmp/rt', 'RT=' + rt));
  const run = () => promisify(execFile)('/bin/sh', [script, 'scan', 'pin', '0', 'run', '0', mode], {
    env: { ...process.env, PATH: bin + ':' + process.env.PATH, OBSERVER_INPUT_LOG: join(root, 'input.log') }, timeout: 5000,
  });
  return { run, marker, rt, root };
}

for (const mode of ['adb_chrome', 'adb_focus', 'apple_rpa']) test(`an empty or timed-out ${mode} Apple observer never performs the generic UI swipe pass`, async (t) => {
  const { run, rt, root } = await observerFixture(t, mode);
  await run();
  assert.match(await readFile(join(rt, 'scan_pin', 'meta.txt'), 'utf8'), new RegExp(`^mode=${mode}$`, 'm'));
  assert.match(await readFile(join(rt, 'scan_pin', 'meta.txt'), 'utf8'), /^evidence=controlled_capture_empty$/m);
  assert.equal(await readFile(join(rt, 'scan_pin', 'status'), 'utf8'), 'done\n');
  await assert.rejects(readFile(join(root, 'input.log')), { code: 'ENOENT' });
});

for (const createsEmptyFile of [false, true]) {
  test(`failed Apple RPA archives original diagnostic XML when screenrecord produces ${createsEmptyFile ? 'zero bytes' : 'no file'}`, async (t) => {
    const record = createsEmptyFile ? 'for target do :; done\n: > "$target"\n' : 'exit 1\n';
    const { run, marker, rt, root } = await observerFixture(t, 'apple_rpa', record);
    const receipt = '<hierarchy><node package="org.mozilla.focus" text="Example failure"/></hierarchy>';
    await Promise.all([
      writeFile(join(marker, 'run.done'), 'failed\n'),
      writeFile(join(marker, 'run.surface_error'), 'Unexpected Firefox URL\n'),
      writeFile(join(marker, 'run_error.xml'), receipt),
    ]);
    await run();
    assert.equal(await readFile(join(rt, 'scan_pin', 'status'), 'utf8'), 'done\n');
    const extracted = join(root, 'extracted');
    await mkdir(extracted);
    const archive = await readBundleFile(join(rt, 'scan_pin.tar.gz'), 'scan_pin', extracted);
    assert.equal(archive.video.length, 0);
    assert.equal(await readFile(join(extracted, 'scan_pin', 'error.xml'), 'utf8'), receipt);
    assert.match(archive.fingerprints['error.xml'], /^[a-f0-9]{64}$/);
    assert.match(archive.meta, /^done_status=failed$/m);
    assert.match(archive.meta, /^surface_error=Unexpected Firefox URL/m);
    assert.deepEqual(archive.scroll, []);
  });
}

test('a nominal Apple RPA run without a recording cannot publish a successful result', async (t) => {
  const { run, marker, rt } = await observerFixture(t, 'apple_rpa', 'exit 1\n');
  await Promise.all([
    writeFile(join(marker, 'run.done'), 'done\n'),
    writeFile(join(marker, 'run_list_000.xml'), '<hierarchy><node text="Example result"/></hierarchy>'),
  ]);
  await assert.rejects(run());
  await assert.rejects(readFile(join(rt, 'scan_pin', 'status')), { code: 'ENOENT' });
});

test('the separate Apple query receipt is fingerprinted, archived and cleaned without entering the ranked XML list', async t => {
  const { run, marker, rt, root } = await observerFixture(t, 'apple_rpa');
  const draft = '<hierarchy><node text="draft"/></hierarchy>';
  const result = '<hierarchy><node text="result"/></hierarchy>';
  await Promise.all([writeFile(join(marker,'run.done'),'done'), writeFile(join(marker,'run_apple_query.xml'), draft), writeFile(join(marker,'run_list_000.xml'),result)]);
  await run();
  const extracted = join(root,'extracted');
  await mkdir(extracted);
  const archive = await readBundleFile(join(rt,'scan_pin.tar.gz'),'scan_pin',extracted);
  assert.equal(archive.appleQuery, draft);
  assert.match(archive.fingerprints['apple_query.xml'], /^[a-f0-9]{64}$/);
  assert.ok(archive.scroll.length > 0 && archive.scroll.every(xml => xml === result));
  await assert.rejects(readFile(join(marker,'run_apple_query.xml')), { code: 'ENOENT' });
});
