import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as grid from '../packages/core/grid';
import * as ukPlaces from '../packages/core/ukPlaces';
import { buildGrid, market, parseSpec } from '../packages/core/grid';
import { stateTimezone } from '../packages/core/fleetHealth';
import { isUk, ukPlace, ukTown } from '../packages/core/ukPlaces';
import { parseInventory, planLive } from '../packages/core/mobileInventory';
import { flexUser, type MobilePoint } from '../packages/core/mobileTargets';
import { judgeMobileCarrierExit, type parseIpapi } from '../packages/core/proxyGate';
import { cityCoords } from '../packages/core/grid';
import { checkPlace } from '../packages/core/placeCheck';
import { mobileChromeLocationProof } from '../packages/core/locationProof';
import { inventoryReader } from '../apps/worker/src/voidmobInventory';

const BIRMINGHAM = { lat: 52.4862, lng: -1.8904 };
const pin: MobilePoint = { ...BIRMINGHAM, ...market(BIRMINGHAM.lat, BIRMINGHAM.lng) };

test('uk: a point has its town, GB for a state, and no ZIP code', () => {
  assert.deepEqual(market(BIRMINGHAM.lat, BIRMINGHAM.lng), { city: 'Birmingham', stateCode: 'GB', zip: '' });
  for (const [lat, lng, city] of [[51.5074, -0.1278, 'London'], [55.9533, -3.1883, 'Edinburgh'], [51.4816, -3.1791, 'Cardiff'], [54.5973, -5.9301, 'Belfast']] as const)
    assert.deepEqual([ukPlace(lat, lng)?.city, ukPlace(lat, lng)?.stateCode], [city, 'GB']);
  assert.equal(stateTimezone('GB'), 'Europe/London');
  assert.ok(isUk('gb') && !isUk('GA') && !isUk(null));
});

test('uk: US points are read as before, and other countries are refused', () => {
  assert.deepEqual(market(28.0395, -81.9498), { zip: market(28.0395, -81.9498).zip, city: 'Lakeland', stateCode: 'FL' });
  assert.equal(market(21.3069, -157.8583).stateCode, 'HI');
  assert.equal(stateTimezone('FL'), 'America/New_York');
  // Dublin, Calais, Paris, Ramstein (a US base with a "ZIP code"), Seoul, Toronto.
  for (const [lat, lng] of [[53.3498, -6.2603], [50.9513, 1.8587], [48.8566, 2.3522], [49.4369, 7.6003], [37.5665, 126.978], [43.6532, -79.3832]] as const)
    assert.throws(() => market(lat, lng), /US/, lat + ',' + lng);
});

test('uk: every point of a grid is in the UK', () => {
  const s = parseSpec({ keyword: 'sample search', targetBusiness: 'Sample Clinic', centerLat: BIRMINGHAM.lat, centerLng: BIRMINGHAM.lng, gridSize: 5, spacingKm: 1.60934, targetType: 'mobile_chrome', scheduleType: 'once', ispMode: 'any', isps: [], network: 'mobile' });
  const pins = buildGrid(s);
  assert.equal(pins.length, 25);
  assert.ok(pins.every((p) => p.stateCode === 'GB' && p.city));
});

const city = (name: string, n: number) => ({ name, available_nodes: n, carriers: [{ name: 'Three', asn: 206067, available_nodes: n }] });
const tree = {
  success: true,
  data: {
    updated_at: '2026-12-26T12:00:00Z',
    regions: [
      { name: 'England', sd_id: 71, available_nodes: 900, cities: [city('Birmingham', 80), city('Coventry', 12), city('Manchester', 200), city('Newport', 9), city('Wolverhampton', 3), city('Nowhere Known', 40)] },
      { name: 'Wales', sd_id: 72, available_nodes: 60, cities: [city('Newport', 20), city('Cardiff', 40)] },
    ],
    carriers: [{ name: 'Three', asn: 206067, available_nodes: 500 }],
  },
};

test('uk: proxies are asked for in the nearest UK cities, then their region', () => {
  const live = parseInventory(tree, 'gb')!;
  const plan = planLive(pin, live, { crossState: true, carriers: 'off' });
  assert.deepEqual(plan.map((c) => [c.rung, c.place]), [['MOBILE_LIVE_CITY', 'Birmingham, GB'], ['MOBILE_LIVE_CITY', 'Coventry, GB'], ['MOBILE_STATE_FALLBACK', 'England, GB']]);
  assert.deepEqual(plan.map((c) => flexUser(c, 'user', 'abcdef123456', 30)), [
    'user_c_GB_city_Birmingham_s_abcdef123456_ttl_30m',
    'user_c_GB_city_Coventry_s_abcdef123456_ttl_30m',
    'user_c_GB_sd_71_s_abcdef123456_ttl_30m',
  ]);
  // Newport is in both: its own region goes with it.
  const wales = planLive({ lat: 51.588, lng: -2.998, stateCode: 'GB' }, live)[0];
  assert.equal(flexUser(wales, 'user', 'abcdef123456', 30), 'user_c_GB_sd_72_city_Newport_s_abcdef123456_ttl_30m');
  assert.ok(ukTown('Newport', 'Wales')!.lng < -2.9);
  assert.equal(ukTown('Nowhere Known'), null);
  // The same reply read as a US list holds nothing, and a US login still says US.
  assert.equal(parseInventory(tree), null);
  assert.match(flexUser({ rung: 'MOBILE_LIVE_CITY', live: true, state: 'FL', city: 'Tampa', place: 'Tampa, FL' }, 'user', 'abcdef123456', 30), /^user_c_US_city_Tampa_/);
});

test('uk: the UK list is asked for on its own', async () => {
  const asked: string[] = [];
  const read = inventoryReader((async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify(tree));
  }) as unknown as typeof fetch, Date.now, 'gb');
  assert.equal((await read('key'))?.cities.length, 7);
  assert.deepEqual(asked, ['https://dashboard.voidmob.com/api/v1/geo/tree?country=gb']);
});

type Ipapi = NonNullable<ReturnType<typeof parseIpapi>>;
const exit = (country: string, over: Partial<Ipapi> = {}) => ({
  ipinfo: { ip: '203.0.113.9', country, region: 'England', city: 'London', org: 'AS206067 Three UK' },
  ipapi: { ip: '203.0.113.9', countryCode: country, region: 'ENG', regionName: 'England', city: 'London', isp: 'Three', org: '', as: 'AS206067 Three UK', hosting: false, proxy: false, mobile: true, ...over },
  google: null,
});
const judge = (ev: ReturnType<typeof exit>, stateCode: string) => judgeMobileCarrierExit(ev, { provider: 'voidmob', stateCode, point: BIRMINGHAM }, cityCoords);

test('uk: a UK point takes a UK carrier exit anywhere in the UK, and nothing else', () => {
  assert.deepEqual(judge(exit('GB'), 'GB').reasons, []);
  assert.match(judge(exit('US'), 'GB').reasons.join(), /IPINFO_COUNTRY_US.*IPAPI_COUNTRY_US/);
  assert.match(judge(exit('IE'), 'GB').reasons.join(), /COUNTRY_IE/);
  assert.equal(judge(exit('GB', { mobile: false }), 'GB').ok, false);
  assert.match(judge(exit('GB', { hosting: true }), 'GB').reasons.join(), /HOSTING_RANGE/);
});

test('uk: a US point never takes a UK exit', () => {
  assert.match(judge(exit('GB'), 'FL').reasons.join(), /IPINFO_COUNTRY_GB.*IPAPI_COUNTRY_GB/);
});

test('uk: the phone must be on the point, and a US place left over from its last search is caught', () => {
  assert.equal(mobileChromeLocationProof(BIRMINGHAM, 'Birmingham - From your IP address', '').ok, false);
  const point = { ...BIRMINGHAM, stateCode: 'GB', city: 'Birmingham', zips: [''] };
  assert.equal(checkPlace(point, { top: 'Neenah, WI 54956' }, null).verdict, 'elsewhere');
  assert.equal(checkPlace(point, { bottom: 'Birmingham B3 - From your device' }, null).verdict, 'ok');
  assert.equal(checkPlace(point, { bottom: 'Birmingham, AL - From your device' }, null).verdict, 'elsewhere');
});

test('uk: only an admin can start a UK scan, however it is started, and only whole UK grids', async () => {
  const js = ts.transpileModule(readFileSync(new URL('../packages/core/scans.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  let role = 'USER';
  const db = {
    gridScan: { findUnique: async () => null },
    user: { findUnique: async () => ({ role }) },
    $transaction: async () => { throw new Error('REACHED_THE_DATABASE'); },
  };
  const known: Record<string, unknown> = {
    'node:crypto': crypto, './grid': grid, './ukPlaces': ukPlaces, './conversationCapture': { CONVERSATION_SURFACE: 'conversation' },
    '@stakeout/db': { db, Prisma: { PrismaClientKnownRequestError: class extends Error {} } }, './settings': { getSettings: async () => ({}), creditsPerPoint: () => 1 },
    './network': { scanCost: (_: string, pins: unknown[]) => pins.length }, './speed': { speedFactor: () => 1 },
  };
  const core = {} as typeof import('../packages/core/scans');
  new Function('require', 'exports', js)((id: string) => known[id] ?? {}, core);
  const spec = (lat: number, lng: number, over = {}) => grid.parseSpec({ keyword: 'sample search', targetBusiness: 'Sample Clinic', centerLat: lat, centerLng: lng, gridSize: 3, spacingKm: 1.60934, targetType: 'mobile_chrome', scheduleType: 'once', ispMode: 'any', isps: [], network: 'mobile', ...over });
  const start = (s: ReturnType<typeof spec>, pins?: ReturnType<typeof buildGrid>) => core.createScan('u1', s, 'key-1', undefined, pins);
  const uk = spec(BIRMINGHAM.lat, BIRMINGHAM.lng);
  await assert.rejects(start(uk), /United States only/);
  await assert.rejects(start(spec(28.0395, -81.9498)), /REACHED_THE_DATABASE/);
  role = 'ADMIN';
  await assert.rejects(start(uk), /REACHED_THE_DATABASE/);
  await assert.rejects(start({ ...uk, targetType: 'mobile_maps' }), /Google Chrome over mobile data only/);
  await assert.rejects(start(uk, [...buildGrid(uk), ...buildGrid(spec(28.0395, -81.9498))]), /outside the UK/);
});
