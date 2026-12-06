import test from 'node:test';
import assert from 'node:assert/strict';
import { APPLE_CHROME_RUNNER, APPLE_HTTPS_DIAGNOSTIC, appleChromeScreen, appleHttpsDiagnostic, appleListSwipe, createAppleChromeCapture } from '../apps/worker/src/appleChromeCapture';
import { appleStartUrl } from '../packages/core/appleMaps';
import { parseAppleMaps } from '../apps/worker/src/appleParser';
import type { SurfaceActionContext } from '../apps/worker/src/mobile';

// Synthetic controls for capture safety. Real Chrome snapshots must validate parser fitting.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const node = (text: string, attrs = '', kids = '') => `<node text="${esc(text)}" class="android.view.View" package="com.android.chrome" bounds="[100,400][900,1600]" ${attrs}>${kids}</node>`;
const cards = (names: string[]) => names.map((n) => node(n) + node(n) + node('Personal Injury Attorney')).join('');
const page = (names: string[], extras = '', identity = true) => `<hierarchy>${node('', '', (identity ? node('maps.apple.com', 'resource-id="com.android.chrome:id/url_bar"') : '') + node('', 'scrollable="true"', cards(names)) + extras)}</hierarchy>`;
const terms = page(['Terms and Conditions'], node('Please review these rights'), false);
const keyword = "injury  lawyer's & attorney";

function harness(frames: string[], opts: { checkpoint?: (commands: string[]) => void; command?: (command: string) => string | void; connected?: (command: string) => void; url?: string } = {}) {
  let now = 100000, frame = 0, latest = '';
  const commands: string[] = [], saved: string[] = [];
  const capture = createAppleChromeCapture({
    now: () => now,
    sleep: async (ms) => { now += ms; },
    command: async (_d, command, _deadline, beforeExecute) => {
      opts.connected?.(command);
      await beforeExecute?.();
      commands.push(command);
      const answer = opts.command?.(command);
      if (typeof answer === 'string') return answer;
      if (command.startsWith('pm list')) return 'package:com.android.chrome\n';
      if (command.startsWith('am start')) return 'Status: ok\n';
      if (command.startsWith('uiautomator dump')) return latest = frames[Math.min(frame++, frames.length - 1)];
      if (command.startsWith('cp ')) saved.push(latest);
      return '';
    },
  });
  const context = {
    p: { lat: 40.882097, lng: -73.393673, scan: { keyword, targetBusiness: 'B Law' } },
    d: { imageId: 'SAPtq', adbAddr: '127.0.0.1:5555', assertOwned: async () => {} },
    tag: '4ae863027c4e_1_1',
    vars: { start_url: opts.url ?? appleStartUrl(40.882097, -73.393673, keyword, {}) },
    deadlineAt: 250000,
    checkpoint: async () => { opts.checkpoint?.(commands); },
  } as SurfaceActionContext;
  return { run: () => capture(context), commands, saved, context };
}

test('only an identified Apple page supplies result list bounds; ordinary footer Terms is harmless', () => {
  assert.equal(appleChromeScreen(terms, keyword).ready, false);
  assert.equal(appleChromeScreen(page(['A Law'], node('Apple Maps'), false), keyword).ready, false, 'a heading alone cannot prove the origin');
  assert.throws(() => appleChromeScreen(page(['A Law']).replace('maps.apple.com', 'support.apple.com'), keyword), /FOREIGN_ORIGIN/);
  assert.throws(() => appleChromeScreen(page(['Terms and Conditions'], node('Please review these terms to continue')), keyword), /LEGAL_PROMPT/);
  const screen = appleChromeScreen(page(['A Law', 'B Law'], node('Terms')), keyword);
  assert.equal(screen.ready, true);
  assert.deepEqual(screen.names, ['A Law', 'B Law']);
  assert.deepEqual(appleListSwipe(screen.listBounds!), { x: 500, fromY: 1384, toY: 700 });
  assert.equal(appleChromeScreen(page(['A Law'], '', false), keyword, true).ready, true, 'a hidden toolbar can retain a previously verified origin');
  assert.throws(() => appleChromeScreen(page(['A Law']).replace('maps.apple.com', 'example.com'), keyword, true), /FOREIGN_ORIGIN/, 'a visible foreign origin invalidates the previous verification');
  for (const url of ['http://maps.apple.com', 'https://maps.apple.com:8443', 'https://user@maps.apple.com'])
    assert.throws(() => appleChromeScreen(page(['A Law']).replace('maps.apple.com', url), keyword), /FOREIGN_ORIGIN/);
  assert.throws(() => appleChromeScreen(page(['A Law']).replace('maps.apple.com', 'not a URL'), keyword, true), /ORIGIN_UNREADABLE/);
});

test('native onboarding, permission prompts and CAPTCHA block without any consent interaction', async () => {
  for (const extra of [
    node('Continue', 'resource-id="com.android.chrome:id/terms_accept"'),
    node('Allow', 'resource-id="com.android.chrome:id/permission_allow_button"'),
    node('Verify you are human'),
  ]) {
    const h = harness([page(['A Law'], extra)]);
    await assert.rejects(h.run(), /ONBOARDING|PERMISSION_PROMPT|CAPTCHA/);
    assert.equal(h.saved.length, 0);
    assert.ok(!h.commands.some((c) => /^input /.test(c)));
    assert.ok(!h.commands.some((c) => /\.done'/.test(c)));
    assert.ok(!h.commands.some((c) => c === APPLE_HTTPS_DIAGNOSTIC));
  }
});

test('a real Chrome network error retains bounded connection and version facts without ranking or UI input', async () => {
  const failed = page([], node('This site can’t be reached') + node('ERR_CONNECTION_CLOSED'));
  const h = harness([failed], { command: (command) => {
    if (command.startsWith('v=$(dumpsys package')) return 'chrome_version=133.0.6943.137\nandroid_release=12\nphone_utc=2026-12-06T04:31:00Z\n';
    if (command === APPLE_HTTPS_DIAGNOSTIC) return 'curl: (35) OpenSSL SSL_connect: unexpected eof while reading\nhttp_status=000\nremote_ip=17.1.2.3\ntls_verify=0\nconnect_s=0.2\nhandshake_s=0\ntotal_s=0.3\ncurl_exit=35\n';
  } });
  await assert.rejects(h.run(), /APPLE_CHROME_UNKNOWN_SCREEN/);
  assert.deepEqual(h.saved, []);
  assert.equal(h.commands.filter((c) => c === APPLE_HTTPS_DIAGNOSTIC).length, 1);
  assert.ok(!h.commands.some((c) => /^input |\.done'/.test(c)));
  const manifest = h.commands.find((c) => c.startsWith('printf %s ') && c.includes('"state":"failed"'))!;
  assert.match(manifest, /"chromeError":"ERR_CONNECTION_CLOSED"/);
  assert.match(manifest, /"chromeVersion":"133\.0\.6943\.137"/);
  assert.match(manifest, /"curlExit":35/);
  assert.match(manifest, /"certificateValidation":true/);
  assert.match(manifest, /"tlsVerified":false/);
});

test('ordinary unknown pages do not trigger a network probe, and near-cap failures skip diagnostics', async () => {
  const unknown = harness([page([], node('Loading Apple Maps'))]);
  await assert.rejects(unknown.run(), /UNKNOWN_SCREEN/);
  assert.ok(!unknown.commands.some((c) => c === APPLE_HTTPS_DIAGNOSTIC));
  const nearCap = harness([page([], node('ERR_CONNECTION_CLOSED'))]);
  nearCap.context.deadlineAt = 140000;
  await assert.rejects(nearCap.run(), /UNKNOWN_SCREEN/);
  assert.ok(!nearCap.commands.some((c) => c === APPLE_HTTPS_DIAGNOSTIC || c.startsWith('v=$(dumpsys package')));
  assert.ok(nearCap.commands.some((c) => c.includes('"skipped":"insufficient_action_budget"')));
});

test('a stop during diagnostic connection prevents the request and preserves cancellation', async () => {
  let stopped = false;
  const h = harness([page([], node('ERR_CONNECTION_CLOSED'))], {
    connected: (command) => { if (command === APPLE_HTTPS_DIAGNOSTIC) stopped = true; },
    checkpoint: () => { if (stopped) throw new Error('CANCELLED: stopped by the user'); },
  });
  await assert.rejects(h.run(), /CANCELLED/);
  assert.ok(!h.commands.includes(APPLE_HTTPS_DIAGNOSTIC));
  assert.ok(!h.commands.some((c) => c.includes('"state":"failed"')));
});

test('a TLS verification error stays a failure and a missing curl is explicit', () => {
  const failed = appleHttpsDiagnostic('curl: (60) SSL certificate problem\nhttp_status=000\ntls_verify=20\ncurl_exit=60\n');
  assert.equal(failed.curlExit, 60);
  assert.equal(failed.tlsVerified, false);
  assert.equal(failed.tlsVerifyResult, 20);
  assert.equal(appleHttpsDiagnostic('http_status=200\ntls_verify=0\ncurl_exit=0\n').tlsVerified, true);
  assert.equal(appleHttpsDiagnostic('curl_exit=127\n').error, 'curl unavailable on phone');
  assert.equal(failed.url, 'https://maps.apple.com/');
  assert.equal(failed.followsRedirects, false);
  // -q is first, so a phone curlrc cannot introduce redirects or a TLS exception.
  assert.match(APPLE_HTTPS_DIAGNOSTIC, /^curl -q /);
  assert.match(APPLE_HTTPS_DIAGNOSTIC, /--head --connect-timeout 4 --max-time 8 --proto '=https'/);
  assert.ok(!/--insecure|--location|--proxy|--user-agent|(?:^|\s)-[kLA](?:\s|$)/.test(APPLE_HTTPS_DIAGNOSTIC));
});

test('fresh centered Chrome capture saves ordered verified snapshots and real provenance', async () => {
  const h = harness([page(['A Law', 'B Law']), page(['B Law', 'C Law'])]);
  const result = await h.run();
  assert.deepEqual(result, { snapshots: 4, swipes: 3, stopReason: 'unchanged_list', observedBusinesses: 3 });
  const opens = h.commands.filter((c) => c.startsWith('am start'));
  assert.equal(opens.length, 1);
  assert.match(opens[0], /com\.android\.chrome --ez create_new_tab true$/);
  assert.match(opens[0], /center=40\.882097%2C-73\.393673/);
  assert.match(opens[0], /query=injury\+lawyer/);
  assert.ok(h.commands.findIndex((c) => /\.rec'/.test(c)) < h.commands.indexOf(opens[0]));
  assert.ok(h.commands.at(-1)?.endsWith(".done'"));
  assert.equal(h.commands.filter((c) => /^input swipe /.test(c)).length, 3);
  assert.ok(!h.commands.some((c) => /input tap|org\.mozilla\.focus|_serp\.xml/.test(c)));
  assert.deepEqual(parseAppleMaps(h.saved, 'B Law', undefined, keyword).orderedBusinesses, ['A Law', 'B Law', 'C Law']);
  assert.match(APPLE_CHROME_RUNNER.sha256, /^[a-f0-9]{64}$/);
  assert.equal(APPLE_CHROME_RUNNER.kind, 'adb_chrome');
  assert.ok(h.commands.some((c) => c.includes('"kind":"adb_chrome"')));
  assert.ok(!h.commands.some((c) => /rpaTemplate|taskId/.test(c)));
});

test('an initial unrelated Terms page never enters the ranked list', async () => {
  const h = harness([terms, page(['A Law', 'B Law'])]);
  await h.run();
  assert.equal(h.saved.length, 3);
  assert.ok(!h.saved.includes(terms));
  const result = parseAppleMaps(h.saved, 'B Law', undefined, keyword);
  assert.deepEqual(result.orderedBusinesses, ['A Law', 'B Law']);
  assert.equal(result.targetRank, 2);
  assert.match(h.commands.find((c) => c.startsWith('uiautomator dump'))!, /_error\.xml/);
  assert.match(h.commands.find((c) => c.startsWith('cp '))!, /_list_000\.xml/);
});

test('stop or lost lease before the action causes zero phone commands', async () => {
  for (const reason of ['CANCELLED: stopped by the user', 'DEVICE_LEASE_LOST']) {
    const h = harness([page(['A Law'])], { checkpoint: () => { throw new Error(reason); } });
    await assert.rejects(h.run(), new RegExp(reason.split(':')[0]));
    assert.deepEqual(h.commands, []);
  }
});

test('ownership loss between snapshot and swipe prevents further mutation', async () => {
  const h = harness([page(['A Law'])], { checkpoint: (commands) => { if (commands.some((c) => c.startsWith('uiautomator dump'))) throw new Error('DEVICE_LEASE_LOST'); } });
  await assert.rejects(h.run(), /DEVICE_LEASE_LOST/);
  assert.ok(!h.commands.some((c) => /^input |^cp /.test(c)));
});

test('an ambiguous navigation command is never retried', async () => {
  const h = harness([page(['A Law'])], { command: (c) => { if (c.startsWith('am start')) throw new Error('ADB response lost'); } });
  await assert.rejects(h.run(), /ADB response lost/);
  assert.equal(h.commands.filter((c) => c.startsWith('am start')).length, 1);
  assert.equal(h.saved.length, 0);
});

test('stop during ADB connection is rechecked immediately before navigation', async () => {
  let stopped = false;
  const h = harness([page(['A Law'])], {
    connected: (command) => { if (command.startsWith('am start')) stopped = true; },
    checkpoint: () => { if (stopped) throw new Error('CANCELLED: stopped by the user'); },
  });
  await assert.rejects(h.run(), /CANCELLED/);
  assert.ok(!h.commands.some((command) => /^am start|^input /.test(command)));
});

test('an exhausted execution deadline cannot start any phone command', async () => {
  const h = harness([page(['A Law'])]);
  h.context.deadlineAt = 99000;
  await assert.rejects(h.run(), /POINT_TIME_CAP/);
  assert.deepEqual(h.commands, []);
});

test('unknown page, unknown scroll bounds and incomplete bounded coverage fail closed', async () => {
  const unknown = harness([terms]);
  await assert.rejects(unknown.run(), /UNKNOWN_SCREEN/);
  assert.equal(unknown.saved.length, 0);
  const noBounds = harness([page(['A Law']).replace('scrollable="true"', 'scrollable="false"')]);
  await assert.rejects(noBounds.run(), /LIST_BOUNDS_UNKNOWN/);
  const partial = harness(Array.from({ length: 9 }, (_, i) => page(['Law ' + i])));
  await assert.rejects(partial.run(), /COVERAGE_INCOMPLETE/);
  assert.equal(partial.commands.filter((c) => /^input swipe/.test(c)).length, 7);
  assert.ok(!partial.commands.some((c) => /\.done'/.test(c)));
});

test('a URL for another center cannot mutate the phone', async () => {
  const h = harness([page(['A Law'])], { url: appleStartUrl(40, -73, keyword, {}) });
  await assert.rejects(h.run(), /URL_INVALID/);
  assert.deepEqual(h.commands, []);
});
