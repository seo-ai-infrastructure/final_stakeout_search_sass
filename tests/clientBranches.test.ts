import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { branchReader, clientName, listingKeys, type NamedListing } from '../packages/core/clientNames';
import { scanPlace } from '../packages/core/grid';
import { belongsToForecastMarket, type ForecastScopeScan } from '../packages/core/clientKeywordForecastScope';

const scan = (targetBusiness: string, targetKgmid: string | null = null): NamedListing => ({ targetBusiness, targetKgmid });
const same = (a: NamedListing, b: NamedListing, others: NamedListing[] = []) => { const key = listingKeys([a, b, ...others]); return key(a) === key(b); };

test('two branches are two listings, with or without Google IDs', () => {
  assert.equal(same(scan('Acme Plumbing Heating and Electric'), scan('Acme Plumbing, Heating & AC Repair')), false);
  assert.equal(same(scan('Acme Repair', '/g/1'), scan('Acme Repair', '/g/2')), false, 'one name, two places');
  assert.equal(same(scan('Acme Repair'), scan('Acme Repair - Uptown')), false);
});

test('one listing stays one: by its Google ID, or by the same words', () => {
  assert.equal(same(scan('Acme Repair', '/g/1'), scan('Acme Repair and Service', '/g/1')), true, 'renamed on Google');
  assert.equal(same(scan('Example Guard Security Springfield'), scan('Springfield Security Example Guard', '/g/1')), true, 'typed in another order, before it had its ID');
  assert.equal(same(scan('ACME  Repair, LLC'), scan('Acme Repair')), true);
  // An older scan without an ID, when its name belongs to two listings, is given to neither.
  const key = listingKeys([scan('Acme', '/g/1'), scan('Acme', '/g/2'), scan('Acme')]);
  assert.equal(new Set([key(scan('Acme', '/g/1')), key(scan('Acme', '/g/2')), key(scan('Acme'))]).size, 3);
});

test('a merge files two branches under one client and keeps them apart', () => {
  const merges = { 'acme heating & ac repair': 'Acme Plumbing and Electric' };
  const known = [scan('Acme Plumbing and Electric'), scan('Acme Heating & AC Repair')], of = branchReader(known, merges);
  assert.deepEqual(known.map((s) => clientName(s.targetBusiness, merges)), ['Acme Plumbing and Electric', 'Acme Plumbing and Electric']);
  assert.notEqual(of(known[0]).key, of(known[1]).key);
  assert.deepEqual(known.map((s) => of(s).name), ['Acme Plumbing and Electric', 'Acme Heating & AC Repair']);
  // The same listing under an old spelling goes by the client's name.
  const old = [scan('Acme Repairs', '/g/1'), scan('Acme Repair', '/g/1')];
  assert.deepEqual(old.map((s) => branchReader(old, { 'acme repairs': 'Acme Repair' })(s).name), ['Acme Repair', 'Acme Repair']);
});

test('a merged branch never enters the other one’s forecast', () => {
  const anchor: ForecastScopeScan = { id: 'a', userId: 'owner', keyword: 'plumber', targetBusiness: 'Acme Plumbing and Electric', targetKgmid: null, targetType: 'mobile_chrome', network: 'mobile',
    centerLat: 40, centerLng: -73, gridSize: 5, spacingKm: 1.6, status: 'COMPLETED', totalPins: 25, completedPins: 25, failedPins: 0, completedAt: new Date('2026-12-01T00:00:00Z') };
  const merges = { 'acme heating & ac repair': 'Acme Plumbing and Electric', 'acme plumbing': 'Acme Plumbing and Electric' };
  const joins = (change: Partial<ForecastScopeScan>, from: Partial<ForecastScopeScan> = {}) => belongsToForecastMarket({ ...anchor, ...change }, { ...anchor, ...from }, 'owner', merges, { windowDays: 0 }, new Date('2026-12-24T00:00:00Z'));
  assert.equal(joins({}), true);
  assert.equal(joins({ targetBusiness: 'Acme Heating & AC Repair' }), false);
  assert.equal(joins({ targetBusiness: 'Acme Plumbing', targetKgmid: '/g/1' }, { targetKgmid: '/g/1' }), true);
  assert.equal(joins({ targetKgmid: '/g/2' }, { targetKgmid: '/g/1' }), false);
});

test('the Scans page keeps one card per keyword and branch', () => {
  const page = readFileSync(new URL('../apps/nextjs/src/app/(dashboard)/scans/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /clientKey\(s\.keyword\) \+ '\\u0000' \+ s\.branch\.key/);
  assert.match(page, /stay counted separately/);
});

test('two branches in one city are labelled by their ZIP code', () => {
  const at = (centerLat: number, centerLng: number) => scanPlace({ city: 'Las Vegas', stateCode: 'NV', centerLat, centerLng });
  assert.match(at(36.1086, -115.18), /^Las Vegas, NV \d{5}$/);
  assert.notEqual(at(36.1086, -115.18), at(36.2623, -115.2093));
});

test('only branches that share a name need their place, and the lists look it up once for each', () => {
  const known = [scan('Acme', '/g/1'), scan('Acme', '/g/2'), scan('Other')], of = branchReader(known, {});
  assert.deepEqual(known.map((s) => of(s).shared), [true, true, false]);
  assert.equal(branchReader([scan('Acme', '/g/1'), scan('Acme')], {})(scan('Acme')).shared, false, 'one branch, scanned before and after it had its ID');
  for (const file of ['../apps/nextjs/src/app/api/scans/route.ts', '../packages/core/clientKeywordForecastStore.ts']) {
    const code = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(code, /shared && !places\.has\([\w.]+\)\) places\.set\([\w.]+, scanPlace\(scan\)\)/);
    assert.equal(code.match(/scanPlace\(/g)?.length, 1, file);
  }
});
