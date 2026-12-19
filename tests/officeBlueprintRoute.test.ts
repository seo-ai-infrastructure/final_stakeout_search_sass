import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { InputError } from '../packages/core/grid';
import { defaultOfficeReportingPeriod, officeReportingPeriod } from '../packages/core/officeReporting';
import { officeModelCostMicros } from '../packages/core/officeModel';
import { OFFICE_MODEL_LIMITS, OFFICE_MODEL_PROFILES } from '../packages/core/officeModelTypes';
import type { BlueprintInput } from '../apps/nextjs/src/lib/officeBlueprint';
import type { BlueprintEvidenceSelection } from '../apps/nextjs/src/lib/officeBlueprintEvidence';

const owner = 'workspace-owner', actor = 'signed-in-actor', id = 'blueprint-id-test-001';
const url = 'https://www.stakeoutsearch.com/api/office/blueprints';
const period = defaultOfficeReportingPeriod();
const create = { action: 'create', requestKey: 'office-blueprint-test-001', from: period.from, to: period.to,
  business: 'Example Plumbing', keyword: 'drain repair', surfaces: ['Google Maps'] };
const generate = { action: 'generate', id, section: 1, confirmModel: true, provider: 'google',
  model: OFFICE_MODEL_PROFILES.google.model, fundingMode: 'byok' };

// Bundle the real route, access guard, input parsing, prompt builder and result validation.
// Replace only session, data and provider boundaries. No DB or network access is needed.
const doubles = ['next/server', '@/lib/auth', '@/lib/officeBlueprintEvidence', '@/lib/officeBlueprintPages', '@stakeout/db',
  '@stakeout/core/grid', '@stakeout/core/officeReporting', '@stakeout/core/officeBlueprintStore',
  '@stakeout/core/officeModelStore', '@stakeout/core/officeModel'];
const bundle = build({ entryPoints: ['apps/nextjs/src/app/api/office/blueprints/route.ts'], platform: 'node', format: 'cjs', bundle: true,
  write: false, logLevel: 'silent', plugins: [{ name: 'route-doubles', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => doubles.includes(args.path) ? { path: args.path, namespace: 'double' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'double' }, args => ({ contents: `module.exports = mocks[${JSON.stringify(args.path)}];`, loader: 'js' }));
  } }] });

async function harness(opts: { blocked?: boolean; signedOut?: boolean; unknownUsage?: boolean; deniedSource?: boolean } = {}) {
  const events: string[] = [];
  const results: Record<number, object> = {};
  let saved: BlueprintInput | undefined;
  let selected: BlueprintEvidenceSelection | undefined;
  let inspected: string[] = [];
  let prompt = '';
  let activeSection = 0;
  const row = () => ({ id, userId: owner, actorId: actor, input: saved, results });
  const mocks = {
    'next/server': { NextResponse: Response }, '@stakeout/db': { db: {} },
    '@stakeout/core/grid': { InputError }, '@stakeout/core/officeReporting': { officeReportingPeriod },
    '@/lib/auth': {
      getAuthenticatedUser: async () => {
        if (opts.signedOut) throw new InputError('Signed out', 401);
        return { id: owner, role: opts.blocked ? 'BLOCKED' : 'ADMIN' };
      },
      getSignedInUser: async () => ({ id: actor }),
    },
    '@/lib/officeBlueprintEvidence': { collectBlueprintEvidence: async (user: { id: string }, selection: BlueprintEvidenceSelection) => {
      events.push('collect'); assert.equal(user.id, owner); selected = selection;
      if (opts.deniedSource) throw new InputError('Unavailable source', 403);
      return { period, capturedAt: new Date().toISOString(), sources: [], metrics: [], tables: [], limitations: [],
        ...(selection.scanId ? { subject: 'Saved business', keyword: 'saved query', market: 'Albany', industry: 'Plumber', website: 'https://example.test/' } : {}) };
    } },
    '@/lib/officeBlueprintPages': { collectBlueprintPages: async (site: string | null, urls: string[]) => {
      events.push('inspect'); inspected = [...(site ? [site] : []), ...urls]; return inspected.map(url => ({ url, status: 'read' }));
    } },
    '@stakeout/core/officeBlueprintStore': {
      createBlueprint: async (userId: string, actorId: string, key: string, input: BlueprintInput) => {
        events.push('save'); assert.deepEqual([userId, actorId, key], [owner, actor, create.requestKey]); saved = input; return row();
      },
      listBlueprints: async (userId: string) => { events.push('list'); assert.equal(userId, owner); return saved ? [{ id, business: saved.business }] : []; },
      getBlueprint: async (userId: string, requestedId: string) => {
        events.push('load'); assert.equal(userId, owner);
        if (requestedId !== id || !saved) throw new InputError('Missing blueprint', 404);
        return row();
      },
      reserveBlueprint: async (userId: string, actorId: string, runId: string, section: number) => {
        events.push('reserve'); assert.deepEqual([userId, actorId, runId], [owner, actor, id]); activeSection = section; return 'attempt';
      },
      settleBlueprint: async (userId: string, attempt: string, usage: { state: string }, result?: object) => {
        events.push(usage.state); assert.deepEqual([userId, attempt], [owner, 'attempt']); if (result) results[activeSection] = result;
      },
    },
    '@stakeout/core/officeModelStore': {
      resolveOfficeModelSelection: async (userId: string) => {
        events.push('model'); assert.equal(userId, owner);
        return { provider: generate.provider, model: generate.model, fundingMode: generate.fundingMode,
          maxCostMicros: OFFICE_MODEL_LIMITS.maxCostMicros, maxOutputTokens: OFFICE_MODEL_PROFILES.google.maxOutputTokens };
      },
      loadOfficeModelKey: async (userId: string) => { events.push('key'); assert.equal(userId, owner); return 'private-api-key'; },
    },
    '@stakeout/core/officeModel': { officeModelCostMicros, requestOfficeInterpretation: async (request: { body: object }) => {
      events.push('provider'); prompt = JSON.stringify(request.body);
      if (opts.unknownUsage) throw new Error('private-provider-details');
      const value = activeSection === 34 ? { executive_summary: { first_action: 'Check hours' } } : { research_scope: { status: 'draft' } };
      return { outcome: 'ok', value, inputTokens: 100, outputTokens: 10, costMicros: 20 };
    } },
  };
  const module = { exports: {} as Record<'GET' | 'POST', (req: Request) => Promise<Response>> };
  runInNewContext((await bundle).outputFiles[0].text, { module, exports: module.exports, require: createRequire(import.meta.url),
    mocks, Buffer, Date, URL, Request, Response, TextEncoder, setTimeout, clearTimeout, console });
  return {
    events, results, selected: () => selected, inspected: () => inspected, prompt: () => prompt,
    get: (query = '') => module.exports.GET(new Request(url + query)),
    post: (body: object, origin = new URL(url).origin) => module.exports.POST(new Request(url, {
      method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
    })),
  };
}

test('GET and POST enforce workspace access before any source, store or model read', async () => {
  for (const [options, status] of [[{ signedOut: true }, 401], [{ blocked: true }, 403]] as const) {
    const h = await harness(options);
    assert.equal((await h.get()).status, status);
    assert.equal((await h.post(create)).status, status);
    assert.equal((await h.post(generate)).status, status);
    assert.equal(h.events.length, 0);
  }
  const h = await harness();
  assert.equal((await h.post(create, 'https://outside.test')).status, 403);
  assert.equal((await h.post({ ...create, notes: 'a'.repeat(9000) })).status, 413);
  assert.equal(h.events.length, 0);
});

test('manual creation and saved views use the session workspace and expose no owner or actor IDs', async () => {
  const h = await harness();
  const response = await h.post({ ...create, userId: 'other', actorId: 'other', references: 'https://ignored.test/', scope: '  branch A  ' });
  assert.equal(response.status, 200);
  const { run } = await response.json();
  assert.equal(run.input.scope, 'branch A'); assert.equal(run.input.inspect, false);
  assert.equal('userId' in run || 'actorId' in run, false);
  assert.deepEqual(h.events, ['collect', 'save']);
  const list = await h.get('?userId=other');
  assert.deepEqual((await list.json()).runs.map((r: { id: string }) => r.id), [id]);
  const view = await h.get('?id=' + id + '&userId=other');
  assert.match(view.headers.get('cache-control') ?? '', /no-store/);
  assert.deepEqual((await view.json()).run, run);
  assert.equal((await h.get('?id=bad')).status, 400);
  assert.equal((await h.get('?id=another-workspace-test')).status, 404);
  assert.equal(h.events.includes('model'), false);
});

test('connected creation saves normalized scope and source-derived defaults without calling a model', async () => {
  const h = await harness();
  const sources = { profileId: 'profile-a', locationId: 'accounts/123/locations/456', scanId: 'saved-grid', conversationScanId: 'saved-loop',
    gscSiteUrl: 'sc-domain:example.test', gaPropertyId: 'properties/123', pageUrl: 'https://example.test/contact', confirmSources: true };
  const response = await h.post({ ...create, ...sources, pageUrl: sources.pageUrl + '?private=1#hash', keyword: '', business: '',
    inspect: true, references: 'https://example.test/about?tag=private\nhttps://example.test/contact#hash',
    surfaces: ['Google Maps', 'Google Maps', 'unrecognized'], evidence: { subject: 'forged' } });
  assert.equal(response.status, 200);
  const { input } = (await response.json()).run;
  assert.deepEqual(input.selection, { from: create.from, to: create.to, ...sources });
  assert.equal(h.selected()?.pageUrl, sources.pageUrl);
  assert.deepEqual([input.business, input.keyword, input.market, input.industry], ['Saved business', 'saved query', 'Albany', 'Plumber']);
  assert.deepEqual(input.surfaces, ['Google Maps']);
  assert.deepEqual(h.inspected(), ['https://example.test/', 'https://example.test/about', sources.pageUrl]);
  assert.deepEqual(h.events, ['collect', 'inspect', 'save']);
});

test('invalid scopes, missing confirmations and disallowed inspection URLs fail before data reads', async () => {
  const h = await harness();
  for (const invalid of [
    { latitude: '91', longitude: '40' }, { latitude: '23' }, { requestKey: 'bad' }, { from: 'invalid' }, { surfaces: [] }, { surfaces: ['unsupported'] }, { pageUrl: 'https://example.test/' },
    { profileId: 'profile-a', locationId: 'accounts/123/locations/456' }, { scanId: 'saved' }, { conversationScanId: 'saved' },
    { gscSiteUrl: 'sc-domain:example.test', confirmSources: 'true' }, { gaPropertyId: 'properties/123' },
    { inspect: true, website: 'http://example.test/' }, { inspect: true, references: 'https://user:password@example.test/' },
    { inspect: true, references: Array(8).fill('https://example.test/').join('\n') },
  ]) assert.equal((await h.post({ ...create, ...invalid })).status, 400);
  assert.equal(h.events.length, 0);
  const denied = await harness({ deniedSource: true });
  assert.equal((await denied.post({ ...create, scanId: 'other', confirmSources: true, inspect: true })).status, 403);
  assert.deepEqual(denied.events, ['collect']);
});

test('generation requires explicit consent, a saved run, valid section, unchanged model and ready dependencies', async () => {
  const h = await harness();
  assert.equal((await h.post(create)).status, 200);
  h.events.length = 0;
  for (const invalid of [{ confirmModel: false }, { confirmModel: 'true' }, { id: 'bad' }, { section: 0 }, { section: 1.5 }, { section: 35 }])
    assert.equal((await h.post({ ...generate, ...invalid })).status, 400);
  assert.equal(h.events.length, 0);
  assert.equal((await h.post({ ...generate, id: 'another-workspace-test' })).status, 404);
  for (const section of [30, 33, 34]) assert.equal((await h.post({ ...generate, section })).status, 409);
  assert.equal(h.events.includes('model'), false);
  assert.equal((await h.post({ ...generate, model: 'stale-choice' })).status, 409);
  assert.equal(h.events.some(e => ['key', 'provider', 'reserve'].includes(e)), false);
});

test('confirmed generation uses the frozen evidence, reserves once and settles the requested section', async () => {
  const h = await harness();
  await h.post(create); h.events.length = 0;
  const response = await h.post({ ...generate, userId: 'other', input: { business: 'injected-value' }, keyword: 'injected-value' });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).result, h.results[1]);
  assert.deepEqual(h.events, ['load', 'model', 'key', 'reserve', 'provider', 'SETTLED']);
  assert.ok(h.prompt().includes(create.business)); assert.doesNotMatch(h.prompt(), /injected-value|private-api-key/);
  for (let n = 2; n <= 32; n++) h.results[n] = {};
  assert.equal((await h.post({ ...generate, section: 34 })).status, 409);
  h.results[33] = {};
  assert.equal((await h.post({ ...generate, section: 34 })).status, 200);
});

test('an ambiguous provider failure holds the reservation without retrying or returning private diagnostics', async () => {
  const h = await harness({ unknownUsage: true });
  await h.post(create);
  const response = await h.post(generate);
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /private-provider-details|private-api-key/);
  assert.equal(h.events.filter(e => e === 'provider').length, 1);
  assert.ok(h.events.includes('HELD_UNCERTAIN'));
  assert.equal(h.results[1], undefined);
});
