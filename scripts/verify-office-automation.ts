/** Isolated database check for future-scan rules; never invokes phone capture or external services. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { createOfficeAssignment, setOfficeAssignmentActive, listOfficeAssignments, processOfficeAutomations } from '../packages/core/officeAutomation';
import { recordOfficeScanFinalized } from '../packages/core/officeScanEvents';
import { analyzeOfficeSnapshot, buildOfficeScanSnapshot, type OfficeScanSnapshot } from '../packages/core/officeAnalysis';
import { createOfficeWorkOrder, claimOfficeStep, runOfficeStep, completeOfficeStep,
  getOfficeWorkOrder, cancelOfficeWorkOrder } from '../packages/core/officeRuntime';

async function main() {
  if (!process.argv.includes('--isolated-branch') || !process.env.OFFICE_TEST_BRANCH_HOST ||
    new URL(process.env.DATABASE_URL ?? '').hostname !== process.env.OFFICE_TEST_BRANCH_HOST ||
    !process.env.OFFICE_TEST_BRANCH_ID?.startsWith('br-')) throw new Error('An explicitly identified isolated branch is required.');
  process.env.OFFICE_AUTOMATION_ENABLED = 'true';
  const userId = process.env.OFFICE_VERIFY_ACCOUNT!, scanId = process.env.OFFICE_VERIFY_SCAN!;
  const source = await db.gridScan.findFirst({ where: { id: scanId, userId }, include: { pins: true } });
  const user = await db.user.findUnique({ where: { id: userId } });
  assert.ok(source && user?.role === 'ADMIN');
  const scanCount = await db.gridScan.count({ where: { userId } });
  const rule = await createOfficeAssignment({ userId, actorId: userId, scanId });
  assert.equal((await createOfficeAssignment({ userId, scanId })).id, rule.id, 'one rule per account/campaign');
  assert.equal((await listOfficeAssignments('unrelated-owner')).length, 0);

  // Source timestamps below are simulated finalizations on this isolated database only.
  const finalize = async (failed = false) => db.$transaction(async tx => {
    const scan = await tx.gridScan.update({ where: { id: scanId }, data: failed
      ? { completedAt: new Date(), status: 'FAILED', completedPins: 0, failedPins: source.totalPins }
      : { completedAt: new Date(), status: source.status, completedPins: source.completedPins, failedPins: source.failedPins } });
    return recordOfficeScanFinalized(tx, scan);
  });
  const eventId = await finalize();
  assert.ok(eventId);
  const duplicate = await db.$transaction(async tx => {
    const scan = await tx.gridScan.findUniqueOrThrow({ where: { id: scanId } });
    return recordOfficeScanFinalized(tx, scan);
  });
  assert.equal(duplicate, eventId);
  const event = (await db.$queryRaw<{ snapshotJson: OfficeScanSnapshot; revision: number }[]>`SELECT "snapshotJson",revision FROM "OfficeScanEvent" WHERE id=${eventId}`)[0];
  const full = await db.gridScan.findUniqueOrThrow({ where: { id: scanId }, include: { pins: true } });
  const direct = buildOfficeScanSnapshot(full, event.snapshotJson.frozenAt);
  assert.deepEqual(event.snapshotJson.pins, direct.pins, 'SQL event projection preserves the manual receipt semantics');
  assert.equal(event.snapshotJson.hash, direct.hash);
  const before = analyzeOfficeSnapshot(event.snapshotJson);

  // A later result edit must never change evidence already committed with an event.
  const editedPin = source.pins.find(pin => pin.rankFound !== null && pin.rankFound <= 3)!;
  assert.ok(editedPin);
  await db.gridPin.update({ where: { id: editedPin.id }, data: { rankFound: 23 } });
  await Promise.all([processOfficeAutomations(), processOfficeAutomations()]);
  const dispatch = (await db.$queryRaw<{ workOrderId: string; status: string }[]>`SELECT "workOrderId",status FROM "OfficeAutoDispatch" WHERE "eventId"=${eventId} AND "ruleId"=${rule.id}`)[0];
  assert.equal(dispatch.status, 'ADMITTED');
  const order = await getOfficeWorkOrder(userId, dispatch.workOrderId);
  assert.ok(order && order.executionMode === 'deterministic' && order.steps.length === 3);
  for (const step of order.steps) {
    const claim = await claimOfficeStep(step.id, 0); assert.ok(claim);
    await completeOfficeStep(claim, await runOfficeStep(claim));
  }
  const finished = await getOfficeWorkOrder(userId, order.id);
  assert.deepEqual(finished?.report?.metrics, before.metrics);
  assert.equal(finished?.modelTokens, 0); assert.equal(finished?.phoneSessions, 0);
  assert.equal(Number((await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "OfficeWorkOrder" WHERE "requestKey"=${`auto:${rule.id}:${eventId}`}`)[0].n), 1);
  await db.gridPin.update({ where: { id: editedPin.id }, data: { rankFound: editedPin.rankFound } });

  // Pausing also revokes an already admitted job that has not started its first step.
  const secondEvent = await finalize();
  await processOfficeAutomations();
  const second = (await db.$queryRaw<{ workOrderId: string }[]>`SELECT "workOrderId" FROM "OfficeAutoDispatch" WHERE "eventId"=${secondEvent}`)[0];
  const pending = await getOfficeWorkOrder(userId, second.workOrderId); assert.ok(pending);
  await setOfficeAssignmentActive(userId, rule.id, false);
  assert.equal(await claimOfficeStep(pending.steps[0].id, 0), null);
  assert.equal((await getOfficeWorkOrder(userId, pending.id))?.status, 'CANCELLED');
  await setOfficeAssignmentActive(userId, rule.id, true);
  assert.equal((await listOfficeAssignments(userId)).find(item => item.id === rule.id)?.version, rule.version + 2);
  await processOfficeAutomations();
  assert.equal((await getOfficeWorkOrder(userId, pending.id))?.status, 'CANCELLED', 'resume does not backfill old rule work');

  const blockers = await Promise.all([1,2].map(() => createOfficeWorkOrder({ userId, scanId, requestKey: 'isolated-automation-cap-' + randomUUID() })));
  const deferredEvent = await finalize();
  await processOfficeAutomations();
  const deferred = (await db.$queryRaw<{ id: string; status: string }[]>`SELECT id,status FROM "OfficeAutoDispatch" WHERE "eventId"=${deferredEvent}`)[0];
  assert.equal(deferred.status, 'DEFERRED', 'busy account defers instead of dropping the event');
  for (const item of blockers) await cancelOfficeWorkOrder(userId, item.id);
  await db.$executeRaw`UPDATE "OfficeAutoDispatch" SET "nextAttemptAt"=NOW() WHERE id=${deferred.id}`;
  await processOfficeAutomations();
  assert.equal((await db.$queryRaw<{ status: string }[]>`SELECT status FROM "OfficeAutoDispatch" WHERE id=${deferred.id}`)[0].status, 'ADMITTED');

  const failedEvent = await finalize(true);
  await processOfficeAutomations();
  const failed = (await db.$queryRaw<{ eligibility: string; snapshotJson: unknown; status: string; workOrderId: string | null }[]>`
    SELECT e.eligibility,e."snapshotJson",d.status,d."workOrderId" FROM "OfficeScanEvent" e JOIN "OfficeAutoDispatch" d ON d."eventId"=e.id WHERE e.id=${failedEvent}`)[0];
  assert.equal(failed.eligibility, 'FAILED'); assert.equal(failed.snapshotJson, null);
  assert.equal(failed.status, 'SKIPPED'); assert.equal(failed.workOrderId, null);
  assert.equal((await db.user.findUnique({ where: { id: userId } }))?.creditBalance, user.creditBalance);
  assert.equal(await db.gridScan.count({ where: { userId } }), scanCount);
  console.log(JSON.stringify({ ok: true, isolatedBranch: process.env.OFFICE_TEST_BRANCH_ID,
    checks: ['canonical campaign rule', 'event deduplication', 'monotonic revisions', 'full/projection parity',
      'frozen evidence survives source edits', 'racing matchers produce one work order', 'pause cancels queued work',
      'resume does not backfill', 'busy account preserves event', 'failed capture does not become visibility evidence',
      'zero phone/model usage', 'no new scans'] }));
}

main().catch(error => { console.error('Isolated Office automation check failed:', error instanceof Error ? error.message : 'unknown'); process.exitCode = 1; })
  .finally(() => db.$disconnect());
