import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOfficeScanSnapshot } from '../packages/core/officeAnalysis';
import { buildOfficeAdvancedSnapshot } from '../packages/core/officeAdvancedSpecialists';
import { OFFICE_ADVANCED_SPECIALISTS, OFFICE_SPECIALIST_WORKFLOWS } from '../packages/core/officeSpecialistTypes';
import { officeInputHash, officeScanReceiptInput, officeWorkerHealthFromHeartbeats, officeWorkflowSupported, runOfficeStep, OfficeRuntimeError, type OfficeStepClaim } from '../packages/core/officeRuntime';
import type { OfficeSpecialistInput } from '../packages/core/officeSpecialists';

test('all seven roles have supported reviewed workflows and unknown versions stay closed', () => {
  assert.equal(officeWorkflowSupported('visibility_analyst.v1'), true);
  for (const version of Object.values(OFFICE_SPECIALIST_WORKFLOWS)) assert.equal(officeWorkflowSupported(version), true);
  for (const version of ['map_onebox.v2', 'ai_visibility_strategist.v2', 'conversion_optimization.v2', 'data_scientist.v2', 'arbitrary_agent.v1']) assert.equal(officeWorkflowSupported(version), false);
});

test('advanced admission needs a fresh versioned heartbeat and a fresh worker', () => {
  const now = Date.parse('2026-12-07T20:00:00Z');
  const beat = (name: string, age = 0) => ({ name, updatedAt: new Date(now - age) });
  assert.equal(officeWorkerHealthFromHeartbeats([beat('worker'), beat('worker-specialists-v1')], now).supportsAdvancedSpecialists, false);
  assert.equal(officeWorkerHealthFromHeartbeats([beat('worker-specialists-v2')], now).supportsAdvancedSpecialists, false);
  assert.equal(officeWorkerHealthFromHeartbeats([beat('worker'), beat('worker-specialists-v2', 89_999)], now).supportsAdvancedSpecialists, true);
  assert.equal(officeWorkerHealthFromHeartbeats([beat('worker'), beat('worker-specialists-v2', 90_000)], now).supportsAdvancedSpecialists, false);
  assert.equal(officeWorkerHealthFromHeartbeats([beat('worker', 90_000), beat('worker-specialists-v2')], now).supportsAdvancedSpecialists, false);
  const all = officeWorkerHealthFromHeartbeats([beat('worker'), beat('worker-specialists-v1'), beat('worker-specialists-v2')], now);
  assert.equal(all.supportsGbpSpecialist, true);
  assert.equal(all.supportsReportingSpecialist, true);
});

function inputFor(role: typeof OFFICE_ADVANCED_SPECIALISTS[number]): OfficeSpecialistInput {
  const capturedAt = '2026-12-07T20:00:00.000Z';
  const current = buildOfficeScanSnapshot({ id: 'owned-scan', userId: 'owner', keyword: 'plumber', targetBusiness: 'Example Plumbing',
    targetType: role === 'ai-visibility' ? 'mobile_chrome' : 'mobile_maps', status: 'COMPLETED', totalPins: 1,
    gridSize: 1, spacingKm: 1, centerLat: 28, centerLng: -81, trackAiOverviews: true,
    pins: [{ id: 'owned-pin', scanId: 'owned-scan', rowIdx: 0, colIdx: 0, lat: 28, lng: -81, status: 'COMPLETED', rankFound: 2,
      hasAiOverview: true, insights: { ai: { presence: { status: 'parsed', named: true, listingCitedAsSource: false, websiteCited: false } } } }],
  }, capturedAt);
  const performance = {
    schemaVersion: 1 as const, specialist: 'reporting' as const, userId: 'owner', capturedAt, subject: 'Example Plumbing',
    scanId: 'owned-scan', profileId: null, locationId: null, placeId: null, website: null,
    period: { from: '2026-11-01', to: '2026-11-28', previousFrom: '2026-10-04', previousTo: '2026-10-31', days: 28 },
    sources: [{ id: 'ga4', kind: 'ga4' as const, label: 'Synthetic Analytics', status: 'available' as const, capturedAt, note: 'Synthetic owned source.' }],
    metrics: [{ id: 'ga4.sessions', label: 'Sessions', value: 100, previous: 80, unit: 'count' as const, note: 'Synthetic observations.', sourceIds: ['ga4'] }],
    tables: [], limitations: [],
  };
  const snapshot = buildOfficeAdvancedSnapshot({ schemaVersion: 1, specialist: role, userId: 'owner', subject: 'Example Plumbing', capturedAt,
    scanId: 'owned-scan', profileId: null, locationId: null, placeId: null,
    ...(role === 'data-science' || role === 'conversion' ? { performance } : { current }),
  });
  return { kind: 'specialist', specialist: role, userId: 'owner', clientId: 'owned-client', locationId: null, selectionHash: 'a'.repeat(64), snapshot };
}

test('advanced scan receipts use the protected drawer and cannot cross account or workflow scope', () => {
  for (const role of ['ai-visibility', 'maps-onebox'] as const) {
    const input = inputFor(role), version = OFFICE_SPECIALIST_WORKFLOWS[role];
    const receipt = officeScanReceiptInput(input, 'owner', version);
    assert.equal(receipt?.current.scanId, 'owned-scan');
    assert.equal(receipt?.current.pins[0].pinId, 'owned-pin');
    assert.equal(receipt?.baseline, null);
    assert.throws(() => officeScanReceiptInput(input, 'foreign-account', version), /could not be verified/);
    assert.throws(() => officeScanReceiptInput(input, 'owner', OFFICE_SPECIALIST_WORKFLOWS.gbp), /could not be verified/);
    const altered = structuredClone(input);
    (altered.snapshot as any).current.pins[0].rank = 1;
    assert.throws(() => officeScanReceiptInput(altered, 'owner', version), /could not be verified/);
  }
  assert.equal(officeScanReceiptInput(inputFor('data-science'), 'owner', OFFICE_SPECIALIST_WORKFLOWS['data-science']), null);
});

test('four new roles execute bounded snapshot and compute steps without a provider or model call', async () => {
  for (const role of OFFICE_ADVANCED_SPECIALISTS) {
    const input = inputFor(role);
    const claim: OfficeStepClaim = { stepId: 'step', workOrderId: 'order', userId: 'owner', key: 'SNAPSHOT', fence: 1, attempts: 1,
      leaseUntil: new Date(Date.now() + 60_000), input, inputHash: officeInputHash(input), workflowVersion: OFFICE_SPECIALIST_WORKFLOWS[role] };
    assert.deepEqual(await runOfficeStep(claim), { verified: true, snapshotHash: claim.inputHash, workflowVersion: claim.workflowVersion });
    const report = await runOfficeStep({ ...claim, key: 'COMPUTE' }) as { specialist: string; drafts: unknown[] };
    assert.equal(report.specialist, role);
    assert.deepEqual(report.drafts, []);
    await assert.rejects(runOfficeStep({ ...claim, key: 'ENRICH' }), error => error instanceof OfficeRuntimeError && error.code === 'WORKFLOW_UNSUPPORTED');
    await assert.rejects(runOfficeStep({ ...claim, workflowVersion: 'unknown.v1' }), error => error instanceof OfficeRuntimeError && error.code === 'WORKFLOW_UNSUPPORTED');
  }
});
