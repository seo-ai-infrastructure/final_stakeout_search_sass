/**
 * Isolated database integration check. No provider calls or Office steps are executed.
 * Run with --isolated-branch and OFFICE_TEST_BRANCH_ID / OFFICE_TEST_BRANCH_HOST,
 * DATABASE_URL, OFFICE_VERIFY_ACCOUNT and OFFICE_VERIFY_SCAN pointing at a copied test branch.
 * Existing Office tables, an admin account and its completed scan must already exist.
 * Only this script's queued fixtures are cancelled; no rows or branches are deleted.
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { OfficeAnthropicConnection, OfficeModelSelection } from '../packages/core/officeModelTypes';
import type { OfficeFrozenInput } from '../packages/core/officeRuntime';

type Database = (typeof import('@stakeout/db'))['db'];
type Credential = {
  id: string; version: string; sealedKey: string | null; revokedAt: Date | null;
  connectionJson: OfficeAnthropicConnection | null;
};
const realFetch = globalThis.fetch;
let database: Database | undefined;
let blockedFetches = 0;
let stage = 'branch guard';
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const errorCode = (code: string) => (error: unknown) =>
  Boolean(error && typeof error === 'object' && 'code' in error && error.code === code);

async function main() {
  const branchId = process.env.OFFICE_TEST_BRANCH_ID;
  let host: string | undefined;
  try { host = new URL(process.env.DATABASE_URL ?? '').hostname; } catch { /* fail closed below */ }
  if (!process.argv.includes('--isolated-branch') || !process.env.OFFICE_TEST_BRANCH_HOST ||
    host !== process.env.OFFICE_TEST_BRANCH_HOST || !branchId?.startsWith('br-') ||
    branchId === 'br-steep-lab-bewh0fmu') {
    throw new Error('An explicitly identified isolated database branch is required.');
  }
  const userId = process.env.OFFICE_VERIFY_ACCOUNT;
  const scanId = process.env.OFFICE_VERIFY_SCAN;
  assert.ok(userId && scanId, 'An existing copied admin account and source scan are required.');

  // Import database-backed modules only after the same branch/host guard as the Google check.
  const [{ db }, { bindPlatformScan }, runtime, model] = await Promise.all([
    import('@stakeout/db'), import('../packages/core/platformClients'),
    import('../packages/core/officeRuntime'), import('../packages/core/officeModelStore'),
  ]);
  database = db;
  stage = 'fixture preflight';
  const user = await db.user.findUnique({ where: { id: userId } });
  assert.ok(user?.role === 'ADMIN', 'The copied fixture owner must be an admin.');
  const source = await db.gridScan.findUnique({ where: { id: scanId } });
  assert.ok(source?.userId === userId && ['COMPLETED', 'PARTIAL'].includes(source.status),
    'The existing completed or partial source scan must belong to the fixture account.');
  const before = {
    scans: await db.gridScan.count({ where: { userId } }),
    pins: await db.gridPin.count({ where: { scanId } }),
    ledger: await db.creditLedger.count({ where: { userId } }),
    modelUsage: (await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "OfficeModelUsage" WHERE "userId"=${userId}`)[0].n,
  };
  // The database adapter uses WebSocket/TCP. Any fetch after setup is unexpected and is blocked.
  globalThis.fetch = async () => { blockedFetches++; throw new Error('Unexpected outbound fetch blocked by the isolated Claude check.'); };
  process.env.OFFICE_MODEL_ENABLED = 'true';
  process.env.OFFICE_VAULT_KEY = randomBytes(32).toString('base64');
  delete process.env.OFFICE_ANTHROPIC_API_KEY;
  delete process.env.OFFICE_ANTHROPIC_WORKSPACE_ID;
  delete process.env.OFFICE_OPENAI_API_KEY;
  delete process.env.OFFICE_GOOGLE_API_KEY;
  delete process.env.OFFICE_MODEL_DAILY_LIMIT_MICROS;

  const previous = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "OfficeWorkOrder" WHERE "userId"=${userId}
    AND "requestKey" LIKE 'isolated-anthropic-%' AND status IN ('QUEUED','RUNNING')`;
  for (const order of previous) await runtime.cancelOfficeWorkOrder(userId, order.id);
  const binding = await bindPlatformScan(userId, scanId);
  const key = 'sk-ant-office-fixture-' + randomBytes(24).toString('hex');
  const workspaceA: OfficeAnthropicConnection = { workspaceId: 'wrkspc_FixtureA' + randomBytes(8).toString('hex') };
  const workspaceB: OfficeAnthropicConnection = { workspaceId: 'wrkspc_FixtureB' + randomBytes(8).toString('hex') };
  const ownedOrders = new Set<string>();
  let credentialTouched = false;
  const save = (anthropic?: OfficeAnthropicConnection | null) => model.saveOfficeModelSettings(userId,
    { provider: 'anthropic', fundingMode: 'byok', ...(anthropic !== undefined ? { anthropic } : {}) });
  const credential = async (selection: OfficeModelSelection) => {
    const row = (await db.$queryRaw<Credential[]>`SELECT "id","version","sealedKey","revokedAt","connectionJson"
      FROM "OfficeModelCredential" WHERE "id"=${selection.credentialId} AND "userId"=${userId}`)[0];
    assert.ok(row, 'Expected fixture credential must exist.');
    return row;
  };
  const persisted = async (id: string) => {
    const row = (await db.$queryRaw<{ inputJson: OfficeFrozenInput; inputHash: string }[]>`
      SELECT "inputJson","inputHash" FROM "OfficeWorkOrder" WHERE id=${id} AND "userId"=${userId}`)[0];
    assert.ok(row && runtime.officeInputIsIntact(row.inputJson, row.inputHash), 'Saved Office input must retain its integrity hash.');
    assert.equal(JSON.stringify(row.inputJson).includes(key), false, 'Work-order input must never contain a provider key.');
    return row;
  };
  const rotated = async (old: OfficeModelSelection, current: OfficeModelSelection, scope?: OfficeAnthropicConnection) => {
    assert.notEqual(current.credentialId, old.credentialId, 'A scope change must rotate the credential identity.');
    assert.notEqual(current.credentialVersion, old.credentialVersion, 'A scope change must rotate the credential version.');
    const previousKey = await credential(old);
    assert.ok(previousKey.revokedAt && previousKey.sealedKey === null, 'The old credential must be revoked and its ciphertext removed.');
    const next = await credential(current);
    assert.ok(next.sealedKey && !next.sealedKey.includes(key) && next.revokedAt === null, 'Replacement key must be encrypted and active.');
    assert.deepEqual(next.connectionJson, scope ?? null);
    assert.ok(await model.loadOfficeModelKey(userId, current) === key, 'Workspace-only changes must preserve the original synthetic API key.');
    await assert.rejects(model.loadOfficeModelKey(userId, old), errorCode('ANTHROPIC_SCOPE_CHANGED'));
  };

  try {
    stage = 'unscoped synthetic credential';
    credentialTouched = true;
    const settings = await model.saveOfficeModelSettings(userId, {
      provider: 'anthropic', fundingMode: 'byok', apiKey: key, anthropic: null,
    });
    assert.equal(settings.ready, true);
    assert.equal(settings.anthropic, undefined);
    assert.equal(JSON.stringify(settings).includes(key), false, 'Settings must not return raw credentials.');
    const unscoped = await model.resolveOfficeModelSelection(userId);
    assert.equal(unscoped.anthropic, undefined);
    assert.ok(await model.loadOfficeModelKey(userId, unscoped) === key);

    stage = 'workspace A rotation and preservation';
    const scopedSettings = await save(workspaceA);
    const selectionA = await model.resolveOfficeModelSelection(userId);
    assert.deepEqual(selectionA.anthropic, workspaceA);
    assert.deepEqual(scopedSettings.anthropic, workspaceA);
    assert.deepEqual(scopedSettings.providers.find(item => item.id === 'anthropic')?.anthropic, workspaceA);
    await rotated(unscoped, selectionA, workspaceA);
    const stableA = await credential(selectionA);
    await save();
    assert.deepEqual(await model.resolveOfficeModelSelection(userId), selectionA, 'Omitted scope must preserve saved workspace and credential version.');
    await save({ ...workspaceA });
    assert.deepEqual(await model.resolveOfficeModelSelection(userId), selectionA, 'Unchanged workspace must not churn credential versions.');
    const unchangedA = await credential(selectionA);
    assert.ok(stableA.sealedKey === unchangedA.sealedKey, 'Unchanged settings must not reseal the saved key.');

    stage = 'frozen scope and idempotent assignment';
    const inputA = { userId, actorId: userId, scanId, ...binding,
      requestKey: 'isolated-anthropic-' + randomUUID(), analysisMode: 'ai-assisted' as const, modelSelection: selectionA };
    const orderA = await runtime.createOfficeWorkOrder(inputA);
    ownedOrders.add(orderA.id);
    assert.equal(orderA.phoneSessions, 0);
    const frozenA = await persisted(orderA.id);
    assert.deepEqual(frozenA.inputJson.modelSelection, selectionA);
    assert.equal((await runtime.createOfficeWorkOrder(inputA)).id, orderA.id, 'Same frozen input must deduplicate.');
    // Keep credential identity constant here: scope alone must participate in idempotency.
    await assert.rejects(runtime.createOfficeWorkOrder({ ...inputA,
      modelSelection: { ...selectionA, anthropic: workspaceB } }), errorCode('REQUEST_CONFLICT'));

    stage = 'workspace B rotation and stale selection rejection';
    await save(workspaceB);
    const selectionB = await model.resolveOfficeModelSelection(userId);
    await rotated(selectionA, selectionB, workspaceB);
    await assert.rejects(runtime.createOfficeWorkOrder({ ...inputA, modelSelection: selectionB }), errorCode('REQUEST_CONFLICT'));
    assert.deepEqual(await persisted(orderA.id), frozenA, 'Editing a saved connection must not rewrite frozen work-order scope.');
    await runtime.cancelOfficeWorkOrder(userId, orderA.id);
    const orderB = await runtime.createOfficeWorkOrder({ ...inputA,
      requestKey: 'isolated-anthropic-' + randomUUID(), modelSelection: selectionB });
    ownedOrders.add(orderB.id);
    assert.deepEqual((await persisted(orderB.id)).inputJson.modelSelection?.anthropic, workspaceB);
    await runtime.cancelOfficeWorkOrder(userId, orderB.id);

    stage = 'explicit null clears and rotates scope';
    const clearedSettings = await save(null);
    const cleared = await model.resolveOfficeModelSelection(userId);
    assert.equal(cleared.anthropic, undefined);
    assert.equal(clearedSettings.anthropic, undefined);
    assert.equal(clearedSettings.providers.find(item => item.id === 'anthropic')?.anthropic, undefined);
    await rotated(selectionB, cleared);
    assert.deepEqual(await persisted(orderA.id), frozenA);

    stage = 'revoke serialization';
    let release!: () => void;
    let locked!: () => void;
    const acquired = new Promise<void>(resolve => { locked = resolve; });
    const released = new Promise<void>(resolve => { release = resolve; });
    const holder = db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-model-settings'),hashtext(${userId}))`;
      locked();
      await released;
    }, { maxWait: 5000, timeout: 15000 });
    let revokeSettled = false;
    let revoke: ReturnType<typeof model.revokeOfficeModelCredential> | undefined;
    // Surface holder failure without leaving the acquired promise permanently pending.
    void holder.catch(() => locked());
    try {
      await acquired;
      revoke = model.revokeOfficeModelCredential(userId, 'anthropic');
      void revoke.then(() => { revokeSettled = true; }, () => { revokeSettled = true; });
      const deadline = Date.now() + 4000;
      let waiting = false;
      while (Date.now() < deadline) {
        const rows = await db.$queryRaw<{ waiting: boolean }[]>`SELECT EXISTS (
          SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objsubid=2
          AND classid=(hashtext('stakeout-office-model-settings')::bigint & 4294967295)::oid
          AND objid=(hashtext(${userId})::bigint & 4294967295)::oid
        ) AS waiting`;
        if (rows[0]?.waiting) { waiting = true; break; }
        if (revokeSettled) break;
        await pause(50);
      }
      assert.equal(waiting, true, 'Revoke must wait for the same account settings advisory lock.');
      assert.equal(revokeSettled, false, 'Revoke must not complete while the settings lock is held.');
      assert.equal((await credential(cleared)).revokedAt, null, 'The active credential remains intact until revoke acquires the lock.');
    } finally {
      release();
      await Promise.all([holder, ...(revoke ? [revoke] : [])]);
    }
    assert.ok(revoke, 'Revoke operation must have started.');
    const revokedSettings = await revoke;
    assert.equal(revokedSettings.ready, false);
    assert.equal(revokedSettings.providers.find(item => item.id === 'anthropic')?.hasKey, false);
    const closed = await credential(cleared);
    assert.ok(closed.revokedAt && closed.sealedKey === null, 'Revoke must close the current credential.');
    await assert.rejects(model.loadOfficeModelKey(userId, cleared), errorCode('ANTHROPIC_SCOPE_CHANGED'));
    await assert.rejects(save(workspaceA), errorCode('KEY_REQUIRED'), 'Scope-only save after revocation must not resurrect the key.');
    const active = (await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "OfficeModelCredential"
      WHERE "userId"=${userId} AND provider='anthropic' AND "revokedAt" IS NULL`)[0].n;
    assert.equal(active, 0n);
    credentialTouched = false;

    stage = 'no scan, phone, provider or usage side effects';
    for (const id of ownedOrders) {
      const order = await runtime.getOfficeWorkOrder(userId, id);
      assert.ok(order?.status === 'CANCELLED' && order.phoneSessions === 0 && order.modelTokens === 0);
      assert.equal(order.modelCostMicros, 0);
      assert.equal(order.modelReservedMicros, 0);
    }
    assert.equal((await db.user.findUnique({ where: { id: userId } }))?.creditBalance, user.creditBalance);
    assert.equal(await db.creditLedger.count({ where: { userId } }), before.ledger);
    assert.equal(await db.gridScan.count({ where: { userId } }), before.scans);
    assert.equal(await db.gridPin.count({ where: { scanId } }), before.pins);
    assert.equal((await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "OfficeModelUsage" WHERE "userId"=${userId}`)[0].n, before.modelUsage);
    assert.equal(blockedFetches, 0, 'No provider or unexpected fetch may be attempted.');
    console.log(JSON.stringify({ ok: true, isolatedBranch: branchId, actualProviderRequests: 0,
      officeStepsExecuted: 0, fixtureOrders: ownedOrders.size,
      checks: ['unscoped credential', 'same key scoped without re-entry', 'workspace credential rotation',
        'omitted workspace preservation', 'unchanged workspace no churn', 'stale selection denied',
        'frozen assignment scope', 'scope-only idempotency conflict', 'explicit null clearing',
        'revoke settings-lock serialization', 'revoked key cannot resurrect',
        'unchanged phone balance and ledger', 'unchanged scans and pins', 'no model usage'] }));
  } finally {
    // Keep our fixtures inert even when an assertion fails. Never touch unrelated assignments.
    for (const id of ownedOrders) await runtime.cancelOfficeWorkOrder(userId, id);
    if (credentialTouched) await model.revokeOfficeModelCredential(userId, 'anthropic');
  }
}

main().catch(error => {
  console.error('Isolated Claude check failed:', stage, error instanceof Error ? error.message : 'unknown');
  process.exitCode = 1;
}).finally(async () => {
  globalThis.fetch = realFetch;
  await database?.$disconnect();
});
