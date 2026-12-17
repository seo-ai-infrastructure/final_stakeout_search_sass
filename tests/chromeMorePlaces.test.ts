import test from 'node:test';
import assert from 'node:assert/strict';
import { compactLocalFinder, isLocalFinder, readLocalFinder, readResultsPage } from '../packages/core/serpEvidence';
import { parseWebResults } from '../apps/worker/src/xmlParser';
import { buildPinInsights } from '../packages/core/pinInsights';
import { excludeLocalRank, finderTruncated, noLocalResults, packRankReading } from '../packages/core/localRank';

// Sanitized shape of the 17 Dec mobile Chrome capture. The local-results URL
// is Chrome's own address bar, after the WebView, not a link on the page.
const label = (s: string) => '<node class="android.view.View" content-desc="' + s + '" bounds="[0,0][0,0]"/>';
const card = (name: string) => label(name + ' Rated 4.9 out of 5, (101) user reviews · Plumber Open 24 hours');
const page = (body: string, url = 'google.com/search?q=local+plumber&amp;rlst=f&amp;rflfq=1&amp;num=10') =>
  '<hierarchy><node class="android.webkit.WebView" text="local plumber - Google Search">' +
  label('All') + label('near Example, FL') + label('Map image') + body + label('Next page') +
  '</node><node class="android.widget.EditText" resource-id="com.android.chrome:id/url_bar" text="' + url + '"/></hierarchy>';
const names = Array.from({ length: 10 }, (_, i) => 'Shop ' + (i + 1));
const full = page(names.map(card).join(''));
const pack = page(label('Businesses') + names.slice(0, 3).map(card).join('') + label('More places'), 'google.com/search?q=local+plumber');

test('More places opens a ten-card list without a selected Places tab, keeping the pack separate', () => {
  assert.equal(readResultsPage(pack).pack.length, 3);
  assert.equal(isLocalFinder(pack), false);
  assert.equal(isLocalFinder(full), true);
  const result = parseWebResults(full, [pack, full], [], 'Shop 8');
  assert.deepEqual(result.orderedBusinesses, names);
  assert.equal(result.targetRank, 8);
  assert.equal(result.matchedDumpIndex, null);
  assert.deepEqual(result.ads, []);
  assert.deepEqual(result.finderPage, { organicCount: 10, hasNextPage: true });
  const insights = buildPinInsights({ serp: pack, finder: full, target: 'Shop 8' });
  assert.deepEqual(insights.finder.map(x => x.name), names);
  assert.equal(insights.you.pos, 8);
  const proxyMeta = { localPack: { opened: true, page: result.finderPage } };
  assert.deepEqual(packRankReading({ proxyMeta, rankFound: null }), { kind: 'unknown' });
  assert.deepEqual(packRankReading({ proxyMeta, rankFound: 8 }), { kind: 'ranked', rank: 8 });
  assert.deepEqual(packRankReading({ proxyMeta: { localPack: { opened: true } }, rankFound: null }), { kind: 'outside' });
});

test('compact listings deduplicate within each group and never rank explicit ads', () => {
  const xml = page(label('Sponsored') + card('Example') + card('Sponsored Result Other') + card('North') + card('North') + card('Example'));
  const list = readLocalFinder(xml);
  assert.deepEqual(list.map(c => [c.name, c.pos]), [['Example', null], ['Other', null], ['North', 1], ['Example', 2]]);
  const r = parseWebResults(xml, [], [], 'Example');
  assert.equal(r.targetRank, 2);
  assert.deepEqual(r.orderedBusinesses, ['North', 'Example']);
  assert.deepEqual(r.ads.map(a => [a.name, a.position]), [['Example', 1], ['Other', 2]]);
  assert.equal(parseWebResults(xml, [], [], 'Other').targetRank, null);
});

test('reject ambiguous surfaces, unrelated links, a different query and a later page', () => {
  for (const xml of [pack, page(''), full.replace('Map image', 'Other'),
    full.replace('google.com/search', 'notgoogle.com/search'), full.replace('rlst=f', 'rlst=x'),
    full.replace('local+plumber', 'coffee'), full.replace('rflfq=1', 'start=10&amp;rflfq=1'),
    full.replace('id/url_bar', 'id/link'), full.replace('Map image', 'Map image"/><node text="AI Overview'),
    page(label('Businesses') + card('South') + label('More places')), page(card('South About this result'))]) {
    assert.equal(compactLocalFinder(xml), null);
    assert.equal(isLocalFinder(xml), false);
  }
  assert.throws(() => parseWebResults(page(card('East') + label('unusual traffic')), [], [], 'East'), /CAPTCHA/);
  assert.equal(parseWebResults(page(card('East') + label('From your IP address')), [], [], 'East').locationFromIp, true);
});

test('selected Places keeps the original ad rule even with a local search URL', () => {
  const xml = page('<node content-desc="Places" enabled="false"/>' + card('Paid') + card('Organic About this result'));
  assert.equal(compactLocalFinder(xml), null);
  assert.deepEqual(readLocalFinder(xml).map(c => [c.name, c.pos]), [['Paid', null], ['Organic', 1]]);
  const r = parseWebResults(xml, [], [], 'Organic');
  assert.deepEqual(r.orderedBusinesses, ['Organic']);
  assert.equal(r.targetRank, 1);
  assert.equal(r.ads[0]?.name, 'Paid');
});

test('a navigation heading before the next link still leaves unobserved ranks unknown', () => {
  const result = parseWebResults(page(card('First') + label('Page Navigation') + card('Ignore')), [], [], 'Absent');
  assert.deepEqual(result.orderedBusinesses, ['First']);
  assert.deepEqual(result.finderPage, { organicCount: 1, hasNextPage: true });
  const proxyMeta = { localPack: { opened: true, page: result.finderPage } };
  assert.equal(finderTruncated(proxyMeta), true);
  assert.equal(noLocalResults(proxyMeta), false);
  assert.equal(excludeLocalRank(proxyMeta, null), true);
  assert.equal(excludeLocalRank(proxyMeta, 1), false);
  assert.equal(excludeLocalRank({localPack: {page: {organicCount: 20, hasNextPage: true}}}, null), false);
  assert.equal(excludeLocalRank({localPack: {page: {organicCount: 7, hasNextPage: false}}}, null), false);
  assert.equal(excludeLocalRank({finderShown: false, rankFrom: 'none'}, null), true);
  assert.equal(excludeLocalRank({finderShown: false, rankFrom: 'single_business'}, null), false);
});
