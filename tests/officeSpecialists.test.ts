import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { InputError } from '../packages/core/grid';
import { officeGbpPeriod, type OfficeGbpSnapshot } from '../packages/core/officeGbp';
import { defaultOfficeReportingPeriod, officeReportingPeriod, type OfficeReportingSnapshot } from '../packages/core/officeReporting';
import { buildOfficeSpecialistReport, validateOfficeSpecialistInput, validOfficeSpecialistReport, specialistWorkflow, type OfficeSpecialistInput } from '../packages/core/officeSpecialists';
import { completeOfficeStep, officeInputHash, OfficeRuntimeError, runOfficeStep, type OfficeStepClaim } from '../packages/core/officeRuntime';
import type { OfficeActionState, OfficeSpecialistDraft } from '../packages/core/officeSpecialistTypes';

const capturedAt = '2026-12-07T16:00:00.000Z';
const user = { id: 'account-a', role: 'AGENCY', email: 'owner@example.test', emailVerifiedAt: new Date(capturedAt) };
const locationId = 'accounts/123/locations/456';
const profileId = 'profile-a';
const requestKey = 'reviewed_request_123456';
const unavailable = () => ({ data: null, problem: 'This source was unavailable.' });
const gbpSnapshot = (): OfficeGbpSnapshot => ({
  schemaVersion: 1, specialist: 'gbp', userId: user.id, capturedAt, subject: 'Example Plumbing', profileId, locationId, placeId: 'ChIJExample',
  listing: { title: 'Example Plumbing', description: 'Existing description.', website: 'https://example.test/', phone: null, primaryCategory: 'Plumber', additionalCategories: [], locality: 'Lakeland', region: 'FL', address: [], hours: null, hasHours: false },
  attributes: unavailable(), services: unavailable(), links: unavailable(), reviews: unavailable(), posts: unavailable(), changes: unavailable(), insights: unavailable(),
});
const reportingSnapshot = (): OfficeReportingSnapshot => ({
  schemaVersion: 1, specialist: 'reporting', userId: user.id, capturedAt, subject: 'Example Plumbing', scanId: null, profileId, locationId, placeId: 'ChIJExample', website: 'https://example.test/',
  period: { ...officeGbpPeriod(new Date(capturedAt)), days: 28 },
  sources: [{ id: 'gbp', label: 'Google Business Profile performance', kind: 'gbp', status: 'unavailable', capturedAt, note: 'Google performance was unavailable.', scope: locationId }],
  metrics: [], tables: [], limitations: ['Google performance was unavailable.'],
});
const frozenInput = (specialist: 'gbp' | 'reporting' = 'gbp'): OfficeSpecialistInput => ({
  kind: 'specialist', specialist, userId: user.id, clientId: 'client-a', locationId: null, selectionHash: 'a'.repeat(64),
  snapshot: specialist === 'gbp' ? gbpSnapshot() : reportingSnapshot(),
});
const claimFor = (specialist: 'gbp' | 'reporting' = 'gbp'): OfficeStepClaim => {
  const input = frozenInput(specialist);
  return { stepId: 'step-a', workOrderId: 'order-a', userId: user.id, key: 'SNAPSHOT', fence: 1, attempts: 1, leaseUntil: new Date(Date.now() + 60_000), input, inputHash: officeInputHash(input), workflowVersion: specialistWorkflow(specialist) };
};
const hasCode = (code: string) => (error: unknown) => error instanceof OfficeRuntimeError && error.code === code;

test('both specialist workflows compute deterministically without requiring a scan or a live source', async () => {
  for (const specialist of ['gbp', 'reporting'] as const) {
    const claim = claimFor(specialist);
    assert.equal(validateOfficeSpecialistInput(claim.input as OfficeSpecialistInput, user.id, claim.workflowVersion), true);
    assert.deepEqual(await runOfficeStep(claim), { verified: true, snapshotHash: claim.inputHash, workflowVersion: claim.workflowVersion });
    const report = await runOfficeStep({ ...claim, key: 'COMPUTE' });
    assert.deepEqual(report, buildOfficeSpecialistReport(claim.input as OfficeSpecialistInput));
    assert.deepEqual(await runOfficeStep({ ...claim, key: 'COMPUTE' }), report);
    assert.equal((report as { generatedAt: string }).generatedAt, capturedAt);
    assert.equal(validOfficeSpecialistReport(report, specialist), true);
  }
});

test('a wrong account, workflow, fingerprint, expired claim, or model step cannot compute a specialist report', async () => {
  const claim = claimFor();
  await assert.rejects(runOfficeStep({ ...claim, userId: 'another-account' }), hasCode('EVIDENCE_SCOPE'));
  await assert.rejects(runOfficeStep({ ...claim, workflowVersion: specialistWorkflow('reporting') }), hasCode('EVIDENCE_SCOPE'));
  await assert.rejects(runOfficeStep({ ...claim, inputHash: '0'.repeat(64) }), hasCode('EVIDENCE_INTEGRITY'));
  await assert.rejects(runOfficeStep({ ...claim, leaseUntil: new Date(0) }), hasCode('LEASE_EXPIRED'));
  await assert.rejects(runOfficeStep({ ...claim, key: 'ENRICH' }), hasCode('WORKFLOW_UNSUPPORTED'));
});

test('specialist checkpoints reject altered report text and evidence before any database write', async () => {
  const claim = claimFor();
  const report = buildOfficeSpecialistReport(claim.input as OfficeSpecialistInput);
  for (const key of ['COMPUTE', 'PUBLISH'] as const) {
    await assert.rejects(completeOfficeStep({ ...claim, key }, { ...report, summary: 'An unsourced claim.' }), hasCode('REPORT_INTEGRITY'));
    await assert.rejects(completeOfficeStep({ ...claim, key, inputHash: '0'.repeat(64) }, report), hasCode('EVIDENCE_INTEGRITY'));
  }
});

test('specialist frozen input rejects visibility fields, malformed bindings, and a changed snapshot owner', () => {
  const good = frozenInput();
  for (const patch of [
    { kind: undefined }, { kind: 'visibility' }, { clientId: 42 }, { clientId: '' }, { locationId: {} },
    { baseline: null }, { analysisMode: 'ai-assisted' }, { modelDeadlineAt: '2026-12-10' }, { current: {} }, { modelSelection: null }, { automation: {} },
    { snapshot: { ...good.snapshot, userId: 'another-account' } },
  ]) assert.equal(validateOfficeSpecialistInput({ ...good, ...patch } as OfficeSpecialistInput, user.id, specialistWorkflow('gbp')), false, JSON.stringify(patch));
});

test('report validation rejects missing source references and malformed records without throwing', () => {
  const report = buildOfficeSpecialistReport(frozenInput());
  const invalid = [
    { ...report, sources: [null] }, { ...report, metrics: [null] }, { ...report, findings: [null] }, { ...report, tables: [null] }, { ...report, drafts: [null] },
    { ...report, generatedAt: 1 }, { ...report, limitations: [null] },
    { ...report, metrics: [{ ...report.metrics[0], sourceIds: ['other-client-source'] }] },
    { ...report, sources: [report.sources[0], report.sources[0]] },
  ];
  for (const value of invalid) assert.equal(validOfficeSpecialistReport(value, 'gbp'), false);
});

// Execute the production route functions with narrow in-memory auth, source and ledger doubles.
// All external operations are mocked; the worker integrity tests above need no database at all.
const compile = async (entry: string, mocked: string[]) => {
  const result = await build({ entryPoints: [entry], platform: 'node', format: 'cjs', bundle: true, write: false, logLevel: 'silent', plugins: [{ name: 'specialist-route-doubles', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => mocked.includes(args.path) ? { path: args.path, namespace: 'specialist-double' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'specialist-double' }, args => ({ contents: `module.exports = __mocks[${JSON.stringify(args.path)}];`, loader: 'js' }));
  } }] });
  return (mocks: Record<string, unknown>) => {
    const module = { exports: {} };
    runInNewContext(result.outputFiles[0].text, { module, exports: module.exports, require: createRequire(import.meta.url), __mocks: mocks, URL, Request, Response, TextEncoder, setTimeout, clearTimeout, console });
    return module.exports as Record<string, (...args: any[]) => Promise<Response>>;
  };
};
const sharedMocks = ['@/lib/auth', '@/lib/api', '@/lib/officeAccess', '@stakeout/core/grid', '@stakeout/core/officeRuntime'];
const sourceBundle = compile('apps/nextjs/src/app/api/office/specialists/route.ts', [...sharedMocks, '@/lib/officeGbp', '@/lib/officeReportingSources', '@/lib/officeAdvancedSources', '@/lib/officeSpecialistBindings', '@stakeout/core/platformClients', '@stakeout/core/officeReporting']);
const actionBundle = compile('apps/nextjs/src/app/api/office/[id]/actions/route.ts', [...sharedMocks, '@/lib/officeGbpActions', '@stakeout/core/officeActions']);
const bindingBundle = compile('apps/nextjs/src/lib/officeSpecialistBindings.ts', ['@stakeout/db', '@stakeout/core/grid']);
const response = (data: unknown, status = 200) => Response.json(data, { status });
const apiErrors = { errorResponse: (error: unknown) => response({ error: error instanceof Error ? error.message : 'Unavailable' }, error instanceof InputError ? error.status : 503) };
const request = (body: unknown, path = '/api/office/specialists') => new Request('https://www.stakeoutsearch.com' + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://www.stakeoutsearch.com' }, body: JSON.stringify(body) });

async function sourceHarness(options: { canAnalyze?: boolean; workerReady?: boolean; existing?: unknown; existingError?: Error; listingClient?: string; hasScan?: boolean; sourceError?: Error } = {}) {
  const events: string[] = [];
  let created: any = null;
  const collector = async (account: typeof user, selection: any) => {
    events.push('collect'); assert.equal(account.id, user.id); assert.equal(selection.profileId, profileId); assert.equal(selection.locationId, locationId);
    if (options.sourceError) throw options.sourceError;
    return options.hasScan ? { ...reportingSnapshot(), scanId: 'scan-a' } : gbpSnapshot();
  };
  const api = (await sourceBundle)({
    '@/lib/auth': { getAuthenticatedUser: async () => user, getSignedInUser: async () => ({ ...user, id: 'team-member' }) },
    '@/lib/api': apiErrors, '@stakeout/core/grid': { InputError },
    '@/lib/officeAccess': { officeAccess: async () => ({ canAnalyze: options.canAnalyze !== false, note: 'Office access paused.' }), officeRequest: (req: Request) => req.json(), officeResponse: response },
    '@/lib/officeGbp': { collectOfficeGbpSnapshot: collector, listOfficeGbpSources: async () => { events.push('inventory'); return { listings: [] }; } },
    '@/lib/officeReportingSources': { collectOfficeReportingSnapshot: collector, listOfficeGoogleSources: async () => { events.push('google-inventory'); return { connected: false, sites: [], properties: [] }; } },
    '@/lib/officeAdvancedSources': { collectOfficeAdvancedSnapshot: async () => { throw new Error('Unexpected advanced source read in a legacy specialist request.'); } },
    '@/lib/officeSpecialistBindings': { projectOfficeGbpBindings: async (_id: string, listings: unknown) => listings, bindOfficeGbpSource: async (account: string, source: any) => { events.push('bind-gbp'); assert.equal(account, user.id); assert.equal(source.profileId, profileId); assert.equal(source.locationId, locationId); assert.equal(source.placeId, 'ChIJExample'); return { clientId: options.listingClient ?? 'client-a', locationId: null }; } },
    '@stakeout/core/platformClients': { bindPlatformScan: async (account: string, scan: string) => { events.push('bind-scan'); assert.equal(account, user.id); assert.equal(scan, 'scan-a'); return { clientId: 'client-a', locationId: 'office-location-a' }; } },
    '@stakeout/core/officeReporting': { officeReportingPeriod, defaultOfficeReportingPeriod },
    '@stakeout/core/officeRuntime': {
      officeInputHash,
      existingOfficeSpecialistRequest: async (account: string, key: string, hash: string) => { events.push('existing'); assert.equal(account, user.id); assert.equal(key, requestKey); assert.match(hash, /^[a-f0-9]{64}$/); if (options.existingError) throw options.existingError; return options.existing ?? null; },
      getOfficeWorkerHealth: async () => ({ supportsGbpSpecialist: options.workerReady !== false, supportsReportingSpecialist: options.workerReady !== false }),
      createOfficeSpecialistWorkOrder: async (input: any) => { events.push('create'); created = input; return { id: 'order-a', status: 'QUEUED', scanId: options.hasScan ? 'scan-a' : null }; },
    },
  });
  return { ...api, events, created: () => created };
}
const assignment = { specialist: 'gbp', profileId, locationId, requestKey };

test('assignment retry returns the owned existing order before provider reads and preserves request conflicts', async () => {
  const prior = { id: 'existing-order', status: 'COMPLETED' };
  const cached = await sourceHarness({ existing: prior });
  assert.equal((await cached.POST(request(assignment))).status, 202);
  assert.deepEqual(cached.events, ['existing']);
  const conflict = await sourceHarness({ existingError: new InputError('This request key belongs to a different assignment.', 409) });
  assert.equal((await conflict.POST(request(assignment))).status, 409);
  assert.deepEqual(conflict.events, ['existing']);
});

test('unavailable capability and malformed source selections fail before source collection', async () => {
  const h = await sourceHarness({ workerReady: false });
  assert.equal((await h.POST(request(assignment))).status, 409);
  assert.ok(!h.events.includes('collect'));
  for (const body of [{ ...assignment, locationId: '' }, { ...assignment, requestKey: 'short' }, { ...assignment, specialist: 'other' }]) {
    const invalid = await sourceHarness();
    assert.equal((await invalid.POST(request(body))).status, 400);
    assert.deepEqual(invalid.events, []);
  }
});

test('preview-only accounts cannot collect sources or assign a specialist', async () => {
  const h = await sourceHarness({ canAnalyze: false });
  const get = await h.GET();
  assert.deepEqual((await get.json()).listings, []);
  assert.equal((await h.POST(request(assignment))).status, 403);
  assert.deepEqual(h.events, []);
});

test('scan-free assignment freezes the effective account, actor, exact selected listing and server binding', async () => {
  const h = await sourceHarness();
  const res = await h.POST(request({ ...assignment, userId: 'foreign', clientId: 'foreign-client', scanId: 'ignored-scan', snapshot: { userId: 'foreign' } }));
  assert.equal(res.status, 202);
  assert.equal((await res.json()).order.scanId, null);
  const input = h.created();
  assert.equal(input.userId, user.id);
  assert.equal(input.actorId, 'team-member');
  assert.equal(input.frozen.userId, user.id);
  assert.equal(input.frozen.snapshot.userId, user.id);
  assert.equal(input.frozen.snapshot.profileId, profileId);
  assert.equal(input.frozen.snapshot.locationId, locationId);
  assert.equal(input.frozen.clientId, 'client-a');
  assert.equal(input.frozen.locationId, null);
  assert.equal(input.frozen.selectionHash, officeInputHash({ specialist: 'gbp', profileId, locationId }));
  assert.deepEqual(h.events, ['existing', 'collect', 'bind-gbp', 'create']);
});

test('a rejected source or contradictory verified client bindings never enqueue an assignment', async () => {
  const denied = await sourceHarness({ sourceError: new InputError('Unknown profile', 403) });
  assert.equal((await denied.POST(request(assignment))).status, 403);
  assert.ok(!denied.events.includes('create'));
  const conflict = await sourceHarness({ hasScan: true, listingClient: 'another-client' });
  const res = await conflict.POST(request({ ...assignment, specialist: 'reporting', scanId: 'scan-a', from: '2026-11-07', to: '2026-12-04', confirmSources: true }));
  assert.equal(res.status, 409);
  assert.deepEqual(conflict.events, ['existing', 'collect', 'bind-scan', 'bind-gbp']);
});

type ActionRecord = { action: OfficeActionState; inputHash: string };
async function actionHarness(options: { missingOrder?: boolean; concurrentReservation?: boolean; executionError?: Error; executionStatus?: number; failFirstFinish?: boolean; preflightError?: Error } = {}) {
  const events: string[] = [];
  const savedDraft = buildOfficeSpecialistReport(frozenInput()).drafts.find(d => d.kind === 'post')!;
  const order = { id: 'order-a', status: 'COMPLETED_WITH_GAPS', snapshotHash: 'b'.repeat(64), specialistReport: { specialist: 'gbp', drafts: [savedDraft] } };
  let ledger: ActionRecord | null = null, writes = 0, finishes = 0;
  const api = (await actionBundle)({
    '@/lib/auth': { getAuthenticatedUser: async () => user }, '@/lib/api': apiErrors, '@stakeout/core/grid': { InputError },
    '@/lib/officeAccess': { officeAccess: async () => ({ canAnalyze: true }), officeRequest: (req: Request) => req.json(), officeResponse: response },
    '@stakeout/core/officeRuntime': { officeInputHash, getOfficeWorkOrder: async (account: string, id: string) => { events.push('order'); assert.equal(account, user.id); assert.equal(id, 'order-a'); return options.missingOrder ? null : order; } },
    '@/lib/officeGbpActions': {
      prepareOfficeGbpAction: async (account: typeof user, draft: OfficeSpecialistDraft, text: string) => { events.push('prepare'); assert.equal(account.id, user.id); assert.equal(draft, savedDraft); if (options.preflightError) throw options.preflightError; return { draft, text }; },
      executeOfficeGbpAction: async (account: typeof user, prepared: { draft: OfficeSpecialistDraft; text: string }) => { events.push('execute'); assert.equal(account.id, user.id); assert.equal(ledger?.action.status, 'RUNNING'); assert.equal(prepared.draft.destination.profileId, profileId); assert.equal(prepared.draft.destination.locationId, locationId); writes++; if (options.executionError) throw options.executionError; return { status: options.executionStatus ?? 200, result: { post: { id: 'accepted-post' } } }; },
    },
    '@stakeout/core/officeActions': {
      findOfficeAction: async (account: string, orderId: string, draftId: string) => { events.push('find'); assert.equal(account, user.id); assert.equal(orderId, order.id); assert.equal(draftId, savedDraft.id); return ledger; },
      claimOfficeAction: async (input: any) => { events.push('claim'); assert.equal(input.userId, user.id); assert.equal(input.workOrderId, order.id); assert.equal(input.draftId, savedDraft.id); ledger = { inputHash: input.inputHash, action: { id: 'action-a', draftId: savedDraft.id, status: 'RUNNING', message: 'Submitting.', updatedAt: capturedAt } }; return { created: !options.concurrentReservation, action: ledger.action }; },
      finishOfficeAction: async (account: string, id: string, status: OfficeActionState['status'], message: string) => { events.push('finish:' + status); assert.equal(account, user.id); assert.equal(id, 'action-a'); finishes++; if (options.failFirstFinish && finishes === 1) throw new Error('Database temporarily unavailable.'); assert.ok(ledger); ledger.action = { ...ledger.action, status, message }; return ledger.action; },
    },
  });
  const body = { draftId: savedDraft.id, text: savedDraft.text, confirm: true, requestKey };
  const post = (patch: Record<string, unknown> = {}) => api.POST(request({ ...body, ...patch }, '/api/office/order-a/actions'), { params: Promise.resolve({ id: order.id }) });
  return { post, events, writes: () => writes, ledger: () => ledger, body, savedDraft };
}

test('action approval requires explicit confirmation and an account-owned completed assignment', async () => {
  const h = await actionHarness();
  assert.equal((await h.post({ confirm: false })).status, 400);
  assert.equal((await h.post({ draftId: 'invented-draft' })).status, 404);
  const foreign = await actionHarness({ missingOrder: true });
  assert.equal((await foreign.post()).status, 404);
  assert.equal(h.writes(), 0);
  assert.equal(foreign.writes(), 0);
  assert.ok(!h.events.includes('claim'));
});

test('approved text uses only the saved destination and receives a durable reservation before delivery', async () => {
  const h = await actionHarness();
  const result = await h.post({ destination: { profileId: 'foreign-profile', locationId: 'foreign-location' }, originalText: 'forged', draft: { kind: 'description' } });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).action.status, 'SUCCEEDED');
  assert.deepEqual(h.events, ['order', 'find', 'prepare', 'claim', 'execute', 'finish:SUCCEEDED']);
  assert.equal(h.writes(), 1);
});

test('repeating an accepted approval is idempotent and edited text cannot reuse its draft', async () => {
  const h = await actionHarness();
  assert.equal((await h.post()).status, 200);
  assert.equal((await h.post({ requestKey: 'another_request_123456' })).status, 200);
  assert.equal((await h.post({ text: h.body.text + ' Changed.' })).status, 409);
  assert.equal(h.writes(), 1);
  assert.equal(h.events.filter(value => value === 'claim').length, 1);
});

test('a concurrent reservation winner prevents a second provider submission', async () => {
  const h = await actionHarness({ concurrentReservation: true });
  assert.equal((await h.post()).status, 409);
  assert.equal(h.writes(), 0);
  assert.equal(h.ledger()?.action.status, 'RUNNING');
});

test('ambiguous provider errors and failed HTTP outcomes remain UNKNOWN and cannot be retried', async () => {
  for (const options of [{ executionError: new Error('Connection closed after acceptance.') }, { executionStatus: 502 }, { executionError: new InputError('Guard or provider error after reservation.', 409) }]) {
    const h = await actionHarness(options);
    const first = await h.post();
    assert.ok(first.status >= 400);
    assert.equal(h.ledger()?.action.status, 'UNKNOWN');
    assert.equal((await h.post()).status, 409);
    assert.equal(h.writes(), 1);
  }
});

test('a stale preflight leaves no reservation and an outcome-save failure never resubmits', async () => {
  const stale = await actionHarness({ preflightError: new InputError('Description changed.', 409) });
  assert.equal((await stale.post()).status, 409);
  assert.equal(stale.ledger(), null);
  assert.equal(stale.writes(), 0);
  const uncertain = await actionHarness({ failFirstFinish: true });
  assert.equal((await uncertain.post()).status, 409);
  assert.equal(uncertain.ledger()?.action.status, 'UNKNOWN');
  assert.equal((await uncertain.post()).status, 409);
  assert.equal(uncertain.writes(), 1);
});

async function existingBindingHarness(sourceKey: string | null, knownClient: string | null = null) {
  const queries: string[] = [];
  const api = (await bindingBundle)({
    '@stakeout/core/grid': { InputError },
    '@stakeout/db': { db: { $transaction: async (fn: (tx: unknown) => unknown) => fn({
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join('?');
        queries.push(sql);
        assert.ok(values.includes(user.id), 'every binding lookup and advisory lock retains the account scope');
        if (sql.includes('pg_advisory_xact_lock')) return [];
        if (sql.includes('FROM platform_resource_bindings')) {
          assert.ok(values.includes(profileId + '|' + locationId));
          return [{ clientId: 'client-a', locationId: 'office-location-a', sourceKey }];
        }
        if (sql.includes('FROM platform_locations')) return knownClient ? [{ id: 'office-location-a', client_id: knownClient }] : [];
        throw new Error('An existing binding must not insert or alter client data.');
      },
    }) } },
  });
  return { api, queries };
}

test('an observed place-ID change cannot silently retain a previously bound client when the new ID is unknown', async () => {
  const h = await existingBindingHarness('google-place:ChIJOriginal');
  await assert.rejects(h.api.bindOfficeGbpSource(user.id, { profileId, locationId, placeId: 'ChIJChanged', subject: 'Same business label' }), (error: unknown) => error instanceof InputError && error.status === 409);
  assert.ok(h.queries.some(query => query.includes('FROM platform_resource_bindings')));
  assert.ok(h.queries.every(query => !/INSERT|UPDATE|DELETE/.test(query)));
});

test('a stable verified listing reuses only its public binding fields and still rejects a different client mapping', async () => {
  const stable = await existingBindingHarness('google-place:ChIJExample', 'client-a');
  const binding = await stable.api.bindOfficeGbpSource(user.id, { profileId, locationId, placeId: 'ChIJExample', subject: 'Changed display name' });
  assert.deepEqual(JSON.parse(JSON.stringify(binding)), { clientId: 'client-a', locationId: 'office-location-a' });
  const conflict = await existingBindingHarness(null, 'another-client');
  await assert.rejects(conflict.api.bindOfficeGbpSource(user.id, { profileId, locationId, placeId: 'ChIJExample', subject: 'Example Plumbing' }), (error: unknown) => error instanceof InputError && error.status === 409);
});
