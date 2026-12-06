import test from 'node:test';
import assert from 'node:assert/strict';
import { validatedAppleFocusDumps } from '../apps/worker/src/appleOrigin';
import { parseAppleMaps } from '../apps/worker/src/appleParser';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const n = (text: string, attrs: Record<string, string> = {}, children = '') => '<node ' + Object.entries({
  text, package: 'org.mozilla.focus', class: 'android.view.View', ...attrs,
}).map(([k, v]) => `${k}="${esc(v)}"`).join(' ') + '>' + children + '</node>';
const url = (value: string) => n(value, { class: 'android.widget.TextView', 'resource-id': 'org.mozilla.focus:id/mozac_browser_toolbar_url_view' });
const card = (name: string) => n(name) + n(name) + n('Personal Injury Attorney');
const page = (name: string, address: string | null = 'maps.apple.com', extra = '') => '<hierarchy>' + n('', { class: 'android.widget.FrameLayout' },
  (address === null ? '' : url(address)) + n('', { 'resource-id': 'org.mozilla.focus:id/engineView' },
    n('Apple Maps', { class: 'android.webkit.WebView' }, card(name) + extra))) + '</hierarchy>';

// Reduced authentic negative-control structure from the saved Focus Terms bundle.
const terms = '<hierarchy>' + n('', { class: 'android.widget.FrameLayout' }, url('www.mozilla.org') +
  n('Firefox: About Your Rights — Mozilla', { class: 'android.webkit.WebView' },
    n('Firefox Focus and Klar Terms of Use') + n('Firefox Focus and Klar Terms of Use') + n('Effective September 16, 2026'))) + '</hierarchy>';
const scrolledTerms = '<hierarchy>' + n('', { class: 'android.widget.FrameLayout' },
  n('Firefox: About Your Rights — Mozilla', { class: 'android.webkit.WebView' },
    n('Mozilla Gives You Certain Rights and Permissions') + n('Mozilla Gives You Certain Rights and Permissions') + n('Firefox is Open Source Software'))) + '</hierarchy>';

test('the existing Terms false-positive is rejected before it can become a ranked result', () => {
  assert.equal(parseAppleMaps([terms], 'Broderick').orderedBusinesses.length, 1, 'negative control reproduces the existing parser weakness');
  assert.throws(() => validatedAppleFocusDumps([terms]), /APPLE_CAPTURE_WRONG_ORIGIN/);
  assert.throws(() => validatedAppleFocusDumps([page('A Law'), scrolledTerms]), /APPLE_CAPTURE_WRONG_ORIGIN/);
});

test('an observed native Focus Apple URL admits later hidden-toolbar snapshots in order', () => {
  const original = [page('Unverified Law', null), page('A Law', 'https://maps.apple.com/search?query=injury+lawyer'), page('Broderick', null)];
  const validated = validatedAppleFocusDumps(original);
  assert.deepEqual(validated.dumps, original.slice(1));
  assert.deepEqual(validated.originalIndices, [1, 2]);
  const result = parseAppleMaps(validated.dumps, 'Broderick');
  assert.deepEqual(result.orderedBusinesses, ['A Law', 'Broderick']);
  assert.equal(result.matchedDumpIndex, 1);
  assert.equal(validated.originalIndices[result.matchedDumpIndex!], 2, 'the match remaps to its original evidence index');
});

test('native bare host and HTTPS are accepted; explicit HTTP, credentials and foreign origins are rejected', () => {
  for (const address of ['maps.apple.com', 'maps.apple.com/search?query=lawyer', 'https://maps.apple.com/search'])
    assert.equal(validatedAppleFocusDumps([page('A Law', address)]).dumps.length, 1);
  for (const address of ['http://maps.apple.com', 'https://user@maps.apple.com', 'https://maps.apple.com:8443', 'maps.apple.com.evil.example', 'support.apple.com', 'www.mozilla.org', '', 'not a URL'])
    assert.throws(() => validatedAppleFocusDumps([page('A Law', address)]), /APPLE_CAPTURE_WRONG_ORIGIN/);
});

test('web branding and a DOM element impersonating the native URL view cannot establish origin', () => {
  assert.throws(() => validatedAppleFocusDumps([page('A Law', null)]), /APPLE_CAPTURE_WRONG_ORIGIN/);
  const spoof = page('A Law', null, url('maps.apple.com'));
  assert.throws(() => validatedAppleFocusDumps([spoof]), /APPLE_CAPTURE_WRONG_ORIGIN/);
  const hidden = '<hierarchy>' + n('', {}, n('', { 'visible-to-user': 'false' }, url('maps.apple.com')) + n('Apple Maps')) + '</hierarchy>';
  assert.throws(() => validatedAppleFocusDumps([hidden]), /APPLE_CAPTURE_WRONG_ORIGIN/);
  const chrome = page('A Law').replaceAll('org.mozilla.focus', 'com.android.chrome');
  assert.throws(() => validatedAppleFocusDumps([chrome]), /APPLE_CAPTURE_WRONG_ORIGIN/);
});

test('any later visible foreign address invalidates the full batch', () => {
  assert.throws(() => validatedAppleFocusDumps([page('A Law'), page('B Law', 'example.com'), page('C Law', null)]), /APPLE_CAPTURE_WRONG_ORIGIN/);
  const otherApp = '<hierarchy>' + n('Apple Maps') + n('Settings', { package: 'com.android.settings' }) + '</hierarchy>';
  assert.throws(() => validatedAppleFocusDumps([page('A Law'), otherApp]), /APPLE_CAPTURE_WRONG_ORIGIN/);
});

test('welcome, legal, errors, permissions and verification are never ranked even with a valid toolbar', () => {
  for (const text of ['Welcome to Firefox Focus', 'Cannot Complete Request', 'Secure Connection Failed', 'ERR_CONNECTION_CLOSED', 'Verify you are human'])
    assert.throws(() => validatedAppleFocusDumps([page('A Law', 'maps.apple.com', n(text))]), /APPLE_CAPTURE_WRONG_ORIGIN/);
  for (const text of ['Terms of Use', 'By continuing, you agree to these Terms of Use.']) {
    const native = '<hierarchy>' + n('', { class: 'android.widget.FrameLayout' }, url('maps.apple.com') + n(text)) + '</hierarchy>';
    assert.throws(() => validatedAppleFocusDumps([native]), /APPLE_CAPTURE_WRONG_ORIGIN/);
    assert.throws(() => validatedAppleFocusDumps([page('A Law', 'maps.apple.com', n(text, { role: 'dialog' }))]), /APPLE_CAPTURE_WRONG_ORIGIN/);
  }
  const permission = '<hierarchy>' + n('', { class: 'android.widget.FrameLayout' }, url('maps.apple.com') + n('Allow', { package: 'com.android.permissioncontroller' })) + '</hierarchy>';
  assert.throws(() => validatedAppleFocusDumps([permission]), /APPLE_CAPTURE_WRONG_ORIGIN/);
});

test('empty and malformed captures fail closed; ordinary footer Terms does not block a real result', () => {
  for (const dumps of [[], [''], ['<!DOCTYPE x><hierarchy/>']])
    assert.throws(() => validatedAppleFocusDumps(dumps), /APPLE_CAPTURE_WRONG_ORIGIN/);
  assert.equal(validatedAppleFocusDumps([page('A Law', 'maps.apple.com', n('Terms') + n('Privacy'))]).dumps.length, 1);
  assert.equal(validatedAppleFocusDumps([page('A Law', 'maps.apple.com', n('Terms of Use') + n('Terms of Service'))]).dumps.length, 1);
});
