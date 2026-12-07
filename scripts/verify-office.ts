/** Explicit release check: creates only Office records for an existing admin-owned scan. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { bindPlatformScan } from '../packages/core/platformClients';
import {
  createOfficeWorkOrder, getOfficeWorkOrder, cancelOfficeWorkOrder, dispatchOfficeWork,
  claimOfficeStep, runOfficeStep, completeOfficeStep, recoverOfficeWork, getOfficeEvidence,
} from '../packages/core/officeRuntime';

async function main() {
  if (!process.argv.includes('--confirm-office-check')) throw new Error('Explicit --confirm-office-check is required.');
  const userId = process.env.OFFICE_VERIFY_ACCOUNT!;
  const scanId = process.env.OFFICE_VERIFY_SCAN!;
  const user = userId ? await db.user.findUnique({ where: { id: userId } }) : null;
  if (!user || user.role !== 'ADMIN' || !scanId) throw new Error('An existing admin account and its completed scan are required.');
  const source = await db.gridScan.findFirst({ where: { id: scanId, userId } });
  assert.ok(source && ['COMPLETED', 'PARTIAL'].includes(source.status));
  const sourceCount = await db.gridScan.count({ where: { userId } });
  const balance = user.creditBalance;
  const binding = await bindPlatformScan(userId, scanId);
  const requestKey = 'office-release-' + randomUUID();
  const input = { userId, actorId: userId, scanId, requestKey, ...binding };
  const order = await createOfficeWorkOrder(input);
  const duplicate = await createOfficeWorkOrder(input);
  assert.equal(duplicate.id, order.id, 'idempotent admission');
  assert.equal(await getOfficeWorkOrder('unrelated-account', order.id), null, 'account isolation');
  for (const step of order.steps) {
    const delivered: { stepId: string; generation: number }[] = [];
    await dispatchOfficeWork(async (_id, message) => { delivered.push(message); }, order.id);
    const message = delivered.find((m) => m.stepId === step.id);
    assert.ok(message, 'successor dispatch intent exists');
    const races = await Promise.all([claimOfficeStep(step.id, message.generation), claimOfficeStep(step.id, message.generation)]);
    assert.equal(races.filter(Boolean).length, 1, 'only one worker claims a step');
    const claim = races.find(Boolean)!;
    const result = await runOfficeStep(claim);
    assert.equal(await completeOfficeStep({ ...claim, fence: claim.fence + 1 }, result), false, 'stale fence cannot publish');
    assert.equal(await completeOfficeStep(claim, result), true);
  }
  const finished = await getOfficeWorkOrder(userId, order.id);
  assert.ok(finished?.report && ['COMPLETED', 'COMPLETED_WITH_GAPS'].includes(finished.status));
  assert.equal(finished.steps.every((step) => step.status === 'SUCCEEDED'), true);
  assert.equal(finished.phoneSessions, 0);
  assert.equal(finished.modelTokens, 0);
  const firstPin = finished.report.evidence[0]?.pinId;
  assert.ok(firstPin && await getOfficeEvidence(userId, order.id, firstPin));
  assert.equal(await getOfficeEvidence('unrelated-account', order.id, firstPin), null);
  assert.equal(await getOfficeEvidence(userId, order.id, 'unrelated-pin'), null);

  // Exercise recovery using only a fresh verification assignment, then retain it as cancelled.
  const recovery = await createOfficeWorkOrder({ ...input, requestKey: 'office-recovery-' + randomUUID() });
  const first = recovery.steps[0];
  const original = await claimOfficeStep(first.id, 0);
  assert.ok(original);
  await db.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "leaseUntil"=NOW()-INTERVAL '1 second' WHERE "id"=${first.id} AND "workOrderId"=${recovery.id}`;
  await recoverOfficeWork();
  const resumed = await claimOfficeStep(first.id, 1);
  assert.ok(resumed && resumed.fence > original.fence, 'expired attempt is resumed with a new fence');
  assert.equal(await completeOfficeStep(original, { verified: true }), false);
  await cancelOfficeWorkOrder(userId, recovery.id);
  assert.equal(await completeOfficeStep(resumed, { verified: true }), false, 'cancelled work cannot publish');
  assert.equal(await claimOfficeStep(first.id, 1), null);
  assert.equal((await getOfficeWorkOrder(userId, recovery.id))?.status, 'CANCELLED');

  assert.equal((await db.user.findUnique({ where: { id: userId } }))?.creditBalance, balance, 'no phone-session debit');
  assert.equal(await db.gridScan.count({ where: { userId } }), sourceCount, 'no new scans');
  console.log(JSON.stringify({ ok: true, orderId: order.id, cancelledRecoveryId: recovery.id,
    status: finished.status, scanId, points: finished.report.coverage, metrics: finished.report.metrics,
    checks: ['idempotency', 'owner isolation', 'single claim', 'fencing', 'checkpoint dispatch', 'publication', 'evidence scope', 'recovery', 'cancellation', 'unchanged phone balance', 'no new scans'],
  }));
}

main().catch((error) => { console.error('Office verification failed:', error instanceof Error ? error.message : 'unknown error'); process.exitCode = 1; }).finally(() => db.$disconnect());
