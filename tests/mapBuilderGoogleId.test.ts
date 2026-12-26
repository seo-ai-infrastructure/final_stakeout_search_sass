import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { GOOGLE_ID_NEEDED, GOOGLE_ID_NOT_FOUND, googleIdOf } from '../packages/core/businessIds';
import * as businessIds from '../packages/core/businessIds';
import * as ukPlaces from '../packages/core/ukPlaces';
import * as requestKey from '../packages/core/requestKey';
import * as gridSizes from '../packages/core/gridSizes';
import * as plan from '../apps/nextjs/src/app/admin/new-map-scan/plan';

// The two routes behind the new map scan, as they are, over a workspace kept in memory.
class InputError extends Error {}
class CoverageError extends Error {}
function route(file: string, deps: Record<string, unknown>) {
  const js = ts.transpileModule(readFileSync(new URL('../apps/nextjs/src/app/api/map-builder/' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const out = {} as { POST: (req: Request) => Promise<Response> };
  new Function('exports', 'require', js)(out, (name: string) => { assert.ok(name in deps, 'Unexpected import: ' + name); return deps[name]; });
  return async (body: object) => {
    const res = await out.POST(new Request('https://app.example/api/map-builder', { method: 'POST', headers: { origin: 'https://app.example', host: 'app.example', 'x-scan-workspace': 'key', 'content-type': 'application/json', 'idempotency-key': '3228a2a8-43d2-4a99-9d1e-6ebd66c00f78-0' }, body: JSON.stringify(body) }));
    return { status: res.status, ...((await res.json()) as Record<string, any>) };
  };
}
function setup(kgmid: string | null = null) {
  const site: Record<string, any> = { id: 'b1', name: 'Acme Repair', centerLat: 40.75, centerLng: -74.05, centerLabel: 'Town', domain: null, kgmid, keywords: ['repair'] };
  const given: unknown[][] = [], created: Record<string, any>[] = [], launched: Record<string, any>[] = [];
  const workspace = {
    workspace: async () => ({ owner: 'me', key: 'key' }),
    savedSite: async (_data: unknown, id: unknown) => (id === 'b1' ? { ...site } : null),
    sessionPrice: async () => 1,
  };
  const business = route('business/route.ts', {
    '@stakeout/core/businessIds': businessIds,
    '@stakeout/core/googleIds': { giveGoogleId: async (...a: unknown[]) => { given.push(a); site.kgmid = a[1]; return { saved: 1, scans: 2, ranks: 0 }; } },
    '@stakeout/core/grid': { InputError, market: () => ({}) }, '@stakeout/core/ukPlaces': ukPlaces,
    '@/lib/googleId': { resolveGoogleId: async (v: string) => (v === 'https://maps.app.goo.gl/abc' ? '/g/11c5wk8bxd' : googleIdOf(v)) },
    '@/app/api/businesses/route': { POST: async (req: Request) => { created.push(await req.json()); return Response.json({ business: { id: 'new' } }, { status: 201 }); } },
    '@/app/admin/new-map-scan/workspace': workspace,
    '@/app/admin/new-map-scan/lookupLimit': { reserveLookup: async () => undefined },
    '@/app/admin/new-map-scan/geometry': { CoverageError },
    '@/app/admin/new-map-scan/sources': { searchAddresses: async () => [] },
    '@/app/admin/new-map-scan/cache': { hasHistory: async () => true },
  });
  const launch = route('launch/route.ts', {
    '@stakeout/core/businessIds': businessIds, '@stakeout/core/requestKey': requestKey, '@stakeout/core/gridSizes': gridSizes,
    '@/app/admin/new-map-scan/cache': {}, '@/app/admin/new-map-scan/geometry': { CoverageError }, '@/app/admin/new-map-scan/workspace': workspace, '@/app/admin/new-map-scan/plan': plan,
    '@/lib/api': { errorResponse: (e: Error) => Response.json({ error: e.message }, { status: 503 }) },
    '@/app/api/scans/create/route': { POST: async (req: Request) => { launched.push(await req.json()); return Response.json({ scanId: 's1', creditsCharged: 25 }, { status: 202 }); } },
  });
  return { site, given, created, launched, business, launch };
}

test('a new business cannot be saved from the map scan without its Google ID', async () => {
  const s = setup(), form = { action: 'create', name: 'Acme Repair', centerLabel: 'Town', centerLat: 40.75, centerLng: -74.05, keywords: ['repair'] };
  for (const kgmid of [undefined, '', '   ']) assert.deepEqual(await s.business({ ...form, kgmid }), { status: 400, error: GOOGLE_ID_NEEDED });
  assert.deepEqual(await s.business({ ...form, kgmid: 'https://example.com/acme' }), { status: 400, error: GOOGLE_ID_NOT_FOUND });
  assert.equal(s.created.length, 0);
  // Its share link, or the address of its page in Google Maps, does as well.
  for (const kgmid of ['/g/11c5wk8bxd', 'https://maps.app.goo.gl/abc', 'https://www.google.com/maps/place/Acme+Repair/@40.75,-74.05,17z/data=!4m6!3m5!1s0x1:0x2!8m2!3d40.75!4d-74.05!16s%2Fg%2F11c5wk8bxd?entry=ttu'])
    assert.equal((await s.business({ ...form, kgmid })).status, 201);
  assert.deepEqual(s.created.map((c) => c.kgmid), Array(3).fill('/g/11c5wk8bxd'));
});

test('a business saved before the ID was required gets it from its share link, and its earlier scans with it', async () => {
  const s = setup();
  assert.deepEqual(await s.business({ action: 'identify', id: 'b1', kgmid: ' ' }), { status: 400, error: GOOGLE_ID_NEEDED });
  assert.deepEqual(await s.business({ action: 'identify', id: 'b1', kgmid: 'https://example.com/' }), { status: 400, error: GOOGLE_ID_NOT_FOUND });
  assert.equal((await s.business({ action: 'identify', id: 'someone-else', kgmid: '/g/11c5wk8bxd' })).status, 404);
  assert.deepEqual(s.given, []);
  const done = await s.business({ action: 'identify', id: 'b1', kgmid: 'https://maps.app.goo.gl/abc' });
  assert.deepEqual([done.status, done.business.kgmid, s.given], [200, '/g/11c5wk8bxd', [['b1', '/g/11c5wk8bxd', 'me']]]);
});

test('a scan is not started for a business without one, and carries it once it is there', async () => {
  const body = (s: ReturnType<typeof setup>) => ({
    id: 'b1', name: s.site.name, domain: '', kgmid: s.site.kgmid ?? '', center: '40.75,-74.05', options: { mode: 'grid', band: 0, size: 5, miles: 1 },
    skip: [], keyword: 'repair near me', timing: 'now', quote: 25,
  });
  const without = setup(), known = setup('/g/11c5wk8bxd');
  assert.deepEqual(await without.launch(body(without)), { status: 400, error: GOOGLE_ID_NEEDED });
  assert.equal(without.launched.length, 0);
  assert.equal((await known.launch(body(known))).status, 202);
  assert.equal(known.launched[0].targetKgmid, '/g/11c5wk8bxd');
});
