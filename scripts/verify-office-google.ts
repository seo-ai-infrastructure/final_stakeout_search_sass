/** Isolated database integration check. Google replies are synthetic; no paid provider is called. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { bindPlatformScan } from '../packages/core/platformClients';
import { createOfficeWorkOrder, getOfficeWorkOrder, claimOfficeStep, runOfficeStep, completeOfficeStep,
  cancelOfficeWorkOrder } from '../packages/core/officeRuntime';
import { saveOfficeModelSettings, resolveOfficeModelSelection, revokeOfficeModelCredential,
  loadOfficeModelKey } from '../packages/core/officeModelStore';
import type { OfficeWorkOrderDetail } from '../packages/core/officeTypes';
import type { OfficeGoogleConnection, OfficeModelSelection } from '../packages/core/officeModelTypes';

const realFetch = globalThis.fetch;
let simulatedRequests = 0;
let expectedSelection: OfficeModelSelection;
let expectedKey = '';

async function runStep(order: OfficeWorkOrderDetail, index: number) {
  const claim = await claimOfficeStep(order.steps[index].id, 0);
  assert.ok(claim, `step ${index} must be claimable`);
  await completeOfficeStep(claim, await runOfficeStep(claim));
}

async function main() {
  const branchId = process.env.OFFICE_TEST_BRANCH_ID;
  if (!process.argv.includes('--isolated-branch') || !process.env.OFFICE_TEST_BRANCH_HOST ||
    new URL(process.env.DATABASE_URL ?? '').hostname !== process.env.OFFICE_TEST_BRANCH_HOST ||
    !branchId?.startsWith('br-') || branchId === 'br-steep-lab-bewh0fmu') {
    throw new Error('An explicitly identified isolated database branch is required.');
  }
  const userId = process.env.OFFICE_VERIFY_ACCOUNT!;
  const scanId = process.env.OFFICE_VERIFY_SCAN!;
  const user = await db.user.findUnique({ where: { id: userId } });
  assert.ok(user?.role === 'ADMIN');
  const source = await db.gridScan.findUnique({ where: { id: scanId } });
  assert.ok(source?.userId === userId && ['COMPLETED', 'PARTIAL'].includes(source.status), 'source must be an existing completed or partial scan');
  const previous = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "OfficeWorkOrder" WHERE "userId"=${userId}
    AND "requestKey" LIKE 'isolated-google-%' AND status IN ('QUEUED','RUNNING')`;
  for (const order of previous) await cancelOfficeWorkOrder(userId, order.id);
  const scanCount = await db.gridScan.count({ where: { userId } });
  const binding = await bindPlatformScan(userId, scanId);
  process.env.OFFICE_MODEL_ENABLED = 'true';
  process.env.OFFICE_GOOGLE_ENABLED = 'true';
  process.env.OFFICE_VAULT_KEY = randomBytes(32).toString('base64');
  delete process.env.OFFICE_GOOGLE_API_KEY;
  delete process.env.OFFICE_OPENAI_API_KEY;
  delete process.env.OFFICE_ANTHROPIC_API_KEY;
  delete process.env.OFFICE_MODEL_DAILY_LIMIT_MICROS;
  const key = () => 'AIza' + randomBytes(26).toString('base64url').slice(0, 35);
  const express: OfficeGoogleConnection = { mode: 'express' };
  const project: OfficeGoogleConnection = { mode: 'project', projectId: 'ai-infrastructure-2026', location: 'global' };
  expectedKey = key();
  const settings = await saveOfficeModelSettings(userId, { provider: 'google', fundingMode: 'byok',
    model: 'gemini-3.8-flash', apiKey: expectedKey, google: express });
  assert.equal(settings.ready, true);
  assert.equal(settings.providers.find(item => item.id === 'google')?.models.length, 2);
  assert.equal(JSON.stringify(settings).includes(expectedKey), false, 'raw key must not be returned');
  expectedSelection = await resolveOfficeModelSelection(userId);
  assert.deepEqual(expectedSelection.google, express);
  assert.equal(expectedSelection.maxOutputTokens, 4096);
  const sealed = (await db.$queryRaw<{ sealedKey: string; connectionJson: OfficeGoogleConnection }[]>`
    SELECT "sealedKey","connectionJson" FROM "OfficeModelCredential" WHERE id=${expectedSelection.credentialId}`)[0];
  assert.ok(sealed.sealedKey && !sealed.sealedKey.includes(expectedKey));
  assert.deepEqual(sealed.connectionJson, express);
  const create = (selection = expectedSelection) => createOfficeWorkOrder({ userId, actorId: userId,
    scanId, ...binding, requestKey: 'isolated-google-' + randomUUID(), analysisMode: 'ai-assisted', modelSelection: selection });

  // Only the expected Google request can leave this workflow, and it is intercepted here.
  globalThis.fetch = async (url, init) => {
    const scope = expectedSelection.google!;
    const path = scope.mode === 'project' ? `/projects/${scope.projectId}/locations/global` : '';
    assert.equal(String(url), `https://aiplatform.googleapis.com/v1${path}/publishers/google/models/${expectedSelection.model}:generateContent`);
    assert.equal(new Headers(init?.headers).get('x-goog-api-key'), expectedKey);
    assert.equal(String(url).includes(expectedKey), false);
    assert.equal(init?.redirect, 'error');
    const request = JSON.parse(String(init?.body));
    assert.equal(request.generationConfig.maxOutputTokens, 4096);
    assert.equal(request.generationConfig.responseMimeType, 'application/json');
    assert.ok(request.generationConfig.responseJsonSchema);
    assert.equal(request.tools, undefined);
    const evidence = JSON.parse(request.contents[0].parts[0].text);
    const pin = evidence.inspectedPins[0];
    const observation = evidence.observations.find((item: { evidencePinIds: string[] }) => item.evidencePinIds.includes(pin.pinId));
    assert.ok(observation);
    simulatedRequests++;
    const findings = [{ title: 'Review captured source coverage',
      interpretation: 'The selected evidence may suggest differences in source coverage across this search area.',
      recommendedAction: 'Review the linked receipts before deciding on a profile change.',
      observationIds: [observation.id], evidencePinIds: [pin.pinId] }];
    return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { role: 'model',
      parts: [{ text: JSON.stringify({ findings }) }] } }],
      usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 25, candidatesTokenCount: 80,
        thoughtsTokenCount: 20, totalTokenCount: 200 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const flash = await create();
  for (let index = 0; index < flash.steps.length; index++) await runStep(flash, index);
  const flashDone = await getOfficeWorkOrder(userId, flash.id);
  assert.ok(flashDone?.report && flashDone.enrichment?.interpretation);
  assert.equal(flashDone.modelStatus, 'succeeded');
  assert.equal(flashDone.modelTokens, 200, 'thought tokens counted; cached prompt tokens not doubled');
  assert.equal(flashDone.modelCostMicros, 900);
  assert.equal(flashDone.modelReservedMicros, 0);
  assert.equal(await getOfficeWorkOrder('unrelated-owner', flash.id), null);

  await assert.rejects(() => saveOfficeModelSettings(userId, { provider: 'google', fundingMode: 'byok',
    model: 'gemini-3.8-flash', google: project }), /replacement API key/);
  await assert.rejects(() => saveOfficeModelSettings(userId, { provider: 'google', fundingMode: 'byok',
    model: 'arbitrary-model', google: express }));
  assert.equal(simulatedRequests, 1);

  expectedKey = key();
  await saveOfficeModelSettings(userId, { provider: 'google', fundingMode: 'byok',
    model: 'gemini-3.5-flash-lite', apiKey: expectedKey, google: project });
  expectedSelection = await resolveOfficeModelSelection(userId);
  assert.equal(expectedSelection.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(expectedSelection.google, project);
  const lite = await create();
  for (let index = 0; index < lite.steps.length; index++) await runStep(lite, index);
  const liteDone = await getOfficeWorkOrder(userId, lite.id);
  assert.ok(liteDone?.report && liteDone.enrichment?.interpretation);
  assert.equal(liteDone.modelStatus, 'succeeded');
  assert.equal(liteDone.modelCostMicros, 280);
  assert.equal(liteDone.modelTokens, 200);

  await assert.rejects(() => saveOfficeModelSettings(userId, { provider: 'google', fundingMode: 'byok',
    model: 'gemini-3.5-flash-lite', google: express, apiKey: key() }));
  assert.equal((await resolveOfficeModelSelection(userId)).credentialId, expectedSelection.credentialId,
    'invalid model/mode must be rejected before replacing a credential');
  await saveOfficeModelSettings(userId, { provider: 'anthropic', fundingMode: 'byok',
    apiKey: 'sk-ant-office-fixture-' + randomUUID().replaceAll('-', '') });
  assert.equal((await resolveOfficeModelSelection(userId)).provider, 'anthropic');
  await saveOfficeModelSettings(userId, { provider: 'google', fundingMode: 'byok', google: project });
  assert.equal((await resolveOfficeModelSelection(userId)).model, 'gemini-3.5-flash-lite',
    'switching providers restores the saved model choice');

  await assert.rejects(() => loadOfficeModelKey(userId, { ...expectedSelection,
    google: { ...project, projectId: 'another-project-2026' } }), /connection changed/);
  await saveOfficeModelSettings(userId, { provider: 'google', fundingMode: 'byok', model: 'gemini-3.8-flash', google: project });
  assert.equal((await resolveOfficeModelSelection(userId)).model, 'gemini-3.8-flash');
  assert.equal(expectedSelection.model, 'gemini-3.5-flash-lite', 'existing work keeps its selected model');
  assert.equal(await loadOfficeModelKey(userId, expectedSelection), expectedKey, 'model change does not re-scope a credential');

  const revoked = await create();
  await runStep(revoked, 0); await runStep(revoked, 1);
  await revokeOfficeModelCredential(userId, 'google');
  await runStep(revoked, 2); await runStep(revoked, 3);
  const blocked = await getOfficeWorkOrder(userId, revoked.id);
  assert.ok(blocked?.report && blocked.modelStatus === 'blocked');
  assert.equal(simulatedRequests, 2, 'revoked key and mismatched scope make no provider requests');
  assert.equal(blocked.phoneSessions, 0);
  assert.equal((await db.user.findUnique({ where: { id: userId } }))?.creditBalance, user.creditBalance);
  assert.equal(await db.gridScan.count({ where: { userId } }), scanCount);
  console.log(JSON.stringify({ ok: true, isolatedBranch: branchId, syntheticProvider: true,
    actualProviderRequests: 0, simulatedProviderRequests: simulatedRequests,
    checks: ['encrypted Google credential', 'express Flash workflow', 'project Flash-Lite workflow',
      'model catalog validation', 'provider choice preservation', 'frozen model and project', 'replacement key for changed scope',
      'thought-token cost accounting', 'cross-account isolation', 'revoked key preserves verified brief',
      'no new scans', 'unchanged phone balance'] }));
}

main().catch(error => { console.error('Isolated Google check failed:', error instanceof Error ? error.message : 'unknown'); process.exitCode = 1; })
  .finally(async () => { globalThis.fetch = realFetch; await db.$disconnect(); });
