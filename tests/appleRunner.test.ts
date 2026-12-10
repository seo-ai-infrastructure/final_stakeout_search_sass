import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { appleHomepageSearch, appleStartUrl } from '../packages/core/appleMaps';
import { assertAppleCaptureReady, APPLE_TEMPLATE_VARIABLES, type AppleCaptureMode } from '../apps/worker/src/appleReadiness';
import { assertAppleQueryEntry, validatedAppleFocusDumps } from '../apps/worker/src/appleOrigin';

// Exercise actual runner selection and preparation without importing the worker,
// database, browser installers, or any device/network client.
const source = readFileSync(new URL('../apps/worker/src/appleRunner.ts', import.meta.url), 'utf8');
const executable = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const pin = { lat: 40.882097, lng: -73.393673, scan: {
  userId: 'admin', keyword: 'personal injury attorneys near me', targetBusiness: 'Broderick',
} };

function runnerFor(mode: AppleCaptureMode) {
  let installs = 0, parserCalls = 0;
  const focusAction = async () => ({}), chromeAction = async () => ({});
  const dependencies: Record<string, unknown> = {
    '@stakeout/core/appleMaps': { appleHomepageSearch, appleStartUrl },
    '@stakeout/core/locations': { businessKey: (s: string) => s.toLowerCase() },
    '@stakeout/db': { db: {} },
    './appleBrowser': { ensureAppleBrowser: async () => { installs++; } },
    './appleParser': { parseAppleMaps: () => { parserCalls++; return { orderedBusinesses: ['Broderick'], targetRank: 1, matchedDumpIndex: 0 }; } },
    './xmlParser': { screenDigest: () => '' },
    './mobile': { capturePoint: (_p: unknown, _d: unknown, _run: unknown, runner: unknown) => runner },
    './appleReadiness': { appleCaptureMode: () => mode, assertAppleCaptureReady },
    './appleChromeCapture': { APPLE_CHROME_RUNNER: { kind: 'adb_chrome', browserPackage: 'com.android.chrome' }, captureAppleInChrome: chromeAction },
    './appleFocusCapture': { APPLE_FOCUS_RUNNER: { kind: 'adb_focus', browserPackage: 'org.mozilla.focus' }, captureAppleInFocus: focusAction },
    // The original approved pin must still use the explicit capture branch after setup.
    './appleFocusSetup': { focusSetupRequested: () => true, completeApprovedFocusSetup: async () => ({}) },
    './appleOrigin': { assertAppleQueryEntry, validatedAppleFocusDumps },
  };
  const exports: Record<string, any> = {};
  vm.runInNewContext(executable, {
    exports, Error, console: { log() {} },
    require: (name: string) => {
      assert.ok(name in dependencies, 'unexpected dependency: ' + name);
      return dependencies[name];
    },
  });
  return { runner: exports.measureApple(pin, {}, {}), focusAction, chromeAction,
    counts: () => ({ installs, parserCalls }) };
}

for (const mode of ['rpa', 'adb_focus', 'adb_chrome'] as const)
  test(`${mode} selects its own execution path and installs Focus only when needed`, async () => {
    const h = runnerFor(mode);
    const prep = await h.runner.prepare({ p: pin, d: {}, rpaMode: true, templateVars: mode === 'rpa' ? [...APPLE_TEMPLATE_VARIABLES] : [] });
    assert.equal(prep.vars.start_url, appleStartUrl(pin.lat, pin.lng, pin.scan.keyword));
    assert.equal(h.counts().installs, mode === 'adb_chrome' ? 0 : 1);
    if (mode === 'rpa') {
      assert.equal(h.runner.execute, undefined);
      assert.equal(typeof h.runner.beforeRemote, 'function');
    } else {
      assert.equal(h.runner.execute.provenance.kind, mode);
      assert.equal(h.runner.execute.run, mode === 'adb_focus' ? h.focusAction : h.chromeAction);
      assert.equal(h.runner.beforeRemote, undefined, 'controlled capture never re-enters approved onboarding');
    }
    await assert.rejects(h.runner.prepare({ p: pin, d: {}, rpaMode: false, templateVars: [...APPLE_TEMPLATE_VARIABLES] }), /REQUIRES_ADB/);
    assert.equal(h.counts().installs, mode === 'adb_chrome' ? 0 : 1, 'transport rejection precedes installation');
  });

for (const mode of ['rpa', 'adb_focus'] as const)
  test(`${mode} validates native Focus origin before invoking the business parser`, () => {
    const h = runnerFor(mode);
    const screen = (url: string) => `<hierarchy><node package="org.mozilla.focus"><node package="org.mozilla.focus" resource-id="org.mozilla.focus:id/mozac_browser_toolbar_url_view" text="${url}"/></node></hierarchy>`;
    assert.throws(() => h.runner.read([screen('https://www.mozilla.org')], pin.scan, 'test'), /WRONG_ORIGIN/);
    assert.equal(h.counts().parserCalls, 0);
    const unverified = '<hierarchy><node package="org.mozilla.focus"/></hierarchy>';
    const result = h.runner.read([unverified, screen('https://maps.apple.com')], pin.scan, 'test');
    assert.equal(result.matchedDumpIndex, 1, 'the parser match remains tied to the original evidence index');
    assert.equal(h.counts().parserCalls, 1);
  });

test('adb_chrome retains its separate capture-origin contract', () => {
  const h = runnerFor('adb_chrome');
  const result = h.runner.read(['<hierarchy><node package="com.android.chrome"/></hierarchy>'], pin.scan, 'test');
  assert.equal(result.matchedDumpIndex, 0);
  assert.equal(h.counts().parserCalls, 1);
});

test('homepage template uses device GPS separately and requires its own Apple query receipt', async () => {
  const h = runnerFor('rpa');
  const prep = await h.runner.prepare({ p: pin, d: {}, rpaMode: true,
    templateVars: ['keyword', 'pin_id', 'record_start', 'apple_search_method'] });
  assert.deepEqual(Object.keys(prep.vars), ['apple_search_method']);
  assert.equal(prep.vars.apple_search_method, 'homepage_search');
  assert.equal(prep.proof.appleCenter, undefined);
  assert.equal(prep.proof.appleSearchArea, 'unverified');
  assert.equal(prep.proof.configuredDeviceGps.lat, pin.lat);
  assert.throws(() => h.runner.read([], pin.scan, 'test', { proof: prep.proof, appleQuery: null }), /QUERY_UNVERIFIED/);
  assert.throws(() => h.runner.read([], pin.scan, 'test', { proof: {}, appleQuery: '<hierarchy/>' }), /QUERY_UNVERIFIED/);
  assert.equal(h.counts().parserCalls, 0);
});
