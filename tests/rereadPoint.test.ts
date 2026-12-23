import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onlyAdds, plainNames, reread, type SavedPoint, type SavedScan } from '../apps/worker/src/rereadPoint';
import { parseWebResults } from '../apps/worker/src/xmlParser';
import { buildPinInsights, type PinInsights } from '../packages/core/pinInsights';
import { excludeLocalRank, packRankReading } from '../packages/core/localRank';
import { scanNumbers } from '../packages/core/scanNumbers';

// The real Chrome list for "plumber near me" (ten businesses, "Champion Plumbing" the tenth).
const finder = readFileSync(new URL('./fixtures/chrome-finder-plumber-near-me.xml', import.meta.url), 'utf8');
const ten = parseWebResults(finder, [], [], 'x').orderedBusinesses;
const bold = (s: string) => [...s].map((c) => (/[A-Z]/.test(c) ? String.fromCodePoint(0x1d400 + c.charCodeAt(0) - 65) : /[a-z]/.test(c) ? String.fromCodePoint(0x1d41a + c.charCodeAt(0) - 97) : c)).join('');
const coded = (s: string) => [...s].map((c) => (c.codePointAt(0)! > 0xffff ? `&#${c.codePointAt(0)};` : c)).join('');

const scan: SavedScan = { keyword: 'plumber near me', target: 'Champion Plumbing', kgmid: null, placeId: null, domain: null, tracksAi: true };
const files = (f: Record<string, string>) => new Map(Object.entries(f).map(([name, xml]) => ['pin/' + name, Buffer.from(xml)]));
const insightsOf = (xml: string, target = scan.target): PinInsights => buildPinInsights({ serp: null, finder: xml, target });
const point = (over: Partial<SavedPoint>): SavedPoint => ({
  id: 'p1', scanId: 's1', rankFound: null, topCompetitors: [], insights: null, proxyMeta: { rankSource: 'local_pack_full' },
  hasAiOverview: false, targetCitedInAi: false, aiCitations: [], aiOverviewText: null, dumpsTarUrl: 'scans/s1/pin_0_0/abc/raw.tar.gz', ...over,
});
const run = (p: SavedPoint, xml: Record<string, string>, over: Partial<SavedScan> = {}) => reread(p, { ...scan, ...over }, files(xml), { flagsLive: true });
type Repaired = { v: number; differs?: boolean; was?: Record<string, unknown> };
const repaired = (r: ReturnType<typeof run>) => r.data.proxyMeta.repaired as Repaired;

test('a business the reader skipped goes back into the saved list, and everyone under it moves down one', () => {
  const page = finder.replaceAll(ten[3], coded(bold(ten[3])));
  const nine = ten.filter((_, i) => i !== 3), before = insightsOf(finder);
  const skipped = { ...before, finder: before.finder.map((l) => (l.name === ten[3] ? { ...l, name: bold(l.name) } : l)), you: { pos: 9, miles: 1 }, ai: { ...before.ai, named: ['Kept'] } };
  const r = run(point({ rankFound: 9, topCompetitors: nine, insights: skipped }), { 'final.xml': page });
  assert.deepEqual(r.what, ['lists', 'ranks']);
  assert.deepEqual(r.data.topCompetitors, ten);
  assert.equal(r.data.rankFound, 10);
  assert.equal(r.data.insights!.you.pos, 10);
  assert.ok(r.data.insights!.finder.some((l) => l.name === ten[3] && !l.ad && l.pos === 4), 'the name is kept in plain letters');
  assert.deepEqual(r.data.insights!.ai.named, ['Kept'], 'what was read of the answer stays');
  assert.deepEqual([repaired(r).was!.rank, (repaired(r).was!.list as string[]).length], [9, 9]);
  // Read again: nothing left to correct.
  const again = run(point({ rankFound: 10, topCompetitors: r.data.topCompetitors, insights: r.data.insights }), { 'final.xml': page });
  assert.deepEqual([again.what, again.data.rankFound, again.data.topCompetitors, repaired(again).was], [[], undefined, undefined, undefined]);
});

test('the listing that was ranked stays the one ranked; one saved as "not found" is looked for by its other listings too', () => {
  // The tracked business's other shop, in decorative letters, above the listing that was ranked.
  const other = 'Champion Plumbing- Drain Cleaning Hermitage', page = finder.replaceAll(ten[3], coded(bold(other)));
  const nine = ten.filter((_, i) => i !== 3);
  assert.equal(run(point({ rankFound: 9, topCompetitors: nine }), { 'final.xml': page }).data.rankFound, 10);
  const gone = page.replaceAll('Champion Plumbing Rated', 'Someone Else Rated').replaceAll('Champion Plumbing About this result', 'Someone Else About this result');
  const list = parseWebResults(gone, [], [], 'x').orderedBusinesses;
  const r = run(point({ rankFound: null, topCompetitors: list.filter((n) => n !== other) }), { 'final.xml': gone });
  assert.deepEqual([r.data.rankFound, r.what], [4, ['lists', 'ranks']]);
});

test('a list that comes out in another order, or without a saved name, is left as it was saved', () => {
  assert.equal(onlyAdds(['A', 'C'], ['A', 'B', 'C']), true);
  assert.equal(onlyAdds(['C', 'A'], ['A', 'B', 'C']), false);
  assert.equal(onlyAdds(['A', 'D'], ['A', 'B', 'C']), false);
  const saved = [ten[1], ten[0], ...ten.slice(2, 9)];
  const r = run(point({ rankFound: 5, topCompetitors: saved }), { 'final.xml': finder });
  assert.deepEqual([r.what, r.data.rankFound, r.data.topCompetitors, repaired(r).differs], [['differs'], undefined, undefined, true]);
});

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const el = (cls: string, label: string, ...kids: string[]) => `<node class="android.${cls}" text="" content-desc="${esc(label)}" bounds="[0,0][0,0]">${kids.join('')}</node>`;
const view = (s: string, ...kids: string[]) => el('view.View', s, ...kids), text = (s: string) => el('widget.TextView', s), button = (s: string) => el('widget.Button', s);
const results = (...body: string[]) => `<?xml version="1.0"?><hierarchy><node class="android.webkit.WebView" text="samsung repair near me - Google Search" content-desc="">${body.join('')}${text('Web results')}${text('Footer Links')}</node></hierarchy>`;
const lettered = (letter: string, name: string) => view(`${letter}. ${name} Rated 4.8 out of 5 637 reviews for ${name} · Mobile phone repair shop Open`) + text(letter + '.') + text(name);
const pack = (more: boolean) => text('Locations') + lettered('A', 'Harbor Fix') + lettered('B', 'Riverside Phone Repair') + lettered('C', 'Corner Repairs') + (more ? text('More locations') : '');
const noList = { finderShown: false, rankFrom: 'none', rankSource: 'none', localPack: { onPage: false, moreButton: false, opened: false } };

test('a page saved as "no local results" had a map pack: the business gets its place in it', () => {
  const r = run(point({ proxyMeta: noList }), { 'serp.xml': results(pack(true)) }, { target: 'Riverside Phone Repair' });
  assert.deepEqual([r.what, r.data.rankFound, r.data.topCompetitors], [['packs', 'ranks'], 2, ['Harbor Fix', 'Riverside Phone Repair', 'Corner Repairs']]);
  const m = r.data.proxyMeta;
  assert.deepEqual([m.rankFrom, m.rankSource, m.localPack], ['map_pack', 'local_pack_top3', { onPage: true, moreButton: true, opened: false }]);
  assert.deepEqual(packRankReading({ status: 'COMPLETED', rankFound: 2, proxyMeta: m }), { kind: 'ranked', rank: 2 });
});

test('not among the pack\'s three when Google offered more: the rank is unknown, never "not found"', () => {
  const p = point({ proxyMeta: { ...noList, rankFrom: 'ai_overview_list', aiPosition: 3 }, topCompetitors: ['From the answer'] });
  const r = run(p, { 'serp.xml': results(pack(true)) }, { target: 'Somebody Else' });
  assert.deepEqual([r.what, r.data.rankFound, r.data.topCompetitors], [['packs'], undefined, undefined]);
  const m = r.data.proxyMeta;
  assert.deepEqual([m.rankFrom, m.aiPosition, m.packNames], ['ai_overview_list', 3, ['Harbor Fix', 'Riverside Phone Repair', 'Corner Repairs']]);
  assert.deepEqual(packRankReading({ status: 'COMPLETED', rankFound: null, proxyMeta: m, topCompetitors: ['From the answer'] }), { kind: 'unknown' });
  assert.equal(excludeLocalRank(m, null), true, 'and it stays out of the averages');
  // A pack with nothing more to open is the whole list: not in it is a loss.
  const whole = run(point({ proxyMeta: noList }), { 'serp.xml': results(pack(false)) }, { target: 'Somebody Else' });
  assert.deepEqual(packRankReading({ status: 'COMPLETED', rankFound: null, proxyMeta: whole.data.proxyMeta }), { kind: 'outside' });
});

const card = (name: string) => view('', button(`${name} Rated 4.8 out of 5, 2.1K reviews. ·Electronics repair shop Open`), view('', text('Fast screen repairs.')));
const answer = (open: boolean) =>
  view('', view('', view('AI Overview'), view('', view('', text('Two shops near you repair phones, and Corner Repairs also takes walk-ins.')), el('widget.ListView', '', view('', card('Harbor Fix')), view('', card('Riverside Phone Repair'))))))
  + (open ? button('Copy text') + button('Share') : button('Show more AI Overview'));
const unread = (over: Partial<SavedPoint> = {}) =>
  point({
    hasAiOverview: true, rankFound: 2, proxyMeta: { rankSource: 'local_pack_full', aioSources: { status: 'not_watched', capture: { key: 'scans/s1/pin_0_0/abc/aio-capture.json.gz', capture_status: 'unparsed' } } },
    insights: { ...insightsOf(finder), ai: { shown: true, sources: [], named: [], presence: { v: 1, status: 'unparsed' } } } as unknown as PinInsights, ...over,
  });

test('an AI Overview nobody could read is read from the saved page, once, when it was open to its end', () => {
  const r = run(unread(), { 'serp.xml': results(answer(true)) }, { target: 'Riverside Phone Repair' });
  assert.deepEqual(r.what, ['answers']);
  const presence = r.data.insights!.ai.presence!;
  assert.deepEqual([presence.status, presence.featured && 'card_position' in presence.featured && presence.featured.card_position, r.data.targetCitedInAi], ['parsed', 2, true]);
  assert.equal(r.capture!.key, 'scans/s1/pin_0_0/abc/aio-capture.json.gz');
  assert.deepEqual(repaired(r).was, { presence: 'unparsed', cited: false });
  const gone = run(unread(), { 'serp.xml': results(answer(true)) }, { target: 'Somebody Else' });
  assert.deepEqual([gone.data.insights!.ai.presence!.status, gone.data.targetCitedInAi], ['parsed', false]);
  // Folded at "Show more": what was not opened is not known.
  const folded = run(unread(), { 'serp.xml': results(answer(false)) }, { target: 'Riverside Phone Repair' });
  assert.deepEqual([folded.what, folded.capture, folded.data.insights], [[], null, undefined]);
  // Flags not on for customers yet: the point's own reading stays, the flags are there for admins.
  const quiet = reread(unread(), { ...scan, target: 'Riverside Phone Repair' }, files({ 'serp.xml': results(answer(true)) }), { flagsLive: false });
  assert.deepEqual([quiet.data.targetCitedInAi, quiet.data.insights!.ai.presence!.status], [undefined, 'parsed']);
});

test('names saved as number codes read as letters; everything else on the point stays', () => {
  const ins = { ...insightsOf(finder), finder: [{ name: coded(bold('Harbor Fix')) + ' - Uptown', pos: 1, ad: false, miles: 0.4, rating: 5, reviews: 9 }], ads: [{ name: coded(bold('Paid Shop')), where: 'maps' as const }] };
  const r = plainNames([coded(bold('Harbor Fix')) + ' - Uptown', 'Plain & Simple'], ins);
  assert.deepEqual(r.list, ['Harbor Fix - Uptown', 'Plain & Simple']);
  assert.deepEqual(r.insights!.finder, [{ name: 'Harbor Fix - Uptown', pos: 1, ad: false, miles: 0.4, rating: 5, reviews: 9 }]);
  assert.deepEqual([r.insights!.ads, r.insights!.you], [[{ name: 'Paid Shop', where: 'maps' }], ins.you]);
  assert.deepEqual(plainNames(null, null), { list: [], insights: null });
});

test('a scan\'s saved citation rate leaves out the answers nobody could read', () => {
  const pin = (status: string, cited: boolean) => ({ rankFound: 1, hasAiOverview: true, targetCitedInAi: cited, proxyMeta: null, insights: { ai: { presence: { status } } } });
  assert.equal(scanNumbers([pin('parsed', true), pin('parsed', false), pin('unparsed', false), pin('unparsed', false)]).aioCitationRate, 50);
  assert.equal(scanNumbers([pin('unparsed', false), pin('unparsed', false)]).aioCitationRate, null, 'not 0%');
  assert.equal(scanNumbers([{ rankFound: 1, hasAiOverview: true, targetCitedInAi: true, proxyMeta: null }]).aioCitationRate, 100, 'points from before the flags count as they were read');
});
