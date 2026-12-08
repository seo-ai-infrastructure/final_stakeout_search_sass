import test from 'node:test';
import assert from 'node:assert/strict';
import { officeInputHash, officeInputIsIntact, officeClaimIsCurrent, officeRetryDelayMs, officeTerminal, runOfficeStep, OfficeRuntimeError, officeWorkflow, officeWorkflowSupported, officeModelFallback, freezeOfficeModelSelection, officeWorkerHealthFromHeartbeats, type OfficeStepClaim } from '../packages/core/officeRuntime';
import { buildOfficeScanSnapshot, type OfficeAnalysisReport } from '../packages/core/officeAnalysis';
import { OFFICE_MODEL_PROFILES, type OfficeModelSelection } from '../packages/core/officeModelTypes';

test('frozen input survives JSONB object-key reordering but detects changed evidence', () => {
  const input = { current: { scanId: 'scan-a', pins: [{ pinId: 'one', rank: 3, named: true }, { pinId: 'two', rank: null, named: null }] }, baseline: null };
  const fromDatabase = { baseline: null, current: { pins: [{ named: true, rank: 3, pinId: 'one' }, { rank: null, pinId: 'two', named: null }], scanId: 'scan-a' } };
  const digest = officeInputHash(input);
  assert.equal(officeInputIsIntact(fromDatabase, digest), true);
  assert.equal(officeInputIsIntact({ ...fromDatabase, current: { ...fromDatabase.current, pins: [...fromDatabase.current.pins].reverse() } }, digest), false);
  assert.equal(officeInputIsIntact({ ...fromDatabase, current: { ...fromDatabase.current, scanId: 'another-account-scan' } }, digest), false);
  assert.equal(officeInputIsIntact(input, 'bad-hash'), false);
});

test('expired or superseded workers cannot publish an authoritative result', () => {
  const now = new Date('2026-01-01T10:00:00.000Z');
  const valid = { status: 'RUNNING', fence: 8, leaseUntil: new Date('2026-01-01T10:02:00.000Z') };
  assert.equal(officeClaimIsCurrent(valid, 8, now), true);
  assert.equal(officeClaimIsCurrent(valid, 7, now), false);
  assert.equal(officeClaimIsCurrent({ ...valid, status: 'CANCELLED' }, 8, now), false);
  assert.equal(officeClaimIsCurrent({ ...valid, status: 'SUCCEEDED' }, 8, now), false);
  assert.equal(officeClaimIsCurrent({ ...valid, leaseUntil: now }, 8, now), false);
  assert.equal(officeClaimIsCurrent({ ...valid, leaseUntil: null }, 8, now), false);
});

test('recovery cannot reopen terminal assignments and retry delays stay bounded', () => {
  for (const state of ['CANCELLED', 'COMPLETED', 'COMPLETED_WITH_GAPS', 'FAILED']) assert.equal(officeTerminal(state), true);
  for (const state of ['QUEUED', 'RUNNING']) assert.equal(officeTerminal(state), false);
  assert.equal(officeRetryDelayMs(1), 5_000);
  assert.equal(officeRetryDelayMs(2), 10_000);
  assert.equal(officeRetryDelayMs(100), 60_000);
});

function fixtureClaim(): OfficeStepClaim {
  const current = buildOfficeScanSnapshot({
    id: 'saved-scan', userId: 'owner', keyword: 'lawyer near me', targetBusiness: 'Example business', targetType: 'mobile_maps',
    status: 'COMPLETED', totalPins: 1, gridSize: 1, spacingKm: 1, centerLat: 28, centerLng: -81,
    pins: [{ id: 'saved-pin', scanId: 'saved-scan', rowIdx: 0, colIdx: 0, lat: 28, lng: -81, status: 'COMPLETED', rankFound: 3 }],
  }, '2026-01-01T10:00:00.000Z');
  const input = { current, baseline: null };
  return { stepId: 'step', workOrderId: 'order', userId: 'owner', key: 'SNAPSHOT', fence: 1, attempts: 1, leaseUntil: new Date(Date.now() + 60_000), input, inputHash: officeInputHash(input), workflowVersion: 'visibility_analyst.v1' };
}

test('the bounded worker computes from frozen evidence without a provider or database call', async () => {
  const claim = fixtureClaim();
  assert.deepEqual(await runOfficeStep(claim), { verified: true, snapshotHash: claim.inputHash, workflowVersion: 'visibility_analyst.v1' });
  const report = await runOfficeStep({ ...claim, key: 'COMPUTE' }) as OfficeAnalysisReport;
  assert.equal(report.scanId, 'saved-scan');
  assert.equal(report.metrics.find((metric) => metric.key === 'local_top3')?.numerator, 1);
  assert.equal(report.comparison, null);
});

test('an injected account, altered manifest, or expired attempt cannot reach computation', async () => {
  const claim = fixtureClaim();
  await assert.rejects(runOfficeStep({ ...claim, userId: 'another-owner' }), (error: unknown) => error instanceof OfficeRuntimeError && error.code === 'EVIDENCE_SCOPE');
  await assert.rejects(runOfficeStep({ ...claim, inputHash: '0'.repeat(64) }), (error: unknown) => error instanceof OfficeRuntimeError && error.code === 'EVIDENCE_INTEGRITY');
  await assert.rejects(runOfficeStep({ ...claim, leaseUntil: new Date(0) }), (error: unknown) => error instanceof OfficeRuntimeError && error.code === 'LEASE_EXPIRED');
});

test('AI interpretation is an explicit versioned branch while historical verified jobs keep three steps', () => {
  assert.deepEqual(officeWorkflow('verified'), { version: 'visibility_analyst.v1', steps: ['SNAPSHOT','COMPUTE','PUBLISH'] });
  assert.deepEqual(officeWorkflow('ai-assisted'), { version: 'visibility_analyst.ai.v1', steps: ['SNAPSHOT','COMPUTE','ENRICH','PUBLISH'] });
  assert.equal(officeWorkflowSupported('visibility_analyst.ai.v1'), true);
  assert.equal(officeWorkflowSupported('unreviewed-agent-loop.v1'), false);
});

test('an unknown provider outcome has no invented interpretation and never authorizes a retry', () => {
  const selection = { profileVersion: 'office-model.v1' as const, fundingMode: 'byok' as const, provider: 'anthropic' as const,
    model: 'chosen-model', credentialId: 'credential-reference', credentialVersion: 'version-one', maxCostMicros: 100000, maxOutputTokens: 1600 };
  const outcome = officeModelFallback(selection, 'unknown', 'Provider acceptance could not be confirmed.');
  assert.equal(outcome.status, 'unknown');
  assert.equal(outcome.retryable, false);
  assert.equal(outcome.interpretation, undefined);
  assert.equal(outcome.fundingMode, 'byok');
  assert.equal(JSON.stringify(outcome).includes('credential-reference'), false);
});

function savedModelSelection(provider: OfficeModelSelection['provider'] = 'anthropic'): OfficeModelSelection {
  const profile = OFFICE_MODEL_PROFILES[provider];
  return { profileVersion: 'office-model.v1', fundingMode: 'byok', provider, model: profile.model,
    credentialId: 'saved-credential', credentialVersion: 'saved-credential-version', maxCostMicros: 100000, maxOutputTokens: profile.maxOutputTokens,
    ...(provider === 'google' ? { google: { mode: 'express' as const } } : {}),
  };
}

test('Claude workspace survives admission and is bound to frozen input integrity and idempotency', () => {
  const selected = { ...savedModelSelection(), anthropic: { workspaceId: 'wrkspc_01WorkspaceA' } };
  const frozen = freezeOfficeModelSelection(selected);
  assert.deepEqual(frozen.anthropic, { workspaceId: 'wrkspc_01WorkspaceA' });
  assert.notEqual(frozen.anthropic, selected.anthropic);
  const hash = officeInputHash(frozen);
  assert.equal(officeInputIsIntact({ anthropic: frozen.anthropic, ...savedModelSelection() }, hash), true);
  assert.equal(officeInputIsIntact(savedModelSelection(), hash), false);
  selected.anthropic.workspaceId = 'wrkspc_01WorkspaceB';
  assert.equal(frozen.anthropic?.workspaceId, 'wrkspc_01WorkspaceA');
  assert.notEqual(officeInputHash(freezeOfficeModelSelection(selected)), hash);
});

test('default model selections preserve historical hashes and do not acquire a workspace', () => {
  for (const provider of ['anthropic', 'openai', 'google'] as const) {
    const selected = savedModelSelection(provider);
    const frozen = freezeOfficeModelSelection(selected);
    assert.deepEqual(frozen, selected);
    assert.equal(officeInputHash(frozen), officeInputHash(selected));
    assert.equal(Object.hasOwn(frozen, 'anthropic'), false);
  }
});

test('unsupported or cross-provider workspace selection is rejected before admission', () => {
  for (const selected of [
    null,
    { ...savedModelSelection(), anthropic: { workspaceId: 'organization-id' } },
    { ...savedModelSelection('openai'), anthropic: { workspaceId: 'wrkspc_01WorkspaceA' } },
    { ...savedModelSelection('google'), anthropic: { workspaceId: 'wrkspc_01WorkspaceA' } },
  ]) assert.throws(() => freezeOfficeModelSelection(selected), (error: unknown) => error instanceof OfficeRuntimeError && error.code === 'MODEL_NOT_CONFIGURED');
});

test('Claude workspace admission requires a fresh versioned worker capability', () => {
  const now = Date.parse('2026-01-01T10:00:00.000Z');
  const oldWorker = ['worker', 'worker-ai-v1', 'worker-google-v1'].map(name => ({ name, updatedAt: new Date(now) }));
  assert.equal(officeWorkerHealthFromHeartbeats(oldWorker, now).supportsModelInterpretation, true);
  assert.equal(officeWorkerHealthFromHeartbeats(oldWorker, now).supportsClaudeWorkspace, false);
  assert.equal(officeWorkerHealthFromHeartbeats([], now).supportsClaudeWorkspace, false);
  const capability = { name: 'worker-claude-workspace-v1', updatedAt: new Date(now) };
  assert.equal(officeWorkerHealthFromHeartbeats([...oldWorker, capability], now).supportsClaudeWorkspace, true);
  assert.equal(officeWorkerHealthFromHeartbeats([...oldWorker, { ...capability, updatedAt: new Date(now - 90_000) }], now).supportsClaudeWorkspace, false);
  assert.equal(officeWorkerHealthFromHeartbeats([capability], now).supportsClaudeWorkspace, false);
});
