import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answerParagraphs, readScreenAnswer } from '../packages/core/aioScreen';
import { aiPresence, buildAioCapture, noPageRead, NOT_WATCHED, readCopiedAnswer } from '../packages/core/aioCapture';
import { aiFlagLines, pinAi } from '../packages/core/aiFlags';
import type { AioDossier } from '../packages/core/aioSources';
import { cardsBeforeExpansion, uiLabels } from '../packages/core/serpEvidence';

// A results page as Chrome's snapshot nests it (23 Dec 2026, "samsung repair near me"; every name here
// is made up): the answer with its cards, a table, source chips, and the source cards under it.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
type N = string;
const el = (cls: string, label: string, ...kids: N[]): N => `<node class="android.${cls}" text="" content-desc="${esc(label)}" bounds="[0,0][0,0]">${kids.join('')}</node>`;
const box = (...kids: N[]) => el('view.View', '', ...kids), list = (...kids: N[]) => el('widget.ListView', '', ...kids.map((k) => box(k)));
const text = (s: string) => el('widget.TextView', s), button = (s: string) => el('widget.Button', s), link = (s: string) => el('view.View', s, text(s));
const chip = (site: string, more = 0) => button(`${site}${more ? ` (+${more})` : ''} - Related results`);
const card = (name: string, ...details: N[]) =>
  box(button(`${name} Rated 4.8 out of 5, 2.1K reviews. ·Electronics repair shop Open ·The Heights ·1.4 mi`), box(box(list(button('Call'), link('Directions'), link('Website')), ...details)));
const bullet = (...kids: N[]) => box(el('view.View', '•'), ...kids);
const row = (...cells: string[]) => box(...cells.map((c, i) => el('view.View', c, ...(i ? [] : [el('view.View', c)]))));
const source = (title: string, site: string, snippet: string) => box(site === 'Google' ? button(title) : link(title), text(site), button('About this result'), text(snippet));
const page = (answer: N[], after: N[] = [button('Copy text'), button('Share'), el('widget.ToggleButton', 'Good response')]) =>
  `<?xml version="1.0"?><hierarchy><node class="android.webkit.WebView" text="samsung repair near me - Google Search" content-desc="">` +
  box(button('How location is used'), box(el('view.View', 'AI Overview'), box(...answer))) + after.join('') + text('Web results') + link('Riverside Phone Repair and others') + text('Footer Links') + '</node></hierarchy>';

const answer: N[] = [
  box(text('For authorized repairs near'), link('Springfield, NJ'), text(', your best bets are'), box(text('[Highlight start]'), link('Harbor Mobile Fix'), text('[Highlight end]')), text('(for phones) and the'), box(button('Brand Service Center')), text('in Maplewood, while'), box(link('Corner Repairs')), text('is the quickest walk-in.'), chip('Harbor Mobile Fix', 3)),
  box(text('Authorized & Official Options')),
  list(
    card('Harbor Mobile Fix - Phone and Computer Repair', text('213 Main St, Springfield, NJ | 4.8/5'), list(bullet(text('Authorized provider for screens and batteries')), bullet(text('Hours: Mon–Sat 10 AM–7 PM.'), chip('Harbor Mobile Fix', 1)))),
    card('Brand Service Center', list(bullet(text('33-minute drive; handles warranty phones.')))),
    card('Riverside Phone Repair', text('453 Center Ave, Springfield, NJ | 4.8/5'), list(bullet(text('Listed in third-party directories with fast screen repairs.')))),
  ),
  box(text('Quick Comparison')),
  box(el('widget.GridView', '', row('Option', 'Area', 'Best For'), row('Harbor Mobile Fix', 'Springfield', 'Authorized repairs'), row('Riverside Phone Repair', 'The Heights', 'Early/late hours & screen swaps'))),
  box(text('For appliances, check the'), link('Service Locator'), text('. Call ahead.'), chip('brand.com', 2)),
  box(button('Expand map'), text('Map data ©2026 Google'), link('Terms')),
  source('Service Locator - Brand', 'brand.com', 'Find a service center.'),
  source('TOP 10 BEST Phone Repair in Springfield, NJ - Yelp', 'Yelp', 'Updated 2026.'),
  source('Phone Repair | Harbor Mobile Fix', 'Harbor Mobile Fix', 'Authorized Repair Provider.'),
  source('Corner Repairs LLC | Springfield', 'www.cornerrepairs.com', '1018 Main St.'),
  source('Brand Service Center', 'Google', 'Maplewood, NJ'),
  source('Riverside Phone Repair', 'Google', '453 Center Ave, Springfield, NJ'),
];
const read = (xml: string, target: string, extra: Partial<Parameters<typeof buildAioCapture>[1]> = {}, dossier: AioDossier = noPageRead('q')) =>
  buildAioCapture(dossier, { keyword: 'samsung repair near me', targetName: target, overviewOnScreen: true, copyCheck: uiLabels(xml).map((l) => l.label), screen: readScreenAnswer(xml), telemetry: NOT_WATCHED, ...extra });
const flags = (c: ReturnType<typeof read>) => pinAi({ hasAiOverview: true, insights: { ai: { presence: aiPresence(c) } } });

test('the answer from the saved page: its cards in order, whole paragraphs, table rows, chips and source cards', () => {
  const a = readScreenAnswer(page(answer))!;
  assert.equal(a.whole, true);
  assert.deepEqual(a.cards.map((c) => c.name), ['Harbor Mobile Fix - Phone and Computer Repair', 'Brand Service Center', 'Riverside Phone Repair']);
  assert.equal(a.sentences[0].text, 'For authorized repairs near Springfield, NJ, your best bets are Harbor Mobile Fix (for phones) and the Brand Service Center in Maplewood, while Corner Repairs is the quickest walk-in.');
  assert.deepEqual([a.sentences[0].linked, a.sentences[0].chip, a.sentences[0].card], [['Brand Service Center'], { site: 'Harbor Mobile Fix', more: 3 }, null]);
  assert.deepEqual(a.sentences.filter((x) => x.card === 3).map((x) => x.text), ['453 Center Ave, Springfield, NJ | 4.8/5', 'Listed in third-party directories with fast screen repairs.']);
  assert.ok(a.sentences.some((x) => x.card === null && x.text === 'Riverside Phone Repair · The Heights · Early/late hours & screen swaps'));
  assert.ok(!a.sentences.some((x) => /Highlight|^Call$|Directions|Website|Map data|Related results|About this result/.test(x.text)));
  assert.deepEqual(a.sources.map((x) => [x.site, x.listing, x.domain]), [['brand.com', false, 'brand.com'], ['Yelp', false, 'yelp.com'], ['Harbor Mobile Fix', false, null], ['www.cornerrepairs.com', false, 'cornerrepairs.com'], ['Google', true, null], ['Google', true, null]]);
  assert.equal(answerParagraphs(a).find((x) => x.startsWith('Riverside Phone Repair: ')), 'Riverside Phone Repair: 453 Center Ave, Springfield, NJ | 4.8/5 Listed in third-party directories with fast screen repairs.');
});

test('no copy: the tracked business is featured by its card, named in the table, its listing among the sources', () => {
  const c = read(page(answer), 'Riverside Phone Repair');
  assert.deepEqual([c.capture_status, c.telemetry.copy_check, c.telemetry.screen_used, c.target_identity], ['parsed', 'no copy', true, 'name']);
  assert.deepEqual(c.target_featured_placement, { kind: 'card', card_position: 3, card_count: 3, after_expansion: null });
  const a = flags(c);
  assert.deepEqual([a.state, a.visible, a.named, a.listing], ['parsed', true, true, { links: 0, sentences: 0, inSources: 2 }]);
  assert.match(aiFlagLines(a).find((l) => l.key === 'named')!.evidence[0].text!, /^Riverside Phone Repair · The Heights/);
  // Some sources are hidden behind "(+2)": its website is unknown, never "not cited".
  assert.equal(aiPresence(c).websiteCited, null);
  assert.deepEqual(aiPresence(c).citedSites.sort(), ['brand.com', 'cornerrepairs.com', 'yelp.com']);
});

test('found by its name when the scan has a Google ID; its saved website is cited; a business not there is not', () => {
  assert.equal(flags(read(page(answer), 'Riverside Phone Repair', { targetBusinessId: '/g/11abc' })).visible, true);
  const own = read(page(answer), 'Corner Repairs', { targetDomain: 'cornerrepairs.com' });
  assert.deepEqual([aiPresence(own).websiteCited, flags(own).visible], ['verified', true]);
  // Its name on a source card without an address: possibly its website, to be confirmed.
  assert.equal(aiPresence(read(page(answer), 'Harbor Mobile Fix')).websiteCited, 'unverified');
  const none = flags(read(page(answer), 'Lakeside Electronics'));
  assert.deepEqual([none.state, none.visible, none.featured, none.named, none.listing], ['parsed', false, null, false, null]);
});

test('a folded answer stays unread; ads inside the overview are never the answer', () => {
  const folded = page(answer.slice(0, 3), [button('Show more AI Overview')]);
  assert.equal(readScreenAnswer(folded)!.whole, false);
  assert.deepEqual([read(folded, 'Riverside Phone Repair').capture_status, flags(read(folded, 'Riverside Phone Repair')).visible], ['unparsed', null]);
  const ads = page([...answer, box(text('Sponsored'), text('Lakeside Electronics'), text('Same-day repairs'))]);
  const c = read(ads, 'Lakeside Electronics');
  assert.equal(readScreenAnswer(ads)!.whole, true);
  assert.deepEqual([c.target_named_in_prose, flags(c).visible], [false, false]);
  assert.equal(readScreenAnswer(page([]).replaceAll('AI Overview', 'Overview')), null);
});

test('the search words saved in place of the copy are not a copy: the page is read', () => {
  const c = read(page(answer), 'Riverside Phone Repair', { copy: 'samsung repair near me' });
  assert.deepEqual([c.capture_status, c.telemetry.copy_used, c.telemetry.screen_used, c.target_featured_in_aio], ['parsed', false, true, true]);
});

test('the same page read from its snapshot and from Google\'s own copy: the same businesses, the same flags', () => {
  const xml = readFileSync(new URL('./fixtures/real-uidump-aio-no-map-pack.xml', import.meta.url), 'utf8');
  const copy = readFileSync(new URL('./fixtures/real-aio-copy-2026-11-09.txt', import.meta.url), 'utf8');
  const cards = readCopiedAnswer(copy).cards.map((c) => c.name);
  assert.deepEqual(readScreenAnswer(xml)!.cards.map((c) => c.name), cards);
  assert.equal(cards.length, 6);
  for (const target of [...cards, 'Nobody Plumbing']) {
    const fromCopy = flags(read(xml, target, { copy, screen: null })), fromPage = flags(read(xml, target));
    assert.deepEqual([fromPage.visible, fromPage.featured?.kind === 'card' && fromPage.featured.card_position, fromPage.named, Boolean(fromPage.listing), fromPage.websiteCited],
      [fromCopy.visible, fromCopy.featured?.kind === 'card' && fromCopy.featured.card_position, fromCopy.named, Boolean(fromCopy.listing), fromCopy.websiteCited], target);
  }
});

test('with a page read that missed the cards: its citations stay, the cards and names come from the snapshot', () => {
  const cite = (url: string, mid: string | null = null) => ({ extracted: { title: null, snippet: null, url, domain: null, mid, coords: null, syntheticQuery: null } });
  const d: AioDossier = {
    meta: { query: 'q', timestamp: 't', url: 'https://www.google.com/search?q=q', totalClaimClusters: 1 },
    clusters: [{ clusterIndex: 1, uuid: 'u1', claimText: 'For appliances, check the Service Locator. Call ahead.brand.com (+2)', visibleCitation: { label: 'x', url: null, ved: null, hveid: null }, candidatePool: [cite('https://www.brand.com/find-a-center'), cite('https://www.example.org/list'), cite('https://www.google.com/search?kgmid=%2Fg%2F11abc', '/g/11abc')] }],
    pool: { comments: 0, parsed: 0, entries: [] },
  };
  const without = read(page(answer), 'Riverside Phone Repair', { screen: null }, d), c = read(page(answer), 'Riverside Phone Repair', {}, d);
  assert.deepEqual([without.target_featured_in_aio, c.target_featured_in_aio, c.target_featured_placement?.kind], [false, true, 'card']);
  assert.deepEqual(aiPresence(c).citedSites, ['brand.com', 'example.org']);
  // The page read has every citation: a website that is not among them was not cited.
  assert.equal(aiPresence(c).websiteCited, false);
  assert.equal(c.sentences.filter((s) => /Service Locator/.test(s.sentence_text)).length, 1);
  // Known by its ID in the page read and by its name in the snapshot: one business, with both.
  const byId = read(page(answer), 'Riverside Phone Repair', { targetBusinessId: '/g/11abc' }, d);
  assert.deepEqual([byId.target_identity, byId.target_featured_placement?.kind, byId.target_listing_cited_as_source, byId.target_in_sources_row], ['listing', 'card', true, true]);
  assert.equal(byId.businesses.filter((b) => b.business_name === 'Riverside Phone Repair').length, 1);
});

test('the first screen\'s cards still vouch only for a copy', () => {
  // Older snapshots of a folded answer keep giving the cards shown before "Show more".
  assert.deepEqual(cardsBeforeExpansion(page(answer.slice(0, 3), [button('Show more AI Overview')])), ['Harbor Mobile Fix - Phone and Computer Repair', 'Brand Service Center', 'Riverside Phone Repair']);
});

test('an AI Overview shows as many businesses as Google likes: the place is out of however many there are', () => {
  const names = ['Ash Repair', 'Birch Repair', 'Cedar Repair', 'Dogwood Repair', 'Elder Repair', 'Fir Repair', 'Ginkgo Repair', 'Hazel Repair', 'Ivy Repair', 'Juniper Repair'];
  // (One of them has no reviews yet: it holds its place too.)
  const shown = (n: number) => page([box(text('Shops near you that repair phones:')), list(...names.slice(0, n).map((x, i) =>
    i === 1 ? box(button(`${x} No ratings or reviews ·Electronics repair shop Open ·1.6 mi`), text('Opened this year.')) : card(x, text('Fast screen repairs.'))))]);
  for (const n of [3, 5, 10]) {
    assert.deepEqual(readScreenAnswer(shown(n))!.cards.map((c) => c.name), names.slice(0, n));
    const last = read(shown(n), names[n - 1]).target_featured_placement;
    assert.deepEqual([last?.kind, last?.kind === 'card' && [last.card_position, last.card_count]], ['card', [n, n]]);
    const third = flags(read(shown(n), 'Cedar Repair'));
    assert.deepEqual([third.featured?.kind === 'card' && third.featured.card_position, third.visible], [3, true]);
    const absent = flags(read(shown(n), 'Willow Repair'));
    assert.deepEqual([absent.state, absent.visible, absent.featured], ['parsed', false, null], 'read, and not in it');
  }
  // Words only, no list of businesses: named, with no place.
  const words = flags(read(page([box(text('For quick repairs, locals often use'), link('Cedar Repair'), text('near the station, which takes walk-ins.'))]), 'Cedar Repair'));
  assert.deepEqual([words.state, words.visible, words.featured?.kind === 'card'], ['parsed', true, false]);
});

test('two shops of the business in one answer: a scan that has the listing’s ID follows the one written exactly as tracked', () => {
  const xml = page([box(text('Two shops near you:')), list(card('Riverside Phone Repair - Uptown'), card('Harbor Mobile Fix'), card('Riverside Phone Repair')), list(bullet(text('Call ahead.')))]);
  const place = (extra: object) => aiPresence(read(xml, 'Riverside Phone Repair', extra)).featured;
  assert.deepEqual([place({ targetBusinessId: '/g/11c5wk8bxd' }), place({})].map((f) => f?.kind === 'card' && f.card_position), [3, 1]);
  // With only the other shop in it, the answer still names the business.
  const other = page([box(text('A shop near you:')), list(card('Harbor Mobile Fix'), card('Riverside Phone Repair - Uptown')), list(bullet(text('Call ahead.')))]);
  assert.equal(aiPresence(read(other, 'Riverside Phone Repair', { targetBusinessId: '/g/11c5wk8bxd' })).status, 'parsed');
});

test('two shops of one brand under the same name: each card counts, so the place and the total agree', () => {
  const xml = page([box(text('Shops near you:')), list(card('Harbor Mobile Fix'), card('Harbor Mobile Fix'), card('Riverside Phone Repair'), card('Brand Service Center')), list(bullet(text('Call ahead.')))]);
  const f = aiPresence(read(xml, 'Riverside Phone Repair')).featured;
  assert.deepEqual(f?.kind === 'card' && [f.card_position, f.card_count], [3, 4]);
});

// The web results under the answer: Google prints each site's name beside its address.
const web = (...rows: [site: string, address: string, title: string][]) => rows.map(([site, address, title]) => el('view.View', `${site} https://${address} ${title}`));
const withWeb = (sources: N[], results: N[]) =>
  page([box(text('Two clinics near you offer this.')), ...sources]).replace(link('Riverside Phone Repair and others'), results.join(''));
const domains = (xml: string) => readScreenAnswer(xml)!.sources.map((x) => [x.site, x.domain]);

test('a source card that shows only a name gets the address the same page gives that name', () => {
  const xml = withWeb(
    [source('Treatments - ex:l Clinics', 'ex:l Clinics', 'Doctor led.'), source('Storage | The Example Depot', 'The Example Depot', 'Units.'), source('Corner & Sons', 'Corner & Sons', 'Since 1980.'), source('Markets', 'Example Finance', 'News.'), source('Riverside Clinic', 'Google', '1 Main St')],
    web(['ex:l Clinics', 'www.exlclinics.co.uk', 'Treatments in Springfield'], ['Big Blue Boxes', 'www.exampledepot.com', 'Storage units'], ['Family firm', 'cornerandsons.com', 'Corner & Sons'], ['Other News', 'www.othernews.com', 'Example Finance today']),
  );
  assert.deepEqual(domains(xml), [['ex:l Clinics', 'exlclinics.co.uk'], ['The Example Depot', 'exampledepot.com'], ['Corner & Sons', 'cornerandsons.com'], ['Example Finance', null], ['Google', null]]);
  // And from there to the websites the point says the answer cited.
  assert.deepEqual(aiPresence(read(xml, 'Riverside Clinic')).citedSites.sort(), ['cornerandsons.com', 'exampledepot.com', 'exlclinics.co.uk']);
});

test('a name two websites share, or a short one, is left without an address', () => {
  const xml = withWeb(
    [source('Repairs', 'Harbor Repairs', 'Open today.'), source('News', 'ABC', 'Local news.')],
    web(['Harbor Repairs', 'www.harborrepairs.com', 'Springfield'], ['Harbor Repairs', 'www.harbor-repairs-nj.com', 'Newark'], ['ABC', 'abc.example.com', 'News']),
  );
  assert.deepEqual(domains(xml), [['Harbor Repairs', null], ['ABC', null]]);
});
