import * as ukPlaces from '../packages/core/ukPlaces';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import * as inventory from '../packages/core/mobileInventory';
import * as targets from '../packages/core/mobileTargets';
import * as wait from '../packages/core/proxyWait';
import * as gate from '../packages/core/proxyGate';
import * as vm from '../packages/core/voidmob';
import { regionMatchesState } from '../packages/core/proxySeller';
import * as hubs from '../apps/worker/src/voidmobHub';
import * as waterPoint from '../apps/worker/src/waterPoint';
import { inventoryReader } from '../apps/worker/src/voidmobInventory';

const tm = (n: number) => ({ name: 'T-Mobile USA', asn: 21928, isp_ids: [76506], available_nodes: n });
const city = (name: string, n: number, carriers: object[] = [tm(n)]) => ({ name, available_nodes: n, carriers });
const tree = {
  success: true,
  data: {
    country: 'us', updated_at: '2026-12-24T17:00:00.000Z', available_nodes: 52000,
    regions: [
      { name: 'New York', sd_id: 1906, available_nodes: 3100, cities: [city('New York City', 1200), city('Albany', 40), city('Rochester', 60)] },
      { name: 'New Jersey', sd_id: 1905, available_nodes: 300, cities: [city('Jersey City', 4), city('Newark', 30), city('Trenton', 12, [{ name: 'Comcast', asn: 7922, available_nodes: 12 }])] },
      { name: 'Massachusetts', sd_id: 1888, available_nodes: 700, cities: [city('Boston', 300), city('Springfield', 20)] },
      { name: 'New Hampshire', sd_id: 1904, available_nodes: 3, cities: [city('Manchester', 3)] },
      { name: 'Illinois', sd_id: 1880, available_nodes: 900, cities: [city('Springfield', 9)] },
    ],
    carriers: [tm(11000), { name: 'Verizon Home', asn: 6167, available_nodes: 300 }, { name: 'Verizon', asn: 6167, available_nodes: 2800 },
      { name: 'Tiny', asn: 398378, available_nodes: 4 }, { name: 'Comcast', asn: 7922, available_nodes: 900 }],
  },
};
const live = inventory.parseInventory(tree)!;
const jerseyCity = { lat: 40.75015, lng: -74.046597, stateCode: 'NJ' };
const manchester = { lat: 42.9956, lng: -71.4548, stateCode: 'NH' };
const places = (plan: { rung: string; place: string }[]) => plan.map((t) => t.place);

test('thin and non-mobile supply never becomes a target', () => {
  assert.ok(!live.cities.some((c) => ['Jersey City', 'Manchester', 'Trenton'].includes(c.name)));
  // One network under two names is one carrier; under five phones, or not a mobile network, none.
  assert.deepEqual(live.carriers, [{ asn: 21928, phones: 11000 }, { asn: 6167, phones: 3100 }]);
  for (const bad of [null, {}, { success: false, data: tree.data }, { success: true, data: { regions: [], carriers: [] } }]) assert.equal(inventory.parseInventory(bad), null);
});

test('the closest live city wins whatever its state, then the state, then the carriers', () => {
  const nj = inventory.planLive(jerseyCity, live, { carriers: 'customer' });
  assert.deepEqual(places(nj), ['New York City, NY', 'Newark, NJ', 'NJ', 'US AS21928', 'US AS6167']);
  assert.equal(nj[0].targetDistanceKm, 5);
  // New Hampshire has three phones in all: straight to Boston, and no request for the state.
  const nh = inventory.planLive(manchester, live, { carriers: 'customer' });
  assert.equal(nh[0].place, 'Boston, MA');
  assert.ok(!nh.some((t) => t.rung === 'MOBILE_STATE_FALLBACK'));
  assert.deepEqual(places(inventory.planLive(jerseyCity, live, { crossState: false })), ['Newark, NJ', 'NJ']);
  assert.ok(!inventory.planLive(jerseyCity, live).some((t) => t.rung === 'MOBILE_CARRIER_FALLBACK'), 'the country only when allowed');
});

test('the login uses VoidMob’s own names, and the state for a name found twice', () => {
  const user = (t: targets.Choice) => targets.flexUser(t, 'base', 'abcdef', 30);
  const nj = inventory.planLive(jerseyCity, live, { carriers: 'customer' });
  assert.equal(user(nj[0]), 'base_c_US_city_New-York-City_s_abcdef_ttl_30m');
  assert.equal(user(nj[2]), 'base_c_US_sd_1905_s_abcdef_ttl_30m');
  assert.equal(user(nj[3]), 'base_c_US_asn_21928_s_abcdef_ttl_30m');
  const ma = inventory.planLive({ lat: 42.1015, lng: -72.5898, stateCode: 'MA' }, live);
  assert.equal(user(ma[0]), 'base_c_US_sd_1888_city_Springfield_s_abcdef_ttl_30m');
});

test('503 and 504 are told apart', () => {
  assert.deepEqual(['TLS_OK', 'CONNECT_503', 'CONNECT_504', 'TLS_CLOSED', 'CONNECT_407', 'GATEWAY_ERROR', 'GATEWAY_TIMEOUT'].map(inventory.gatewayAnswer),
    ['ok', 'none', 'slow', 'slow', 'unknown', 'unknown', 'unknown']);
});

test('the list is read once per 15 minutes, and the last good one outlives a failure', async () => {
  let now = 0, reads = 0, fail = false;
  const read = inventoryReader((async () => { reads++; return fail ? new Response('{}', { status: 500 }) : Response.json(tree); }) as typeof fetch, () => now);
  const all = await Promise.all([read('k'), read('k'), read('k')]);
  assert.equal(reads, 1);
  assert.ok(all.every((x) => x?.cities.length));
  now = 14 * 60_000; await read('k'); assert.equal(reads, 1);
  fail = true; now = 16 * 60_000;
  assert.ok(await read('k')); await read('k'); assert.equal(reads, 2, 'a failure is not asked again at once');
  now = 7 * 3600_000; assert.equal(await read('k'), null, 'after six hours the older plan is used');
  assert.equal(await read(''), null);
});

// The production loop with a fake gateway, DuoPlus and phone.
const js = ts.transpileModule(readFileSync(new URL('../apps/worker/src/mobile.ts', import.meta.url), 'utf8') + '\nexport { provisionVoidmob };', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

async function provision(answers: string[], exits: string[], empty: string[] = [], pinAt = jerseyCity) {
  const pin = { id: 'pin', scanId: 'grid', ...pinAt, city: 'Jersey City', zip: '07307', scan: { targetType: 'mobile_chrome', stateCode: pinAt.stateCode, network: 'mobile' } };
  const asked: string[] = [], bound: string[] = [], marked: string[] = [], sessions: string[] = [];
  const store = {
    async get(key: string) { return empty.includes(key) ? '1' : null; },
    async set(key: string) { if (key.includes(':empty:')) marked.push(key); return 'OK'; },
    async eval() { return 1; }, async del() {}, async incr() { return 1; }, async expire() {},
  };
  const names: Record<string, string> = { NY: 'New York', NJ: 'New Jersey', TX: 'Texas' };
  const dependencies: Record<string, unknown> = {
    'node:crypto': crypto,
    '@stakeout/core/runner': { RUN_PIN_SH_V2: '' }, '@stakeout/core/observer': { OBSERVE_SH: '' },
    '@stakeout/core/mobileTargets': targets, '@stakeout/core/mobileInventory': inventory,
    '@stakeout/core/proxyWait': wait, '@stakeout/core/proxyGate': gate,
    '@stakeout/core/voidmob': { ...vm, voidmobEndpoint: () => ({ protocol: 'http' }) },
    '@stakeout/core/proxyLists': { proxyState: () => pinAt.stateCode },
    '@stakeout/core/proxySeller': { cityMatches: (a: string, b: string) => a === b, regionMatchesState },
    '@stakeout/core/fleetHealth': { stateTimezone: () => 'America/New_York' },
    '@stakeout/core/redis': { redis: () => store },
    './deviceShell': { transportFor: () => 'adb' }, './proxyOutage': { clearProxyOutage: async () => {} },
    './voidmobLogin': { voidmobLogin: async () => ({ from: 'fixture', username: 'base', password: 'x', host: 'proxy.voidmob.com', port: 10092 }) },
    '@stakeout/core/ukPlaces': ukPlaces,
    './voidmobPlan': { chromeMobilePlan: async () => inventory.planLive(pinAt, live, { carriers: 'customer' }), carrierAccess: async () => 'customer' },
    './voidmobTransport': { targetTransportFinder: () => async () => { throw new Error('no other transport is tried for a live place'); } },
    './voidmobHub': { ...hubs, updateHub: async () => { throw new Error('a live place has no shared lock'); } },
    './voidmobCheck': { checkTunnel: async (_: unknown, user: string) => {
      const [place, session] = user.split('_s_');
      asked.push(place.replace('base_c_US_', '')); sessions.push(session);
      return answers[asked.length - 1] ?? 'TLS_OK';
    } },
    './waterPoint': waterPoint,
    './duoplus': {
      async duoplusPost(_: string, rec: { user: string }) { bound.push(rec.user.split('_s_')[0].replace('base_c_US_', '')); },
      updatePhone: async () => {}, phonePowerStatus: async () => ({ on: true }), readPhoneProxyBinding: async () => 'test',
    },
    './exitLookups': { async readExitLookups() {
      const [info, api] = (exits[bound.length - 1] ?? 'NY/NY').split('/');
      const ip = '192.0.2.5', org = 'AS21928 T-Mobile';
      return { ipinfo: JSON.stringify({ ip, org, region: names[info], country: 'US' }),
        ipapi: JSON.stringify({ status: 'success', query: ip, countryCode: 'US', region: api, regionName: names[api], as: org, mobile: true, hosting: false }) };
    } },
  };
  const api: Record<string, Function> = {};
  new Function('require', 'exports', 'process', 'setTimeout', js)((id: string) => dependencies[id] ?? {}, api, { env: { SEARCH_MODE: 'rpa' } }, (done: () => void) => done());
  const proof = await api.provisionVoidmob({ imageId: 'test', proxyId: 'test', assertOwned: async () => {} }, pin).catch((e: Error) => e);
  return { proof, asked, bound, marked, sessions };
}

test('503 marks the place for a while and widens at once, without touching the phone', async () => {
  const r = await provision(['CONNECT_503'], ['NJ/NJ']);
  assert.deepEqual(r.asked, ['city_New-York-City', 'city_Newark']);
  assert.deepEqual(r.bound, ['city_Newark']);
  assert.deepEqual(r.marked, ['stakeout:voidmob:empty:MOBILE_LIVE_CITY:New York City, NY']);
  assert.equal(r.proof.placeAsked, 'Newark, NJ');
  // The next point leaves that city out until the mark runs out.
  assert.deepEqual((await provision([], ['NJ/NJ'], r.marked)).asked, ['city_Newark']);
});

test('504 asks the same place again with a new session, and marks nothing', async () => {
  const r = await provision(['CONNECT_504'], ['NY/NY']);
  assert.deepEqual(r.asked, ['city_New-York-City', 'city_New-York-City']);
  assert.notEqual(r.sessions[0], r.sessions[1]);
  assert.deepEqual(r.marked, []);
  assert.equal(r.proof.rungUsed, 'MOBILE_LIVE_CITY');
  const never = await provision(['CONNECT_504', 'CONNECT_504', 'CONNECT_504'], ['NJ/NJ']);
  assert.deepEqual(never.asked.slice(2), ['city_New-York-City', 'city_Newark'], 'three phones that do not answer, then wider');
  assert.deepEqual(never.marked, []);
});

test('a border city’s phone may be filed under the point’s state, never under a third', async () => {
  const both = await provision([], ['NY/NJ']);
  assert.equal(both.proof.placeAsked, 'New York City, NY');
  assert.deepEqual(both.proof.mobileChromePolicy.altStates, ['NJ']);
  assert.equal(both.proof.mobileChromePolicy.anyState, false);
  assert.equal(both.proof.stateMatched, true);
  assert.equal((await provision([], ['NY/NY'])).proof.stateMatched, false);
  const texas = await provision([], ['TX/TX', 'NJ/NJ']);
  assert.deepEqual(texas.bound, ['city_New-York-City', 'city_Newark'], 'the wrong place is not asked twice');
});

test('a point beside a border accepts a phone filed across it, and nothing further away', async () => {
  const chelsea = { lat: 40.75015, lng: -74.008388, stateCode: 'NY' };
  assert.deepEqual(inventory.planLive(chelsea, live)[0].nearStates, ['NJ']);
  // The city asked for is New York's; one lookup files its phone under New Jersey.
  const across = await provision([], ['NJ/NY'], [], chelsea);
  assert.deepEqual(across.bound, ['city_New-York-City'], 'kept, not asked for again elsewhere');
  assert.deepEqual(across.proof.mobileChromePolicy.altStates, ['NJ']);
  assert.equal((await provision([], ['TX/TX', 'NY/NY'], [], chelsea)).bound.length, 2, 'a third state is still refused');
  // Far from any border, or with neighbouring states switched off: only the point's own state.
  assert.equal(inventory.planLive({ lat: 43.1566, lng: -77.6088, stateCode: 'NY' }, live)[0].nearStates, undefined);
  assert.ok(inventory.planLive(chelsea, live, { crossState: false }).every((t) => !t.nearStates));
  // A city beyond 100 km is a stand-in, not a neighbour: it brings no other states with it.
  assert.equal(inventory.planLive({ lat: 44.4759, lng: -73.2121, stateCode: 'VT' }, live)[0].nearStates, undefined);
});

test('no phone anywhere is an outage, not a failed point', async () => {
  const r = await provision(Array(20).fill('CONNECT_503'), []);
  assert.match(String(r.proof), /PROXY_SUPPLY_DOWN .*NO_EXIT_NODE=5/);
  assert.equal(r.asked.length, 5);
  assert.deepEqual(r.bound, []);
});
