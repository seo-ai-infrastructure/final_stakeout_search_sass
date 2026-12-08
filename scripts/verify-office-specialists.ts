/** Isolated database integration check. All source data is synthetic; no provider writes occur. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { db } from '@stakeout/db';
import { bootstrapPlatformClients } from '../packages/core/platformClients';
import { bindOfficeGbpSource } from '../apps/nextjs/src/lib/officeSpecialistBindings';
import { claimOfficeAction, findOfficeAction, finishOfficeAction } from '../packages/core/officeActions';
import { cancelOfficeWorkOrder, claimOfficeStep, completeOfficeStep, createOfficeSpecialistWorkOrder,
  existingOfficeSpecialistRequest, getOfficeWorkOrder, getOfficeWorkOrderSnapshot, listOfficeWorkOrders,
  officeInputHash, runOfficeStep } from '../packages/core/officeRuntime';
import { officeGbpPeriod, type OfficeGbpSnapshot } from '../packages/core/officeGbp';
import { defaultOfficeReportingPeriod, type OfficeReportingSnapshot } from '../packages/core/officeReporting';
import { OFFICE_SPECIALISTS_SCHEMA_SQL, type OfficeSpecialistInput } from '../packages/core/officeSpecialists';
import type { OfficeWorkOrderDetail } from '../packages/core/officeTypes';

async function main() {
  const branchId = process.env.OFFICE_TEST_BRANCH_ID;
  if (!process.argv.includes('--isolated-branch') || !process.env.OFFICE_TEST_BRANCH_HOST ||
    new URL(process.env.DATABASE_URL ?? '').hostname !== process.env.OFFICE_TEST_BRANCH_HOST ||
    !branchId?.startsWith('br-') || branchId === 'br-steep-lab-bewh0fmu') {
    throw new Error('An explicitly identified isolated database branch is required.');
  }

  const migration = await readFile(new URL('../docs/office-specialists.sql', import.meta.url), 'utf8');
  const statements = migration.replace(/--[^\n]*/g, '').split(';').map(s => s.trim()).filter(s => s && !/^(BEGIN|COMMIT)$/i.test(s));
  const normalized = (s: string) => s.replace(/\s+/g, ' ').trim();
  assert.deepEqual(statements.map(normalized), OFFICE_SPECIALISTS_SCHEMA_SQL.map(normalized), 'release migration matches runtime schema');
  await bootstrapPlatformClients();
  await db.$transaction(async tx => {
    for (const sql of statements) await tx.$executeRawUnsafe(sql);
  }, { timeout: 30_000 });

  const suffix = randomUUID();
  const userId = 'office-specialists-' + suffix;
  const otherId = 'office-other-' + suffix;
  await db.user.createMany({ data: [userId, otherId].map(id => ({ id, email: id + '@example.invalid', role: 'ADMIN', creditBalance: 17, emailVerifiedAt: new Date() })) });
  const capturedAt = new Date().toISOString();
  const profileId = 'isolated-profile-' + suffix;
  const locationId = 'accounts/123/locations/456';
  const source = { profileId, locationId, placeId: 'ChIJIsolated' + suffix.replaceAll('-', ''), subject: 'Isolated Example Plumbing' };
  const binding = await bindOfficeGbpSource(userId, source);
  assert.deepEqual(await bindOfficeGbpSource(userId, source), binding, 'source binding is idempotent');
  await assert.rejects(() => bindOfficeGbpSource(userId, { ...source, placeId: 'ChIJChanged' + suffix.replaceAll('-', '') }), /different place/);
  const sameName = await bindOfficeGbpSource(userId, { ...source, locationId: 'accounts/123/locations/999', placeId: 'ChIJOther' + suffix.replaceAll('-', '') });
  assert.notEqual(sameName.clientId, binding.clientId, 'same display name does not merge distinct places');

  const section = <T,>(data: T) => ({ data, problem: null });
  const gbpSnapshot: OfficeGbpSnapshot = {
    schemaVersion: 1, specialist: 'gbp', userId, capturedAt, ...source,
    listing: { title: source.subject, description: 'Our existing description.', website: 'https://example.invalid/', phone: '+1 555 0100', primaryCategory: 'Plumber', additionalCategories: [], locality: 'Lakeland', region: 'FL', address: ['1 Example Street'], hasHours: true, hours: [{ day: 'MONDAY', text: '09:00–17:00' }] },
    attributes: section([]), services: section({ listed: [{ name: 'Drain cleaning', description: 'Drain cleaning.' }], suggested: [], canEdit: true }),
    links: section([]), reviews: section({ items: [{ id: 'isolated-review', locationId, stars: 5, text: 'Good service.', postedAt: capturedAt, replyText: null, needsReply: true, deleted: false }], total: 1, hasMore: false }),
    posts: section({ items: [], hasMore: false }), changes: section([]), insights: { data: null, problem: 'Synthetic fixture has no live performance feed.' },
  };
  const period = defaultOfficeReportingPeriod(new Date(capturedAt));
  assert.equal(officeGbpPeriod(new Date(capturedAt)).to, period.to);
  const reportingSnapshot: OfficeReportingSnapshot = {
    schemaVersion: 1, specialist: 'reporting', userId, capturedAt, ...source, scanId: null, website: 'https://example.invalid/', period,
    sources: [{ id: 'fixture:gbp', kind: 'gbp', label: 'Synthetic GBP data', status: 'available', capturedAt, scope: locationId, note: 'Isolated integration fixture.' }],
    metrics: [{ id: 'fixture:clicks', label: 'Website interactions', value: 80, previous: 100, unit: 'count', note: 'Synthetic observations.', sourceIds: ['fixture:gbp'] }],
    tables: [], limitations: [],
  };
  const frozen = (snapshot: OfficeGbpSnapshot | OfficeReportingSnapshot): OfficeSpecialistInput => ({
    kind: 'specialist', specialist: snapshot.specialist, userId, ...binding,
    selectionHash: officeInputHash({ specialist: snapshot.specialist, profileId, locationId, period: snapshot.specialist === 'reporting' ? period : null }), snapshot,
  });
  const gbpInput = frozen(gbpSnapshot), reportingInput = frozen(reportingSnapshot);
  const create = (input: OfficeSpecialistInput, requestKey = 'isolated-specialists-' + randomUUID()) => createOfficeSpecialistWorkOrder({ userId: input.userId, requestKey, frozen: input });
  const key = 'isolated-specialists-' + randomUUID();
  const gbp = await create(gbpInput, key);
  const reporting = await create(reportingInput);
  assert.equal(gbp.scanId, null, 'GBP needs no fabricated scan');
  assert.equal(reporting.scanId, null, 'listing-anchored Reporting needs no fabricated scan');
  assert.equal((await create(gbpInput, key)).id, gbp.id, 'duplicate admission returns the saved order');
  assert.equal((await existingOfficeSpecialistRequest(userId, key, gbpInput.selectionHash))?.id, gbp.id);
  await assert.rejects(() => create({ ...gbpInput, selectionHash: 'f'.repeat(64) }, key), /different assignment/);
  await assert.rejects(() => create(gbpInput), /Two Office assignments/);
  await assert.rejects(() => create({ ...gbpInput, userId: otherId, snapshot: { ...gbpSnapshot, userId: otherId } }), /does not belong/);
  assert.equal(await getOfficeWorkOrder(otherId, gbp.id), null);
  assert.equal(await getOfficeWorkOrderSnapshot(userId, gbp.id), null, 'specialists never masquerade as a Visibility scan receipt');
  assert.equal((await listOfficeWorkOrders(userId, { clientId: sameName.clientId })).length, 0);

  const step = async (order: OfficeWorkOrderDetail, index: number) => {
    const claim = await claimOfficeStep(order.steps[index].id, 0);
    assert.ok(claim, `step ${index} is claimable`);
    assert.equal(await claimOfficeStep(order.steps[index].id, 0), null, 'another worker cannot claim the running step');
    const output = await runOfficeStep(claim);
    if (index === 1) {
      await assert.rejects(() => completeOfficeStep(claim, { ...(output as object), summary: 'An altered, unsupported conclusion.' }), /changed before publication/);
    }
    assert.equal(await completeOfficeStep(claim, output), true);
    assert.equal(await completeOfficeStep(claim, output), false, 'stale completion cannot advance twice');
  };
  await step(gbp, 0); await step(gbp, 1);
  const publish = await claimOfficeStep(gbp.steps[2].id, 0);
  assert.ok(publish);
  const checkpoint = (await db.$queryRaw<{ outputJson: unknown }[]>`SELECT "outputJson" FROM "OfficeWorkOrderStep" WHERE id=${gbp.steps[1].id}`)[0].outputJson;
  await db.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "outputJson"=jsonb_set("outputJson",'{summary}','"Altered checkpoint"'::jsonb) WHERE id=${gbp.steps[1].id}`;
  await assert.rejects(() => runOfficeStep(publish), /publication check/);
  await db.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "outputJson"=${JSON.stringify(checkpoint)}::jsonb WHERE id=${gbp.steps[1].id}`;
  assert.equal(await completeOfficeStep(publish, await runOfficeStep(publish)), true);
  for (let i = 0; i < reporting.steps.length; i++) await step(reporting, i);
  const gbpDone = await getOfficeWorkOrder(userId, gbp.id);
  const reportingDone = await getOfficeWorkOrder(userId, reporting.id);
  assert.equal(gbpDone?.status, 'COMPLETED_WITH_GAPS');
  assert.equal(gbpDone?.specialistReport?.specialist, 'gbp');
  assert.equal(reportingDone?.status, 'COMPLETED');
  assert.equal(reportingDone?.specialistReport?.metrics[0].value, 80);
  assert.equal(reportingDone?.specialistReport?.generatedAt, capturedAt);
  assert.equal(gbpDone?.phoneSessions, 0); assert.equal(reportingDone?.modelTokens, 0);
  assert.ok(gbpDone?.specialistReport?.drafts.length);

  const draftId = gbpDone.specialistReport.drafts[0].id;
  const actionInput = { userId, workOrderId: gbp.id, draftId, requestKey: 'isolated-action-' + randomUUID(), inputHash: officeInputHash({ draftId, text: 'Reviewed fixture text.' }) };
  const action = await claimOfficeAction(actionInput);
  assert.equal(action.created, true);
  const retry = await claimOfficeAction({ ...actionInput, requestKey: 'isolated-action-' + randomUUID() });
  assert.equal(retry.created, false); assert.equal(retry.action.id, action.action.id);
  await assert.rejects(() => claimOfficeAction({ ...actionInput, inputHash: 'f'.repeat(64) }), /already has a submitted action/);
  await assert.rejects(() => claimOfficeAction({ ...actionInput, userId: otherId }), /unavailable/);
  assert.equal(await findOfficeAction(otherId, gbp.id, draftId), null);
  await finishOfficeAction(userId, action.action.id, 'UNKNOWN', 'Synthetic delivery was not attempted; this exercises an ambiguous-outcome record.');
  assert.equal((await claimOfficeAction(actionInput)).action.status, 'UNKNOWN', 'ambiguous actions cannot be re-delivered');
  assert.equal((await getOfficeWorkOrder(userId, gbp.id))?.actions?.[0].status, 'UNKNOWN');

  const cancelled = await create(gbpInput);
  const staleClaim = await claimOfficeStep(cancelled.steps[0].id, 0);
  assert.ok(staleClaim);
  const staleOutput = await runOfficeStep(staleClaim);
  await cancelOfficeWorkOrder(userId, cancelled.id);
  assert.equal(await completeOfficeStep(staleClaim, staleOutput), false, 'cancelled work cannot checkpoint');
  assert.equal((await getOfficeWorkOrder(userId, cancelled.id))?.status, 'CANCELLED');
  assert.equal(await db.gridScan.count({ where: { userId } }), 0);
  assert.equal((await db.user.findUnique({ where: { id: userId } }))?.creditBalance, 17);
  console.log(JSON.stringify({ ok: true, isolatedBranch: branchId, providerRequests: 0, checks: [
    'migration parity', 'exact source binding', 'nullable scan anchors', 'idempotent admission', 'two-job capacity',
    'account and client isolation', 'single step claim', 'deterministic report integrity', 'altered checkpoint rejection',
    'GBP and Reporting publication', 'saved action ledger', 'once-per-draft delivery guard', 'unknown-outcome guard',
    'cancellation fence', 'no new scans', 'unchanged phone balance',
  ] }));
}

main().catch(error => { console.error('Isolated specialist check failed:', error instanceof Error ? error.message : 'unknown'); process.exitCode = 1; })
  .finally(async () => { await db.$disconnect(); process.exit(process.exitCode ?? 0); });
