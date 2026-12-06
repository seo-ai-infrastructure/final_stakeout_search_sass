import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppleBrowserSetup } from '../apps/worker/src/appleBrowser';

const payload = Buffer.from('test-only pinned APK bytes');
const artifact = { url: 'https://archive.mozilla.org/pub/focus/releases/test/focus.apk', sha256: createHash('sha256').update(payload).digest('hex'), version: 'test', abi: 'arm64-v8a', bytes: payload.byteLength };
const phone = (imageId = 'phone1', assertOwned = async () => {}) => ({ imageId, adbAddr: '127.0.0.1:5555', assertOwned });

async function harness(t: TestContext, options: {
  present?: boolean;
  fetch?: typeof fetch;
  shell?: (command: string) => Promise<string>;
  install?: () => Promise<void>;
  pinned?: typeof artifact;
  releases?: typeof artifact[];
  abis?: string;
} = {}) {
  const tempRoot = await mkdtemp(join(tmpdir(), 'focus-test-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const present = new Set(options.present ? ['phone1'] : []);
  const calls = { fetch: 0, install: 0, shell: 0, paths: [] as string[] };
  const setup = createAppleBrowserSetup(options.releases ?? [options.pinned ?? artifact], {
    tempRoot,
    transport: () => 'adb',
    log: () => {},
    shell: async (d, command) => {
      calls.shell++;
      if (options.shell) return options.shell(command);
      return command.startsWith('getprop ') ? options.abis ?? 'arm64-v8a,armeabi-v7a\narm64-v8a\n' : present.has(d.imageId) ? 'package:org.mozilla.focus\n' : '';
    },
    fetch: async (input, init) => {
      calls.fetch++;
      assert.equal(String(input), (options.pinned ?? artifact).url);
      assert.equal(init?.redirect, 'error');
      assert.ok(init?.signal);
      return options.fetch ? options.fetch(input, init) : new Response(payload);
    },
    install: async (d, path, deadline) => {
      calls.install++;
      calls.paths.push(path);
      assert.ok(deadline > Date.now());
      assert.deepEqual(await readFile(path), payload);
      assert.equal((await stat(path)).mode & 0o777, 0o400);
      if (options.install) await options.install();
      present.add(d.imageId);
    },
  });
  return { setup, calls, present, tempRoot };
}

test('an existing Focus installation remains unchanged without any download or install', async (t) => {
  const h = await harness(t, { present: true });
  assert.equal(await h.setup(phone()), 'present');
  assert.equal(h.calls.fetch, 0);
  assert.equal(h.calls.install, 0);
});

test('concurrent missing devices share one verified download and check each installation', async (t) => {
  const h = await harness(t);
  assert.deepEqual(await Promise.all([h.setup(phone()), h.setup(phone('phone2'))]), ['installed', 'installed']);
  assert.equal(h.calls.fetch, 1);
  assert.equal(h.calls.install, 2);
  assert.equal(h.calls.paths[0], h.calls.paths[1]);
  assert.equal(await h.setup(phone()), 'present');
  assert.equal(h.calls.install, 2);
});

test('package check and unsupported ABI failures never trigger a download or install', async (t) => {
  for (const shell of [async () => { throw new Error('ADB_COMMAND_FAILED shell pm'); }, async (command: string) => command.startsWith('getprop ') ? 'x86' : '']) {
    const h = await harness(t, { shell });
    await assert.rejects(h.setup(phone()), /PHONE_APP_SETUP_FAILED/);
    assert.equal(h.calls.fetch, 0);
    assert.equal(h.calls.install, 0);
  }
});

test('a 32-bit phone selects its pinned ARMv7 artifact', async (t) => {
  const armv7 = { ...artifact, abi: 'armeabi-v7a', url: 'https://archive.mozilla.org/pub/focus/releases/test/focus-armv7.apk' };
  const h = await harness(t, { pinned: armv7, releases: [artifact, armv7], abis: 'armeabi-v7a,armeabi' });
  assert.equal(await h.setup(phone()), 'installed');
  assert.equal(h.calls.fetch, 1);
});

test('an unofficial URL is refused before any request', async (t) => {
  const h = await harness(t, { pinned: { ...artifact, url: 'https://archive.mozilla.org.example.com/focus.apk' } });
  await assert.rejects(h.setup(phone()), /pinned HTTPS archive.mozilla.org/);
  assert.equal(h.calls.fetch, 0);
  assert.equal(h.calls.install, 0);
});

test('a digest mismatch removes its partial cache and a later valid download can retry', async (t) => {
  let bad = true;
  const h = await harness(t, { fetch: async () => new Response(bad ? Buffer.alloc(payload.byteLength, 1) : payload) });
  await assert.rejects(h.setup(phone()), /SHA-256 verification failed/);
  assert.equal(h.calls.install, 0);
  assert.deepEqual(await readdir(h.tempRoot), []);
  bad = false;
  assert.equal(await h.setup(phone()), 'installed');
  assert.equal(h.calls.fetch, 2);
});

test('oversized and failed downloads fail closed without installation', async (t) => {
  for (const fetch of [
    async () => new Response(payload, { headers: { 'content-length': String(151 * 1024 * 1024) } }),
    async () => { throw new TypeError('fetch failed: unexpected redirect'); },
    async () => new Response(payload, { headers: { 'content-length': String(payload.byteLength + 1) } }),
    async () => new Response(Buffer.concat([payload, Buffer.from('oversized')])),
  ]) {
    const h = await harness(t, { fetch });
    await assert.rejects(h.setup(phone()), /PHONE_APP_SETUP_FAILED/);
    assert.equal(h.calls.install, 0);
    assert.deepEqual(await readdir(h.tempRoot), []);
  }
});

test('lease loss during a download prevents any install and preserves the lease error', async (t) => {
  let owned = true;
  const h = await harness(t, { fetch: async () => { owned = false; return new Response(payload); } });
  await assert.rejects(h.setup(phone('phone1', async () => { if (!owned) throw new Error('DEVICE_LEASE_LOST'); })), /^Error: DEVICE_LEASE_LOST$/);
  assert.equal(h.calls.install, 0);
});

test('the point cap reserve prevents setup from starting after its safe deadline', async (t) => {
  const h = await harness(t);
  await assert.rejects(h.setup(phone(), Date.now() + 44000), /time budget expired/);
  assert.equal(h.calls.shell, 0);
  assert.equal(h.calls.fetch, 0);
  assert.equal(h.calls.install, 0);
});

test('an ambiguous install is accepted only when the package can be verified', async (t) => {
  const absent = await harness(t, { install: async () => { throw new Error('ADB install timed out'); } });
  await assert.rejects(absent.setup(phone()), /ADB install timed out/);
  assert.equal(absent.calls.install, 1);
  let present = false;
  const success = await harness(t, {
    shell: async (command) => command.startsWith('getprop ') ? 'arm64-v8a' : present ? 'package:org.mozilla.focus' : '',
    install: async () => { present = true; throw new Error('ADB install response was lost'); },
  });
  assert.equal(await success.setup(phone()), 'installed');
  assert.equal(success.calls.install, 1);
});
