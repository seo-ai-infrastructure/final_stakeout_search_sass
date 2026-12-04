import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAssumptions, draftMessage, groupProjection, isChain, marketGroup, marketSeeds, projection, adHeavy, clickShare, tradeAssumptions, inPipeline, overviewTotals, looksHuman, pickRecordings, contactPaths, decodeCfEmail, readContacts, prospectCase, prospectKey, prospectRows, readSite, type ProspectPoint } from '../apps/nextjs/src/lib/prospectCore';

const pt = (businesses: string[], ads: [string, string][] = [], finder: [string, number, number][] = []): ProspectPoint => ({ status: 'COMPLETED', businesses, ads: ads.map(([name, where]) => ({ name, where })), finder: finder.map(([name, rating, reviews]) => ({ name, rating, reviews })) });

test('a scan’s businesses become two prospect lists, with ads counted by kind', () => {
  const points: ProspectPoint[] = [];
  for (let i = 0; i < 20; i++)
    points.push(pt(
      ['Our Client Plumbing', 'A', 'B', 'Close Co', i % 2 ? 'True Plumbers & AC' : 'True Plumbers & Ac', 'F', 'G', 'H', 'I', 'J', 'K', 'Far Co'],
      [['Big Spender Inc', 'local_services'], ['Big Spender Inc', 'finder'], ['Big Spender Inc', 'results'], ...(i < 9 ? [['True Plumbers & AC', 'local_services'] as [string, string]] : []), ...(i < 4 ? [['True Plumbers & Ac', 'finder'] as [string, string]] : [])],
      [['Close Co', 4.8, 120 + i], ['True Plumbers & AC', 4.7, 1200]],
    ));
  points.push({ status: 'FAILED', businesses: ['Close Co'] });
  const rows = prospectRows(points, 'Our Client Plumbing LLC');
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(rows.some((r) => /our client/i.test(r.name)), false, 'the scanned business is never a prospect');
  assert.deepEqual([by['Close Co'].points, by['Close Co'].averagePosition, by['Close Co'].list, by['Close Co'].reviews, by['Close Co'].rating], [20, 4, 'contender', 139, 4.8]);
  // Two spellings of one business are one row.
  const tp = rows.filter((r) => r.key === prospectKey('True Plumbers & AC'));
  assert.equal(tp.length, 1);
  assert.deepEqual([tp[0].points, tp[0].averagePosition, tp[0].lsaPoints, tp[0].adPoints, tp[0].list], [20, 5, 9, 4, 'contender']);
  // Paying at every point and never in the results: a spender, with no review count to judge it by.
  assert.deepEqual([by['Big Spender Inc'].points, by['Big Spender Inc'].averagePosition, by['Big Spender Inc'].lsaPoints, by['Big Spender Inc'].adPoints, by['Big Spender Inc'].list, by['Big Spender Inc'].reviews], [0, null, 20, 20, 'spender', null]);
  assert.equal(by['A'].list, null, 'already in the top three: not a prospect');
  assert.equal(by['Far Co'].list, null, 'worse than tenth and not advertising: not a prospect');
  assert.equal(prospectCase(tp[0]), 'contender_ads');
  assert.equal(prospectCase(by['Close Co']), 'contender_organic');
  assert.equal(prospectCase(by['Big Spender Inc']), 'spender');
});

test('chains come from the seed list, and an account’s own tag wins', () => {
  assert.equal(isChain('Roto-Rooter Plumbing & Drain Services'), true);
  assert.equal(isChain('Benjamin Franklin Plumbing'), true);
  assert.equal(isChain('Mr. Rooter Plumbing of Lakeland'), true);
  assert.equal(isChain('Frank Gay Services'), false);
  assert.equal(isChain('Frank Gay Services', true), true, 'tagged by hand');
  assert.equal(isChain('Roto-Rooter Plumbing & Drain Services', false), false, 'untagged by hand');
  assert.equal(isChain('Orkinson Family Pest'), false, 'whole words only');
});

test('the projection is a range, and never without search figures', () => {
  assert.equal(projection({ monthlySearches: null, cpc: 40, averagePosition: 6 }), null);
  const p = projection({ monthlySearches: 880, cpc: 38, averagePosition: 6.9 })!;
  assert.equal(p.searches, 2640);
  for (const k of ['visitsNow', 'visitsTop3', 'extraVisits', 'extraCalls', 'extraJobs', 'extraRevenue', 'adCost'] as const) assert.ok(p[k]!.low <= p[k]!.high, k);
  assert.ok(p.visitsTop3.low > p.visitsNow.high && p.extraVisits.low > 0);
  assert.equal(p.adCost!.high, Math.round(p.extraVisits.high * 38));
  assert.equal(projection({ monthlySearches: 880, cpc: null, averagePosition: 6 })!.adCost, null);
  assert.equal(projection({ monthlySearches: 100, cpc: 10, averagePosition: 2.5 })!.extraVisits.low, 0);
  assert.deepEqual(cleanAssumptions({ callRate: 9, closeRate: 'x', jobValue: -4 }), { callRate: 0.9, closeRate: 0.33, jobValue: 1 });
  assert.ok(projection({ monthlySearches: 880, cpc: 38, averagePosition: 6.9, assumptions: { jobValue: 900 } })!.extraRevenue.high > p.extraRevenue.high);
});

test('the website check reads one page', () => {
  const s = readSite('http://x.com', 'https://www.x.com/', 200, '<meta name="viewport" content="width=device-width"><a href="tel:+18635550100">Call</a><a href="mailto:Office@X.com">mail</a><script>gtag("config", "AW-123")</script>');
  assert.deepEqual([s.reachable, s.https, s.mobileViewport, s.tapToCall, s.email, s.adTags, s.note], [true, true, true, true, 'office@x.com', true, null]);
  const bad = readSite('http://y.com', 'http://y.com', 0, '');
  assert.deepEqual([bad.reachable, bad.https, bad.tapToCall, bad.email, bad.note], [false, false, false, null, 'The site did not answer.']);
  assert.equal(readSite('https://z.com', 'https://z.com', 200, 'logo@2x.png hero').email, null);
});

test('the draft switches wording for the three cases and never names another business', () => {
  const base = { keyword: 'emergency plumber near me', place: 'Lakeland, FL', totalPoints: 64, when: 'on Nov 28', link: 'https://stakeoutsearch.com/prospect/abc', site: null };
  const row = (o: object) => ({ key: 'k', name: 'True Plumbers & AC', points: 16, averagePosition: 6.9, inTop3: 0, rating: 4.8, reviews: 1200, lsaPoints: 0, adPoints: 0, list: 'contender' as const, ...o });
  const p = projection({ monthlySearches: 880, cpc: 38, averagePosition: 6.9 });
  const organic = draftMessage({ ...base, row: row({}), projection: p });
  assert.equal(organic.variant, 'contender_organic');
  assert.match(organic.body, /at 16 of them, on average around 7th, and never in the top three/);
  assert.doesNotMatch(organic.body, /paying for/);
  assert.match(organic.body, /estimates from Google’s own keyword figures, not a promise/);
  const ads = draftMessage({ ...base, row: row({ lsaPoints: 9, adPoints: 4 }), projection: p });
  assert.equal(ads.variant, 'contender_ads');
  assert.match(ads.body, /a Local Services Ad at 9 and a Google Ad at 4 of the spots/);
  const spender = draftMessage({ ...base, row: row({ name: 'Frank Gay Services', points: 0, averagePosition: null, lsaPoints: 36, adPoints: 27, list: 'spender' }), projection: null, link: null });
  assert.equal(spender.variant, 'spender');
  assert.match(spender.body, /did not come up in the local results at any of them/);
  assert.match(spender.subject, /^Frank Gay Services: paying for/);
  assert.doesNotMatch(spender.body, /estimated|full brief/);
  for (const d of [organic, ads, spender]) assert.doesNotMatch(d.subject + d.body, /Stuart/);
  const site = draftMessage({ ...base, row: row({}), projection: null, site: readSite('https://t.com', 'https://t.com', 200, '<meta name="viewport" content="x">') });
  assert.match(site.body, /no tap-to-call link on a phone/);
});

test('the market group takes the most searched and the most expensive, a family once', () => {
  const ideas = [
    { keyword: 'plumber near me', searches: 5400, cpc: 22 }, { keyword: 'plumbers near me', searches: 5400, cpc: 22 }, { keyword: 'plumber lakeland', searches: 1300, cpc: 31 },
    { keyword: 'water heater repair', searches: 880, cpc: 18 }, { keyword: 'slab leak repair', searches: 90, cpc: 74 }, { keyword: 'sewer line replacement', searches: 70, cpc: 66 },
    { keyword: 'rare thing', searches: 5, cpc: 300 }, { keyword: 'unpriced', searches: 400, cpc: null },
  ];
  const g = marketGroup({ keyword: 'emergency plumber near me', searches: 260, cpc: null }, ideas, 2);
  assert.deepEqual(g.map((k) => [k.keyword, k.why]), [['emergency plumber near me', 'scanned'], ['plumber near me', 'most searched'], ['plumber lakeland', 'most searched'], ['slab leak repair', 'highest cost'], ['sewer line replacement', 'highest cost']]);
  assert.equal(g.some((k) => k.keyword === 'plumbers near me'), false, 'the same figures twice are one family');
  assert.equal(g.some((k) => k.keyword === 'rare thing'), false, 'too few searches to count');
  assert.deepEqual(marketSeeds('Emergency plumber near me').slice(0, 4), ['emergency plumber near me', 'plumber', 'plumber near me', 'best plumber']);
  assert.deepEqual(marketSeeds('best roofing contractor in lakeland fl').slice(0, 2), ['best roofing contractor in lakeland fl', 'roofing contractor']);
  assert.deepEqual(marketSeeds('dentist'), ['dentist', 'dentist near me', 'dental office', 'best dentist']);
  assert.deepEqual(marketSeeds('window installation tucson', 'Tucson'), ['window installation tucson', 'window installation', 'window installation near me', 'window replacement', 'best window installation']);
  assert.deepEqual(marketSeeds('car accident lawyer', 'Centerport'), ['car accident lawyer', 'car accident lawyer near me', 'car accident attorney', 'best car accident lawyer']);
  const p = groupProjection({ keywords: g, averagePosition: 6.4 })!;
  assert.equal(p.searches, 18264, 'the largest in full, the others at 40%: (5400 + 0.4 * (260 + 1300 + 90 + 70)) * 3');
  const alone = projection({ monthlySearches: 260, cpc: null, averagePosition: 6.4 })!;
  assert.ok(p.extraVisits.high > alone.extraVisits.high && p.adCost !== null && p.adCost.low <= p.adCost.high);
  assert.equal(groupProjection({ keywords: [], averagePosition: 6 }), null);
  assert.deepEqual(marketGroup(null, []), []);
});

test('a site gives up its contacts: hidden emails, structured data, social pages, a form', () => {
  // Cloudflare's own encoding of "mike@trueplumbers.com" with key 0x2a.
  const hex = '2a' + [...'mike@trueplumbers.com'].map((c) => (c.charCodeAt(0) ^ 0x2a).toString(16).padStart(2, '0')).join('');
  assert.equal(decodeCfEmail(hex), 'mike@trueplumbers.com');
  const home = `<a class="__cf_email__" data-cfemail="${hex}">[email protected]</a> <img src="logo@2x.png"> <script type="application/ld+json">{"@type":"Plumber","email":"Office@TruePlumbers.com"}</script>
    <a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a><a href="https://www.facebook.com/trueplumbers/">fb</a><a href="https://instagram.com/trueplumbers">ig</a><a href="tel:+1 (863) 555-0100">call</a> errors@o123.ingest.sentry.io`;
  const contact = '<form action="/send"><input type="email" name="email"><textarea name="message"></textarea></form> Questions? trueplumbersfl@gmail.com.';
  const c = readContacts([{ url: 'https://www.trueplumbers.com/', html: home }, { url: 'https://www.trueplumbers.com/contact-us', html: contact }, { url: 'https://www.trueplumbers.com/about', html: '' }], 'https://www.trueplumbers.com/');
  assert.deepEqual(c.emails, ['mike@trueplumbers.com', 'office@trueplumbers.com', 'trueplumbersfl@gmail.com'], 'own domain first, junk and image names left out');
  assert.equal(c.facebook, 'https://www.facebook.com/trueplumbers');
  assert.equal(c.instagram, 'https://instagram.com/trueplumbers');
  assert.equal(c.phone, '+1 (863) 555-0100');
  assert.equal(c.contactForm, 'https://www.trueplumbers.com/contact-us');
  assert.deepEqual(readContacts([{ url: 'https://x.com/', html: 'nothing here' }], 'https://x.com/'), { emails: [], facebook: null, instagram: null, contactForm: null, phone: null });
  const paths = contactPaths('https://www.x.com/', '<a href="/get-in-touch/">Contact</a><a href="https://other.com/contact">x</a><a href="/about-us.html#team">About</a><a href="/services">s</a>');
  assert.deepEqual(paths.slice(0, 2), ['https://www.x.com/get-in-touch/', 'https://www.x.com/about-us.html']);
  assert.ok(paths.includes('https://www.x.com/privacy-policy') && paths.length <= 7 && !paths.some((p) => p.includes('other.com')));
  const s = readSite('https://x.com', 'https://x.com/', 200, '<a href="mailto:Hi@X.com?subject=a">m</a>', [{ url: 'https://x.com/contact', html: 'second@x.com' }]);
  assert.deepEqual([s.email, s.emails, s.pagesRead], ['hi@x.com', ['hi@x.com', 'second@x.com'], 2]);
});

test('Prospect Briefs are sold in five packs, a dollar each down to 60 cents, and say so when paid', async () => {
  const { PROSPECT_BRIEF_PACKS, itemByKey, itemsFor, paidMessage } = await import('../apps/nextjs/src/lib/pricing');
  assert.deepEqual(PROSPECT_BRIEF_PACKS.map((p) => [p.key, p.prospectBriefs, p.cents, p.credits]), [['pbriefs-25', 25, 2500, 0], ['pbriefs-50', 50, 4500, 0], ['pbriefs-100', 100, 8000, 0], ['pbriefs-500', 500, 35000, 0], ['pbriefs-1000', 1000, 60000, 0]]);
  assert.equal(itemByKey('pbriefs-1000')?.name, '1,000 Prospect Briefs');
  assert.match(itemByKey('pbriefs-1000')?.blurb ?? '', /^\$0\.60 each\./);
  assert.match(itemByKey('pbriefs-25')?.blurb ?? '', /^\$1\.00 each\./);
  assert.equal(PROSPECT_BRIEF_PACKS.some((p) => /credit/i.test(p.name + p.blurb)), false);
  // Not on the general price list: they are bought from the Prospects page.
  assert.equal(itemsFor({ newPlans: true, plan: true }).some((i) => i.prospectBriefs), false);
  assert.equal(itemByKey('briefs-1')?.cents, 900, 'Revenue Reports are untouched');
  assert.equal(itemByKey('briefs-5')?.cents, 3500);
  assert.equal(paidMessage({ item: 'pbriefs-50', prospectBriefs: 50 }), 'Payment received: 50 Prospect Briefs added. They never expire.');
});

test('a prospect is shown its best search and its worst, from recorded points only', () => {
  const pin = (id: string, rank: number | null, o: { done?: boolean; recorded?: boolean } = {}) => ({ id, rank, done: o.done ?? true, recorded: o.recorded ?? true, city: 'Lakeland' });
  assert.deepEqual(pickRecordings([pin('a', 6), pin('b', 2), pin('c', null), pin('d', 9), pin('e', 1, { recorded: false })]).map((r) => [r.pinId, r.kind, r.rank]), [['b', 'best', 2], ['c', 'worst', null]], 'left out of the results is the worst there is');
  assert.deepEqual(pickRecordings([pin('a', 6), pin('b', 2), pin('d', 9)]).map((r) => [r.pinId, r.kind]), [['b', 'best'], ['d', 'worst']]);
  assert.deepEqual(pickRecordings([pin('a', 4), pin('b', 4)]).map((r) => r.pinId), ['a'], 'the same position twice is one recording');
  assert.deepEqual(pickRecordings([pin('a', null), pin('b', null)]).map((r) => [r.pinId, r.kind]), [['a', 'worst']]);
  assert.deepEqual(pickRecordings([pin('a', 3, { done: false }), pin('b', 5, { recorded: false })]), []);
  assert.equal(looksHuman('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'), true);
  for (const ua of [null, '', 'Slackbot-LinkExpanding 1.0', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'curl/8.4.0', 'Mozilla/5.0 GoogleImageProxy', 'WhatsApp/2.23']) assert.equal(looksHuman(ua), false, String(ua));
});

test('the dashboard counts each prospect once at every stage it has reached', () => {
  const p = (status: string, opens = 0, reads = 0, plays = 0, hasEmail = true) => ({ status, opens, reads, plays, hasEmail });
  const t = overviewTotals([p('unlocked'), p('unlocked', 2, 1, 0, false), p('contacted', 3, 1, 2), p('contacted'), p('replied', 1), p('won', 4, 2, 1), p('skip')]);
  assert.deepEqual(t, { unlocked: 7, withEmail: 6, contacted: 4, opened: 4, read: 3, watched: 2, replied: 2, won: 1, skipped: 1, views: 10, plays: 3 });
  assert.deepEqual(overviewTotals([]), { unlocked: 0, withEmail: 0, contacted: 0, opened: 0, read: 0, watched: 0, replied: 0, won: 0, skipped: 0, views: 0, plays: 0 });
});

test('the pipeline views: warm is opened or watched with no reply yet', () => {
  const p = (status: string, opens = 0, plays = 0) => ({ status, opens, plays });
  const all = [p('unlocked'), p('unlocked', 1), p('contacted', 2, 1), p('contacted'), p('replied', 3, 1), p('won', 1), p('skip', 1)];
  const n = (f: Parameters<typeof inPipeline>[1]) => all.filter((x) => inPipeline(x, f)).length;
  assert.deepEqual([n('all'), n('hot'), n('watched'), n('not_sent'), n('contacted'), n('replied')], [7, 2, 2, 2, 4, 2]);
});

test('searches with no price are one family only when they are the same words', () => {
  // A small market: everything rounds to the same figure and nothing is priced. They are still different searches.
  const ideas = ['personal injury lawyer', 'car accident attorney', 'injury lawyers', 'lawyer personal injury', 'personal injury lawyers', 'truck accident lawyer'].map((keyword) => ({ keyword, searches: 40, cpc: null }));
  const g = marketGroup({ keyword: 'car accident lawyer', searches: 40, cpc: null }, ideas, 5);
  assert.deepEqual(g.map((k) => k.keyword), ['car accident lawyer', 'personal injury lawyer', 'car accident attorney', 'injury lawyers', 'truck accident lawyer']);
  assert.equal(tradeAssumptions('Car Accident Lawyer').jobValue, 5000);
  assert.equal(tradeAssumptions('emergency plumber near me').jobValue, 450);
  assert.equal(tradeAssumptions('window replacement tucson').jobValue, 6000);
});

test('related searches are counted at 40% beside the largest, and ad-heavy trades get half the click share', () => {
  const kws = [{ keyword: 'a', searches: 1000, cpc: 10, why: 'scanned' as const }, { keyword: 'b', searches: 500, cpc: 10, why: 'most searched' as const }, { keyword: 'c', searches: 500, cpc: null, why: 'most searched' as const }];
  const g = groupProjection({ keywords: kws, averagePosition: 8 })!;
  assert.equal(g.searches, (1000 + 200 + 200) * 3);
  assert.equal(g.overlap, 0.4);
  assert.deepEqual(clickShare(2), { low: 0.07, high: 0.12 });
  assert.deepEqual(clickShare(2, true), { low: 0.03, high: 0.06 });
  assert.deepEqual([adHeavy('car accident lawyer'), adHeavy('emergency plumber near me'), adHeavy('window replacement tucson'), adHeavy('dentist')], [true, true, false, false]);
  const heavy = groupProjection({ keywords: kws, averagePosition: 8, adHeavy: true })!;
  assert.deepEqual(heavy.topShare, { low: 0.03, high: 0.06 });
  assert.ok(heavy.visitsTop3.high < g.visitsTop3.high && heavy.visitsTop3.high === Math.round(3000 * 0.06) + 2 * Math.round(600 * 0.06));
});
