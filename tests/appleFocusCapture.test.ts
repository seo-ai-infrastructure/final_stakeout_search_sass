import test from 'node:test';
import assert from 'node:assert/strict';
import { APPLE_FOCUS_RUNNER, appleFocusScreen, createAppleFocusCapture } from '../apps/worker/src/appleFocusCapture';
import { APPLE_HTTPS_DIAGNOSTIC } from '../apps/worker/src/appleChromeCapture';
import { appleStartUrl } from '../packages/core/appleMaps';
import { parseAppleMaps } from '../apps/worker/src/appleParser';
import type { SurfaceActionContext } from '../apps/worker/src/mobile';

// Synthetic result controls; the HTTPS-only warning is reduced from the actual
// e09d52366c05 Focus capture. Live Apple result-layout fitting remains separate.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const node = (text: string, attrs: Record<string, string> = {}, children = '') => '<node ' + Object.entries({
  text, package: 'org.mozilla.focus', class: 'android.view.View', bounds: '[0,0][1080,1920]', ...attrs,
}).map(([k, v]) => `${k}="${esc(v)}"`).join(' ') + '>' + children + '</node>';
const toolbar = (url = 'maps.apple.com') => node(url, { 'resource-id': 'org.mozilla.focus:id/mozac_browser_toolbar_url_view', class: 'android.widget.TextView' });
const cards = (names: string[]) => names.map((name) => node(name) + node(name) + node('Personal Injury Attorney')).join('');
const web = (body: string) => node('', { 'resource-id': 'org.mozilla.focus:id/engineView' }, node('', { class: 'android.webkit.WebView' }, body));
const root = (body: string) => '<hierarchy>' + node('', { class: 'android.widget.FrameLayout' }, body) + '</hierarchy>';
const page = (names: string[], extras = '', url: string | null = requestedUrl) => root((url === null ? '' : toolbar(url)) + web(
  node('', { scrollable: 'true', bounds: '[100,400][900,1600]' }, cards(names)) + extras));
const keyword = "injury  lawyer's & attorney";
const requestedUrl = appleStartUrl(40.882097, -73.393673, keyword);
const securityWarning = page([], node('This site doesn’t support HTTPS') + node('fx-fenix_error_5') + node('Continue to HTTP Site'), 'https://maps.apple.com/');

function harness(frames: string[], opts: {
  recording?: boolean; checkpoint?: (commands: string[]) => void;
  command?: (command: string) => string | undefined; connected?: (command: string) => void; url?: string;
} = {}) {
  let now = 100000, frame = 0, latest = '';
  const commands: string[] = [], saved: string[] = [];
  const capture = createAppleFocusCapture({
    now: () => now, sleep: async (ms) => { now += ms; },
    command: async (_d, command, _deadline, beforeExecute) => {
      opts.connected?.(command);
      await beforeExecute?.();
      commands.push(command);
      const answer = opts.command?.(command);
      if (answer !== undefined) return answer;
      if (command.startsWith('pm list ')) return 'package:org.mozilla.focus\n';
      if (command.startsWith('test -s ')) return 'recorder_ready\n';
      if (command.startsWith('cat ')) return opts.recording === false ? 'mode=adb_focus\n' : 'mode=adb_focus\nrec_start=1796570000\n';
      if (command.startsWith('am start ')) return 'Status: ok\n';
      if (command.startsWith('uiautomator dump ')) return latest = frames[Math.min(frame++, frames.length - 1)];
      if (command.startsWith('cp ')) saved.push(latest);
      if (command === APPLE_HTTPS_DIAGNOSTIC) return 'http_status=200\ntls_verify=0\ncurl_exit=0\n';
      return '';
    },
  });
  const context = {
    p: { lat: 40.882097, lng: -73.393673, scan: { keyword, targetBusiness: 'B Law' } },
    d: { imageId: 'SAPtq', adbAddr: '127.0.0.1:5555', assertOwned: async () => {} },
    tag: 'e09d52366c05_1_1', vars: { start_url: opts.url ?? requestedUrl }, deadlineAt: 250000,
    checkpoint: async () => opts.checkpoint?.(commands),
  } as SurfaceActionContext;
  return { run: () => capture(context), commands, saved, context };
}
const inputs = (commands: string[]) => commands.filter((c) => /^input /.test(c));
const done = (commands: string[]) => commands.some((c) => /^touch .*\.done'/.test(c));

test('only native Focus origin and visible web cards supply result-list bounds', () => {
  const screen = appleFocusScreen(page(['A Law', 'B Law']), keyword);
  assert.equal(screen.ready, true);
  assert.deepEqual(screen.names, ['A Law', 'B Law']);
  assert.deepEqual(screen.listBounds, { left: 100, top: 400, right: 900, bottom: 1600, contained: 4 });
  assert.equal(appleFocusScreen(page(['A Law'], '', null), keyword).ready, false);
  assert.equal(appleFocusScreen(root(web(toolbar() + cards(['A Law']))), keyword).ready, false);
  assert.equal(appleFocusScreen(root(node('', { 'visible-to-user': 'false' }, toolbar()) + web(cards(['A Law']))), keyword).ready, false);
  assert.equal(appleFocusScreen(page(['A Law'], '', null), keyword, true).ready, true);
  for (const url of ['http://maps.apple.com', 'https://user@maps.apple.com', 'https://maps.apple.com.evil.example', 'not a URL', ''])
    assert.throws(() => appleFocusScreen(page(['A Law'], '', url), keyword, true), /WRONG_ORIGIN/);
  assert.throws(() => appleFocusScreen(root(toolbar() + web(node('', { 'visible-to-user': 'false' }, cards(['Hidden Law'])))), keyword), /UNOBSERVED_RESULTS/);
});

test('one exact HTTPS launch follows recording acknowledgment and preserves ordered results', async () => {
  const h = harness([page(['A Law', 'B Law']), page(['B Law', 'C Law'], '', null)]);
  assert.deepEqual(await h.run(), { snapshots: 4, swipes: 3, stopReason: 'unchanged_list', observedBusinesses: 3 });
  const opens = h.commands.filter((c) => c.startsWith('am start '));
  assert.equal(opens.length, 1);
  assert.equal(opens[0], "am start -W -a android.intent.action.VIEW -d '" + requestedUrl.replace(/'/g, "'\\''") + "' -p org.mozilla.focus");
  assert.ok(h.commands.findIndex((c) => c.startsWith('cat ') && c.includes('meta.txt')) < h.commands.indexOf(opens[0]));
  assert.deepEqual(inputs(h.commands), Array(3).fill('input swipe 500 1384 500 700 650'));
  assert.ok(!h.commands.some((c) => /input tap|force-stop|pm clear|KEYCODE|http:\/\/|_serp\.xml/.test(c)));
  assert.equal(done(h.commands), true);
  assert.deepEqual(parseAppleMaps(h.saved, 'B Law', undefined, keyword).orderedBusinesses, ['A Law', 'B Law', 'C Law']);
  assert.match(APPLE_FOCUS_RUNNER.sha256, /^[a-f0-9]{64}$/);
  assert.equal(APPLE_FOCUS_RUNNER.kind, 'adb_focus');
  assert.ok(h.commands.some((c) => c.includes('"kind":"adb_focus"')));
  assert.ok(!h.commands.some((c) => /rpaTemplate|taskId/.test(c)));
});

test('loading frames stay diagnostic and only genuine result frames enter the ordered list', async () => {
  const loading = page([], node('Loading Apple Maps'), requestedUrl);
  const h = harness([loading, page(['A Law'])]);
  await h.run();
  assert.equal(h.saved.length, 3);
  assert.ok(!h.saved.includes(loading));
  assert.ok(h.commands.filter((c) => c.startsWith('uiautomator dump ')).every((c) => c.includes('_error.xml')));
  assert.match(h.commands.find((c) => c.startsWith('cp '))!, /_list_000\.xml/);
});

test('the first saved result frame must itself show the exact requested native URL', async () => {
  const h = harness([page([], node('Loading'), requestedUrl), page(['A Law'], '', null)]);
  await assert.rejects(h.run(), /RESULT_URL_MISMATCH/);
  assert.deepEqual(h.saved, []);
  assert.deepEqual(inputs(h.commands), []);
  assert.equal(done(h.commands), false);
  for (const url of ['maps.apple.com', appleStartUrl(41, -73.393673, keyword), appleStartUrl(40.882097, -73.393673, 'stale query')]) {
    const stale = harness([page(['A Law'], '', url)]);
    await assert.rejects(stale.run(), /RESULT_URL_MISMATCH/);
    assert.deepEqual(stale.saved, []);
    assert.deepEqual(inputs(stale.commands), []);
    assert.equal(done(stale.commands), false);
  }
  const duplicate = harness([root(toolbar(requestedUrl) + toolbar(requestedUrl) + web(cards(['A Law'])))]);
  await assert.rejects(duplicate.run(), /RESULT_URL_MISMATCH/);
  assert.deepEqual(duplicate.saved, []);
});

test('explicit Apple no-results is successful without any swipe', async () => {
  const h = harness([page([], node('No results found'))]);
  assert.deepEqual(await h.run(), { snapshots: 1, swipes: 0, stopReason: 'no_results', observedBusinesses: 0 });
  assert.deepEqual(inputs(h.commands), []);
  assert.equal(done(h.commands), true);
});

test('native onboarding, permissions, legal and verification screens never produce cards or UI input', async () => {
  for (const xml of [
    root(node('Welcome to Firefox Focus') + node('Continue')),
    root(toolbar() + node('Allow', { class: 'android.app.Dialog' }) + web(cards(['A Law']))),
    root(toolbar() + node('Set as default browser') + web(cards(['A Law']))),
    page(['Terms of Use'], node('Please review these terms to continue', { class: 'android.app.Dialog' })),
    page(['A Law'], node('Verify you are human')),
    root(toolbar() + node('Allow', { package: 'com.android.permissioncontroller' }) + web(cards(['A Law']))),
  ]) {
    const h = harness([xml]);
    await assert.rejects(h.run(), /WRONG_ORIGIN/);
    assert.deepEqual(h.saved, []);
    assert.deepEqual(inputs(h.commands), []);
    assert.equal(done(h.commands), false);
    assert.ok(!h.commands.includes(APPLE_HTTPS_DIAGNOSTIC));
  }
});

test('the observed HTTPS-only warning remains a failure and receives one safe diagnostic', async () => {
  const h = harness([securityWarning]);
  await assert.rejects(h.run(), /WRONG_ORIGIN/);
  assert.deepEqual(h.saved, []);
  assert.deepEqual(inputs(h.commands), []);
  assert.equal(done(h.commands), false);
  assert.equal(h.commands.filter((c) => c === APPLE_HTTPS_DIAGNOSTIC).length, 1);
  const receipt = h.commands.filter((c) => c.startsWith('printf %s ')).at(-1)!;
  assert.match(receipt, /"state":"failed"/);
  assert.match(receipt, /"certificateValidation":true/);
  assert.match(receipt, /"tlsVerified":true/);
  assert.match(receipt, /"lastScreenSha256":/);
});

test('a load timeout is diagnosed only at the exact native requested URL and never succeeds', async () => {
  for (const url of ['maps.apple.com', requestedUrl]) {
    const h = harness([page([], node('Loading'), url)]);
    await assert.rejects(h.run(), /UNKNOWN_SCREEN/);
    assert.deepEqual(h.saved, []);
    assert.equal(done(h.commands), false);
    assert.equal(h.commands.filter((c) => c === APPLE_HTTPS_DIAGNOSTIC).length, url === requestedUrl ? 1 : 0);
    assert.ok(h.commands.filter((c) => c.startsWith('uiautomator dump ')).length <= 21);
  }
  const nearCap = harness([securityWarning]);
  nearCap.context.deadlineAt = 113000;
  await assert.rejects(nearCap.run(), /WRONG_ORIGIN/);
  assert.ok(!nearCap.commands.includes(APPLE_HTTPS_DIAGNOSTIC));
  assert.ok(nearCap.commands.some((c) => c.includes('"skipped":"insufficient_action_budget"')));
});

test('missing browser or recorder acknowledgment prevents the launch', async () => {
  for (const h of [harness([page(['A Law'])], { recording: false }), harness([page(['A Law'])], { command: (c) => c.startsWith('pm list ') ? '' : undefined })]) {
    await assert.rejects(h.run(), /RECORDER_NOT_STARTED|PHONE_APP_MISSING/);
    assert.ok(!h.commands.some((c) => c.startsWith('am start ')));
    assert.deepEqual(inputs(h.commands), []);
    assert.equal(done(h.commands), false);
  }
});

test('unknown bounds and incomplete bounded coverage cannot report successful capture', async () => {
  const noBounds = harness([page(['A Law']).replace('scrollable="true"', 'scrollable="false"')]);
  await assert.rejects(noBounds.run(), /LIST_BOUNDS_UNKNOWN/);
  assert.deepEqual(inputs(noBounds.commands), []);
  assert.equal(done(noBounds.commands), false);
  const partial = harness(Array.from({ length: 9 }, (_, i) => page(['Law ' + i])));
  await assert.rejects(partial.run(), /COVERAGE_INCOMPLETE/);
  assert.equal(inputs(partial.commands).length, 7);
  assert.equal(done(partial.commands), false);
});

test('25 observed businesses meet the existing coverage cap without a swipe', async () => {
  const h = harness([page(Array.from({ length: 25 }, (_, i) => 'Law ' + i))]);
  assert.deepEqual(await h.run(), { snapshots: 1, swipes: 0, stopReason: '25_business_limit', observedBusinesses: 25 });
  assert.deepEqual(inputs(h.commands), []);
  assert.equal(done(h.commands), true);
});

test('a foreign origin after initial results fails without another swipe or done marker', async () => {
  const h = harness([page(['A Law']), page(['B Law'], '', 'https://example.com')]);
  await assert.rejects(h.run(), /WRONG_ORIGIN/);
  assert.equal(h.saved.length, 1);
  assert.equal(inputs(h.commands).length, 1);
  assert.equal(done(h.commands), false);
});

test('cancellation, lost lease and an exhausted deadline prevent initial phone commands', async () => {
  for (const reason of ['CANCELLED: stopped by user', 'DEVICE_LEASE_LOST']) {
    const h = harness([page(['A Law'])], { checkpoint: () => { throw new Error(reason); } });
    await assert.rejects(h.run(), new RegExp(reason.split(':')[0]));
    assert.deepEqual(h.commands, []);
  }
  const expired = harness([page(['A Law'])]);
  expired.context.deadlineAt = 100500;
  await assert.rejects(expired.run(), /POINT_TIME_CAP/);
  assert.deepEqual(expired.commands, []);
});

test('ownership loss after a snapshot prevents its promotion and further UI commands', async () => {
  const h = harness([page(['A Law'])], { checkpoint: (commands) => { if (commands.some((c) => c.startsWith('uiautomator dump '))) throw new Error('DEVICE_LEASE_LOST'); } });
  await assert.rejects(h.run(), /DEVICE_LEASE_LOST/);
  assert.deepEqual(h.saved, []);
  assert.deepEqual(inputs(h.commands), []);
  assert.equal(done(h.commands), false);
});

test('cancellation during the ADB connection prevents navigation or diagnostics', async () => {
  for (const diagnostic of [false, true]) {
    let stopped = false;
    const h = harness([diagnostic ? securityWarning : page(['A Law'])], {
      connected: (command) => { if (diagnostic ? command === APPLE_HTTPS_DIAGNOSTIC : command.startsWith('am start ')) stopped = true; },
      checkpoint: () => { if (stopped) throw new Error('CANCELLED: stopped by user'); },
    });
    await assert.rejects(h.run(), /CANCELLED/);
    assert.ok(!h.commands.some((c) => diagnostic ? c === APPLE_HTTPS_DIAGNOSTIC : c.startsWith('am start ')));
    assert.deepEqual(inputs(h.commands), []);
    assert.equal(done(h.commands), false);
  }
});

test('a stop during failure-receipt writing replaces the original capture error', async () => {
  for (const reason of ['DEVICE_LEASE_LOST', 'CANCELLED: stopped by user', 'POINT_TIME_CAP']) {
    let stopped = false;
    const h = harness([page(['A Law'], '', 'maps.apple.com')], {
      connected: (command) => { if (command.startsWith('printf %s ') && command.includes('"state":"failed"')) stopped = true; },
      checkpoint: () => { if (stopped) throw new Error(reason); },
    });
    await assert.rejects(h.run(), new RegExp('^Error: ' + reason.split(':')[0]));
    assert.ok(!h.commands.some((c) => c.startsWith('printf %s ') && c.includes('"state":"failed"')));
    assert.deepEqual(inputs(h.commands), []);
    assert.equal(done(h.commands), false);
  }
});

test('ambiguous navigation and swipe commands are never retried', async () => {
  for (const prefix of ['am start ', 'input swipe ']) {
    const h = harness([page(['A Law'])], { command: (c) => { if (c.startsWith(prefix)) throw new Error('ADB response lost'); } });
    await assert.rejects(h.run(), /ADB response lost/);
    assert.equal(h.commands.filter((c) => c.startsWith(prefix)).length, 1);
    assert.equal(done(h.commands), false);
  }
});

test('changed center, keyword, span or scheme is rejected before any phone command', async () => {
  for (const url of [
    appleStartUrl(41, -73.393673, keyword), appleStartUrl(40.882097, -73.393673, 'another keyword'),
    requestedUrl.replace('span=', 'span=1,'), requestedUrl.replace('https:', 'http:'),
  ]) {
    const h = harness([page(['A Law'])], { url });
    await assert.rejects(h.run(), /URL_INVALID/);
    assert.deepEqual(h.commands, []);
  }
});
