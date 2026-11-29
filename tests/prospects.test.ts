import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAssumptions, draftMessage, isChain, projection, prospectCase, prospectKey, prospectRows, readSite, type ProspectPoint } from '../apps/nextjs/src/lib/prospectCore';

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
  assert.doesNotMatch(spender.body, /estimated|map of where/);
  for (const d of [organic, ads, spender]) assert.doesNotMatch(d.subject + d.body, /Stuart/);
  const site = draftMessage({ ...base, row: row({}), projection: null, site: readSite('https://t.com', 'https://t.com', 200, '<meta name="viewport" content="x">') });
  assert.match(site.body, /no tap-to-call link on a phone/);
});
