import test from 'node:test';
import assert from 'node:assert/strict';
import { FOCUS_SETUP_APPROVAL, createApprovedFocusSetup, focusSetupScreen } from '../apps/worker/src/appleFocusSetup';
import { appleStartUrl } from '../packages/core/appleMaps';
import type { SurfaceActionContext } from '../apps/worker/src/mobile';

// Reduced guard fixtures from the observed SAPtq welcome, Terms and optional
// default-browser screens. The Skip control is the clickable parent of its label.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const node = (text: string, attrs: Record<string, string> = {}, children = '') => '<node ' + Object.entries({
  text, package: 'org.mozilla.focus', class: 'android.widget.TextView', enabled: 'true', clickable: 'false', bounds: '[0,0][1080,1920]', ...attrs,
}).map(([k, v]) => `${k}="${esc(v)}"`).join(' ') + '>' + children + '</node>';
const page = (body: string) => '<hierarchy>' + node('', { class: 'android.widget.FrameLayout' }, body) + '</hierarchy>';
const button = () => node('Continue', { class: 'android.widget.Button', clickable: 'true', bounds: '[48,1566][1032,1686]' });
const welcomeBody = node('Welcome to Firefox Focus') + node('By continuing, you agree to the Firefox Terms of Use.');
const welcome = page(welcomeBody + button());
const defaultBody = node('Firefox Focus') + node('Focus isn’t like other browsers') +
  node('We clear your history when you close the app for extra privacy.') +
  node('Make Focus your default to protect your data with every link you open.') +
  node('', { class: 'android.view.View', clickable: 'true', bounds: '[48,1386][1032,1530]' }, node('Set as default browser'));
const skipButton = () => node('', { class: 'android.view.View', clickable: 'true', bounds: '[48,1554][1032,1698]' }, node('Skip', { bounds: '[498,1596][583,1656]' }));
const defaultPrompt = page(defaultBody + skipButton());
const ready = page(node('Search or enter address', { class: 'android.widget.EditText', bounds: '[48,100][1032,230]' }));
const preparedUrl = appleStartUrl(40.882097, -73.393673, 'personal injury attorneys near me');
const requestedPage = page(node(preparedUrl, { class: 'android.widget.TextView', 'resource-id': 'org.mozilla.focus:id/mozac_browser_toolbar_url_view' }) +
  node('', { 'resource-id': 'org.mozilla.focus:id/engineView', class: 'android.widget.FrameLayout' }));
const terms = page(node('www.mozilla.org', { 'resource-id': 'org.mozilla.focus:id/mozac_browser_toolbar_url_view' }) +
  node('', { 'content-desc': 'Return to previous app', class: 'android.widget.ImageButton', clickable: 'true' }) +
  node('Firefox Focus and Klar Terms of Use', { class: 'android.webkit.WebView' }));
const scrolledTerms = page(node('', { 'resource-id': 'org.mozilla.focus:id/engineView' },
  node('Firefox: About Your Rights — Mozilla', { class: 'android.webkit.WebView' },
    node('Firefox Focus and Klar Privacy Notice') + node('Mozilla Gives You Certain Rights and Permissions') + node('Firefox is Open Source Software'))));

function harness(frames: string[] = [welcome, ready], options: {
  token?: string;
  now?: number;
  version?: string;
  claim?: boolean;
  recording?: boolean;
  command?: (command: string) => string | undefined;
  checkpoint?: (commands: string[]) => void;
  connected?: (command: string) => void;
} = {}) {
  let now = options.now ?? Date.parse('2026-12-06T15:30:00Z'), frame = 0;
  const commands: string[] = [], claims: Array<{ key: string; value: string }> = [];
  const setup = createApprovedFocusSetup({
    token: () => options.token ?? FOCUS_SETUP_APPROVAL.token,
    now: () => now,
    sleep: async (ms) => { now += ms; },
    claim: async (key, value) => { claims.push({ key, value }); return options.claim ?? true; },
    command: async (_d, command, _deadline, beforeExecute) => {
      options.connected?.(command);
      await beforeExecute?.();
      commands.push(command);
      const answer = options.command?.(command);
      if (answer !== undefined) return answer;
      if (command.startsWith('dumpsys package')) return (options.version ?? '161.0.1') + '\n';
      if (command.startsWith('test -s ')) return 'recorder_ready\n';
      if (command.startsWith('cat ')) return options.recording === false ? 'mode=apple_rpa\n' : 'mode=apple_rpa\nrec_start=1796570000\n';
      if (command.startsWith('am start ')) return 'Status: ok\n';
      if (command.startsWith('uiautomator dump')) return frames[Math.min(frame++, frames.length - 1)];
      return '';
    },
  });
  const context = {
    p: { id: FOCUS_SETUP_APPROVAL.pinId, scanId: FOCUS_SETUP_APPROVAL.scanId, lat: 40.882097, lng: -73.393673, scan: { targetType: 'mobile_apple', keyword: 'personal injury attorneys near me' } },
    d: { imageId: FOCUS_SETUP_APPROVAL.phone, adbAddr: '127.0.0.1:5555', assertOwned: async () => {} },
    tag: 'abcdef123456_1_1', vars: { start_url: appleStartUrl(40.882097, -73.393673, 'personal injury attorneys near me') }, deadlineAt: now + 75000,
    checkpoint: async () => options.checkpoint?.(commands),
  } as SurfaceActionContext;
  return { run: () => setup(context), context, commands, claims };
}

test('only the exact native welcome has one actionable Continue control', () => {
  assert.deepEqual(focusSetupScreen(welcome).continueBounds, { left: 48, top: 1566, right: 1032, bottom: 1686 });
  assert.equal(focusSetupScreen(welcome).kind, 'welcome');
  for (const xml of [
    welcome.replace('Firefox Terms of Use.', 'Different Terms of Use.'),
    welcome.replace('android.widget.FrameLayout', 'android.webkit.WebView'),
    page(welcomeBody + button() + button()),
    page(welcomeBody + button().replace('enabled="true"', 'enabled="false"')),
    page(welcomeBody + button().replace('[48,1566][1032,1686]', '[0,0][0,0]')),
    page(welcomeBody + node('', { 'visible-to-user': 'false' }, button())),
    page(node('', { 'visible-to-user': 'false' }, welcomeBody) + button()),
    page(welcomeBody + button() + node('Allow', { package: 'com.android.permissioncontroller' })),
  ]) assert.equal(focusSetupScreen(xml).continueBounds, null);
  assert.throws(() => focusSetupScreen('<!DOCTYPE x><hierarchy/>'), /INVALID_XML/);
});

test('the observed Mozilla Terms page is distinguished from a foreign page or a welcome', () => {
  assert.equal(focusSetupScreen(terms).kind, 'terms');
  assert.equal(focusSetupScreen(terms.replace('www.mozilla.org', 'evil.example')).kind, 'unknown');
  assert.equal(focusSetupScreen(scrolledTerms).kind, 'terms');
  assert.equal(focusSetupScreen(scrolledTerms).continueBounds, null);
  assert.equal(focusSetupScreen(scrolledTerms.replace('Firefox: About Your Rights — Mozilla', 'Other page')).kind, 'unknown');
  assert.equal(focusSetupScreen(ready).kind, 'ready');
});

test('only the exact native optional default screen has one actionable Skip control', () => {
  assert.equal(focusSetupScreen(defaultPrompt).kind, 'default_prompt');
  assert.deepEqual(focusSetupScreen(defaultPrompt).skipBounds, { left: 48, top: 1554, right: 1032, bottom: 1698 });
  for (const xml of [
    defaultPrompt.replace('We clear your history when you close the app for extra privacy.', 'Different onboarding text.'),
    defaultPrompt.replace('android.widget.FrameLayout', 'android.webkit.WebView'),
    page(defaultBody + skipButton() + skipButton()),
    page(defaultBody + skipButton().replace('enabled="true"', 'enabled="false"')),
    page(defaultBody + skipButton().replace('[48,1554][1032,1698]', '[0,0][0,0]')),
    page(defaultBody + node('', { 'visible-to-user': 'false' }, skipButton())),
    page(node('', { 'visible-to-user': 'false' }, defaultBody) + skipButton()),
    page(defaultBody + skipButton() + node('Allow', { package: 'com.android.permissioncontroller' })),
    page(defaultBody + skipButton() + node('Permission required')),
    page(defaultBody + skipButton() + node('By continuing, you agree to additional Terms of Use.')),
  ]) assert.equal(focusSetupScreen(xml).skipBounds, null);
});

test('the approved point records, claims once and taps only the observed Continue bounds', async () => {
  const h = harness();
  const result = await h.run();
  assert.equal(result.state, 'accepted');
  assert.equal(result.tapCommandReturned, true);
  assert.equal(h.claims.length, 1);
  assert.equal(h.claims[0].key, 'stakeout:focus-terms:' + FOCUS_SETUP_APPROVAL.token);
  assert.deepEqual(h.commands.filter((c) => /^input /.test(c)), ['input tap 540 1626']);
  const recordingAt = h.commands.findIndex((c) => c.startsWith('cat ') && c.includes('meta.txt'));
  assert.ok(recordingAt < h.commands.findIndex((c) => c.startsWith('am start')));
  assert.equal(h.commands.filter((c) => c.startsWith('am start')).length, 1);
  assert.equal(h.commands.find((c) => c.startsWith('am start')), 'am start -W -n org.mozilla.focus/.activity.MainActivity -a android.intent.action.MAIN -c android.intent.category.LAUNCHER');
  assert.equal(result.launchMode, 'native_launcher');
  assert.ok(h.commands.some((c) => c.includes('focus-before.xml')));
  assert.ok(h.commands.some((c) => c.includes('focus-after.xml')));
  assert.ok(h.commands.some((c) => c.includes('"consentAction":"accept_firefox_first_run_terms"')));
  assert.ok(!h.commands.some((c) => /force-stop|pm clear|\.done|_list_|input swipe/.test(c)));
});

test('only the already observed Terms page permits one Back and preserves the returned welcome', async () => {
  const h = harness([scrolledTerms, welcome, ready]);
  await h.run();
  assert.deepEqual(h.commands.filter((c) => /^input /.test(c)), ['input keyevent KEYCODE_BACK', 'input tap 540 1626']);
  assert.ok(h.commands.some((c) => c.startsWith('cp ') && c.includes('focus-returned.xml') && c.includes('focus-before.xml')));
  const stuck = harness([terms, terms]);
  await assert.rejects(stuck.run(), /UNEXPECTED_SCREEN/);
  assert.deepEqual(stuck.commands.filter((c) => /^input /.test(c)), ['input keyevent KEYCODE_BACK']);
  assert.equal(stuck.claims.length, 0);
});

test('approval, phone, point, scan and time scope fail before any phone command', async () => {
  const checks = [
    harness(undefined, { token: 'generic-approved' }),
    harness(undefined, { now: FOCUS_SETUP_APPROVAL.expiresAt }),
  ];
  for (const change of ['phone', 'pin', 'scan', 'target'] as const) {
    const h = harness();
    if (change === 'phone') h.context.d.imageId = 'anotherPhone';
    if (change === 'pin') h.context.p.id = 'anotherPin';
    if (change === 'scan') h.context.p.scanId = 'anotherScan';
    if (change === 'target') h.context.p.scan.targetType = 'mobile_chrome';
    checks.push(h);
  }
  for (const h of checks) {
    await assert.rejects(h.run(), /APPLE_FOCUS_SCOPE|APPROVAL_EXPIRED/);
    assert.deepEqual(h.commands, []);
    assert.equal(h.claims.length, 0);
  }
});

test('an unapproved installed version and missing recording acknowledgment prevent UI actions', async () => {
  for (const h of [harness(undefined, { version: '160.0.0' }), harness(undefined, { recording: false })]) {
    await assert.rejects(h.run(), /VERSION|RECORDER_NOT_STARTED/);
    assert.ok(!h.commands.some((c) => /^am start|^input /.test(c)));
    assert.equal(h.claims.length, 0);
  }
});

test('a consumed one-use approval never repeats the consent tap', async () => {
  const h = harness(undefined, { claim: false });
  await assert.rejects(h.run(), /APPROVAL_USED/);
  assert.equal(h.claims.length, 1);
  assert.ok(!h.commands.some((c) => /^input /.test(c)));
});

test('an ambiguous tap response is not retried and its receipt retains possible acceptance', async () => {
  const h = harness(undefined, { command: (c) => { if (c.startsWith('input tap')) throw new Error('ADB response lost'); } });
  await assert.rejects(h.run(), /APPLE_FOCUS_SETUP_FAILED/);
  assert.equal(h.commands.filter((c) => c.startsWith('input tap')).length, 1);
  assert.equal(h.claims.length, 1);
  const finalReceipt = h.commands.filter((c) => c.startsWith('printf %s ')).at(-1)!;
  assert.match(finalReceipt, /"state":"failed"/);
  assert.match(finalReceipt, /"tapRequestedAt":/);
  assert.match(finalReceipt, /"tapCommandReturned":false/);
});

test('a cancellation during the ADB connection prevents the consent command', async () => {
  let stopped = false;
  const h = harness(undefined, {
    connected: (c) => { if (c.startsWith('input tap')) stopped = true; },
    checkpoint: () => { if (stopped) throw new Error('CANCELLED: user stopped scan'); },
  });
  await assert.rejects(h.run(), /CANCELLED/);
  assert.equal(h.claims.length, 1);
  assert.ok(!h.commands.some((c) => c.startsWith('input tap')));
});

test('an unknown post-Continue choice is retained and no additional choice is made', async () => {
  const h = harness([welcome, page(node('Set as default') + node('Skip'))]);
  await assert.rejects(h.run(), /POST_ACCEPT_REVIEW/);
  assert.deepEqual(h.commands.filter((c) => /^input /.test(c)), ['input tap 540 1626']);
  assert.ok(h.commands.some((c) => c.includes('"tapCommandReturned":true')));
  assert.ok(h.commands.some((c) => c.includes('focus-after.xml')));
});

test('the observed optional default screen resumes with one Skip and no consent claim', async () => {
  for (const next of [ready, requestedPage]) {
    const h = harness([defaultPrompt, next], { claim: false });
    const receipt = await h.run();
    assert.equal(receipt.state, 'default_prompt_skipped');
    assert.equal(receipt.optionalAction, 'skip_default_browser');
    assert.equal(receipt.skipCommandReturned, true);
    assert.equal(receipt.observedAfterSkip, next === ready ? 'ready' : 'requested_url');
    assert.equal(h.claims.length, 0);
    assert.ok(!('consentAction' in receipt) && !('tapRequestedAt' in receipt));
    assert.deepEqual(h.commands.filter((c) => /^input /.test(c)), ['input tap 540 1626']);
    assert.ok(h.commands.some((c) => c.startsWith('cp ') && c.includes('focus-initial.xml') && c.includes('focus-default-before.xml')));
    assert.ok(h.commands.some((c) => c.startsWith('uiautomator dump') && c.includes('focus-default-after.xml')));
    assert.ok(!h.commands.some((c) => /force-stop|pm clear/.test(c)));
  }
});

test('an approved Continue followed by the exact optional screen taps Skip once', async () => {
  const h = harness([welcome, defaultPrompt, ready]);
  const receipt = await h.run();
  assert.equal(receipt.state, 'accepted');
  assert.equal(receipt.consentAction, 'accept_firefox_first_run_terms');
  assert.equal(receipt.tapCommandReturned, true);
  assert.equal(receipt.skipCommandReturned, true);
  assert.equal(receipt.observedAfter, 'default_prompt');
  assert.equal(receipt.observedAfterSkip, 'ready');
  assert.equal(h.claims.length, 1);
  assert.deepEqual(h.commands.filter((c) => /^input /.test(c)), ['input tap 540 1626', 'input tap 540 1626']);
  assert.ok(h.commands.some((c) => c.startsWith('cp ') && c.includes('focus-after.xml') && c.includes('focus-default-before.xml')));
});

test('ambiguous or disabled Skip controls cause no choice and no consent claim', async () => {
  for (const prompt of [page(defaultBody + skipButton() + skipButton()), page(defaultBody + skipButton().replace('enabled="true"', 'enabled="false"'))]) {
    const h = harness([prompt], { claim: false });
    await assert.rejects(h.run(), /APPLE_FOCUS_DEFAULT_SKIP_UNAVAILABLE/);
    assert.equal(h.claims.length, 0);
    assert.ok(!h.commands.some((c) => /^input /.test(c)));
  }
});

test('an unknown screen after Skip stops with its evidence and does not repeat Skip', async () => {
  const h = harness([defaultPrompt, page(node('Permission required') + node('Allow'))], { claim: false });
  await assert.rejects(h.run(), /APPLE_FOCUS_POST_SKIP_REVIEW/);
  assert.equal(h.claims.length, 0);
  assert.deepEqual(h.commands.filter((c) => /^input /.test(c)), ['input tap 540 1626']);
  const finalReceipt = h.commands.filter((c) => c.startsWith('printf %s ')).at(-1)!;
  assert.match(finalReceipt, /"skipCommandReturned":true/);
  assert.match(finalReceipt, /"skipAfterSha256":/);
  assert.match(finalReceipt, /"observedAfterSkip":"unknown"/);
});

test('an ambiguous Skip response is not retried and retains the possible optional action', async () => {
  const h = harness([defaultPrompt], { claim: false, command: (c) => { if (c.startsWith('input tap')) throw new Error('ADB response lost'); } });
  await assert.rejects(h.run(), /APPLE_FOCUS_SETUP_FAILED/);
  assert.equal(h.claims.length, 0);
  assert.equal(h.commands.filter((c) => c.startsWith('input tap')).length, 1);
  const finalReceipt = h.commands.filter((c) => c.startsWith('printf %s ')).at(-1)!;
  assert.match(finalReceipt, /"optionalAction":"skip_default_browser"/);
  assert.match(finalReceipt, /"skipRequestedAt":/);
  assert.match(finalReceipt, /"skipCommandReturned":false/);
  assert.doesNotMatch(finalReceipt, /"consentAction":|"tapRequestedAt":/);
});

test('an already ready browser requires no consent claim or UI choice', async () => {
  const h = harness([ready]);
  assert.equal((await h.run()).state, 'already_ready');
  assert.equal(h.claims.length, 0);
  assert.ok(!h.commands.some((c) => /^input /.test(c)));
});

test('an already-open exact requested URL proceeds without claiming consent or loaded results', async () => {
  const h = harness([requestedPage]);
  const receipt = await h.run();
  assert.equal(receipt.state, 'already_at_requested_url');
  assert.equal(receipt.observedUrl, preparedUrl);
  assert.equal(h.claims.length, 0);
  assert.ok(!('consentAction' in receipt) && !('tapRequestedAt' in receipt));
  assert.ok(!h.commands.some((c) => /^input /.test(c)));
});

test('the exact requested URL is a valid next screen only after an actual approved welcome tap', async () => {
  const h = harness([welcome, requestedPage]);
  const receipt = await h.run();
  assert.equal(receipt.state, 'accepted');
  assert.equal(receipt.observedAfter, 'requested_url');
  assert.equal(receipt.tapCommandReturned, true);
  assert.equal(h.claims.length, 1);
  assert.deepEqual(h.commands.filter((c) => /^input /.test(c)), ['input tap 540 1626']);
});

test('the prepared Apple URL must match this point before any phone command', async () => {
  const h = harness();
  h.context.vars.start_url = appleStartUrl(41, -73.393673, h.context.p.scan.keyword);
  await assert.rejects(h.run(), /APPLE_FOCUS_URL_INVALID/);
  assert.deepEqual(h.commands, []);
  assert.equal(h.claims.length, 0);
});

test('a failed native launch saves bounded output and never retries or claims the consent tap', async () => {
  const h = harness(undefined, { command: (c) => c.startsWith('am start') ? 'Error: Activity not started, unable to resolve Intent. ' + 'x'.repeat(1000) : undefined });
  await assert.rejects(h.run(), /APPLE_FOCUS_OPEN_FAILED/);
  assert.equal(h.commands.filter((c) => c.startsWith('am start')).length, 1);
  assert.equal(h.claims.length, 0);
  assert.ok(!h.commands.some((c) => /^input /.test(c)));
  const finalReceipt = h.commands.filter((c) => c.startsWith('printf %s ')).at(-1)!;
  assert.match(finalReceipt, /"launchOutput":"Error: Activity not started, unable to resolve Intent/);
  assert.ok(!finalReceipt.includes('x'.repeat(601)));
});
