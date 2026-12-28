import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlueprint, nextBlueprintAttempt, settleBlueprint } from '../packages/core/officeBlueprintStore';
import { officeDailyUsage, officeBudgetAllows } from '../packages/core/officeModelStore';
import { OFFICE_MODEL_LIMITS, OFFICE_MODEL_PROFILES, type OfficeModelSelection } from '../packages/core/officeModelTypes';

const selection: OfficeModelSelection = {
  profileVersion: 'office-model.v1', provider: 'google', fundingMode: 'byok',
  model: OFFICE_MODEL_PROFILES.google.model, credentialId: 'test-key', credentialVersion: 'v'.repeat(32),
  google: { mode: 'express' }, maxCostMicros: OFFICE_MODEL_LIMITS.maxCostMicros,
  maxOutputTokens: OFFICE_MODEL_PROFILES.google.maxOutputTokens,
};
const empty = { provider: null, model: null, fundingMode: null };
const failed = { section: 2, state: 'SETTLED' as const, costMicros: 10_000n, active: false, complete: false };
const held = { ...failed, state: 'RESERVED' as const, costMicros: 0n };

test('a blueprint binds its model and funding on its first reservation', () => {
  assert.equal(nextBlueprintAttempt(empty, 1, [], selection, 80_000), 1);
  assert.equal(nextBlueprintAttempt(selection, 34, [], selection, 80_000), 1);
  for (const section of [0, -1, 0.1, 35, NaN]) {
    assert.throws(() => nextBlueprintAttempt(empty, section, [], selection, 1), /supported section/);
  }
  for (const mismatch of [{ provider: 'openai' }, { model: 'alternate' }, { fundingMode: 'managed' }]) {
    assert.throws(() => nextBlueprintAttempt({ ...selection, ...mismatch }, 3, [], selection, 1), /original model/);
  }
  assert.throws(() => nextBlueprintAttempt(empty, 3, [], { ...selection, maxCostMicros: 1_000_000 }, 1));
});

test('active, completed and unresolved attempts block duplicate provider calls even after a disconnect', () => {
  assert.throws(() => nextBlueprintAttempt(selection, 3, [{ ...held, active: true }], selection, 80_000), /running/);
  assert.throws(() => nextBlueprintAttempt(selection, 2, [{ ...failed, complete: true }], selection, 80_000), /already saved/);
  for (const state of ['RESERVED', 'HELD_UNCERTAIN'] as const) {
    assert.throws(() => nextBlueprintAttempt(selection, 2, [{ ...held, state }], selection, 80_000), /unresolved/);
    assert.equal(nextBlueprintAttempt(selection, 3, [{ ...held, state }], selection, 80_000), 1);
  }
});

test('explicit retries include previous billed attempts in the section cap', () => {
  assert.equal(nextBlueprintAttempt(selection, 2, [failed], selection, 90_000), 2);
  assert.throws(() => nextBlueprintAttempt(selection, 2, [failed], selection, 90_001), /allowance/);
  const released = { ...held, state: 'RELEASED' as const };
  assert.equal(nextBlueprintAttempt(selection, 2, [failed, released], selection, 89_000), 3);
  assert.throws(() => nextBlueprintAttempt(selection, 2, [failed, released, released], selection, 1), /all model attempts/);
  for (const amount of [0, -1, 1.2, NaN, Infinity, 100_001]) {
    assert.throws(() => nextBlueprintAttempt(empty, 3, [], selection, amount), /allowance/);
  }
});

test('both workflows share spending and outstanding reservations, including on installations without blueprint tables', async () => {
  for (const installed of [false, true]) {
    const tx = { $queryRaw: async (q: TemplateStringsArray, ...values: unknown[]) => {
      const sql = q.join('?');
      if (sql.includes('to_regclass')) return [{ installed }];
      assert.deepEqual(values, ['owner-a']);
      if (sql.includes('"OfficeModelUsage"')) return [{ cost: 50n, reserved: 20n, input: 300n, output: 100n }];
      assert.ok(installed);
      assert.ok(sql.includes('"OfficeBlueprintAttempt"'));
      return [{ cost: 75n, reserved: 40n, input: 200n, output: 50n }];
    } } as unknown as Parameters<typeof officeDailyUsage>[0];
    const amount = await officeDailyUsage(tx, 'owner-a');
    assert.deepEqual(amount, installed ?
      { costMicros: 125, reservedMicros: 60, inputTokens: 500, outputTokens: 150 } :
      { costMicros: 50, reservedMicros: 20, inputTokens: 300, outputTokens: 100 });
    assert.equal(officeBudgetAllows(amount.costMicros, amount.reservedMicros, 16, 200), !installed);
  }
});

test('invalid writes fail before querying the database', async () => {
  await assert.rejects(createBlueprint('owner', 'actor', 'bad-key', {}), /Invalid blueprint request/);
  await assert.rejects(createBlueprint('owner', 'actor', 'key-'.repeat(6), { text: 'a'.repeat(2_000_000) }), /smaller evidence/);
  await assert.rejects(settleBlueprint('owner', 'id', { state: 'RELEASED' }, { data: true }), /Invalid model usage/);
  await assert.rejects(settleBlueprint('owner', 'id', { state: 'HELD_UNCERTAIN', costMicros: 10 }), /Invalid model usage/);
  await assert.rejects(settleBlueprint('owner', 'id', { state: 'SETTLED', inputTokens: -1 }), /Invalid model usage/);
});
