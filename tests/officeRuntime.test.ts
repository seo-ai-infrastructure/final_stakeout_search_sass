import test from 'node:test';
import assert from 'node:assert/strict';
import { officeInputHash, officeInputIsIntact, officeClaimIsCurrent, officeRetryDelayMs, officeTerminal, runOfficeStep, OfficeRuntimeError, type OfficeStepClaim } from '../packages/core/officeRuntime';
import { buildOfficeScanSnapshot, type OfficeAnalysisReport } from '../packages/core/officeAnalysis';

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
  return { stepId: 'step', workOrderId: 'order', userId: 'owner', key: 'SNAPSHOT', fence: 1, attempts: 1, leaseUntil: new Date(Date.now() + 60_000), input, inputHash: officeInputHash(input) };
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
