import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPinInsights, toCount, toMiles } from '../packages/core/pinInsights';

const read = (f: string) => readFileSync('tests/fixtures/' + f, 'utf8');

test('units: distances become miles, review counts become numbers', () => {
  assert.equal(toMiles('0.4 mi'), 0.4);
  assert.equal(toMiles('2640 ft'), 0.5);
  assert.equal(toMiles('1.6 km'), 0.99);
  assert.equal(toMiles(null), null);
  assert.equal(toCount('6.5K'), 6500);
  assert.equal(toCount('1,234'), 1234);
  assert.equal(toCount('85'), 85);
});

test('insights from a real Local Finder: your position and distance, and the ads shown above you', () => {
  const i = buildPinInsights({ serp: null, finder: read('real-lf-2026-11-09.xml'), target: 'Southern Skye Plumbing' });
  assert.deepEqual(i.you, { pos: 2, miles: 0.4 });
  assert.equal(i.adsAboveYou, 4, "Michael's, SteadyFlo, Airstream and Pioneer come before Southern Skye");
  assert.equal(i.finder.filter((l) => !l.ad).length, 10);
  assert.equal(i.ads.filter((a) => a.where === 'finder').length, 7);
  const great = i.finder.find((l) => l.name === 'Great Plumber of Mt.Juliet')!;
  assert.equal(great.miles, null, 'service-area business: no distance');
  assert.ok(great.rating! >= 4 && great.reviews! > 0);
  const nobody = buildPinInsights({ serp: null, finder: read('real-lf-2026-11-09.xml'), target: 'McIntyre Painting' });
  assert.deepEqual([nobody.you.pos, nobody.adsAboveYou], [null, null]);
});

test('insights from a real results page: the sponsored map-pack card is an advertiser', () => {
  const i = buildPinInsights({ serp: read('real-pack-2026-11-09.xml'), finder: null, target: 'Great Plumber of Mt.Juliet' });
  assert.ok(i.ads.some((a) => a.where === 'results' && /Pioneer/.test(a.name)));
  assert.equal(i.finder.length, 0);
});

test("insights from Google's own copied AI Overview: cited websites in order, and the businesses it named", () => {
  const i = buildPinInsights({ serp: null, finder: null, aiCopy: read('real-aio-copy-2026-11-09.txt'), target: 'x' });
  assert.equal(i.ai.shown, true);
  assert.ok(i.ai.named.length >= 3);
  assert.ok(i.ai.sources.length >= 1 && i.ai.sources.every((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)), JSON.stringify(i.ai.sources));
  assert.equal(new Set(i.ai.sources).size, i.ai.sources.length, 'each website once');
});

test('AI Overview "shown" only when a snapshot really holds one (not because an aio_ file exists)', () => {
  const none = buildPinInsights({ serp: null, finder: null, aiExpanded: read('real-uidump-mappack-noaio.xml'), target: 'x' });
  assert.equal(none.ai.shown, false, 'a map-pack page with no AI Overview');
  const some = buildPinInsights({ serp: null, finder: null, aiExpanded: read('real-aio-list-no-finder.xml'), target: 'x' });
  assert.equal(some.ai.shown, true);
});

test('AI sources come from the snapshot when nothing was copied: only inside the AI Overview, never from the ads after it', async () => {
  const { aiSourcesFromSnapshot } = await import('../packages/core/pinInsights');
  const node = (text: string, cls = 'android.widget.TextView') => `<node index="0" text="${text}" resource-id="" class="${cls}" package="com.android.chrome" content-desc="" bounds="[0,0][100,100]" />`;
  const xml = `<?xml version="1.0"?><hierarchy rotation="0">${[
    node('Sponsored'), node('adsite.com'),
    node('AI Overview'),
    node('Emergency plumbing services in Lakeland typically start around $300.'),
    node('Angie&apos;s List'), node('proplumberlakeland.com'), node('https://www.rotorooter.com/lakeland/'), node('proplumberlakeland.com'),
    node('Show more AI Overview', 'android.widget.Button'),
    node('Ads'), node('another-ad.com'),
  ].join('')}</hierarchy>`;
  assert.deepEqual(aiSourcesFromSnapshot(xml), ['proplumberlakeland.com', 'rotorooter.com']);
  assert.deepEqual(aiSourcesFromSnapshot(null), []);
  const i = buildPinInsights({ serp: xml, finder: null, target: 'x' });
  assert.deepEqual(i.ai.sources, ['proplumberlakeland.com', 'rotorooter.com'], 'insights use them without a copy');
});

test('AI sources from a real informational AI Overview (11 Nov, Lakeland): every source card, in order, names and domains', async () => {
  const { aiSourcesFromSnapshot } = await import('../packages/core/pinInsights');
  const serp = read('real-aio-sources-2026-11-11.xml');
  assert.deepEqual(aiSourcesFromSnapshot(serp), [
    "Angie's List", 'Facebook', 'Housecall Pro', 'proplumberlakeland.com', 'Paul Bunyan Plumbing & Drains',
    'ACS Home Services', 'Roto-Rooter', 'plumbinglakeland.com', 'rotorooter.com',
  ]);
  const i = buildPinInsights({ serp, finder: null, target: "Stuart's Plumbing" });
  assert.equal(i.ai.shown, true);
  assert.equal(i.ai.sources.length, 9);
});

test('AI Overview layout from a real page: the answer as one sentence, then nine source cards', async () => {
  const { readAiOverviewLayout } = await import('../packages/core/serpEvidence');
  const a = readAiOverviewLayout(read('real-aio-sources-2026-11-11.xml'))!;
  assert.deepEqual(a.answer, [{ kind: 'p', text: 'Emergency plumbing services in Lakeland, FL typically start around $300 for basic emergency dispatches, with total costs varying depending on the time of day, hourly labor rates, and dispatch or service call fees.' }]);
  assert.equal(a.sources.length, 9);
  assert.deepEqual([a.sources[0].title, a.sources[0].site, a.sources[0].date], ['How Much Does an Emergency Plumber Cost? [2026 Data] | Angi', "Angie's List", null]);
  assert.match(a.sources[0].snippet, /^The timing of your emergency/);
  assert.deepEqual([a.sources[2].site, a.sources[2].date], ['Housecall Pro', 'Jun 5, 2026']);
  assert.match(a.sources[2].snippet, /^Plumbers typically charge \$75/);
  assert.equal(a.sources[8].site, 'rotorooter.com');
  assert.equal(readAiOverviewLayout(read('real-uidump-mappack-noaio.xml')), null, 'no AI Overview');
  assert.equal(readAiOverviewLayout(read('real-aio-list-no-finder.xml')), null, 'a business-list overview has no source cards');
});

test('no Local Finder: the results page map pack gives the rank (real page, 12 Nov, four-business pack with "See more on Google")', async () => {
  const { rankWithoutFinder, isLocalFinder } = await import('../packages/core/serpEvidence');
  const page = read('real-pack4-see-more-2026-11-12.xml');
  assert.equal(isLocalFinder(page), false);
  const r = rankWithoutFinder([page, page], [page], "Stuart's Plumbing");
  assert.deepEqual(r, { rank: 4, list: ['1-Tom-Plumber Lakeland', '1 Time Plumbing', 'Nest Plumbing LLC', "Stuart's Plumbing"], from: 'map_pack' });
  assert.equal(rankWithoutFinder([page], [page], 'Roto-Rooter Plumbing & Drain Services').rank, null, 'a business only under "Related websites" is not in the pack');
  const ai = read('real-aio-list-no-finder.xml');
  assert.equal(rankWithoutFinder([ai], [ai], 'x').from, 'ai_overview_list', 'a page with no pack still falls back to the AI Overview list');
  assert.deepEqual(rankWithoutFinder([null], [null], 'x'), { rank: null, list: [], from: 'none' });
});

test('the map pack ends at "See more on Google": nothing after it is read as a pack listing', async () => {
  const { readResultsPage } = await import('../packages/core/serpEvidence');
  const page = read('real-pack4-see-more-2026-11-12.xml');
  assert.deepEqual(readResultsPage(page)!.pack.map((l) => l.name), ['1-Tom-Plumber Lakeland', '1 Time Plumbing', 'Nest Plumbing LLC', "Stuart's Plumbing"]);
  // Even if Google later renders the "Related websites" entries as the same kind of card, they stay out of the pack.
  const asCards = page.replace(/class="android\.view\.View"([^>]*content-desc="(?:Roto-Rooter|Before You Dig|Vanguard Plumbing)[^"]*")/g, 'class="android.widget.Button"$1')
    .replace(/(text="(?:Roto-Rooter|Before You Dig|Vanguard Plumbing)[^"]*"[^>]*)class="android\.view\.View"/g, '$1class="android.widget.Button"');
  assert.equal(readResultsPage(asCards)!.pack.length, 4);
});

test('Maps list: an advertiser\'s own listing is a separate card and counts in the ranking (real scan, 13 Nov)', async () => {
  const { untarGz, readMapsList, sameBusiness } = await import('../packages/core/serpEvidence');
  const { readFileSync: rf } = await import('node:fs');
  const files = untarGz(rf('tests/fixtures/real-maps-ad-and-listing-2026-11-13.tar.gz'));
  const num = (p: string) => (/dump_(\d+)/.exec(p) ? Number(/dump_(\d+)/.exec(p)![1]) : 999);
  const screens = [...files].filter(([p]) => p.endsWith('.xml')).sort((a, b) => num(a[0]) - num(b[0])).map(([, d]) => d.toString('utf8'));
  assert.equal(screens.length, 14);
  const cards = readMapsList(screens);
  // Benjamin Franklin Plumbing has a sponsored card near the top AND its own listing at #3.
  const bf = cards.filter((c) => sameBusiness(c.name, 'Benjamin Franklin Plumbing'));
  assert.deepEqual(bf.map((c) => [c.ad, c.pos]), [[true, null], [false, 3]]);
  const organic = cards.filter((c) => !c.ad);
  assert.equal(organic.length, 12);
  assert.equal(organic.find((c) => sameBusiness(c.name, "Stuart's Plumbing"))!.pos, 8, 'the rank the worker saved');
  assert.deepEqual(cards.filter((c) => c.ad).map((c) => c.name), ['Frank Gay Services', 'Benjamin Franklin Plumbing', 'Expedited Home Services', 'Vanguard Plumbing']);
  // The stored insights agree, and are marked as read with this merge.
  const ins = buildPinInsights({ mapsScreens: screens, target: "Stuart's Plumbing" } as never);
  assert.deepEqual([ins.you.pos, ins.m, ins.adsAboveYou], [8, 2, 4]);
});

test('the full business list from a fallback pass reads the same as any other (real page, 13 Nov)', async () => {
  const { isLocalFinder, readLocalFinder, sameBusiness } = await import('../packages/core/serpEvidence');
  const { parseWebResults } = await import('../apps/worker/src/xmlParser');
  // Taken by the recorder's own pass (the template's last snapshot was missing), at the foot of the page.
  const page = read('real-places-page-2026-11-13.xml');
  assert.equal(isLocalFinder(page), true);
  const organic = readLocalFinder(page).filter((x) => !x.ad);
  assert.deepEqual(organic.map((x) => x.pos), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(organic.slice(0, 3).map((x) => x.name), ['Nest Plumbing LLC', 'All Pro Plumbing & Air', "Stuart's Plumbing"]);
  // Stuart's Plumbing is there twice: a sponsored card, and its own listing at #3. Only the listing ranks.
  assert.deepEqual(readLocalFinder(page).filter((x) => sameBusiness(x.name, "Stuart's Plumbing")).map((x) => [x.ad, x.pos]), [[true, null], [false, 3]]);
  // The worker's ranking and the evidence view read the same list from it.
  const w = parseWebResults(page, [], [], "Stuart's Plumbing");
  assert.equal(w.targetRank, 3);
  assert.deepEqual(w.orderedBusinesses, organic.map((x) => x.name));
  assert.equal(buildPinInsights({ serp: null, finder: page, target: "Stuart's Plumbing" }).you.pos, 3);
});

test('the recorder keeps the location flag and the results page whichever evidence it ends up using', async () => {
  const { OBSERVE_SH } = await import('../packages/core/observer');
  assert.equal((OBSERVE_SH.match(/location_refreshed=1/g) || []).length, 1);
  assert.ok(OBSERVE_SH.indexOf('location_refreshed=1') < OBSERVE_SH.indexOf('evidence=template'), 'recorded before the evidence is chosen');
  assert.ok(OBSERVE_SH.indexOf('location_refreshed=1') < OBSERVE_SH.indexOf('evidence=observer_pass'));
  assert.ok(OBSERVE_SH.includes('serp_page.xml') && /mv "?\\?"?\$D\/serp_page\.xml/.test(OBSERVE_SH.replace(/\\"/g, '"')), 'the fallback keeps the template\'s results page');
  assert.ok(!/input swipe \$X \$\(\(H\*30\/100\)\) \$X \$\(\(H\*80\/100\)\)/.test(OBSERVE_SH), 'no drag down at the top of the page: that is pull-to-refresh');
});

test('the recorder notes how the location was refreshed, and keeps a failed run without scrolling', async () => {
  const { OBSERVE_SH } = await import('../packages/core/observer');
  assert.ok(OBSERVE_SH.includes('echo "location_path=$P"'), 'v3.42 marker lines name the path');
  assert.ok(OBSERVE_SH.includes('hunt_skipped=1'));
  assert.ok(OBSERVE_SH.indexOf('location_path=') < OBSERVE_SH.indexOf('evidence=aborted'), 'recorded before the evidence is chosen');
  const abort = OBSERVE_SH.slice(OBSERVE_SH.indexOf('if [ -f "$D/abort" ]'), OBSERVE_SH.indexOf('elif [ -n "$RUN" ] && [ -s "$T/$RUN"_finder.xml ]'));
  assert.ok(abort.includes('evidence=aborted') && abort.includes('uiautomator dump'), 'one snapshot of the screen as it is');
  assert.ok(!/input (swipe|keyevent)/.test(abort), 'no scrolling after a failure');
});

test('the recorder fetches Google\'s location footer when the template\'s snapshots lack it (web runs only)', async () => {
  const { OBSERVE_SH } = await import('../packages/core/observer');
  const { searchLocationLine } = await import('../packages/core/serpEvidence');
  // Only in remote RPA mode, when a results page was saved and neither snapshot holds the line.
  // The code-managed Apple capture must never enter this Google-specific UI pass.
  assert.ok(/if \[ "\$CAPTUREMODE" = rpa \] && \[ -s "\$T\/\$RUN"_serp\.xml \] && ! grep -qE "From your\|Based on your" "\$T\/\$RUN"_finder\.xml "\$T\/\$RUN"_serp\.xml/.test(OBSERVE_SH));
  assert.ok(OBSERVE_SH.includes('input keyevent 123'), 'jumps to the end of the page');
  assert.ok(OBSERVE_SH.includes('footer_pass=1'));
  assert.ok(OBSERVE_SH.indexOf('footer_pass=1') < OBSERVE_SH.indexOf('evidence=template'), 'part of the template-evidence branch');
  // A snapshot taken at the foot of the page carries the line the worker needs.
  assert.match(String(searchLocationLine(null, read('real-places-page-2026-11-13.xml'))), /Lakeland, FL - From your device$/);
});

test('a copied AI Overview is kept in Google\'s order: text after the business list is its own section', async () => {
  const { readAiCopy } = await import('../packages/core/serpEvidence');
  const c = readAiCopy(read('real-aio-copy-hvac-2026-11-13.txt'));
  // Five businesses: two of them (CAMS, Gibson) are named without a link to a Google listing.
  assert.deepEqual(c.businesses.map((b) => [b.pos, b.name, Boolean(b.kgmid)]), [
    [1, 'Payne Air Conditioning & Heating', true],
    [2, 'CAMS A/c -N- Plumbing', false],
    [3, 'Lakeland Air Conditioning', true],
    [4, "Roth's Air Conditioning Heating & Air Conditioning/HVAC", true],
    [5, 'Gibson Air Conditioning & Refrigeration LLC', false],
  ]);
  assert.deepEqual([c.businesses[1].category, c.businesses[1].rating], ['HVAC contractor', null]);
  assert.ok(!c.businesses[0].lines.some((l) => /CAMS|Lakeland, FL, United States/.test(l)), 'the next business is not filed under the one above');
  // The order of the whole answer: opening text, a heading, the five businesses, then the closing section.
  assert.deepEqual(c.blocks.map((b) => (b.kind === 'business' ? 'business ' + (b.business + 1) : b.kind)), ['text', 'heading', 'business 1', 'business 2', 'business 3', 'business 4', 'business 5', 'heading', 'text']);
  const last = c.blocks.slice(-2) as { kind: string; text: string }[];
  assert.equal(last[0].text, 'Verifying a Florida HVAC License');
  assert.match(last[1].text, /^You can look up active state contractor credentials/);
  // The closing section is no longer filed under the last business as if it were its details.
  assert.deepEqual(c.outro.length, 2);
  assert.ok(!c.businesses[4].lines.some((l) => /Verifying a Florida HVAC License|You can look up active/.test(l)));
  assert.ok(c.businesses[4].lines.length >= 2, 'the business keeps its own details');
  // Copies whose businesses are all linked read exactly as before.
  assert.deepEqual(readAiCopy(read('real-aio-copy-2026-11-09.txt')).businesses.map((b) => Boolean(b.kgmid)), Array(6).fill(true));
  assert.equal(c.citations.length, 8);
  // A copy with no business list is all text, in order.
  const plain = readAiCopy('First point. [1] (https://a.example/x)\n\nA Heading\n\nSecond point.\n• one\n• two');
  assert.deepEqual(plain.blocks.map((b) => b.kind), ['text', 'heading', 'text', 'bullet', 'bullet']);
  assert.deepEqual([plain.businesses.length, plain.intro.length, plain.outro.length], [0, 5, 0]);
});

test('insights: the AI\'s list includes businesses named without a Google link, and is marked as read that way', () => {
  const copy = read('real-aio-copy-hvac-2026-11-13.txt');
  const ins = buildPinInsights({ serp: null, finder: null, aiCopy: copy, target: 'Lakeland Air Conditioning' });
  assert.deepEqual(ins.ai.named, ['Payne Air Conditioning & Heating', 'CAMS A/c -N- Plumbing', 'Lakeland Air Conditioning', "Roth's Air Conditioning Heating & Air Conditioning/HVAC", 'Gibson Air Conditioning & Refrigeration LLC']);
  assert.equal(ins.ai.named.indexOf('Lakeland Air Conditioning') + 1, 3, 'third in the AI\'s list, not second');
  assert.equal(ins.c, 2);
  assert.equal(buildPinInsights({ serp: null, finder: null, target: 'x' }).c, undefined, 'no AI Overview, no marker');
});

test('a single-business panel (no map pack) is the local result at #1, ahead of the AI Overview list', async () => {
  const { readSoloPanel, rankWithoutFinder } = await import('../packages/core/serpEvidence');
  const fs = await import('node:fs');
  const a = fs.readFileSync(new URL('./fixtures/real-single-business-panel-2026-11-15.xml', import.meta.url), 'utf8');
  const b = fs.readFileSync(new URL('./fixtures/real-single-business-panel-b-2026-11-15.xml', import.meta.url), 'utf8');
  assert.deepEqual(readSoloPanel(a), { name: 'Bro’s Master Plumbers', rating: '5.0', reviews: '19', category: 'Plumber' });
  assert.equal(readSoloPanel(b)?.name, 'True Plumbers & AC');
  assert.equal(readSoloPanel(b)?.rating, '4.7');
  // Someone else holds it: not found, and the list is that one business (not the AI Overview's six).
  assert.deepEqual(rankWithoutFinder([a], [a], "Stuart's Plumbing"), { rank: null, list: ['Bro’s Master Plumbers'], from: 'single_business' });
  // The target holds it: #1 (apostrophe style does not matter).
  assert.equal(rankWithoutFinder([a], [a], "Bro's Master Plumbers").rank, 1);
});

test('a single-business panel without its tab strip is still read (header: name, rating, "More options for")', async () => {
  const { readSoloPanel, rankWithoutFinder } = await import('../packages/core/serpEvidence');
  const fs = await import('node:fs');
  const x = fs.readFileSync(new URL('./fixtures/real-single-business-panel-no-tabs-2026-11-15.xml', import.meta.url), 'utf8');
  assert.deepEqual(readSoloPanel(x), { name: '1-Tom-Plumber Lakeland', rating: '4.9', reviews: '455', category: 'Plumber in Polk County, Florida' });
  // The AI Overview above it lists Stuart's third; the panel is the local result, and it is not Stuart's.
  assert.deepEqual(rankWithoutFinder([x], [x], "Stuart's Plumbing"), { rank: null, list: ['1-Tom-Plumber Lakeland'], from: 'single_business' });
  // Pages with a map pack, a Local Finder or only an AI Overview list have no such panel.
  for (const f of ['real-pack-2026-11-09.xml', 'real-pack4-see-more-2026-11-12.xml', 'real-r3c2-finder.xml', 'real-aio-list-no-finder.xml', 'real-uidump-aio-no-map-pack.xml'])
    assert.equal(readSoloPanel(fs.readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8')), null, f);
});

test('neighbouring proxy lists are tried nearest first, within reach, a few at most', async () => {
  const { nearestLists } = await import('../packages/core/proxyGeo');
  const at: Record<string, { lat: number; lng: number }> = { 'Willow Grove': { lat: 40.144, lng: -75.116 }, Jenkintown: { lat: 40.096, lng: -75.125 }, Philadelphia: { lat: 39.953, lng: -75.165 }, Pittsburgh: { lat: 40.44, lng: -79.996 } };
  const lists = ['Pittsburgh', 'Philadelphia', 'Nowhere', 'Jenkintown', 'Willow Grove'].map((city) => ({ city }));
  const hatboro = { lat: 40.174, lng: -75.107 };
  assert.deepEqual(nearestLists(lists, hatboro, (c) => at[c] ?? null, 4, 40).map((l) => l.city), ['Willow Grove', 'Jenkintown', 'Philadelphia']);
  assert.deepEqual(nearestLists(lists, hatboro, (c) => at[c] ?? null, 1, 40).map((l) => l.city), ['Willow Grove']);
});
