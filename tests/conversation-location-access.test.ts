import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const root = join(__dirname, '..');

class InputError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Execute the real route and authorization code with all account and network IO replaced. */
function moduleWith<T = Record<string, any>>(file: string, dependencies: Record<string, unknown>): T {
  const filename = join(root, file);
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  const loaded = { exports: {} };
  const isolatedRequire = (id: string) => {
    if (Object.prototype.hasOwnProperty.call(dependencies, id)) return dependencies[id];
    throw new Error('Unstubbed dependency: ' + id);
  };
  // Isolate the feature flag too: these tests neither require credentials nor change process.env.
  new Function('require', 'module', 'exports', 'process', output)(
    isolatedRequire, loaded, loaded.exports, { env: { GBP_CUSTOMER_ACCESS: 'on' } },
  );
  return loaded.exports as T;
}

const plans = moduleWith('packages/core/gbpPlans.ts', {});
const ids = moduleWith('packages/core/businessIds.ts', {});
type Options = { anonymous?: boolean; unpaid?: boolean; noPoint?: boolean; badPoint?: boolean; badUrl?: boolean };
type UpstreamOptions = { method?: string; query?: Record<string, string> };
type Route = { GET: (request: Request) => Promise<Response> };

function harness(options: Options = {}) {
  const upstream: { url: string; options: UpstreamOptions }[] = [];
  const database: string[] = [];
  const user = options.anonymous ? null : { id: 'account-1', role: 'AGENCY', email: 'owner@example.com' };
  const auth = { async getAuthenticatedUser() {
    if (!user) throw new Error('UNAUTHORIZED');
    return user;
  } };
  const db = {
    gbpAccount: {
      async findFirst(query: { where: { userId: string; profileId: string } }) {
        database.push('gbpAccount.findFirst');
        return query.where.userId === 'account-1' && query.where.profileId === 'profile-own' ? { id: 'owned' } : null;
      },
      async findMany(query: { where: { userId: string } }) {
        database.push('gbpAccount.findMany');
        assert.equal(query.where.userId, 'account-1');
        return [{ profileId: 'profile-own', name: 'My account' }];
      },
    },
    gbpPlan: { async findUnique() {
      database.push('gbpPlan.findUnique');
      return options.unpaid ? null : { profileId: 'profile-own', plan: 'LISTING', status: 'ACTIVE', endsAt: null };
    } },
    gbpSub: { async findUnique() {
      database.push('gbpSub.findUnique');
      return { status: 'active' };
    } },
  };
  const proxy = {
    postproxyConfigured: () => true,
    gbpPath: (profile: string, what: string) => '/api/profiles/' + encodeURIComponent(profile) + '/google_business/' + what,
    async postproxy(url: string, request: UpstreamOptions = {}) {
      upstream.push({ url, options: request });
      assert.ok(!request.method || request.method === 'GET', 'The preview must not mutate a connected Google account.');
      if (url.endsWith('/placements')) return { data: [{
        id: 'accounts/1/locations/123', name: 'Local Business',
        metadata: { place_id: 'ChIJ123', address: { unexpected: 'object' }, maps_uri: 'javascript:alert(1)' },
      }] };
      if (url.endsWith('/location')) return {
        title: 'Local Business',
        storefrontAddress: { addressLines: ['123 Main St'], locality: 'Lakeland', administrativeArea: 'FL', postalCode: '33801', regionCode: 'US' },
        latlng: options.noPoint ? {} : { latitude: options.badPoint ? NaN : 0, longitude: 0 },
        metadata: { placeId: 'ChIJ123', mapsUri: options.badUrl ? 'https://attacker.example/' : 'https://maps.google.com/?cid=123' },
      };
      throw new Error('Unexpected upstream path: ' + url);
    },
  };
  const admin = moduleWith('apps/nextjs/src/lib/gbpAdmin.ts', {
    '@stakeout/core/grid': { InputError }, '@/lib/auth': auth, '@/lib/postproxy': proxy,
  });
  const access = moduleWith('apps/nextjs/src/lib/gbpAccess.ts', {
    '@stakeout/db': { db }, '@stakeout/core/grid': { InputError }, '@stakeout/core/gbpPlans': plans,
    '@/lib/auth': auth, '@/lib/gbpAdmin': admin, '@/lib/acting': { isAgent: () => false },
  });
  const route = moduleWith<Route>('apps/nextjs/src/app/api/demo/conversation-locations/route.ts', {
    'next/server': { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
    '@stakeout/db': { db }, '@stakeout/core/grid': { InputError }, '@stakeout/core/businessIds': ids,
    '@/lib/api': { errorResponse: (error: Error & { status?: number }) => Response.json({ error: error.message }, {
      status: error.message === 'UNAUTHORIZED' ? 401 : error.status ?? 503,
    }) },
    '@/lib/auth': auth, '@/lib/gbpAccess': access, '@/lib/gbpAdmin': admin, '@/lib/postproxy': proxy,
  });
  return { route, upstream, database };
}

const request = (query = '') => new Request('https://example.test/api/demo/conversation-locations' + query);
const detail = '?profileId=profile-own&locationId=accounts%2F1%2Flocations%2F123';
const privateResponse = (response: Response) => {
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('vary'), 'Cookie, Authorization');
};

for (const scenario of [
  { name: 'anonymous access', options: { anonymous: true }, query: '', status: 401 },
  { name: 'another account’s profile', options: {}, query: '?profileId=profile-other&locationId=accounts%2F2%2Flocations%2F456', status: 404 },
  { name: 'a listing without the existing entitlement', options: { unpaid: true }, query: detail, status: 402 },
  { name: 'an injected location path', options: {}, query: '?profileId=profile-own&locationId=../../private', status: 400 },
  { name: 'a missing location identifier', options: {}, query: '?profileId=profile-own', status: 400 },
]) {
  test('conversation locations reject ' + scenario.name + ' before upstream IO', async () => {
    const h = harness(scenario.options);
    const response = await h.route.GET(request(scenario.query));
    assert.equal(response.status, scenario.status);
    assert.deepEqual(h.upstream, []);
    if ('anonymous' in scenario.options) assert.deepEqual(h.database, []);
    privateResponse(response);
  });
}

test('conversation locations confirm profile membership even when a location has a paid plan record', async () => {
  const h = harness();
  const response = await h.route.GET(request('?profileId=profile-own&locationId=accounts%2F1%2Flocations%2F999'));
  assert.equal(response.status, 404);
  assert.deepEqual(h.upstream.map(call => call.url), ['/api/profiles/profile-own/placements']);
  privateResponse(response);
});

test('conversation location details preserve zero coordinates and Google Place ID identity with lean GET reads', async () => {
  const h = harness();
  const response = await h.route.GET(request(detail));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.location.lat, 0);
  assert.equal(body.location.lng, 0);
  assert.equal(body.location.placeId, 'ChIJ123');
  assert.equal(body.location.kgmid, undefined);
  assert.match(body.location.address, /123 Main St.*Lakeland/);
  assert.equal(h.upstream.length, 2);
  assert.equal(h.upstream[1].options.query?.read_mask, 'title,storefrontAddress,latlng,metadata');
  privateResponse(response);
});

for (const scenario of [
  { name: 'missing coordinates', options: { noPoint: true } },
  { name: 'invalid coordinates and an unrelated Maps URL', options: { badPoint: true, badUrl: true } },
]) {
  test('conversation locations handle ' + scenario.name + ' without inventing a map point', async () => {
    const h = harness(scenario.options);
    const response = await h.route.GET(request(detail));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.location.lat, null);
    assert.equal(body.location.lng, null);
    if ('badUrl' in scenario.options) assert.equal(body.location.mapsUrl, null);
  });
}

test('conversation location picker reads only the customer’s profiles and normalizes unstructured metadata', async () => {
  const h = harness();
  const response = await h.route.GET(request());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.locations.length, 1);
  assert.equal(body.locations[0].profileId, 'profile-own');
  assert.equal(body.locations[0].address, '');
  assert.equal(body.locations[0].mapsUrl, null);
  assert.deepEqual(h.upstream.map(call => call.url), ['/api/profiles/profile-own/placements']);
  privateResponse(response);
});

test('conversation location picker offers no listings outside the existing location-read entitlement', async () => {
  const h = harness({ unpaid: true });
  const response = await h.route.GET(request());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.locations, []);
  assert.deepEqual(h.upstream.map(call => call.url), ['/api/profiles/profile-own/placements']);
});
