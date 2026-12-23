import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseWebResults, sameBusinessName } from '../apps/worker/src/xmlParser';
import { findBusiness } from '../packages/core/locations';
import { listingLabel } from '../packages/core/listingLabel';
import { readLocalFinder, readResultsPage, unratedCard } from '../packages/core/serpEvidence';

// A real Chrome UI dump ("plumber near me", Mt. Juliet, TN), taken at the bottom
// of the business list after scrolling. 974 of its 1,078 nodes are off screen.
const finder = readFileSync(new URL('./fixtures/chrome-finder-plumber-near-me.xml', import.meta.url), 'utf8');

test('ranks only organic listings from one final Chrome dump', () => {
  const r = parseWebResults(finder, [], [], 'Champion Plumbing');
  assert.equal(r.orderedBusinesses.length, 10);
  assert.equal(r.orderedBusinesses[0], 'Mt. Juliet Plumbing And Leak Detection');
  assert.equal(r.orderedBusinesses[3], 'Music City Plumbing And Solutions');
  assert.equal(r.targetRank, 10);
});

test('reports the five ads separately and never ranks them', () => {
  const r = parseWebResults(finder, [], [], 'TN Plumbing Solutions');
  assert.equal(r.targetRank, null);
  assert.deepEqual(
    r.ads.map((a) => [a.name, a.kind]),
    [
      ['Pioneer Heating, Cooling, Electrical & Plumbing', 'local_services'],
      ['Busy Bee Plumbing Heating & Air Conditioning', 'local_services'],
      ['Robbins Plumbing and Drain Cleaning LLC', 'local_services'],
      ['Roscoe Brown Heating, Cooling, and Plumbing', 'sponsored'],
      ['TN Plumbing Solutions', 'sponsored'],
    ],
  );
});

test('reads how Google located the search and flags IP-based location', () => {
  const r = parseWebResults(finder, [], [], 'Champion Plumbing');
  assert.equal(r.locationSource, 'Mt. Juliet, Tennessee - From your IP address');
  assert.equal(r.locationFromIp, true);
});

test('finds the screen on which the target was actually visible', () => {
  const r = parseWebResults(finder, [finder.replaceAll('Champion Plumbing', 'Someone Else'), finder], [], 'Champion Plumbing');
  assert.equal(r.matchedDumpIndex, 1);
});

test('the business is matched without its company ending: customers rarely type it the way Google shows it', () => {
  // A real case: the customer typed the name without "L.L.C." and was shown as not found at a point where it was #1.
  assert.equal(sameBusinessName('D & M Master Electric L.L.C.', 'D & M Master Electric'), true);
  for (const [shown, typed] of [['Elite Electrical Contractors, LLC', 'Elite Electrical Contractors'], ['A-Z ELECTRIC INC', 'A-Z Electric'], ['Smith & Sons Plumbing Co.', 'Smith and Sons Plumbing'], ['The Drain Doctor', 'Drain Doctor'], ['Joe’s Pizza', "Joe's Pizza"], ['Peña Law, P.C.', 'Pena Law PC']])
    assert.equal(sameBusinessName(shown, typed), true, shown + ' / ' + typed);
  // A real case: Google shows a descriptor after the name; the customer typed the name alone.
  assert.equal(sameBusinessName('Local Contractors Marketing - Marketing Agency', 'local contractors marketing'), true);
  for (const [shown, typed] of [['iMedia Audiences - Local Digital Advertising and Social Media', 'iMedia Audiences'], ['Carnegie - Higher Ed Marketing & Enrollment Agency', 'Carnegie'], ['Smith Plumbing | Austin', 'Smith Plumbing LLC'], ['Peak Roofing: Residential & Commercial', 'Peak Roofing'], ['Smith Plumbing', 'Smith Plumbing - Austin']])
    assert.equal(sameBusinessName(shown, typed), true, shown + ' / ' + typed);
  for (const [shown, typed] of [['Smith Plumbing - Austin', 'Smith Plumbing - Dallas'], ['A-Z ELECTRIC INC', 'A'], ['Go - Marketing Agency', 'Go'], ['Digital Marketing Stream', 'Digital Marketing All'], ['Local Contractors Marketing - Marketing Agency', 'Marketing Agency']])
    assert.equal(sameBusinessName(shown, typed), false, shown + ' / ' + typed);
  // Still a different business: another word in the name, or only part of it.
  for (const [shown, typed] of [['D & M Master Electric L.L.C.', 'D & M Electric'], ['Walcheski Electric', 'Kith Electric'], ['First Class Electric', 'First Class Electric of Queens'], ['R Benimadho & Sons Electrical', 'Benimadho Electrical']])
    assert.equal(sameBusinessName(shown, typed), false, shown + ' / ' + typed);
  assert.equal(parseWebResults(finder, [], [], 'Champion Plumbing LLC').targetRank, 10, 'typed with an ending Google does not show');
  assert.equal(parseWebResults(finder, [], [], 'Mt Juliet Plumbing & Leak Detection, Inc.').targetRank, 1);
});

// Some shops write their Google name in decorative letters. The phone saves each one as a number
// code (up to nine characters), so a 24-letter name used to be over the length limit: the shop was
// dropped from the list, and everyone under it ranked one place too high.
const bold = (s: string) => [...s].map((c) => (/[A-Z]/.test(c) ? String.fromCodePoint(0x1d400 + c.charCodeAt(0) - 65) : /[a-z]/.test(c) ? String.fromCodePoint(0x1d41a + c.charCodeAt(0) - 97) : c)).join('');
const coded = (s: string) => [...s].map((c) => (c.codePointAt(0)! > 0xffff ? `&#${c.codePointAt(0)};` : c)).join('');

test('a shop whose name is in decorative letters keeps its place in the list', () => {
  const name = 'Music City Plumbing And Solutions', fancy = bold(name);
  const page = finder.replaceAll(name, coded(fancy));
  assert.ok(coded(fancy).length > 180 && page.includes('&#1'));
  const r = parseWebResults(page, [], [], 'Champion Plumbing');
  assert.equal(r.orderedBusinesses.length, 10);
  assert.equal(r.orderedBusinesses[3], name, 'kept in plain letters: names are compared and grouped by their letters everywhere');
  assert.equal(r.targetRank, 10);
  assert.equal(parseWebResults(page, [], [], name).targetRank, 4);
  assert.equal(readLocalFinder(page).filter((l) => !l.ad)[3].name, name, 'the list kept beside the rank says the same');
  assert.equal(listingLabel(fancy), name, 'and a name saved in decorative letters shows in plain ones');
});

// Google's own words on such a card (a phone's page of 23 Dec 2026, the name made up): "Corner Repairs
// About this result No ratings or reviews · Electronics repair shop Open · Closes 8 PM · Elm Street · 1.6 mi".
test('a business nobody has reviewed keeps its place in the list', () => {
  const name = 'Music City Plumbing And Solutions';
  const page = finder.replace(new RegExp(`(${name} About this result )Rated [\\d.]+ out of 5 [\\d,.K]+ reviews for ${name}`), '$1No ratings or reviews');
  assert.notEqual(page, finder);
  const r = parseWebResults(page, [], [], 'Champion Plumbing');
  assert.deepEqual([r.orderedBusinesses.length, r.orderedBusinesses[3], r.targetRank], [10, name, 10], 'skipped before: nine businesses, the tenth ranked ninth');
  assert.equal(parseWebResults(page, [], [], name).targetRank, 4);
  const card = readLocalFinder(page).filter((l) => !l.ad)[3];
  assert.deepEqual([card.name, card.pos, card.rating, card.reviews], [name, 4, null, null]);
  assert.match(card.meta, /^Plumber/, 'the words about ratings are not part of its details');
  // The same kind of card in a map pack (no "About this result" there), and what is not a card.
  assert.deepEqual(unratedCard('Corner Repairs No ratings or reviews · Electronics repair shop Open · Elm Street · 1.6 mi'), { name: 'Corner Repairs', rating: null, reviews: null, meta: 'Electronics repair shop Open · Elm Street · 1.6 mi', quote: null, organicMarker: false, distance: '1.6 mi' });
  for (const other of ['About this result', 'Corner Repairs', 'No ratings or reviews', 'Corner Repairs About this result', 'Corner Repairs About this result Rated 4.8 out of 5 12 reviews for Corner Repairs · Repair shop'])
    assert.equal(unratedCard(other), null, other);
  const view = (label: string) => `<node class="android.view.View" text="" content-desc="${label}" bounds="[0,0][0,0]"/>`;
  const pack = readResultsPage('<hierarchy>' + ['Businesses', 'Harbor Fix Rated 4.9 out of 5 85 reviews for Harbor Fix · Repair shop', 'Corner Repairs No ratings or reviews · Repair shop', 'Elm Phones Rated 4.1 out of 5 9 reviews for Elm Phones · Repair shop', 'More businesses'].map(view).join('') + '</hierarchy>').pack;
  assert.deepEqual(pack.map((l) => [l.name, l.pos]), [['Harbor Fix', 1], ['Corner Repairs', 2], ['Elm Phones', 3]]);
});

test('a sponsored business is never ranked, reviewed or not, and never costs an unpaid one its place', () => {
  const view = (label: string) => `<node class="android.view.View" text="" content-desc="${label}" bounds="[0,0][0,0]"/>`;
  // In the map pack Google writes "Sponsored" above the paid card: here one of a business without reviews.
  const pack = readResultsPage('<hierarchy>' + ['Businesses', 'Sponsored', 'Why this ad?', 'Paid Phones No ratings or reviews · Repair shop', 'Harbor Fix Rated 4.9 out of 5 85 reviews for Harbor Fix · Repair shop',
    'Sponsored', 'Paid Repairs Rated 4.2 out of 5 40 reviews for Paid Repairs · Repair shop', 'Corner Repairs No ratings or reviews · Repair shop', 'More businesses'].map(view).join('') + '</hierarchy>').pack;
  assert.deepEqual(pack.map((l) => [l.name, l.ad, l.pos]), [['Paid Phones', true, null], ['Harbor Fix', false, 1], ['Paid Repairs', true, null], ['Corner Repairs', false, 2]]);
  // In the full list a paid card has no "About this result": the page's five ads, and one more without reviews at the very top.
  const first = finder.match(/<node\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)!.find((n) => n.includes(' About this result Rated'))!;
  const page = finder.replace(first, view('Paid Phones No ratings or reviews · Repair shop Open · 2.1 mi') + first);
  const r = parseWebResults(page, [], [], 'Champion Plumbing');
  assert.deepEqual([r.orderedBusinesses.length, r.orderedBusinesses.includes('Paid Phones'), r.targetRank, r.ads.length], [10, false, 10, 6]);
  assert.equal(parseWebResults(page, [], [], 'Paid Phones').targetRank, null, 'an ad is not a ranking');
  assert.deepEqual(readLocalFinder(page).filter((l) => l.name === 'Paid Phones').map((l) => [l.ad, l.pos]), [[true, null]]);
});

test('two shops of one name are two places in the list; the same card twice is one', () => {
  // A chain's other shop: the same name, its own reviews and address.
  const first = 'Mt. Juliet Plumbing And Leak Detection', fourth = 'Music City Plumbing And Solutions';
  const page = finder.replaceAll(fourth, first);
  const r = parseWebResults(page, [], [], 'Champion Plumbing');
  assert.deepEqual([r.orderedBusinesses.length, r.orderedBusinesses.filter((n) => n === first).length, r.targetRank], [10, 2, 10]);
  assert.equal(readLocalFinder(page).filter((l) => !l.ad).length, 10);
  const card = finder.match(/<node\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)!.find((n) => n.includes(first + ' About this result Rated'))!;
  const twice = finder.replace(card, card.replace(/\/?>$/, '/>') + card);
  assert.notEqual(twice, finder);
  assert.equal(parseWebResults(twice, [], [], 'Champion Plumbing').targetRank, 10);
  assert.equal(readLocalFinder(twice).filter((l) => !l.ad).length, 10);
});

test('a scan of one Google listing follows that listing; a scan of a name takes the first of its listings', () => {
  // Two listings of one business on the page: its other shop above the one being tracked.
  const page = finder.replaceAll('Music City Plumbing And Solutions', coded(bold('Champion Plumbing- Drain Cleaning Hermitage')));
  assert.deepEqual([parseWebResults(page, [], [], 'Champion Plumbing').targetRank, parseWebResults(page, [], [], 'Champion Plumbing', '/g/11test').targetRank], [4, 10]);
  const names = ['Acme Repair - Uptown', 'Other Shop', 'ACME Repair LLC'];
  assert.equal(findBusiness(names, 'Acme Repair'), 0);
  assert.equal(findBusiness(names, 'Acme Repair', '/g/11test'), 2);
  assert.equal(findBusiness(names.slice(0, 2), 'Acme Repair', '/g/11test'), 0, 'only listed under a longer name: that is the listing');
  assert.equal(findBusiness(names, 'Acme', '/g/11test'), -1);
});

test('the tracked business is found by its decorative name, with or without a descriptor', () => {
  for (const shown of ['Riverside Repair', 'Riverside Repair - Phones & Computers', 'Riverside Repair- Mobile Phone & Computer Data Recovery'])
    assert.equal(sameBusinessName(bold(shown), 'Riverside Repair'), true, shown);
  assert.equal(sameBusinessName(bold('Riverside Cell Repair'), 'Riverside Repair'), false);
  assert.equal(sameBusinessName('Riverside Repair™', 'Riverside Repair'), true);
  // A dash inside a name is part of it.
  assert.equal(sameBusinessName('A-1 Plumbing', 'A'), false);
  assert.equal(sameBusinessName('Riverside-Repair Group', 'Riverside'), false);
});
