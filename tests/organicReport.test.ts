import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';
import { InputError } from '../packages/core/grid';
import * as organic from '../packages/core/organicResults';
import * as evidence from '../packages/core/serpEvidence';

const root = join(__dirname, '..'), nativeRequire = createRequire(join(root, 'package.json'));
function moduleWith<T = any>(path: string, dependencies: Record<string, unknown>): T {
  const filename = join(root, path);
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', output)((id: string) => {
    if (id in dependencies) return dependencies[id];
    if (id === 'node:crypto') return nativeRequire(id);
    throw new Error('Unexpected dependency: ' + id);
  }, loaded, loaded.exports);
  return loaded.exports as T;
}

const saved = organic.readOrganicResults('<hierarchy><node class="android.view.View" text="Web results" /><node class="android.view.View" text="Client https://client.test Services" /></hierarchy>');
const fixture = readFileSync(join(root, 'tests/fixtures/mini-bundle.tar.gz'));
function harness(options: { count?: number; legacy?: boolean; domain?: string | null; candidates?: string[]; targetType?: string; failRead?: boolean; contentLength?: number; bytes?: Buffer } = {}) {
  const pins = Array.from({ length: options.count ?? 17 }, (_, index) => ({ id: 'pin-' + index, rowIdx: Math.floor(index / 5), colIdx: index % 5, city: 'Mt. Juliet', zip: '37122', startedAt: new Date('2026-12-01T12:00:00Z'), updatedAt: new Date('2026-12-01T12:02:00Z'), evidenceSha256: 'digest-' + index, dumpsTarUrl: 'scans/scan-one/pin-' + index + '/bundle.tar.gz', insights: options.legacy ? null : { organic: saved } }));
  const scan = { id: 'scan-one', userId: 'owner', shareToken: 'approved-share' as string | null, keyword: 'exterior painting contractors near me', targetBusiness: 'Client', targetDomain: options.domain === undefined ? 'client.test' : options.domain, targetPlaceId: 'place-one', targetKgmid: null, targetType: options.targetType ?? 'mobile_chrome', centerLat: 36.2, centerLng: -86.5, pins };
  const queries: { kind: string; query: any }[] = [], readKeys: string[] = [], cache = new Map<string, string>();
  let active = 0, peak = 0, writes = 0;
  const authorized = (where: any) => (!where.id || where.id === scan.id) && (!where.userId || where.userId === scan.userId) && (!where.shareToken || where.shareToken === scan.shareToken);
  const db = {
    gridScan: {
      async findFirst(query: any) { queries.push({ kind: 'scan', query }); return authorized(query.where) ? scan : null; },
      async findMany(query: any) { queries.push({ kind: 'domains', query }); return (options.candidates ?? []).map((targetDomain) => ({ targetDomain })); },
    },
    gridPin: { async findMany(query: any) {
      queries.push({ kind: 'pins', query });
      return authorized(query.where.scan) ? pins.filter((pin) => query.where.id.in.includes(pin.id)) : [];
    } },
  };
  const io = {
    '@stakeout/db': { db }, '@stakeout/core/grid': { InputError },
    '@stakeout/core/organicResults': organic, '@stakeout/core/serpEvidence': evidence,
    './auth': { readScope: (me: { id: string; role: string }) => me.role === 'ADMIN' ? {} : { userId: me.id } },
    '@aws-sdk/client-s3': { GetObjectCommand: class { constructor(public input: { Key: string }) {} } },
    '@stakeout/core/r2': { bucket: 'test-bucket', r2: () => ({ async send(command: any, request: any) {
      assert.ok(request.abortSignal instanceof AbortSignal);
      readKeys.push(command.input.Key); active++; peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      active--;
      if (options.failRead) throw new Error('Transient storage failure');
      return { ContentLength: options.contentLength ?? (options.bytes ?? fixture).length, Body: { transformToByteArray: async () => options.bytes ?? fixture } };
    } }) },
    '@stakeout/core/redis': { redis: () => ({ get: async (key: string) => cache.get(key) ?? null, set: async (key: string, value: string) => { cache.set(key, value); writes++; return 'OK'; } }) },
  };
  const api = moduleWith<typeof import('../apps/nextjs/src/lib/organicReport')>('apps/nextjs/src/lib/organicReport.ts', io);
  return { api, scan, pins, queries, readKeys, cache, peak: () => peak, writes: () => writes };
}
const owner = { id: 'owner', role: 'AGENCY' };
const hasStatus = (status: number) => (error: unknown) => error instanceof InputError && error.status === status;

test('organic report exhausts eight-point pages and reuses one stable authorized revision', async () => {
  const h = harness();
  const first = await h.api.organicForScan('scan-one', owner, { page: 0 });
  const second = await h.api.organicForScan('scan-one', owner, { page: 1, revision: first.revision });
  const third = await h.api.organicForScan('scan-one', owner, { page: 2, revision: first.revision });
  assert.deepEqual([first.pins.length, second.pins.length, third.pins.length], [8, 8, 1]);
  assert.equal(new Set([...first.pins, ...second.pins, ...third.pins].map((p) => p.id)).size, 17);
  assert.equal(first.totalPoints, 17); assert.equal(first.domainSource, 'scan');
  assert.equal(third.nextPage, null);
  assert.equal(first.pins[0].target.position, 1);
  assert.equal(h.readKeys.length, 0, 'new persisted observations need no bundle fetch');
  assert.ok(h.queries.filter((q) => q.kind === 'pins').every((q) => q.query.where.scan.userId === 'owner'));
});

test('private ownership and exact shared scan tokens are checked before cache or bundle reads', async () => {
  const h = harness({ legacy: true });
  await assert.rejects(h.api.organicForScan('scan-one', { id: 'stranger', role: 'AGENCY' }, { page: 0 }), hasStatus(404));
  await assert.rejects(h.api.organicForShare('wrong-share', { page: 0 }), hasStatus(404));
  assert.equal(h.readKeys.length, 0);
  const shared = await h.api.organicForShare('approved-share', { page: 0 });
  assert.ok(h.queries.filter((q) => q.kind === 'pins').every((q) => q.query.where.scan.shareToken === 'approved-share' && q.query.where.scan.id === 'scan-one' && q.query.where.scan.userId === 'owner'));
  const readCount = h.readKeys.length;
  h.scan.shareToken = null;
  await assert.rejects(h.api.organicForShare('approved-share', { page: 0, revision: shared.revision }), hasStatus(404));
  assert.equal(h.readKeys.length, readCount, 'revocation cannot be bypassed by cached observations');
});

test('changed domain, point membership or evidence identity rejects a page before mixing snapshots', async () => {
  for (const change of [(h: ReturnType<typeof harness>) => { h.scan.targetDomain = 'changed.test'; }, (h: ReturnType<typeof harness>) => { h.pins[8].evidenceSha256 = 'changed'; }, (h: ReturnType<typeof harness>) => { h.pins.pop(); }]) {
    const h = harness();
    const first = await h.api.organicForScan('scan-one', owner, { page: 0 });
    change(h);
    await assert.rejects(h.api.organicForScan('scan-one', owner, { page: 1, revision: first.revision }), hasStatus(409));
  }
});

test('legacy evidence reads are bounded at four, successful observations cache, failed fetches retry', async () => {
  const h = harness({ count: 8, legacy: true, domain: 'mtjulietpainting.com' });
  const first = await h.api.organicForScan('scan-one', owner, { page: 0 });
  assert.equal(h.peak(), 4); assert.equal(h.readKeys.length, 8);
  assert.equal(first.pins[0].target.position, 3);
  assert.equal(first.pins[0].organic.depth, 9);
  await h.api.organicForScan('scan-one', owner, { page: 0 });
  assert.equal(h.readKeys.length, 8);
  const failed = harness({ count: 1, legacy: true, failRead: true });
  const no = await failed.api.organicForScan('scan-one', owner, { page: 0 });
  assert.equal(no.pins[0].target.status, 'unavailable');
  assert.equal(failed.writes(), 0);
  await failed.api.organicForScan('scan-one', owner, { page: 0 });
  assert.equal(failed.readKeys.length, 2);
});

test('the new path rejects cross-scan keys and oversized compressed or expanded bundles', async () => {
  const invalid = harness({ count: 1, legacy: true });
  invalid.pins[0].dumpsTarUrl = 'scans/private-other/pin/bundle.tar.gz';
  const no = await invalid.api.organicForScan('scan-one', owner, { page: 0 });
  assert.equal(no.pins[0].target.status, 'unavailable'); assert.equal(invalid.readKeys.length, 0);
  const compressed = harness({ count: 1, legacy: true, contentLength: 17 * 1024 * 1024 });
  assert.equal((await compressed.api.organicForScan('scan-one', owner, { page: 0 })).pins[0].target.status, 'unavailable');
  const expanded = harness({ count: 1, legacy: true, bytes: gzipSync(Buffer.alloc(65 * 1024 * 1024)) });
  assert.equal((await expanded.api.organicForScan('scan-one', owner, { page: 0 })).pins[0].target.status, 'unavailable');
  assert.equal(expanded.writes(), 0);
  assert.equal(invalid.api.organicEvidenceKey('https://cdn.test/scans/scan-one/pin/bundle.tar.gz', 'scan-one'), 'scans/scan-one/pin/bundle.tar.gz');
  assert.equal(invalid.api.organicEvidenceKey('scans/scan-one/../other/bundle.tar.gz', 'scan-one'), null);
});

test('domain inference is account/entity scoped and public candidates must already be shared', async () => {
  const h = harness({ count: 1, domain: null, candidates: ['https://www.client.test/', 'client.test'] });
  const data = await h.api.organicForShare('approved-share', { page: 0 });
  assert.equal(data.domainSource, 'account'); assert.equal(data.domain, 'client.test');
  const q = h.queries.find((q) => q.kind === 'domains')!.query;
  assert.equal(q.where.userId, 'owner'); assert.equal(q.where.targetPlaceId, 'place-one');
  assert.deepEqual(q.where.shareToken, { not: null });
  const ambiguous = harness({ count: 1, domain: null, candidates: ['one.test', 'two.test'] });
  const unknown = await ambiguous.api.organicForScan('scan-one', owner, { page: 0 });
  assert.equal(unknown.domainSource, 'missing'); assert.equal(unknown.pins[0].target.status, 'domain_missing');
});

test('Maps-only scans are unsupported without bundle reads and invalid place names fall back to ZIP', async () => {
  const h = harness({ count: 1, legacy: true, targetType: 'mobile_maps' });
  h.pins[0].city = ' Abmps ';
  const data = await h.api.organicForScan('scan-one', owner, { page: 0 });
  assert.equal(data.pins[0].organic.state, 'unsupported'); assert.equal(data.pins[0].target.status, 'unavailable');
  assert.equal(data.pins[0].area, 'ZIP 37122'); assert.equal(h.readKeys.length, 0);
});

test('paging input rejects malformed pages and missing or malformed revisions', () => {
  const h = harness();
  assert.deepEqual(h.api.organicPageFromUrl('https://site.test/organic?page=0'), { page: 0, revision: undefined });
  for (const query of ['page=-1', 'page=1.5', 'page=wat', 'page=1', 'page=1&revision=bad', 'page=0&page=1', 'page=99999999999999999']) assert.throws(() => h.api.organicPageFromUrl('https://site.test/organic?' + query), hasStatus(400));
});

test('shared route applies the brand-host gate and returns private no-store responses', async () => {
  const h = harness({ count: 1 });
  let allowed = false, calls = 0;
  const route = moduleWith('apps/nextjs/src/app/api/share/[scanId]/organic/route.ts', {
    '@stakeout/core/brandHost': { hostOf: (headers: Headers) => headers.get('host') }, '@stakeout/core/grid': { InputError },
    '@/lib/brandShare': { brandForShare: async (token: string, host: string) => { assert.equal(token, 'approved-share'); assert.equal(host, 'agency.test'); return { allowed }; } },
    '@/lib/api': { errorResponse: (error: InputError) => Response.json({ error: error.message }, { status: error.status }) },
    '@/lib/organicReport': { ...h.api, organicForShare: async (...args: Parameters<typeof h.api.organicForShare>) => { calls++; return h.api.organicForShare(...args); } },
  });
  const req = new Request('https://agency.test/api/share/approved-share/organic?page=0', { headers: { host: 'agency.test' } });
  const denied = await route.GET(req, { params: Promise.resolve({ scanId: 'approved-share' }) });
  assert.equal(denied.status, 404); assert.equal(calls, 0);
  allowed = true;
  const response = await route.GET(req, { params: Promise.resolve({ scanId: 'approved-share' }) });
  assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
});
