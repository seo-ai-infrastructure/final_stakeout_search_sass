import * as ukPlaces from '../packages/core/ukPlaces';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import * as hubs from '../apps/worker/src/voidmobHub';
import * as waterPoint from '../apps/worker/src/waterPoint';
import * as targets from '../packages/core/mobileTargets';
import * as wait from '../packages/core/proxyWait';
import * as gate from '../packages/core/proxyGate';
import * as vm from '../packages/core/voidmob';
import { failureKind } from '../packages/core/runLog';

// Load the production loop in isolation. No database, device, Redis client,
// credentials or real transport may be used by these tests.
const source = readFileSync(new URL('../apps/worker/src/mobile.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source + '\nexport { provisionGateway, provisionVoidmob };', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function gateway(cityState: string) {
  const claims: string[] = [];
  const updates: string[] = [];
  const store = {
    async set(key: string) { claims.push(key); return null; },
    async get() { return cityState; },
  };
  const dependencies: Record<string, unknown> = {
    'node:crypto': crypto,
    '@stakeout/core/runner': { RUN_PIN_SH_V2: '' },
    '@stakeout/core/observer': { OBSERVE_SH: '' },
    '@stakeout/core/ukPlaces': ukPlaces,
    '@stakeout/core/mobileTargets': targets,
    '@stakeout/core/proxyWait': wait,
    '@stakeout/core/redis': { redis: () => store },
    './deviceShell': { transportFor: () => 'adb' },
    './voidmobPlan': { carrierAccess: async () => 'customer' },
    './voidmobTransport': { targetTransportFinder: () => async () => null },
    './voidmobHub': hubs,
    './duoplus': {
      async duoplusPost(path: string, rec: { user: string }) {
        updates.push(path + ' ' + rec.user);
        throw new Error('proxy must detect availability');
      },
    },
  };
  const api: Record<string, Function> = {};
  new Function('require', 'exports', 'process', js)(
    (id: string) => dependencies[id] ?? {}, api, { env: { SEARCH_MODE: 'rpa' } },
  );
  const device = { imageId: 'test', proxyId: 'test', assertOwned: async () => {} };
  const pin = { id: 'test', scan: { targetType: 'mobile_chrome' } };
  const carrier = { rung: 'MOBILE_CARRIER_FALLBACK', requiredAsn: 21928, user: () => 'carrier' };
  const cities = ['Madison, WI', 'Milwaukee, WI'].map(place => ({
    rung: 'MOBILE_HUB', place, user: () => 'city',
  }));
  const run = (withCarrier = true) => api.provisionGateway(device, pin, {
    source: 'voidmob', network: 'mobile', protocol: 'http', tries: 3,
    targets: withCarrier ? [carrier, ...cities] : cities,
  });
  return { run, updates, claims, keys: cities.map(targets.hubCooldownKey) };
}

test('provisionGateway logs prior carrier failures when the next city is checking', async () => {
  const g = gateway('checking:peer');
  await assert.rejects(g.run(), (e: Error) =>
    failureKind(e) === 'PROXY_HUB_PARTIAL' && e.message.includes('UPDATE_FAILED=3'));
  assert.deepEqual(g.updates, Array(3).fill('/api/v1/proxy/update carrier'));
  assert.deepEqual(g.claims, g.keys);
});

test('provisionGateway skips each cooling city once despite three tries per target', async () => {
  const g = gateway('unavailable');
  await assert.rejects(g.run(), /PROXY_SUPPLY_DOWN .*UPDATE_FAILED=3/);
  assert.deepEqual(g.updates, Array(3).fill('/api/v1/proxy/update carrier'));
  assert.deepEqual(g.claims, g.keys);
});

test('provisionGateway with only busy cities defers without any carrier failure', async () => {
  const g = gateway('checking:peer');
  await assert.rejects(g.run(false), /^Error: PROXY_HUB_PENDING /);
  assert.deepEqual(g.updates, []);
  assert.deepEqual(g.claims, g.keys);
});

// Pass the same pin through the real Flex username generation, provisioning
// loop and carrier gate. Only the phone, external services and timers are fake.
async function provisionFlorida(outcomes: string[], carrierAccess = 'customer') {
  const pin = { id: 'pin', scanId: 'grid', stateCode: 'FL', lat: 28.04, lng: -81.95,
    city: 'Lakeland', zip: '33801', scan: { targetType: 'mobile_chrome', stateCode: 'FL', network: 'mobile' } };
  const offline = async (): Promise<never> => { throw new Error('unexpected inventory read'); };
  const hubsForPin = await targets.planChromeMarket(pin, offline, Object.assign(offline, { advertised: offline }), false);
  const plan = targets.withCarrierFallback(hubsForPin, 'FL', [21928], 'customer', 42);
  const calls: string[] = [];
  let attemptsAtAlternates = 0;
  const store = {
    async get() { return null; }, async set() { return 'OK'; }, async eval() { return 1; },
    async del() {}, async incr() { return 1; }, async expire() {},
  };
  const dependencies: Record<string, unknown> = {
    'node:crypto': crypto,
    '@stakeout/core/runner': { RUN_PIN_SH_V2: '' },
    '@stakeout/core/observer': { OBSERVE_SH: '' },
    '@stakeout/core/ukPlaces': ukPlaces,
    '@stakeout/core/mobileTargets': targets,
    '@stakeout/core/proxyWait': wait,
    '@stakeout/core/proxyGate': gate,
    '@stakeout/core/voidmob': { ...vm, voidmobEndpoint: () => ({ protocol: 'http' }) },
    '@stakeout/core/proxyLists': { proxyState: () => 'FL' },
    '@stakeout/core/proxySeller': { cityMatches: (a: string, b: string) => a === b },
    '@stakeout/core/fleetHealth': { stateTimezone: () => 'America/New_York' },
    '@stakeout/core/redis': { redis: () => store },
    './deviceShell': { transportFor: () => 'adb' },
    './proxyOutage': { clearProxyOutage: async () => {} },
    './voidmobLogin': { voidmobLogin: async () => ({ from: 'fixture', username: 'base' }) },
    './voidmobPlan': { chromeMobilePlan: async () => plan, carrierAccess: async () => carrierAccess },
    './voidmobTransport': { targetTransportFinder: () => async () => { attemptsAtAlternates++; return null; } },
    './voidmobHub': hubs,
    './waterPoint': waterPoint,
    './duoplus': {
      async duoplusPost(path: string, rec: { user: string }) {
        calls.push(path + ' ' + rec.user.split('_s_')[0]);
        if (outcomes[calls.length - 1] === 'refuse') throw new Error('proxy must detect availability');
      },
      updatePhone: async () => {}, phonePowerStatus: async () => ({ on: true }), readPhoneProxyBinding: async () => 'test',
    },
    './exitLookups': {
      async readExitLookups() {
        const state = outcomes[calls.length - 1];
        const region = state === 'FL' ? 'Florida' : 'Illinois';
        const ip = '192.0.2.5', org = 'AS21928 T-Mobile';
        return {
          ipinfo: JSON.stringify({ ip, org, region, country: 'US' }),
          ipapi: JSON.stringify({ status: 'success', query: ip, countryCode: 'US', region: state, regionName: region,
            as: org, mobile: true, hosting: false }),
        };
      },
    },
  };
  const api: Record<string, Function> = {};
  new Function('require', 'exports', 'process', 'setTimeout', js)(
    (id: string) => dependencies[id] ?? {}, api, { env: { SEARCH_MODE: 'rpa' } }, (done: () => void) => done(),
  );
  const proof = await api.provisionVoidmob({ imageId: 'test', proxyId: 'test', assertOwned: async () => {} }, pin);
  assert.equal(attemptsAtAlternates, 0);
  return { proof, calls };
}

test('the first verified Florida hub stops provisioning immediately', async () => {
  const { proof, calls } = await provisionFlorida(['FL']);
  assert.deepEqual(calls, ['/api/v1/proxy/update base_c_US_city_Tampa']);
  assert.equal(proof.rungUsed, 'MOBILE_HUB');
  assert.equal(proof.mobileChromePolicy.anyState, false);
});

test('one local refusal proceeds to a verified subdivision without alternate transport checks', async () => {
  const { proof, calls } = await provisionFlorida(['refuse','FL']);
  assert.deepEqual(calls, ['/api/v1/proxy/update base_c_US_city_Tampa','/api/v1/proxy/update base_c_US_sd_42']);
  assert.equal(proof.rungUsed, 'MOBILE_STATE_FALLBACK');
  assert.equal(proof.mobileChromePolicy.anyState, false);
  assert.equal(proof.mobileChromePolicy.stateCode, 'FL');
  assert.equal(proof.gate.passed, true);
});

test('out-of-state observations reject both geographic tiers before an authorized nationwide request', async () => {
  const { proof, calls } = await provisionFlorida(['IL','IL','IL']);
  assert.deepEqual(calls, ['/api/v1/proxy/update base_c_US_city_Tampa','/api/v1/proxy/update base_c_US_sd_42',
    '/api/v1/proxy/update base_c_US_asn_21928']);
  assert.equal(proof.rungUsed, 'MOBILE_CARRIER_FALLBACK');
  assert.equal(proof.mobileChromePolicy.anyState, true);
  assert.equal(proof.mobileChromePolicy.requiredAsn, 21928);
  assert.equal(proof.stateMatched, false);
  assert.equal(proof.rungsTried.length, 2);
  assert.ok(proof.rungsTried.every((reason: string) => reason.includes('IPAPI_STATE_IL')));
  await assert.rejects(provisionFlorida(['refuse','refuse','IL'], 'off'), /PROXY_SUPPLY_DOWN/);
  await assert.rejects(provisionFlorida(['refuse','refuse','IL'], 'scan'), /PROXY_SUPPLY_DOWN/);
});
