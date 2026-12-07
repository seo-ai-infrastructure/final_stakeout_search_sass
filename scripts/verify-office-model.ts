/** Isolated database integration check. Provider replies are synthetic; no paid model is called. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { bindPlatformScan } from '../packages/core/platformClients';
import { createOfficeWorkOrder, getOfficeWorkOrder, claimOfficeStep, runOfficeStep, completeOfficeStep,
  cancelOfficeWorkOrder, recoverOfficeWork, type OfficeStepClaim } from '../packages/core/officeRuntime';
import { saveOfficeModelSettings, resolveOfficeModelSelection, revokeOfficeModelCredential,
  reserveOfficeModelUsage, settleOfficeModelUsage, getOfficeModelSettings } from '../packages/core/officeModelStore';
import type { OfficeWorkOrderDetail } from '../packages/core/officeTypes';

let providerRequests = 0;
let transport: 'success' | 'unknown' = 'success';
const realFetch = globalThis.fetch;

async function claimAndRun(order: OfficeWorkOrderDetail, index: number): Promise<OfficeStepClaim> {
  const claim = await claimOfficeStep(order.steps[index].id, 0);
  assert.ok(claim, `step ${index} must be claimable`);
  await completeOfficeStep(claim, await runOfficeStep(claim));
  return claim;
}

async function prepareModelStep(order: OfficeWorkOrderDetail): Promise<OfficeStepClaim> {
  await claimAndRun(order, 0); await claimAndRun(order, 1);
  const claim = await claimOfficeStep(order.steps[2].id, 0);
  assert.ok(claim && claim.key === 'ENRICH');
  return claim;
}

async function main() {
  if (!process.argv.includes('--isolated-branch') || !process.env.OFFICE_TEST_BRANCH_HOST ||
    new URL(process.env.DATABASE_URL ?? '').hostname !== process.env.OFFICE_TEST_BRANCH_HOST ||
    !process.env.OFFICE_TEST_BRANCH_ID?.startsWith('br-')) throw new Error('An explicitly identified isolated branch is required.');
  const userId = process.env.OFFICE_VERIFY_ACCOUNT!;
  const scanId = process.env.OFFICE_VERIFY_SCAN!;
  const user = await db.user.findUnique({ where: { id: userId } });
  assert.ok(user?.role === 'ADMIN');
  const previousChecks = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND "requestKey" LIKE 'isolated-model-%' AND status IN ('QUEUED','RUNNING')`;
  for (const check of previousChecks) await cancelOfficeWorkOrder(userId, check.id);
  const scanCount = await db.gridScan.count({ where: { userId } });
  const binding = await bindPlatformScan(userId, scanId);
  process.env.OFFICE_MODEL_ENABLED = 'true';
  process.env.OFFICE_VAULT_KEY = randomBytes(32).toString('base64');
  delete process.env.OFFICE_OPENAI_API_KEY;
  delete process.env.OFFICE_ANTHROPIC_API_KEY;
  const testKey = 'sk-office-isolated-fixture-' + randomUUID().replaceAll('-', '');
  const settings = await saveOfficeModelSettings(userId, { provider: 'openai', fundingMode: 'byok', apiKey: testKey });
  assert.equal(settings.ready, true);
  assert.equal(JSON.stringify(settings).includes(testKey), false, 'raw key never returned');
  const selection = await resolveOfficeModelSelection(userId);
  const create = () => createOfficeWorkOrder({ userId, actorId: userId, scanId, ...binding,
    requestKey: 'isolated-model-' + randomUUID(), analysisMode: 'ai-assisted', modelSelection: selection });

  // The only allowed outbound provider operation is intercepted. Database access uses TCP.
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://api.openai.com/v1/responses');
    providerRequests++;
    if (transport === 'unknown') throw new Error('Synthetic interrupted transport');
    const request = JSON.parse(String(init?.body));
    const evidence = JSON.parse(request.input[0].content[0].text);
    const pin = evidence.inspectedPins[0];
    const observation = evidence.observations.find((item: { evidencePinIds: string[] }) => item.evidencePinIds.includes(pin.pinId));
    assert.ok(observation);
    const findings = [{ title: 'Review captured source coverage',
      interpretation: 'The selected evidence may suggest differences in source coverage across this search area.',
      recommendedAction: 'Review the linked receipts and their source details before deciding on a profile change.',
      observationIds: [observation.id], evidencePinIds: [pin.pinId] }];
    return new Response(JSON.stringify({ status: 'completed', usage: { input_tokens: 100, output_tokens: 200 },
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ findings }) }] }],
    }), { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_isolated_fixture' } });
  };

  const success = await create();
  for (let index = 0; index < success.steps.length; index++) await claimAndRun(success, index);
  const done = await getOfficeWorkOrder(userId, success.id);
  assert.ok(done?.report && done.enrichment?.interpretation);
  assert.equal(done.modelStatus, 'succeeded');
  assert.equal(done.modelTokens, 300);
  assert.equal(done.modelCostMicros, 975);
  assert.equal(done.modelReservedMicros, 0);
  assert.equal(providerRequests, 1);
  assert.equal(await getOfficeWorkOrder('unrelated-owner', done.id), null);

  transport = 'unknown';
  const interrupted = await create();
  const original = await prepareModelStep(interrupted);
  const uncertain = await runOfficeStep(original) as { status: string };
  assert.equal(uncertain.status, 'unknown');
  assert.equal(providerRequests, 2);
  // Simulate a crash before the unknown outcome checkpoint commits. Recovery must not resend.
  await db.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "leaseUntil"=NOW()-INTERVAL '1 second' WHERE id=${original.stepId}`;
  await recoverOfficeWork();
  const recovered = await claimOfficeStep(original.stepId, 1);
  assert.equal(recovered, null, 'unknown enrichment is completed with a gap instead of being called again');
  assert.equal((await getOfficeWorkOrder(userId, interrupted.id))?.steps[2].status, 'SUCCEEDED');
  await claimAndRun(interrupted, 3);
  const unresolved = await getOfficeWorkOrder(userId, interrupted.id);
  assert.ok(unresolved?.report && unresolved.modelStatus === 'unknown' && unresolved.modelReservedMicros > 0);
  assert.equal(providerRequests, 2, 'an unknown accepted request is not sent again');

  transport = 'success';
  const first = await create(), second = await create();
  const [claimA, claimB] = await Promise.all([prepareModelStep(first), prepareModelStep(second)]);
  const used = await getOfficeModelSettings(userId);
  process.env.OFFICE_MODEL_DAILY_LIMIT_MICROS = String(used.usageToday.costMicros + used.usageToday.reservedMicros + 10_000);
  const reserve = (claim: OfficeStepClaim) => reserveOfficeModelUsage({ userId, workOrderId: claim.workOrderId,
    stepId: claim.stepId, fence: claim.fence, attempt: claim.attempts, selection, reservedMicros: 10_000 });
  const raced = await Promise.all([reserve(claimA), reserve(claimB)]);
  assert.equal(raced.filter(item => item.kind === 'reserved').length, 1, 'only one request can reserve the last allowance');
  assert.equal(raced.filter(item => item.kind === 'blocked').length, 1);
  for (const item of raced) if (item.kind === 'reserved') await settleOfficeModelUsage(item.id, userId, { state: 'RELEASED', code: 'NOT_SENT' });
  await cancelOfficeWorkOrder(userId, first.id); await cancelOfficeWorkOrder(userId, second.id);
  delete process.env.OFFICE_MODEL_DAILY_LIMIT_MICROS;

  const revoked = await create();
  const frozen = await prepareModelStep(revoked);
  await revokeOfficeModelCredential(userId, 'openai');
  await completeOfficeStep(frozen, await runOfficeStep(frozen));
  await claimAndRun(revoked, 3);
  const blocked = await getOfficeWorkOrder(userId, revoked.id);
  assert.ok(blocked?.report && blocked.modelStatus === 'blocked');
  assert.equal(providerRequests, 2, 'a revoked key cannot make an external request');
  assert.equal(blocked.phoneSessions, 0);
  assert.equal((await db.user.findUnique({ where: { id: userId } }))?.creditBalance, user.creditBalance);
  assert.equal(await db.gridScan.count({ where: { userId } }), scanCount);
  console.log(JSON.stringify({ ok: true, isolatedBranch: process.env.OFFICE_TEST_BRANCH_ID, syntheticProvider: true,
    actualProviderRequests: 0, simulatedProviderRequests: providerRequests,
    checks: ['encrypted settings', 'four-step model workflow', 'validated publication', 'actual usage aggregation',
      'account isolation', 'unknown-outcome recovery without resend', 'atomic concurrent budget reservation',
      'revoked credential preserves verified brief', 'no new scans', 'unchanged phone balance'] }));
}

main().catch(error => { console.error('Isolated Office model check failed:', error instanceof Error ? error.message : 'unknown'); process.exitCode = 1; })
  .finally(async () => { globalThis.fetch = realFetch; await db.$disconnect(); });
