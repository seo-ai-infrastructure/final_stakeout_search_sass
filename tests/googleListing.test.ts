import test from 'node:test';
import assert from 'node:assert/strict';
import { areasOf, idFor, otherListingRanks, type Bare, type IdPlace } from '../packages/core/googleListing';

const HOME = { lat: 40.75, lng: -74.05 };
/** So many kilometres north of home. */
const north = (kms: number) => ({ lat: HOME.lat + kms / 111.2, lng: HOME.lng });
const place = (over: Partial<IdPlace> = {}): IdPlace => ({ name: 'Acme Repair', kgmid: '/g/main', saved: true, ...HOME, ...over });

test('a scan started with only a name gets the ID its account has for that business there', () => {
  assert.equal(idFor({ name: 'Acme Repair', ...HOME }, [place()]), '/g/main');
  // Typed a little differently, and centred on another suburb.
  assert.equal(idFor({ name: 'ACME Repair, LLC', ...north(12) }, [place()]), '/g/main');
  // An earlier scan of it that carries the ID does as well as a saved business.
  assert.equal(idFor({ name: 'Acme Repair', ...HOME }, [place({ saved: false })]), '/g/main');
  assert.equal(idFor({ name: 'Acme Repair', ...HOME }, []), null);
  assert.equal(idFor({ name: 'Acme Roofing', ...HOME }, [place()]), null, 'another business');
  assert.equal(idFor({ name: 'Acme Repair', ...north(60) }, [place()]), null, 'another area: it may be another office');
});

test('of several offices with one name, only the one the scan is centred on', () => {
  const offices = [place(), place({ kgmid: '/g/east', ...north(17) }), place({ kgmid: '/g/west', ...north(-20), saved: false })];
  assert.equal(idFor({ name: 'Acme Repair', ...north(17.3) }, offices), '/g/east');
  assert.equal(idFor({ name: 'Acme Repair', ...HOME }, offices), '/g/main');
  assert.equal(idFor({ name: 'Acme Repair', ...north(9) }, offices), null, 'between two of them: not known which');
  assert.equal(idFor({ name: 'Acme Repair', ...HOME }, [place(), place({ kgmid: '/g/second' })]), null, 'two IDs at one address');
});

test('a business saved without an ID where another office has one', () => {
  const bare = place({ kgmid: null, ...north(15) });
  assert.equal(idFor({ name: 'Acme Repair', ...north(15) }, [place(), bare]), null, 'the scan is about the one without');
  assert.equal(idFor({ name: 'Acme Repair', ...HOME }, [place(), bare]), '/g/main');
  assert.equal(idFor({ name: 'Acme Repair', ...HOME }, [place(), place({ kgmid: null })]), '/g/main', 'the same business saved twice');
});

test('saved businesses and scans of one name are put together by area', () => {
  let n = 0;
  const bare = (saved: boolean, spot: { lat: number; lng: number }): Bare => ({ id: 'b' + ++n, userId: 'u', name: 'Acme Repair', saved, at: n, place: '', website: null, ...spot });
  const ids = (areas: Bare[][]) => areas.map((a) => a.map((i) => i.id));
  // A scan belongs to the saved business it was made around.
  assert.deepEqual(ids(areasOf([bare(false, north(5)), bare(true, HOME), bare(false, HOME)])), [['b2', 'b3', 'b1']]);
  // Two areas that are both scanned are two offices.
  assert.deepEqual(ids(areasOf([bare(true, HOME), bare(false, HOME), bare(false, north(70))])), [['b4', 'b5'], ['b6']]);
  // Saved with the form's default town, and only ever scanned somewhere else: one business.
  assert.deepEqual(ids(areasOf([bare(true, HOME), bare(false, north(900)), bare(false, north(901))])), [['b7', 'b9', 'b8']]);
});

const finder = (names: string[]) => names.map((name, i) => ({ name, ad: false, pos: i + 1, miles: i + 0.5 }));
const point = (id: string, names: string[], rankFound: number | null, over: Record<string, unknown> = {}) => ({
  id, rankFound, topCompetitors: names, proxyMeta: { kept: id }, insights: { v: 1, finder: finder(names), you: { pos: rankFound, miles: 1 }, adsAboveYou: 0 }, ...over,
});

test('on a scan of one listing, another shop of the business is not its rank', () => {
  const shop = 'Acme Repair - Uptown';
  const seen = point('seen', ['Other', 'Acme Repair', shop], 2);
  const pack = point('pack', [shop, 'Other', 'ACME REPAIR'], 1, { proxyMeta: { finderShown: false, rankFrom: 'map_pack' }, insights: null });
  const absent = point('absent', ['Other', shop, 'Third'], 2);
  const withAd = point('ad', [shop, 'Acme Repair'], 1, { insights: { v: 1, finder: [{ name: 'Paid', ad: true, pos: null }, ...finder([shop, 'Acme Repair'])], you: { pos: 1, miles: 0.5 }, adsAboveYou: 1 } });
  const fixes = new Map(otherListingRanks([seen, pack, absent, withAd], 'Acme Repair').map((f) => [f.id, f.data as Record<string, any>]));
  assert.deepEqual([...fixes.keys()], ['pack', 'absent', 'ad'], 'a point already ranked on the listing is left alone');
  assert.equal(fixes.get('pack')!.rankFound, 3);
  assert.equal('insights' in fixes.get('pack')!, false);
  assert.equal(fixes.get('absent')!.rankFound, null, 'the listing is not on that page');
  assert.deepEqual([fixes.get('absent')!.insights.you, fixes.get('absent')!.insights.adsAboveYou], [{ pos: null, miles: null }, null]);
  assert.deepEqual([fixes.get('ad')!.rankFound, fixes.get('ad')!.insights.you, fixes.get('ad')!.insights.adsAboveYou], [2, { pos: 2, miles: 1.5 }, 1]);
  assert.deepEqual(fixes.get('absent')!.proxyMeta, { kept: 'absent', otherListing: { name: shop, rank: 2 } }, 'what stood in for it stays on record');
});

test('Google may write the listing longer than it was typed: without the exact name on the scan nothing moves', () => {
  const long = 'Acme Repair - Phones and Tablets';
  assert.deepEqual(otherListingRanks([point('a', ['Other', long], 2), point('b', [long], 1)], 'Acme Repair'), []);
});

test('a page with no list of local results is left as it is', () => {
  const shop = 'Acme Repair - Uptown', seen = point('seen', ['Acme Repair'], 1);
  assert.deepEqual(otherListingRanks([seen, point('box', [shop], 1, { proxyMeta: { finderShown: false, rankFrom: 'single_business' } })], 'Acme Repair'), []);
  assert.deepEqual(otherListingRanks([seen, point('ai', [shop], 1, { proxyMeta: { finderShown: false, rankFrom: 'ai_overview_list' } })], 'Acme Repair'), []);
  assert.deepEqual(otherListingRanks([seen, point('none', ['Other'], null)], 'Acme Repair'), []);
});
