import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { openingWords, readScreenAnswer } from '../packages/core/aioScreen';
import { buildPinInsights } from '../packages/core/pinInsights';
import { failureKind, kindLabel } from '../packages/core/runLog';
import { aiNamesFirst, aiOverviewStart, answerAlone, finderStillLoading, fullestAnswerPage, isLocalFinder, offersFullList, rankWithoutFinder, readAiOverview, uiLabels } from '../packages/core/serpEvidence';
import { parseWebResults } from '../apps/worker/src/xmlParser';

// The AI Overview saved on its own (script v3.45-fast6 on). Every name here is made up.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const el = (cls: string, label: string, kids = '') => `<node class="android.${cls}" text="${esc(label)}" content-desc="" bounds="[0,0][0,0]">${kids}</node>`;
const text = (s: string) => el('widget.TextView', s), button = (s: string) => el('widget.Button', s), box = (...k: string[]) => el('view.View', '', k.join(''));
const card = (n: number) => el('view.View', `Shop ${n} Rated 4.8 out of 5, 120 reviews. ·Flooring contractor Open ·${n} mi`);
const page = (...k: string[]) => `<?xml version="1.0"?><hierarchy><node class="android.webkit.WebView" text="floor repair near me - Google Search" content-desc="">${k.join('')}</node></hierarchy>`;
const cards = (n: number) => Array.from({ length: n }, (_, i) => card(i + 1));
const opening = text('For floor repair, Acme Repair is the closest option.');
const folded = page(button('Clear Search'), box(text('AI Overview'), box(opening), ...cards(2), button('Show more AI Overview')), text('Web results'), ...Array.from({ length: 30 }, (_, i) => text('Result ' + i)), text('Footer Links'));
const answer = [box(opening), ...cards(10), button('Copy text'), button('Good response')];
const titled = page(button('Main menu'), box(text('AI Overview'), ...answer));
const untitled = page(button('Main menu'), button('Close'), ...answer);
const names = (n: number) => Array.from({ length: n }, (_, i) => `Shop ${i + 1}`);

test('the opened answer is used, not the longer page that shows it folded', () => {
  assert.ok(folded.length > titled.length);
  for (const own of [titled, untitled]) {
    for (const pages of [[own, folded], [folded, own]]) {
      assert.equal(fullestAnswerPage(pages), own);
      const r = rankWithoutFinder([folded], pages, 'Shop 7');
      assert.deepEqual([r.rank, r.list, r.from], [7, names(10), 'ai_overview_list']);
    }
    assert.deepEqual(buildPinInsights({ serp: folded, finder: folded, aiExpanded: fullestAnswerPage([own, folded]), target: 'Shop 7' }).ai.named, names(10));
    assert.equal(readScreenAnswer(own)!.whole, true);
  }
  assert.equal(fullestAnswerPage([page(text('Web results')), null]), null);
});

test('an answer on a page of its own is read without its title; a results page without an answer is not', () => {
  assert.deepEqual([answerAlone(untitled), answerAlone(titled), answerAlone(folded)], [true, true, false]);
  assert.equal(readAiOverview(untitled)!.businesses.length, 10);
  assert.equal(readScreenAnswer(untitled)!.sentences[0].text, 'For floor repair, Acme Repair is the closest option.');
  assert.equal(aiOverviewStart(uiLabels(page(button('Copy text'), text('Web results')))), -1);
  const r = parseWebResults(page(text('Springfield, New Jersey - From your device')), [], [untitled], 'Shop 9');
  assert.deepEqual([r.hasAiOverview, r.targetCitedInAi, /Main menu|Copy text/.test(r.aiOverviewText)], [true, true, false]);
});

test('named in the opening line: from the saved answer when there is no copied one', () => {
  const words = openingWords(readScreenAnswer(untitled));
  assert.deepEqual([aiNamesFirst(words, 'Acme Repair'), aiNamesFirst(words, 'Shop 1')], [true, false]);
  assert.equal(openingWords(null), null);
});

test('a full list without its end is unfinished; every real list saved so far has it', () => {
  const dir = new URL('./fixtures/', import.meta.url);
  const real = readdirSync(dir).filter((f) => f.endsWith('.xml')).map((f) => readFileSync(new URL(f, dir), 'utf8')).filter((x) => isLocalFinder(x));
  assert.ok(real.length >= 3);
  for (const x of real) assert.equal(finderStillLoading(x), false);
  const tab = '<node class="android.view.View" text="" content-desc="Places" enabled="false" bounds="[0,0][0,0]"/>';
  const list = (n: number, end = '') => page(tab, el('view.View', 'Paid Shop Rated 5.0 out of 5, 9 reviews. ·Flooring contractor'), ...names(n).map((x) => el('view.View', `${x} About this result Rated 4.8 out of 5 120 reviews for ${x}`)), end);
  assert.deepEqual([finderStillLoading(list(1)), finderStillLoading(list(3)), finderStillLoading(list(3, text('Footer Links'))), finderStillLoading(list(10)), finderStillLoading(folded)], [true, true, false, false, false]);
});

test('the button to the full list is noticed in any section', () => {
  assert.equal(offersFullList(page(text('AI Overview'), button('More businesses'), button('Copy text'))), true);
  assert.equal(offersFullList(folded), false);
  assert.equal(kindLabel(failureKind(new Error('RPA_SURFACE_ERROR answer_left_open: covered'))), "Google's AI answer covered the results page");
});
