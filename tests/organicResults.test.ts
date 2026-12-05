import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyOrganic, organicDomain, organicTarget, readOrganicResults, storedOrganic } from '../packages/core/organicResults';
import { buildPinInsights } from '../packages/core/pinInsights';

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const page = (labels: string[]) => '<hierarchy>' + labels.map((label) => '<node class="android.view.View" content-desc="' + esc(label) + '" />').join('') + '</hierarchy>';
const row = (domain: string, title = 'Services') => 'Example https://' + domain + ' ' + title;

test('real captured website order excludes sponsored, local and AI results', () => {
  const xml = readFileSync(new URL('./fixtures/real-r3c2-serp.xml', import.meta.url), 'utf8');
  const observed = readOrganicResults(xml, { keyword: 'exterior painting contractors near me', targetType: 'mobile_chrome' });
  assert.equal(observed.state, 'captured');
  assert.equal(observed.depth, 9);
  assert.equal(observed.positionBasis, 'captured_web_results');
  assert.deepEqual(observed.results.slice(0, 4).map((r) => [r.position, r.domain]), [[1, 'certapro.com'], [2, 'm.yelp.com'], [3, 'mtjulietpainting.com'], [4, 'angi.com']]);
  assert.equal(observed.results.some((r) => /Sponsored/.test(r.title)), false);
  assert.deepEqual(organicTarget(observed, 'https://www.mtjulietpainting.com/'), { domain: 'mtjulietpainting.com', status: 'found', position: 3, depth: 9 });
});

test('ads do not receive positions, duplicate containers collapse, and distinct pages keep their positions', () => {
  const observed = readOrganicResults(page(['Web results', row('rival.test/a'), 'Sponsored', row('client.test/paid'), row('client.test/One', 'One'), row('rival.test/a'), row('client.test/two', 'Two')]));
  assert.equal(observed.depth, 3);
  assert.deepEqual(observed.results.map((r) => r.url), ['rival.test/a', 'client.test/One', 'client.test/two']);
  assert.deepEqual(observed.results.map((r) => r.position), [1, 2, 3]);
  assert.equal(organicTarget(observed, 'client.test').position, 2);
});

test('case-sensitive result paths are distinct even when titles are the same', () => {
  const observed = readOrganicResults(page(['Web results', row('rival.test/Foo'), row('rival.test/foo'), row('client.test')]));
  assert.equal(observed.depth, 3);
  assert.equal(organicTarget(observed, 'client.test').position, 3);
});

test('a malformed recognized row cannot silently improve a later target position', () => {
  const observed = readOrganicResults(page(['Web results', row('bad_host'), row('client.test')]));
  assert.equal(observed.state, 'unreadable');
  assert.equal(organicTarget(observed, 'client.test').status, 'unavailable');
  assert.equal(organicTarget(observed, 'client.test').position, null);
});

test('not found means only absent from the readable captured depth; missing capture is never a zero', () => {
  const observed = readOrganicResults(page(['Web results', row('rival.test')]));
  assert.deepEqual(organicTarget(observed, 'client.test'), { domain: 'client.test', status: 'not_found_in_capture', position: null, depth: 1 });
  for (const observed of [readOrganicResults(null), readOrganicResults(page(['Businesses'])), readOrganicResults(page(['Web results'])), readOrganicResults('broken'), readOrganicResults(page(['Web results', row('client.test')]), { targetType: 'mobile_maps' })]) {
    assert.notEqual(observed.state, 'captured');
    assert.deepEqual([observed.depth, observed.results], [0, []]);
    assert.equal(organicTarget(observed, 'client.test').status, 'unavailable');
  }
  assert.equal(organicTarget(observed, null).status, 'domain_missing');
  assert.equal(readOrganicResults(null, { targetType: 'mobile_maps' }).state, 'unsupported');
});

test('target matching uses strict normalized hosts and subdomains rather than URL text', () => {
  const observed = readOrganicResults(page(['Web results', row('client.test.evil.test'), row('blog.client.test'), row('other.test/path/client.test')]));
  assert.equal(organicTarget(observed, 'https://WWW.Client.Test/').position, 2);
  for (const bad of ['javascript:alert(1)', 'https://client.test@evil.test', 'not a domain', '<script>', 'ftp://client.test']) assert.equal(organicDomain(bad), null);
  assert.equal(organicDomain('https://www.client.test:443/path?a=1'), 'client.test');
});

test('a known wrong-query snapshot is unreadable instead of a target absence', () => {
  const xml = '<hierarchy><node class="android.webkit.WebView" text="unrelated query - Google Search" />' + page(['Web results', row('client.test')]).replace(/<\/?hierarchy>/g, '') + '</hierarchy>';
  assert.equal(readOrganicResults(xml, { keyword: 'plumber near me' }).state, 'unreadable');
});

test('stored observations validate depth/order/domains and future pin insights keep the separate web observation', () => {
  const observed = readOrganicResults(page(['Web results', row('client.test')]));
  assert.deepEqual(storedOrganic(JSON.parse(JSON.stringify(observed))), observed);
  assert.equal(storedOrganic({ ...observed, depth: 8 }), null);
  assert.equal(storedOrganic({ ...observed, results: [{ ...observed.results[0], position: 2 }] }), null);
  assert.equal(storedOrganic({ ...observed, results: [{ ...observed.results[0], domain: 'wrong.test' }] }), null);
  assert.deepEqual(storedOrganic(emptyOrganic('not_captured')), emptyOrganic('not_captured'));
  const insights = buildPinInsights({ serp: page(['Web results', row('client.test')]), finder: null, target: 'Client' });
  assert.deepEqual(insights.organic, observed);
  assert.equal(insights.you.pos, null);
});
