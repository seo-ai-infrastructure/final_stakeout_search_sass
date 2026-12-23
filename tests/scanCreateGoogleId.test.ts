import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as grid from '../packages/core/grid';
import * as gridSizes from '../packages/core/gridSizes';
import * as requestKey from '../packages/core/requestKey';
import * as speed from '../packages/core/speed';

// The route every scan is started through (the map builder, the classic form, an agent), as it is.
function setup(known: () => Promise<string | null>) {
  const made: Record<string, any>[] = [], asked: unknown[][] = [], rooms: Record<string, any>[] = [];
  const nothing = async () => null;
  const deps: Record<string, unknown> = {
    'node:crypto': crypto, '@stakeout/core/grid': grid, '@stakeout/core/gridSizes': gridSizes, '@stakeout/core/requestKey': requestKey, '@stakeout/core/speed': speed,
    '@stakeout/core/googleIds': { knownGoogleId: async (...a: unknown[]) => { asked.push(a); return known(); } },
    '@/lib/googleId': { googleIdField: async (v: string) => v }, '@/lib/businessSite': { knownSite: async () => 'acme.example' },
    '@/lib/auth': { getAuthenticatedUser: async () => ({ id: 'me', role: 'AGENCY' }) }, '@/lib/api': { errorResponse: (e: Error) => Response.json({ error: e.message }, { status: 500 }) },
    '@/lib/pricing': { CLOSER: { key: 'closer' }, POCKET: { key: 'pocket' }, WELCOME: { key: 'welcome' } }, '@/lib/creditSub': { activePlan: nothing },
    '@/lib/gbpBilling': { accountPlanNow: async () => ({ plan: 'agency' }), catchUpPlanMonths: async () => false }, '@/lib/alerts': { flushAlerts: nothing },
    '@/lib/locationLimits': { assertLocationRoom: async (_id: string, place: Record<string, any>) => void rooms.push(place) },
    '@stakeout/core/networkChoice': { chooseNetwork: async () => 'mobile' }, '@stakeout/core/overflowTown': { mobileOverflowTown: nothing }, '@stakeout/core/wake': { wakeWorker: nothing },
    '@stakeout/core/settings': { getSettings: async () => ({}), ispAllowed: () => true }, '@stakeout/core/proxySeller': { targetableIspCodes: () => [] },
    '@stakeout/core/proxyLists': { listsEnabled: () => false, prepareGridProxies: nothing }, '@stakeout/core/fleet': { assertFleetSupports: nothing },
    '@stakeout/core/redis': { redis: () => ({ get: async () => JSON.stringify({ mobileData: true, mobileLanes: 5 }) }) },
    '@stakeout/db': { db: { paymentOrder: { findMany: async () => [], findFirst: nothing }, gridScan: { count: async () => 9 } } },
    '@stakeout/core/scans': { createScan: async (_user: string, s: Record<string, any>) => { made.push(s); return { id: 's1', creditsCharged: 25, speed: 'now', runAt: null, targetKgmid: s.targetKgmid }; } },
  };
  const js = ts.transpileModule(readFileSync(new URL('../apps/nextjs/src/app/api/scans/create/route.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const out = {} as { POST: (req: Request) => Promise<Response> };
  new Function('exports', 'require', js)(out, (name: string) => { assert.ok(name in deps, 'Unexpected import: ' + name); return deps[name]; });
  // What an agent sends: the business by name, and where.
  const start = async (extra: object = {}) => {
    const body = { keyword: 'repair near me', targetBusiness: 'Acme Repair', centerLat: 28.0395, centerLng: -81.9498, gridSize: 5, spacingKm: 1.60934, targetType: 'mobile_chrome', scheduleType: 'once', ...extra };
    const res = await out.POST(new Request('https://app.example/api/scans/create', { method: 'POST', body: JSON.stringify(body) }));
    return { status: res.status, ...((await res.json()) as Record<string, any>) };
  };
  return { start, made, asked, rooms };
}

test('a scan started with only the business’s name follows the listing it was saved with', async () => {
  const s = setup(async () => '/g/11c5wk8bxd');
  const done = await s.start();
  assert.deepEqual([done.status, done.googleId, s.made[0].targetKgmid], [202, '/g/11c5wk8bxd', '/g/11c5wk8bxd']);
  assert.deepEqual(s.asked, [['me', 'Acme Repair', 28.0395, -81.9498]]);
  assert.equal(s.rooms[0].googleId, '/g/11c5wk8bxd', 'and counts as that business against the plan');
});

test('an ID that was given is the one used', async () => {
  const s = setup(async () => '/g/11other');
  assert.equal((await s.start({ targetKgmid: '/g/11c5wk8bxd' })).googleId, '/g/11c5wk8bxd');
  assert.deepEqual(s.asked, []);
});

test('no ID known, or the lookup failing, never stops a scan', async () => {
  assert.deepEqual(await setup(async () => null).start().then((d) => [d.status, d.googleId]), [202, null]);
  assert.deepEqual(await setup(async () => { throw new Error('database away'); }).start().then((d) => [d.status, d.googleId]), [202, null]);
});
