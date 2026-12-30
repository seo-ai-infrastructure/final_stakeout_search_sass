import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlace, listElsewhere, namedInSearch, placeOf } from '../packages/core/placeCheck';
import { describeFixes, mobileChromeLocationProof } from '../packages/core/locationProof';
import { kindLabel } from '../packages/core/runLog';

const mead = { lat: 40.217, lng: -105.047, city: 'Mead', stateCode: 'CO', zips: ['80542'] };
const erie = { lat: 40.072, lng: -105.047 };
const device = ' - From your device';

test('a line left over from the phone’s last search is caught, at the bottom or at the top', () => {
  const r = checkPlace(mead, { top: 'Longmont, CO 80504', bottom: 'Erie, Colorado' + device }, erie);
  assert.deepEqual([r.verdict, r.line], ['leftover', 'Erie, Colorado' + device]);
  assert.equal(checkPlace(mead, { top: 'Erie, CO', bottom: '80504, Colorado' + device }, erie).verdict, 'leftover');
  assert.equal(checkPlace(mead, { top: 'Erie, CO', bottom: 'Erie, Colorado' + device }, erie).verdict, 'elsewhere');
});

test('neighbouring towns are normal, wherever the phone was before', () => {
  for (const line of ['Longmont, CO 80504', 'Mead, CO', 'Platteville, CO 80651', 'Firestone, CO', 'Hilltop Village, Longmont, CO'])
    for (const before of [null, erie, { lat: 40.2, lng: -105.1 }, { lat: 28, lng: -82 }])
      assert.equal(checkPlace(mead, { top: line, bottom: line + device }, before).verdict, 'ok', line);
  // The previous point's town, when this point is in it or beside it.
  assert.equal(checkPlace(erie, { top: 'Erie, CO', bottom: 'Erie, Colorado' + device }, { lat: 40.03, lng: -105.05 }).verdict, 'ok');
});

test('far ZIP centres, shared names and the point’s own ZIP are not mismatches', () => {
  const vegas = { lat: 36.33, lng: -115.3, city: 'Las Vegas', stateCode: 'NV', zips: ['89166'] };
  assert.equal(checkPlace(vegas, { top: 'Las Vegas, NV', bottom: '89161, Nevada' + device }).verdict, 'ok');
  const redding = { lat: 40.587, lng: -122.39, city: 'Redding', stateCode: 'CA', zips: ['96003'] };
  assert.equal(checkPlace(redding, { top: 'Columbia, Redding, CA', bottom: 'Columbia, California' + device }).verdict, 'ok');
  const dc = { lat: 38.93, lng: -77.1, city: 'Washington', stateCode: 'DC', zips: ['20016'] };
  assert.equal(checkPlace(dc, { top: 'Palisades, Washington', bottom: 'Palisades, Washington, DC' + device }).verdict, 'ok');
  assert.equal(checkPlace({ ...mead, zips: ['80542', '89161'] }, { bottom: '89161, Nevada' + device }).verdict, 'ok');
});

test('another state or a far town is refused; an unknown place says nothing', () => {
  assert.equal(checkPlace(mead, { top: 'Orlando, FL', bottom: 'Mead, Colorado' + device }).verdict, 'leftover');
  assert.equal(checkPlace(mead, { bottom: 'Orlando, Florida' + device }).verdict, 'elsewhere');
  assert.equal(checkPlace(mead, { top: 'Pueblo, CO' }).verdict, 'elsewhere');
  assert.equal(checkPlace(mead, { top: 'Nowhere At All, CO', bottom: 'From your device' }).verdict, 'ok');
  assert.equal(checkPlace(mead, {}).verdict, 'ok');
  assert.equal(placeOf('Longmont, CO 80504 (top of the results)')?.zip, '80504');
  assert.equal(kindLabel('LOCATION_OTHER_PLACE'), 'Google named a place away from the point');
});

test('a refused point says how far and how old Android’s positions were', () => {
  const meta = ['gps_capture_start_elapsed_ms=1000000', 'gps_search_started_elapsed_ms=1050000', 'gps_search_fix=last location=Location[fused 40.217000,-105.047000 hAcc=20.0 et=+15m0s0ms]'].join('\n');
  assert.equal(describeFixes(mead, meta), 'at the keyword fused: 0 m from the point, 150 s old, taken 100 s before the run, ±20 m');
  assert.equal(describeFixes(mead, ''), 'no position in the run');
});

test('a position older than two minutes is refused, even on the point', () => {
  const line = '80504, Colorado' + device;
  const meta = (at: string) => ['location_refreshed=0', 'gps_capture_start_elapsed_ms=1000000', 'gps_observed_elapsed_ms=1090000', `gps_fix=last location=Location[fused 40.217000,-105.047000 hAcc=20.0 et=${at}]`].join('\n');
  const r = mobileChromeLocationProof(mead, line, meta('+15m0s0ms'), null, true);
  assert.deepEqual([r.ok, !r.ok && r.reason], [false, 'LOCATION_GPS_STALE']);
});

test('a full list made of far-away towns is another place’s list', () => {
  const secaucus = { lat: 40.7646, lng: -74.0848 };
  const row = (town: string, mi: string) => `Mobile phone repair shop Open · Closes 7 PM · ${town} · ${mi} mi 15+ years in business`;
  const colorado = [row('Longmont, CO', '4.7'), row('Longmont, CO', '5.5'), row('Westminster, CO', '20'), 'Repair shop Open · 10 Main St · 3 mi'];
  assert.deepEqual(listElsewhere(secaucus, colorado), { town: 'Longmont, CO', km: listElsewhere(secaucus, colorado)!.km, named: 3 });
  assert.ok(listElsewhere(secaucus, colorado)!.km > 2000);
  assert.equal(listElsewhere(mead, colorado), null, 'the same list, at a Colorado point');
  // One local town is enough, two named towns are too few, and streets alone say nothing.
  assert.equal(listElsewhere(secaucus, [...colorado, row('Union City, NJ', '3')]), null);
  assert.equal(listElsewhere(secaucus, colorado.slice(1)), null);
  assert.equal(listElsewhere(secaucus, ['Repair shop Open · 10 Main St · 3 mi', null, undefined]), null);
});

test('a town named in the search is what Google puts at the top, wherever the phone is', () => {
  const lines = { top: 'Erie, CO', bottom: '80504, Colorado' + device };
  // The phone's last search was in Erie too: without the keyword this reads as a leftover.
  assert.equal(checkPlace(mead, lines, erie, 'plumber near me').verdict, 'leftover');
  for (const keyword of ['plumber erie', 'erie plumber erie', 'Plumber in Erie, CO'])
    assert.equal(checkPlace(mead, lines, erie, keyword).verdict, 'ok', keyword);
  // A bottom line whose place we don't know no longer turns it into another place's search.
  assert.equal(checkPlace(mead, { top: 'Erie, CO', bottom: 'Nowhere Township, Colorado' + device }, erie, 'plumber erie').verdict, 'ok');
});

test('the phone’s own line is still checked when the search names a town', () => {
  assert.equal(checkPlace(mead, { top: 'Erie, CO', bottom: 'Erie, Colorado' + device }, erie, 'plumber erie').verdict, 'elsewhere');
  assert.equal(checkPlace(mead, { top: 'Erie, CO', bottom: 'Orlando, Florida' + device }, null, 'plumber erie').verdict, 'elsewhere');
  // Another town than the one searched for is still a leftover.
  assert.equal(checkPlace(mead, { top: 'Erie, CO', bottom: 'Mead, Colorado' + device }, erie, 'plumber longmont').verdict, 'leftover');
});

test('a town is matched by whole words, in the usual spellings', () => {
  assert.ok(namedInSearch('St. Louis, MO', 'roofer saint louis'));
  assert.ok(namedInSearch('Downtown, Fort Worth, TX', 'ft worth movers'));
  assert.ok(namedInSearch('Erie, CO 80516', 'plumber 80516'));
  assert.equal(namedInSearch('Erie, CO', 'lake eriesque tours'), false);
  assert.equal(namedInSearch('Market District, Erie, CO', 'market district cafe'), false);
  assert.equal(namedInSearch('Erie, CO', null), false);
});

test('a full list for a far town is right when the search asked for it', () => {
  const secaucus = { lat: 40.7646, lng: -74.0848 };
  const rows = ['Longmont, CO', 'Longmont, CO', 'Mead, CO'].map((t) => `Repair shop Open · ${t} · 4 mi`);
  assert.equal(listElsewhere(secaucus, rows, 'phone repair longmont'), null);
  assert.ok(listElsewhere(secaucus, rows, 'phone repair near me'));
});
