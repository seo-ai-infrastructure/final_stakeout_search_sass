import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { OBSERVE_SH } from '../packages/core/observer';

for (const mode of ['adb_chrome', 'adb_focus', 'apple_rpa']) test(`an empty or timed-out ${mode} Apple observer never performs the generic UI swipe pass`, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'apple-observer-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = join(root, 'bin'), rt = join(root, 'rt'), marker = join(root, 'markers');
  await Promise.all([mkdir(bin), mkdir(rt), mkdir(marker)]);
  const stub = async (name: string, content: string) => writeFile(join(bin, name), '#!/bin/sh\n' + content, { mode: 0o755 });
  await Promise.all([
    stub('wm', 'echo "Physical size: 1080x1920"\n'),
    stub('screenrecord', 'for target do :; done\nprintf video > "$target"\n'),
    stub('sleep', '/bin/sleep 0.02\n'),
    stub('uiautomator', 'printf \'<hierarchy><node text="diagnostic"/></hierarchy>\' > "$2"\n'),
    stub('input', 'echo "UNEXPECTED UI MUTATION" >> "$OBSERVER_INPUT_LOG"\nexit 99\n'),
  ]);
  const script = join(root, 'observe.sh');
  await writeFile(script, OBSERVE_SH.replace('T=/sdcard/stakeout', 'T=' + marker).replace('RT=/data/local/tmp/rt', 'RT=' + rt));
  await promisify(execFile)('/bin/sh', [script, 'scan', 'pin', '0', 'run', '0', mode], {
    env: { ...process.env, PATH: bin + ':' + process.env.PATH, OBSERVER_INPUT_LOG: join(root, 'input.log') }, timeout: 5000,
  });
  assert.match(await readFile(join(rt, 'scan_pin', 'meta.txt'), 'utf8'), new RegExp(`^mode=${mode}$`, 'm'));
  assert.match(await readFile(join(rt, 'scan_pin', 'meta.txt'), 'utf8'), /^evidence=controlled_capture_empty$/m);
  assert.equal(await readFile(join(rt, 'scan_pin', 'status'), 'utf8'), 'done\n');
  await assert.rejects(readFile(join(root, 'input.log')), { code: 'ENOENT' });
});
