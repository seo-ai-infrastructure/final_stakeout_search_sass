/** Real database acceptance check with synthetic owned sources on an explicitly isolated branch. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { db } from '@stakeout/db';
import { bootstrapPlatformClients, bindPlatformScan } from '../packages/core/platformClients';
import { OFFICE_AUTOMATION_SCHEMA_SQL } from '../packages/core/officeAutomation';
import { buildOfficeScanSnapshot } from '../packages/core/officeAnalysis';
import { recordOfficeScanFinalized } from '../packages/core/officeScanEvents';
import { buildOfficeAdvancedSnapshot, collectOfficeMapObservations } from '../packages/core/officeAdvancedSpecialists';
import { OFFICE_ADVANCED_SPECIALISTS, OFFICE_SPECIALIST_WORKFLOWS } from '../packages/core/officeSpecialistTypes';
import { buildOfficeSpecialistReport, type OfficeSpecialistInput } from '../packages/core/officeSpecialists';
import { defaultOfficeReportingPeriod, type OfficeReportingSnapshot } from '../packages/core/officeReporting';
import { bootstrapOfficeRuntime, cancelOfficeWorkOrder, claimOfficeStep, completeOfficeStep, createOfficeSpecialistWorkOrder,
  dispatchOfficeWork, existingOfficeSpecialistRequest, getOfficeEvidence, getOfficeWorkOrder, listOfficeWorkOrders,
  officeInputHash, runOfficeStep } from '../packages/core/officeRuntime';
import { bootstrapOfficeTelemetry, OFFICE_TELEMETRY_SCHEMA_SQL, readOfficeObservationRecords, readOfficeOutcomeRecords } from '../packages/core/officeTelemetry';

async function main() {
  const branchId = process.env.OFFICE_TEST_BRANCH_ID;
  if (!process.argv.includes('--isolated-branch') || !process.env.OFFICE_TEST_BRANCH_HOST ||
    new URL(process.env.DATABASE_URL ?? '').hostname !== process.env.OFFICE_TEST_BRANCH_HOST ||
    !branchId?.startsWith('br-') || branchId === 'br-steep-lab-bewh0fmu') throw new Error('An explicitly identified isolated branch is required.');
  await bootstrapPlatformClients();
  await bootstrapOfficeRuntime();
  const migration = await readFile(new URL('../docs/office-telemetry.sql', import.meta.url), 'utf8');
  const statements = migration.replace(/--[^\n]*/g, '').split(';').map(s => s.trim()).filter(s => s && !/^(BEGIN|COMMIT)$/i.test(s));
  const normalized = (s: string) => s.replace(/\s+/g, ' ').trim();
  assert.deepEqual(statements.map(normalized), OFFICE_TELEMETRY_SCHEMA_SQL.map(normalized));
  await db.$transaction(async tx => {
    for (const sql of OFFICE_AUTOMATION_SCHEMA_SQL) await tx.$executeRawUnsafe(sql);
    await bootstrapOfficeTelemetry(tx);
  }, { timeout: 30_000 });

  const suffix = randomUUID(), userId = 'office-seven-' + suffix, otherId = 'office-seven-other-' + suffix;
  await db.user.createMany({ data: [userId, otherId].map(id => ({ id, email: id + '@example.invalid', role: 'ADMIN', creditBalance: 19, emailVerifiedAt: new Date() })) });
  const capturedAt = new Date().toISOString(), placeId = 'ChIJOffice' + suffix.replaceAll('-', ''), campaignId = 'synthetic-campaign-' + suffix;
  const createScan = async (prior: boolean) => db.gridScan.create({ data: {
    userId, keyword: 'synthetic plumber', targetBusiness: 'Synthetic Example Plumbing', targetPlaceId: placeId,
    targetType: 'mobile_chrome', trackAiOverviews: true, centerLat: 28, centerLng: -81, zip: '00000', city: 'Synthetic', stateCode: 'FL',
    ispId: 'fixture', gridSize: 1, spacingKm: 1, totalPins: 1, completedPins: 1, failedPins: 0, creditsCharged: 0,
    status: 'COMPLETED', campaignId, createdAt: new Date(Date.now() - (prior ? 14 : 1) * 86_400_000), completedAt: new Date(Date.now() - (prior ? 13 : 0) * 86_400_000),
    pins: { create: { rowIdx: 0, colIdx: 0, lat: 28, lng: -81, zip: '00000', city: 'Synthetic', stateCode: 'FL', status: 'COMPLETED',
      rankFound: prior ? 5 : 1, hasAiOverview: true, proxyMeta: { finderShown: false, rankFrom: prior ? 'map_pack' : 'single_business' },
      insights: { ai: { presence: { status: 'parsed', named: !prior, listingCitedAsSource: false, featured: null, websiteCited: prior ? false : 'verified' } } } } },
  }, include: { pins: true } });
  const baselineRow = await createScan(true), currentRow = await createScan(false);
  const binding = await bindPlatformScan(userId, currentRow.id), baselineBinding = await bindPlatformScan(userId, baselineRow.id);
  assert.equal(baselineBinding.clientId, binding.clientId);
  const current = buildOfficeScanSnapshot(currentRow, capturedAt), baseline = buildOfficeScanSnapshot(baselineRow, capturedAt);
  const priorFlag = process.env.OFFICE_AUTOMATION_ENABLED;
  process.env.OFFICE_AUTOMATION_ENABLED = 'true';
  const event1 = await db.$transaction(tx => recordOfficeScanFinalized(tx, currentRow));
  const event2 = await db.$transaction(tx => recordOfficeScanFinalized(tx, currentRow));
  assert.equal(event1, event2, 'terminal event replay deduplicates');
  if (priorFlag === undefined) delete process.env.OFFICE_AUTOMATION_ENABLED; else process.env.OFFICE_AUTOMATION_ENABLED = priorFlag;

  const period = defaultOfficeReportingPeriod(new Date(capturedAt));
  const performance: OfficeReportingSnapshot = {
    schemaVersion: 1, specialist: 'reporting', userId, capturedAt, subject: current.business, scanId: current.scanId,
    profileId: null, locationId: null, placeId, website: null, period,
    sources: [{ id: 'ga4', kind: 'ga4', label: 'Synthetic Analytics', status: 'available', capturedAt, note: 'Isolated source fixture.' }],
    metrics: [
      { id: 'ga4.sessions', label: 'Sessions', value: 100, previous: 90, unit: 'count', sourceIds: ['ga4'], note: 'Synthetic sessions.' },
      { id: 'ga4.engagedSessions', label: 'Engaged sessions', value: 60, previous: 65, unit: 'count', sourceIds: ['ga4'], note: 'Synthetic sessions.' },
      { id: 'ga4.keyEvents', label: 'Key-event occurrences', value: 9, previous: 8, unit: 'count', sourceIds: ['ga4'], note: 'Configured events, not verified leads.' },
      { id: 'ga4.sessionKeyEventRate', label: 'Session key-event rate', value: 8, previous: 7, unit: 'percent', sourceIds: ['ga4'], note: 'Native session metric.' },
    ], tables: [], limitations: [],
  };
  const completed: string[] = [], titles = new Set<string>();
  for (const role of OFFICE_ADVANCED_SPECIALISTS) {
    const snapshot = buildOfficeAdvancedSnapshot({ schemaVersion: 1, specialist: role, userId, subject: current.business, capturedAt,
      scanId: current.scanId, profileId: null, locationId: null, placeId,
      ...(role === 'data-science' || role === 'conversion' ? { performance } : { current, baseline }),
      ...(role === 'maps-onebox' ? { mapObservations: collectOfficeMapObservations(current, currentRow.pins) } : {}),
    });
    const input: OfficeSpecialistInput = { kind: 'specialist', specialist: role, userId, ...binding, snapshot, selectionHash: officeInputHash({ role, scanId: current.scanId }) };
    const requestKey = 'synthetic-seven-' + randomUUID();
    const order = await createOfficeSpecialistWorkOrder({ userId, requestKey, frozen: input });
    assert.equal(order.workflowVersion, OFFICE_SPECIALIST_WORKFLOWS[role]);
    assert.equal((await existingOfficeSpecialistRequest(userId, requestKey, input.selectionHash))?.id, order.id);
    assert.equal((await createOfficeSpecialistWorkOrder({ userId, requestKey, frozen: input })).id, order.id);
    assert.equal(await getOfficeWorkOrder(otherId, order.id), null);
    const messages: { stepId: string; generation: number }[] = [];
    assert.equal(await dispatchOfficeWork(async (_id, message) => { messages.push(message); }, order.id), 1);
    assert.equal(messages[0].stepId, order.steps[0].id);
    assert.equal(await dispatchOfficeWork(async () => assert.fail('dispatch duplicated'), order.id), 0);
    for (const step of order.steps) {
      const claim = await claimOfficeStep(step.id, 0);
      assert.ok(claim);
      assert.equal(await claimOfficeStep(step.id, 0), null);
      const output = await runOfficeStep(claim);
      if (step.key === 'COMPUTE') await assert.rejects(() => completeOfficeStep(claim, { ...(output as object), summary: 'Unsupported altered conclusion.' }), /changed before publication/);
      assert.equal(await completeOfficeStep(claim, output), true);
      assert.equal(await completeOfficeStep(claim, output), false);
    }
    const saved = await getOfficeWorkOrder(userId, order.id);
    assert.ok(saved?.specialistReport);
    assert.deepEqual(saved.specialistReport, buildOfficeSpecialistReport(input));
    assert.ok(['COMPLETED', 'COMPLETED_WITH_GAPS'].includes(saved.status));
    assert.equal(saved.specialist, role);
    assert.equal(saved.phoneSessions, 0); assert.equal(saved.modelTokens, 0);
    assert.deepEqual(saved.specialistReport.drafts, []);
    assert.ok(saved.specialistReport.findings.length);
    titles.add(saved.specialistReport.title);
    const receipt = await getOfficeEvidence(userId, order.id, current.pins[0].pinId);
    assert.equal(receipt?.evidence.pinId ?? null, role === 'data-science' || role === 'conversion' ? null : current.pins[0].pinId);
    if (receipt) assert.equal(receipt.snapshotHash, saved.snapshotHash);
    assert.equal(await getOfficeEvidence(otherId, order.id, current.pins[0].pinId), null);
    assert.equal(await getOfficeEvidence(userId, order.id, 'foreign-pin'), null);
    if (role === 'ai-visibility' || role === 'maps-onebox') {
      assert.equal(saved.baselineScanId, baseline.scanId);
      assert.equal((await getOfficeEvidence(userId, order.id, baseline.pins[0].pinId))?.evidence.scanId, baseline.scanId);
    }
    const observations = await readOfficeObservationRecords(userId, binding.clientId);
    assert.ok(observations.some(row => row.workOrderId === order.id && row.sourceKind === 'specialist_sources'));
    const outcomes = (await readOfficeOutcomeRecords(userId, binding.clientId)).filter(row => row.workOrderId === order.id);
    assert.ok(outcomes.length);
    for (const outcome of outcomes) {
      assert.equal(outcome.baselineSnapshotHash, saved.snapshotHash);
      assert.equal(outcome.outcomeStatus, 'NOT_MEASURED'); assert.equal(outcome.observedOutcome, null);
      assert.equal(outcome.executionStatus, 'RECOMMENDED');
    }
    const cancelled = await createOfficeSpecialistWorkOrder({ userId, requestKey: 'cancel-' + randomUUID(), frozen: input });
    const stale = await claimOfficeStep(cancelled.steps[0].id, 0); assert.ok(stale);
    await cancelOfficeWorkOrder(userId, cancelled.id);
    assert.equal(await completeOfficeStep(stale, await runOfficeStep(stale)), false);
    completed.push(role);
  }
  assert.equal(titles.size, 4, 'each role produces its own brief');
  assert.equal((await listOfficeWorkOrders(userId)).length, 8);
  assert.equal((await readOfficeObservationRecords(otherId)).length, 0);
  assert.equal((await readOfficeOutcomeRecords(otherId)).length, 0);
  const events = (await readOfficeObservationRecords(userId)).filter(row => row.origin === 'scan_finalization');
  assert.equal(events.length, 1, 'scan event appears once, with revisioned immutable evidence');
  assert.equal(events[0].revision, 1);
  assert.equal((await db.user.findUnique({ where: { id: userId } }))?.creditBalance, 19);
  assert.equal(await db.gridScan.count({ where: { userId } }), 2, 'only the two synthetic fixture scans exist');
  console.log(JSON.stringify({ ok: true, isolatedBranch: branchId, roles: completed, checks: ['versioned admission', 'real durable dispatch', 'idempotent request and dispatch', 'single claims and fences', 'tamper rejection', 'deterministic report publication', 'private current and baseline receipts', 'client and account isolation', 'cancellation', 'immutable observation read model', 'recommendation baselines and unknown outcomes', 'zero phone and model usage'], providerRequests: 0 }));
}
main().catch(error => { console.error('Seven-specialist check failed:', error instanceof Error ? error.message : 'unknown'); process.exitCode = 1; })
  .finally(async () => { await db.$disconnect(); process.exit(process.exitCode ?? 0); });
