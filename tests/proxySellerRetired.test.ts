import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as grid from '../packages/core/grid';
import * as idleProxy from '../packages/core/idleProxy';
import * as proxyGeo from '../packages/core/proxyGeo';
import { adminTestPins } from '../packages/core/adminTest';
import { adminTestNetwork } from '../packages/core/adminResidentialTest';
import { requestKeyValid } from '../packages/core/requestKey';

function load<T>(file: string, dependencies: Record<string, unknown>): T {
  const js = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', js)((id: string) => {
    if (Object.hasOwn(dependencies, id)) return dependencies[id];
    throw new Error('Unexpected import: ' + id);
  }, exports);
  return exports as T;
}

/** The state of the live site on 22 Dec 2026: the key is still set, and the package has ended. */
async function withEndedPackage(run: () => Promise<void>) {
  const [key, fetched] = [process.env.PROXY_SELLER_API_KEY, globalThis.fetch];
  const calls: string[] = [];
  process.env.PROXY_SELLER_API_KEY = 'left-over-key';
  globalThis.fetch = (async (url: unknown) => {
    calls.push(String(url));
    return Response.json({ status: 'error', errors: [{ message: 'Package not active' }] });
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = fetched;
    if (key === undefined) delete process.env.PROXY_SELLER_API_KEY;
    else process.env.PROXY_SELLER_API_KEY = key;
  }
  assert.deepEqual(calls, [], 'Proxy-Seller must not be asked for anything');
}

const known = { region: 'Colorado', city: 'Longmont', level: 'city', isps: [], refreshedAt: new Date() };
const lists = load<typeof import('../packages/core/proxyLists')>('packages/core/proxyLists.ts', {
  './grid': grid,
  './idleProxy': idleProxy,
  './proxyGeo': proxyGeo,
  '@stakeout/db': { db: { proxyMarket: { findUnique: async () => known }, proxyList: { findUnique: async () => null } } },
});

test('Proxy-Seller stays off even where its key is still set', () =>
  withEndedPackage(async () => {
    assert.equal(lists.listsEnabled(), false);
    const { mobileOverflowTown } = load<typeof import('../packages/core/overflowTown')>('packages/core/overflowTown.ts', {
      './grid': grid,
      './networkChoice': { homeHasRoom: () => true },
      './proxyLists': lists,
      './redis': { redis: () => ({ get: async () => null }) },
    });
    assert.equal(await mobileOverflowTown(40.17, -105.1, [{ city: 'Longmont', stateCode: 'CO' }]), null);
  }));

test('an admin test point starts on VoidMob although the Proxy-Seller package has ended', () =>
  withEndedPackage(async () => {
    const created: { network: string; proxyRegion?: string | null }[] = [];
    const { POST } = load<{ POST(req: Request): Promise<Response> }>('apps/nextjs/src/app/api/admin/test-point/route.ts', {
      'node:crypto': { randomUUID: () => 'generated-request-key' },
      '@stakeout/core/wake': { wakeWorker: async () => {} },
      '@stakeout/db': { db: { devicePool: { findUnique: async () => null }, gridScan: { findUnique: async () => null } } },
      '@stakeout/core/scans': {
        createScan: async (_user: string, spec: { network: string; proxyRegion?: string | null }, _key: string, _at: undefined, pins: unknown[]) => {
          created.push(spec);
          return { id: 'scan-1', totalPins: pins.length };
        },
      },
      '@stakeout/core/grid': grid,
      '@stakeout/core/adminTest': { adminTestPins, assertAppleTestReady: () => {}, assertAdminTestReplay: () => {} },
      '@stakeout/core/adminResidentialTest': { adminTestNetwork, residentialComparisonReceipt: () => null, reserveResidentialComparison: async () => {} },
      '@stakeout/core/requestKey': { requestKeyValid },
      '@stakeout/core/proxyLists': lists,
      '@/lib/auth': { getAuthenticatedUser: async () => ({ id: 'admin', role: 'ADMIN' }) },
      '@/lib/api': { errorResponse: (e: Error) => Response.json({ error: e.message }, { status: 503 }) },
      '@/lib/googleId': { googleIdField: async () => undefined },
      '@stakeout/core/redis': { redis: () => ({ get: async () => JSON.stringify({ meteredForAll: true }) }) },
    });
    const res = await POST(new Request('https://example.test/api/admin/test-point', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'example-request-1' },
      body: JSON.stringify({ keyword: 'hardwood floor installation', targetBusiness: 'Example Flooring', centerLat: 40.17, centerLng: -105.1 }),
    }));
    assert.deepEqual([res.status, await res.json()], [202, { scanId: 'scan-1', totalPins: 1 }]);
    assert.equal(created[0].network, 'mobile');
    assert.equal(created[0].proxyRegion ?? null, null);
  }));
