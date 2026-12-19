import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import * as hubs from '../apps/worker/src/voidmobHub';
import * as targets from '../packages/core/mobileTargets';
import * as wait from '../packages/core/proxyWait';
import { failureKind } from '../packages/core/runLog';

// Load the production loop in isolation. No database, device, Redis client,
// credentials or real transport may be used by these tests.
const source = readFileSync(new URL('../apps/worker/src/mobile.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source + '\nexport { provisionGateway };', {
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
