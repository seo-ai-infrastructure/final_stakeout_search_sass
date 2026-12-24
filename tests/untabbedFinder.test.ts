import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compactLocalFinder, finderStillLoading, isLocalFinder, readLocalFinder } from '../packages/core/serpEvidence';
import { parseWebResults } from '../apps/worker/src/xmlParser';
import { readBundleFile } from '../apps/worker/src/bundle';
import { OBSERVE_SH } from '../packages/core/observer';

// The shape of the 24 Dec 2026 mobile Chrome captures ("More places"), with invented shops: the full
// list with no "Places" in the row of tabs, and an address Chrome cuts short.
const node = (cls: string, s: string) => `<node class="android.${cls}" content-desc="${s}" bounds="[0,0][0,0]"/>`;
const view = (s: string) => node('view.View', s), text = (s: string) => node('widget.TextView', s);
const shop = (name: string, rating = '4.9') =>
  view(`${name} About this result Rated ${rating} out of 5 101 reviews for ${name} · Repair shop Open · Closes 5 PM · Example · 1.1 mi`) + text(name) + view('About this result');
const ad = (name: string) => text('Sponsored') + node('widget.Button', 'Why this ad?') +
  view(`${name} Rated 5.0 out of 5 50 reviews for ${name} · Repair shop Open · 32.4 mi Fast repairs`) + text(name);
const localService = (name: string) => view(`${name} Rated 4.8 out of 5, (8.8K) · Repairs Open 24 hours · Serves Example`);
const page = (body: string, o: { title?: string; top?: string; tabs?: string } = {}) =>
  `<hierarchy><node class="android.webkit.WebView" text="${o.title ?? 'console repair - Google Search'}">` +
  (o.tabs ?? view('AI Mode') + view('All') + view('Maps') + view('Shopping')) + text('Search Results') + (o.top ?? '') +
  text('Map') + node('widget.Image', 'Map of console repair') + body +
  '</node><node class="android.widget.EditText" resource-id="com.android.chrome:id/url_bar" text="google.com/search?q=console+repair&amp;sca_esv=1&amp;udm"/></hierarchy>';
const end = text('Page Navigation') + node('widget.Button', 'More search results');
const names = Array.from({ length: 10 }, (_, i) => 'Shop ' + (i + 1));

test('the full list opened without a Places tab is read, and its ads are never ranked', () => {
  const xml = page(ad('Paid One') + names.slice(0, 3).map((n) => shop(n)).join('') + ad('Shop 9') + names.slice(3).map((n) => shop(n)).join('') + end,
    { top: view('Sponsored Repairs | Example Why this ad?') + localService('Paid Service') + localService('Shop 2') });
  assert.equal(isLocalFinder(xml), true);
  assert.equal(compactLocalFinder(xml), null);
  assert.deepEqual(readLocalFinder(xml).filter((x) => !x.ad).map((x) => [x.name, x.pos]), names.map((n, i) => [n, i + 1]));
  const r = parseWebResults(xml, [], [], 'Shop 9');
  assert.deepEqual(r.orderedBusinesses, names);
  assert.equal(r.targetRank, 9);
  assert.deepEqual(r.ads.map((x) => x.name).sort(), ['Paid One', 'Paid Service', 'Shop 2', 'Shop 9']);
  assert.equal(parseWebResults(xml, [], [], 'Paid One').targetRank, null);
});

test('two shops of one name keep a place each', () => {
  const xml = page(shop('Chain') + shop('Chain', '4.4') + shop('North') + shop('South') + end);
  assert.deepEqual(parseWebResults(xml, [], [], 'South').orderedBusinesses, ['Chain', 'Chain', 'North', 'South']);
  assert.equal(parseWebResults(xml, [], [], 'South').targetRank, 4);
});

test('a results page is never taken for the full list', () => {
  const full = names.map((n) => shop(n)).join('') + end;
  assert.equal(isLocalFinder(page(full)), true);
  for (const part of ['More places', 'More businesses', 'More locations', 'See more on Google', 'AI Overview', 'Web results', 'Places', 'Businesses', 'People also ask'])
    assert.equal(isLocalFinder(page(full + view(part))), false, part);
  assert.equal(isLocalFinder(page(full, { title: 'Example' })), false, 'not a Google search');
  assert.equal(isLocalFinder(page(full).replace('Map of console repair', 'Photo')), false, 'no map');
  assert.equal(isLocalFinder(page(ad('Paid One') + ad('Paid Two') + end)), false, 'ads alone');
});

test('a short list counts once its end is there, and a longer one without it is still loading', () => {
  assert.equal(isLocalFinder(page(shop('A') + shop('B'))), false);
  assert.equal(isLocalFinder(page(shop('A') + shop('B') + end)), true);
  const five = page(names.slice(0, 5).map((n) => shop(n)).join(''));
  assert.equal(isLocalFinder(five), true);
  assert.equal(finderStillLoading(five), true);
});

async function record(t: TestContext, recorder: string) {
  const root = await mkdtemp(join(tmpdir(), 'recorder-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = join(root, 'bin'), rt = join(root, 'rt'), marker = join(root, 'markers'), out = join(root, 'out');
  await Promise.all([bin, rt, marker, out].map((d) => mkdir(d)));
  const stub = (name: string, body: string) => writeFile(join(bin, name), '#!/bin/sh\n' + body, { mode: 0o755 });
  await Promise.all([stub('wm', 'echo "Physical size: 1080x1920"\n'), stub('screenrecord', recorder), stub('input', 'exit 0\n'), stub('dumpsys', 'exit 0\n'),
    writeFile(join(marker, 'run_serp.xml'), '<hierarchy/>'), writeFile(join(marker, 'run_finder.xml'), '<hierarchy><node text="From your device"/></hierarchy>')]);
  await writeFile(join(root, 'observe.sh'), OBSERVE_SH.replace('T=/sdcard/stakeout', 'T=' + marker).replace('RT=/data/local/tmp/rt', 'RT=' + rt));
  await promisify(execFile)('/bin/sh', [join(root, 'observe.sh'), 'scan', 'pin', '3', 'run', '0', 'rpa'], { env: { ...process.env, PATH: bin + ':' + process.env.PATH, ROOT: root }, timeout: 15_000 });
  return { bundle: await readBundleFile(join(rt, 'scan_pin.tar.gz'), 'scan_pin', out) };
}
const LAST = 'for target do :; done\n';
// A shell script started in the background cannot hear the stop signal: it ends when the phone's files are cleared, just before.
const UNTIL_STOPPED = 'while [ -e "$ROOT/markers/run_serp.xml" ]; do sleep 0.1; done\n';

test('a recorder that ends by itself goes on in a new file, and says why', async (t) => {
  const { bundle } = await record(t, LAST + 'case "$target" in */video.mp4) printf one > "$target"; echo "encoder stopped" >&2; exit 3;; esac\nprintf two > "$target"\n' + UNTIL_STOPPED);
  assert.match(bundle.meta, /^rec_ended_1=\d+ exit 3 encoder stopped$/m);
  assert.doesNotMatch(bundle.meta, /^rec_ended_2=/m);
  assert.ok(bundle.fingerprints['video_2.mp4'], 'the second file is part of the evidence');
  // These are not real videos: what cannot be joined leaves the first part, never an error.
  assert.equal(bundle.video.toString(), 'one');
});

test('a recorder that runs to the end is left alone', async (t) => {
  const { bundle } = await record(t, LAST + 'printf one > "$target"\n' + UNTIL_STOPPED);
  assert.doesNotMatch(bundle.meta, /^rec_ended/m);
  assert.deepEqual(Object.keys(bundle.fingerprints).filter((f) => f.startsWith('video')), ['video.mp4']);
});
