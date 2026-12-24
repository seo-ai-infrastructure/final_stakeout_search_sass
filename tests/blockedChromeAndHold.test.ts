import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromeBlocked } from '../packages/core/serpEvidence';
import { failureKind, kindLabel } from '../packages/core/runLog';
import { releasedHold, scanHoldKey } from '../packages/core/scanHold';
import { circuitBlocked, circuitReason, claimCircuit, emptyCircuit, finishCircuit, type CircuitState } from '../apps/worker/src/mobileCircuitState';

const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const node = (cls: string, text: string, more = '') => `<node class="android.widget.${cls}" text="${text}" ${more} bounds="[0,0][0,0]"/>`;
const page = (body: string) => `<hierarchy>${body}</hierarchy>`;
const bar = node('EditText', 'Search Google or type URL', 'resource-id="com.android.chrome:id/search_box_text"');
const popup = node('TextView', 'Chrome notifications make things easier') + node('TextView', 'You’ll be able to easily manage media controls, Incognito sessions, downloads and more') + node('Button', 'No thanks') + node('Button', 'Continue');
const results = page(`<node class="android.webkit.WebView" text="repair near me - Google Search" bounds="[0,0][0,0]">${popup}</node>`);

test('a popup over Chrome is named, and a bare start page is told from an unknown layout', () => {
  assert.deepEqual(chromeBlocked([page(popup), page(popup)]), { popup: 'Chrome notifications make things easier' });
  assert.deepEqual(chromeBlocked([page(bar), page(bar + popup)]), { popup: 'Chrome notifications make things easier' });
  assert.deepEqual(chromeBlocked([page(bar)]), { popup: null });
  assert.equal(chromeBlocked([page(node('TextView', 'Something else entirely'))]), null);
  assert.equal(chromeBlocked([null, '']), null);
});

test('a run that reached a Google search was never blocked', () => {
  assert.equal(chromeBlocked([results, page(popup)]), null);
  assert.equal(chromeBlocked([page(popup), results]), null);
});

test('the reason is worded for a person, and still holds a scan when several phones share it', () => {
  const kind = failureKind(new Error('CHROME_BLOCKED a popup covered Chrome: "Chrome notifications make things easier"'));
  assert.equal(kind, 'CHROME_BLOCKED');
  assert.match(kindLabel(kind), /check the phone for a popup/);
  assert.equal(circuitReason(kind), 'CHROME_BLOCKED');
});

const at = 1_000_000;
const fail = (state: CircuitState, phone: string, started: number, now: number) => finishCircuit(state, { token: phone, phone, started, reason: 'CHROME_BLOCKED' }, now, true).state;
const held = () => ['a', 'b', 'c'].reduce((s, phone, i) => fail(s, phone, at, at + i), emptyCircuit());

test('a re-run ends the scan’s hold: every point may start at once', () => {
  assert.equal(circuitBlocked(held(), at + 10, true), true);
  const released: CircuitState = releasedHold(at + 20);
  for (const token of ['x', 'y', 'z']) assert.deepEqual([claimCircuit(released, token, at + 21, true)].map(({ allowed, probe }) => ({ allowed, probe })), [{ allowed: true, probe: false }]);
  // Searches begun before the re-run that fail late do not bring the hold back; a fault that is still there does.
  const late = ['a', 'b', 'c'].reduce((s, phone) => fail(s, phone, at + 5, at + 30), released);
  assert.equal(circuitBlocked(late, at + 31, true), false);
  const still = ['a', 'b', 'c'].reduce((s, phone) => fail(s, phone, at + 25, at + 40), released);
  assert.equal(circuitBlocked(still, at + 41, true), true);
});

test('releasing a hold touches the scan’s own key and nothing of any phone', () => {
  const code = read('packages/core/scanHold.ts').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(scanHoldKey('s1'), 'stakeout:mobile-circuit:s1');
  assert.equal(code.match(/redis\(\)/g)?.length, 1);
  assert.match(code, /redis\(\)\.set\(scanHoldKey\(scanId\)/);
  assert.doesNotMatch(code, /devicePool|cooldownUntil|autoPaused|isEnabled|mobile-refresh|probation|recentOutcomes|@stakeout\/db/);
  assert.match(read('apps/worker/src/mobileCircuit.ts'), /scanHoldKey as key/);
});

test('only a person’s re-run releases it, after the re-run is accepted', () => {
  const route = read('apps/nextjs/src/app/api/scans/[scanId]/route.ts');
  const order = ['await requestRerun(', 'await releaseScanHold(id)', "await wakeWorker('re-run')"].map((x) => route.indexOf(x));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2]);
  assert.equal(route.match(/releaseScanHold\(/g)?.length, 1);
});

test('every refused run links its recording, and never over a finished point', () => {
  const worker = read('apps/worker/src/mobile.ts');
  assert.match(worker, /catch \(e\) \{\s*(\/\/[^\n]*\n\s*)*await keepRefusedEvidence\(\);\s*throw e;/);
  assert.match(worker, /updateMany\(\{ where: \{ id: p\.id, status: \{ not: 'COMPLETED' \} \}, data: \{ dumpsTarUrl: tarKey, videoUrl: ev\.video \} \}\)/);
});
