import test from 'node:test';
import assert from 'node:assert/strict';
import { assertAppleQueryEntry, focusShowsExactAppleUrl, validatedAppleFocusDumps, validatedAppleFocusScreen } from '../apps/worker/src/appleOrigin';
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
const requestedUrl = 'https://maps.apple.com/search?center=40.882097%2C-73.393673&span=0.050000%2C0.082000&query=personal+injury+attorneys+near+me';
// Reduced from the actual bc38aa91df3e Focus snapshot: one native URL, one tab,
// empty engine view. It is readiness evidence, not a captured result list.
const loading = '<hierarchy>' + n('', { class: 'android.widget.FrameLayout' }, url(requestedUrl) +
  n('', { class: 'android.widget.RelativeLayout', 'content-desc': 'Private Tabs Open: 1. Tap to switch tabs.' }) +
  n('', { 'resource-id': 'org.mozilla.focus:id/engineView', class: 'android.widget.FrameLayout' })) + '</hierarchy>';

test('an exact native requested URL establishes readiness without claiming loaded results', () => {
  assert.equal(focusShowsExactAppleUrl(loading, requestedUrl), true);
  assert.throws(() => parseAppleMaps([loading], 'Broderick'), /UNRECOGNIZED_RESULT_LAYOUT/);
  for (const xml of [
    '', '<!DOCTYPE x><hierarchy/>',
    loading.replace('40.882097', '41.882097'),
    loading.replace('personal+injury+attorneys+near+me', 'plumber'),
    loading.replace('https://maps.apple.com', 'https://play.google.com'),
    loading.replace('https://maps.apple.com', 'maps.apple.com'),
    '<hierarchy>' + n('', {}, url(requestedUrl) + url(requestedUrl)) + '</hierarchy>',
    '<hierarchy>' + n('', { 'visible-to-user': 'false' }, url(requestedUrl)) + '</hierarchy>',
    '<hierarchy>' + n('', { class: 'android.webkit.WebView' }, url(requestedUrl)) + '</hierarchy>',
    '<hierarchy>' + n('', {}, url(requestedUrl) + n('By continuing, you agree to these Terms of Use.')) + '</hierarchy>',
    page('A Law', requestedUrl, n('Secure Connection Failed')),
  ]) assert.equal(focusShowsExactAppleUrl(xml, requestedUrl), false);
  assert.equal(focusShowsExactAppleUrl(loading, 'not a URL'), false);
});

test('exact-URL readiness still blocks native or modal choices without treating query words as prompts', () => {
  for (const prompt of ['Allow', 'Set as default', 'Make Firefox Focus your default browser', 'Permission required']) {
    const native = '<hierarchy>' + n('', {}, url(requestedUrl) + n(prompt)) + '</hierarchy>';
    const dialog = '<hierarchy>' + n('', {}, url(requestedUrl) + n('', { class: 'android.app.Dialog' }, n(prompt))) + '</hierarchy>';
    const webDialog = page('A Law', requestedUrl, n(prompt, { role: 'dialog' }));
    for (const xml of [native, dialog, webDialog]) assert.equal(focusShowsExactAppleUrl(xml, requestedUrl), false);
  }
  const queryWords = requestedUrl.replace('personal+injury+attorneys+near+me', 'allow+permission+set+as+default');
  assert.equal(focusShowsExactAppleUrl(loading.replaceAll(esc(requestedUrl), esc(queryWords)), queryWords), true);
});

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

test('the Focus HTTPS-only warning is rejected even with a native HTTPS Apple address', () => {
  for (const text of ['This site doesn’t support HTTPS', "This site doesn't support HTTPS", 'Continue to HTTP Site', 'fx-fenix_error_5']) {
    const xml = page('A Law', 'https://maps.apple.com/', n(text));
    assert.throws(() => validatedAppleFocusScreen(xml, true), (error: any) => {
      assert.match(error.message, /APPLE_CAPTURE_WRONG_ORIGIN/);
      assert.equal(error.transportError, 'https_only');
      return true;
    });
    assert.throws(() => validatedAppleFocusDumps([page('A Law'), xml]), /APPLE_CAPTURE_WRONG_ORIGIN/);
    assert.equal(focusShowsExactAppleUrl(xml, requestedUrl), false);
  }
  assert.throws(() => validatedAppleFocusScreen(page('A Law', 'maps.apple.com', n('Secure Connection Failed'))), { transportError: 'connection_error' });
  assert.throws(() => validatedAppleFocusScreen(page('A Law', 'maps.apple.com', n('Verify you are human'))), (error: any) => error.transportError === undefined);
});

test('per-screen validation returns only visible web nodes and carries origin only from an earlier witness', () => {
  const xml = page('A Law', 'maps.apple.com', n('', { 'visible-to-user': 'false' }, n('Hidden Law')));
  const seen = validatedAppleFocusScreen(xml);
  assert.equal(seen.originVerified, true);
  assert.deepEqual(seen.nativeUrls, ['maps.apple.com']);
  assert.ok(seen.webNodes.some((node) => node.text === 'A Law'));
  assert.ok(!seen.webNodes.some((node) => node['resource-id'] === 'org.mozilla.focus:id/mozac_browser_toolbar_url_view'));
  assert.ok(!seen.nodes.some((node) => node.text === 'Hidden Law'));
  assert.ok(!seen.labels.includes('Hidden Law'));
  assert.equal(validatedAppleFocusScreen(page('B Law', null)).originVerified, false);
  assert.equal(validatedAppleFocusScreen(page('B Law', null), true).originVerified, true);
  assert.throws(() => validatedAppleFocusScreen(page('C Law', 'example.com'), true), /WRONG_ORIGIN/);
});

test('per-screen capture and result validation reject unresolved native and modal prompts', () => {
  for (const text of ['Allow', 'Set as default', 'Make Firefox Focus your default browser', 'Permission required']) {
    const native = '<hierarchy>' + n('', {}, url('maps.apple.com') + n(text)) + '</hierarchy>';
    const dialog = page('A Law', 'maps.apple.com', n(text, { role: 'dialog' }));
    for (const xml of [native, dialog]) {
      assert.throws(() => validatedAppleFocusScreen(xml, true), /WRONG_ORIGIN/);
      assert.throws(() => validatedAppleFocusDumps([xml]), /WRONG_ORIGIN/);
    }
  }
  assert.equal(validatedAppleFocusScreen(page('A Law', 'maps.apple.com', n('Allow'))).originVerified, true);
});

const keyword = "L'été & cafés";
const field = (value: string) => n(value, { class: 'android.widget.EditText', 'resource-id': 'mw-search-input', focused: 'true' });
test('draft receipt binds the exact keyword to the focused Apple field, while allowing the keyboard only during entry', () => {
  const draft = page('Apple Maps', 'maps.apple.com', field(keyword));
  const ime = n('Allow', { package: 'com.google.android.inputmethod.latin' });
  assert.doesNotThrow(() => assertAppleQueryEntry(draft.replace('</hierarchy>', ime + '</hierarchy>'), keyword));
  for (const invalid of [null, page('Apple Maps', null, field(keyword)), page(keyword),
    page('Apple Maps', 'maps.apple.com', field('another search')), draft.replace('focused="true"', 'focused="false"'),
    draft.replace('mw-search-input','other-input'), draft.replace('android.webkit.WebView','android.widget.FrameLayout').replace('org.mozilla.focus:id/engineView','native'),
    draft.replace('</hierarchy>', n('Allow', { package: 'com.android.permissioncontroller' }) + '</hierarchy>')])
    assert.throws(() => assertAppleQueryEntry(invalid, keyword), /APPLE_CAPTURE_/);
  assert.throws(() => validatedAppleFocusDumps([draft.replace('</hierarchy>', ime + '</hierarchy>')], keyword), /WRONG_ORIGIN/);
});

test('first post-Enter result needs Apple origin and query; later frames may hide both', () => {
  const first = page('Cafe A', 'maps.apple.com', field(keyword));
  const collapsed = page('Cafe B', null);
  const search = 'maps.apple.com/search?query=' + encodeURIComponent(keyword);
  assert.deepEqual(validatedAppleFocusDumps([first, collapsed], keyword).originalIndices, [0, 1]);
  assert.doesNotThrow(() => validatedAppleFocusDumps([page('Cafe A', search)], keyword));
  for (const invalid of [[page('Cafe A')], [page('Cafe A',null,field(keyword))], [page('Cafe A','maps.apple.com',field('old'))],
    [first, page('Cafe B','maps.apple.com/search?q=old')], [page('Cafe A', search + '&q=old')],
    [page('Cafe A', search, n('Search suggestions'))], [page('Cafe A', search, field('old'))]])
    assert.throws(() => validatedAppleFocusDumps(invalid, keyword), /QUERY_UNVERIFIED/);
});
