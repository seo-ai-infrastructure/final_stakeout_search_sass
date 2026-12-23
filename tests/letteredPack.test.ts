import test from 'node:test';
import assert from 'node:assert/strict';
import { isLocalFinder, rankWithoutFinder, readLocalFinder, readResultsPage, resultsPageLoaded, unletteredName } from '../packages/core/serpEvidence';
import { parseWebResults } from '../apps/worker/src/xmlParser';

// The labels are the ones on the phones' real pages for "samsung repair near me" (23 Dec 2026):
// a map pack headed "Locations" or "Nearby places", its cards lettered like the map's markers, "More locations" under it.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const node = (cls: string, label: string, inner = '') => `<node class="android.${cls}" text="" content-desc="${esc(label)}" bounds="[0,300][1080,400]">${inner}</node>`;
const text = (label: string) => node('widget.TextView', label), view = (label: string) => node('view.View', label), button = (label: string) => node('widget.Button', label);
const page = (body: string, q = 'samsung repair near me') =>
  `<?xml version="1.0"?><hierarchy><node class="android.webkit.WebView" text="${q} - Google Search" content-desc="">${body}</node></hierarchy>`;
const card = (letter: string, name: string, rest = 'Mobile phone repair shop Open · Closes 7 PM · 12 Main St · 439 ft') =>
  view(`${letter}. ${name} Rated 4.8 out of 5 637 reviews for ${name} · ${rest}`) + text(letter + '.') + text(name) + text(`637 reviews for ${name}`) + view('Directions to ' + name) + view('Website for ' + name);
const web = ['samsung.com', 'uBreakiFix', 'Yelp', 'Asurion'].map((s) => view(`${s} https://www.${s.toLowerCase()}/repair Samsung repair`)).join('');
const answer = text('AI Overview') + text('For Samsung repairs nearby, your best bets are uBreakiFix and Riverside Phone Repair.') + text('Locations') + text('Two of the shops have several.')
  + view('uBreakiFix Rated 4.7 out of 5 634 reviews for uBreakiFix · Mobile phone repair shop') + button('Copy text') + button('Good response') + button('Bad response');
const pack = (heading: string) => text(heading) + node('widget.Image', 'Map') + text('Map data ©2026 Google') + button('Have AI check prices')
  + card('A', 'Riverside Phone Repair') + card('B', 'uBreakiFix - Phone and Computer Repair') + card('C', 'J. Smith Phones') + text('More locations');
const rest = text('Web results') + web + text('People also search for') + view('samsung repair nyc') + text('Footer Links');

for (const heading of ['Locations', 'Nearby places', 'Nearby places .'])
  test(`a map pack headed "${heading}" is read as the map pack, in order and without its letters`, () => {
    const xml = page(answer + pack(heading) + rest);
    const p = readResultsPage(xml);
    assert.deepEqual(p.pack.map((x) => [x.name, x.pos]), [['Riverside Phone Repair', 1], ['uBreakiFix - Phone and Computer Repair', 2], ['J. Smith Phones', 3]]);
    assert.equal(p.packMore, 'More locations');
    assert.deepEqual(p.unplaced, []);
    assert.equal(p.web.length, 4);
    assert.ok(!p.aiPreview!.includes('637 reviews'), 'the answer ends where the map pack starts');
    const r = rankWithoutFinder([xml, xml], [xml], 'Riverside Phone Repair');
    assert.deepEqual([r.from, r.rank], ['map_pack', 1]);
    assert.equal(rankWithoutFinder([xml], [xml], 'J. Smith Phones').rank, 3);
    assert.equal(rankWithoutFinder([xml], [xml], 'Somebody Else').rank, null);
  });

test('a map pack under a heading nobody has seen yet is not ranked, but its cards are reported', () => {
  const p = readResultsPage(page(answer + pack('Shops near you') + rest));
  assert.deepEqual(p.pack, []);
  assert.deepEqual(p.unplaced, ['Riverside Phone Repair', 'uBreakiFix - Phone and Computer Repair', 'J. Smith Phones']);
});

test('a letter is taken off a name only when Google writes the name without it', () => {
  assert.equal(unletteredName('A. Riverside Phone Repair', 'A. Riverside Phone Repair Rated 4.8 out of 5 2.1K reviews for Riverside Phone Repair · Electronics repair shop'), 'Riverside Phone Repair');
  assert.equal(unletteredName('J. Smith Co. Flooring', 'J. Smith Co. Flooring Rated 5.0 out of 5 27 reviews for J. Smith Co. Flooring · Flooring contractor'), 'J. Smith Co. Flooring');
  assert.equal(unletteredName('B. J. Smith Co. Flooring', 'B. J. Smith Co. Flooring Rated 5.0 out of 5 27 reviews for J. Smith Co. Flooring'), 'J. Smith Co. Flooring');
  assert.equal(unletteredName('A. J. Perri', 'A. J. Perri Rated 4.8 out of 5 9.4K reviews for A. J. Perri'), 'A. J. Perri');
  assert.equal(unletteredName('Riverside Phone Repair', 'Riverside Phone Repair Rated 4.8 out of 5 2.1K reviews for Riverside Phone Repair'), 'Riverside Phone Repair');
});

test('the name keeps its own letter when the lettered card has no review count to check it against', () => {
  const few = (letter: string, name: string) => view(`${letter}. ${name} Rated 5.0 out of 5 (3) · Mobile phone repair shop Open`) + text(letter + '.') + text(name);
  const p = readResultsPage(page(text('Locations') + few('A', 'J. Smith Phones') + few('B', 'Elm Street Phones') + text('More locations') + rest));
  assert.deepEqual(p.pack.map((x) => x.name), ['J. Smith Phones', 'Elm Street Phones']);
});

test('"Locations" as a word in an answer is not a map pack', () => {
  const p = readResultsPage(page(answer + rest));
  assert.deepEqual([p.pack, p.packMore], [[], null]);
  assert.equal(rankWithoutFinder([page(answer + rest)], [page(answer + rest)], 'Riverside Phone Repair').from, 'ai_overview_list');
});

test('an ad inside a lettered pack is not ranked', () => {
  const p = readResultsPage(page(text('Locations') + card('A', 'Riverside Phone Repair') + text('Sponsored') + card('B', 'Paid Phones') + card('C', 'CPR Cell Phone Repair') + text('More locations') + rest));
  assert.deepEqual(p.pack.map((x) => [x.name, x.ad, x.pos]), [['Riverside Phone Repair', false, 1], ['Paid Phones', true, null], ['CPR Cell Phone Repair', false, 2]]);
});

test('a single-business panel is still read as one, and a map pack still comes before it', () => {
  const solo = text('Riverside Phone Repair') + text('Rated 4.8 out of 5,') + text('2,115 reviews') + text('Electronics repair shop') + button('More options for Riverside Phone Repair');
  const only = page(solo + rest);
  assert.deepEqual(rankWithoutFinder([only], [only], 'Riverside Phone Repair'), { rank: 1, list: ['Riverside Phone Repair'], from: 'single_business' });
  const both = page(solo + pack('Locations') + rest);
  assert.equal(rankWithoutFinder([both], [both], 'Riverside Phone Repair').from, 'map_pack');
});

test('the full list keeps names free of map letters too', () => {
  const listed = (l: string, name: string) => view(`${l}${name} About this result Rated 4.9 out of 5 120 reviews for ${name} · Mobile phone repair shop Open`);
  const xml = page(`<node class="android.view.View" text="" content-desc="Places" enabled="false" bounds="[0,0][10,10]"/>` + listed('A. ', 'CPR Cell Phone Repair') + listed('B. ', 'Riverside Phone Repair') + listed('', 'J. Smith Phones') + text('07302, New Jersey - From your device'));
  assert.ok(isLocalFinder(xml));
  assert.deepEqual(readLocalFinder(xml).map((x) => x.name), ['CPR Cell Phone Repair', 'Riverside Phone Repair', 'J. Smith Phones']);
  const r = parseWebResults(xml, [], [], 'Riverside Phone Repair');
  assert.deepEqual([r.orderedBusinesses, r.targetRank], [['CPR Cell Phone Repair', 'Riverside Phone Repair', 'J. Smith Phones'], 2]);
});

test('a results page counts as read to its end by its web results or its footer', () => {
  assert.equal(resultsPageLoaded(page(answer + rest)), true);
  assert.equal(resultsPageLoaded(page(answer)), false, 'an answer alone: the rest had not loaded');
  assert.equal(resultsPageLoaded(page(answer + text('07302, New Jersey - From your device'))), true);
  assert.equal(resultsPageLoaded(null), false);
});
