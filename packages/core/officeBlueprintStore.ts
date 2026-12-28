import { randomUUID } from 'node:crypto';
import type { Prisma } from '@stakeout/db';
import { InputError } from './grid';
import { validOfficeRequestKey } from './platformIdentity';
import { OFFICE_MODEL_LIMITS, type OfficeModelSelection } from './officeModelTypes';
import {
  blueprintStoreExists, dailyLimit, officeBudgetAllows, officeDailyUsage, validOfficeModelSelection,
} from './officeModelStore';

const database = async () => (await import('@stakeout/db')).db;
type Tx = Prisma.TransactionClient;
type Payload = Record<string, unknown>;
export type BlueprintRow = {
  id: string; userId: string; actorId: string; createdAt: string; updatedAt: string;
  input: Payload; results: Record<string, Payload>;
  model: string | null; provider: string | null; fundingMode: string | null;
  costMicros: number; reservedMicros: number; busy: number | null; uncertain: number[];
};
type Summary = { id: string; updatedAt: string; business: string; keyword: string; completed: number; scope: string };
type Run = Pick<BlueprintRow, 'model' | 'provider' | 'fundingMode'> & { credentialVersion?: string | null };
type Usage = {
  state: 'SETTLED' | 'RELEASED' | 'HELD_UNCERTAIN';
  costMicros?: number; inputTokens?: number; outputTokens?: number;
};

/** Install the two additive tables on first explicit creation only. A read never runs DDL. */
async function ensureStore(tx: Tx) {
  if (await blueprintStoreExists(tx)) return;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-blueprints-v1'))`;
  if (await blueprintStoreExists(tx)) return;
  await tx.$executeRaw`CREATE TABLE IF NOT EXISTS "OfficeBlueprint" (
    "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    "actorId" TEXT NOT NULL, "requestKey" TEXT NOT NULL, "input" JSONB NOT NULL,
    "provider" TEXT, "model" TEXT, "fundingMode" TEXT, "credentialVersion" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("userId", "requestKey"), UNIQUE ("userId", id)
  )`;
  await tx.$executeRaw`CREATE INDEX IF NOT EXISTS "OfficeBlueprint_owner"
    ON "OfficeBlueprint" ("userId", "updatedAt" DESC)`;
  await tx.$executeRaw`CREATE TABLE IF NOT EXISTS "OfficeBlueprintAttempt" (
    "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "actorId" TEXT NOT NULL,
    "blueprintId" TEXT NOT NULL, "section" INTEGER NOT NULL CHECK ("section" BETWEEN 1 AND 34),
    "attempt" INTEGER NOT NULL CHECK ("attempt" BETWEEN 1 AND 3),
    "state" TEXT NOT NULL CHECK ("state" IN ('RESERVED','SETTLED','RELEASED','HELD_UNCERTAIN')),
    "reservedMicros" BIGINT NOT NULL CHECK ("reservedMicros" > 0),
    "costMicros" BIGINT NOT NULL DEFAULT 0 CHECK ("costMicros" >= 0),
    "inputTokens" INTEGER NOT NULL DEFAULT 0, "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "finishedAt" TIMESTAMPTZ,
    "result" JSONB CHECK ("result" IS NULL OR "state"='SETTLED'),
    FOREIGN KEY ("userId", "blueprintId") REFERENCES "OfficeBlueprint" ("userId", id) ON DELETE CASCADE,
    UNIQUE ("blueprintId", "section", "attempt")
  )`;
  await tx.$executeRaw`CREATE INDEX IF NOT EXISTS "OfficeBlueprintAttempt_owner"
    ON "OfficeBlueprintAttempt" ("userId", "createdAt")`;
  await tx.$executeRaw`CREATE UNIQUE INDEX IF NOT EXISTS "OfficeBlueprintAttempt_once"
    ON "OfficeBlueprintAttempt" ("blueprintId", "section")
    WHERE "state" IN ('RESERVED','HELD_UNCERTAIN') OR "result" IS NOT NULL`;
}

export async function createBlueprint(userId: string, actorId: string, requestKey: string, input: Payload): Promise<BlueprintRow> {
  if (!validOfficeRequestKey(requestKey) || !userId || !actorId) throw new InputError('Invalid blueprint request.');
  // A length-limited page excerpt can end halfway through an emoji. PostgreSQL
  // JSONB rejects lone surrogates and NUL even when escaped in JSON.
  const payload = JSON.stringify(input, (key, value) => {
    if (/[\u0000\uD800-\uDFFF]/u.test(key)) throw new InputError('The evidence contains an invalid field name.');
    return typeof value === 'string' ? value.replace(/[\u0000\uD800-\uDFFF]/gu, '\uFFFD') : value;
  });
  if (!payload || Buffer.byteLength(payload) > 2_000_000) throw new InputError('Choose a smaller evidence set.', 413);
  const db = await database();
  const id = await db.$transaction(async tx => {
    await ensureStore(tx);
    const [created] = await tx.$queryRaw<{id: string}[]>`
      INSERT INTO "OfficeBlueprint" (id, "userId", "actorId", "requestKey", input)
      VALUES (${randomUUID()}, ${userId}, ${actorId}, ${requestKey}, ${payload}::jsonb)
      ON CONFLICT ("userId", "requestKey") DO NOTHING RETURNING id`;
    if (created) return created.id;
    // Reuse the first capture on reconnect, but never across different source
    // selections, periods, search surfaces or business details.
    const [previous] = await tx.$queryRaw<{id: string}[]>`
      SELECT id FROM "OfficeBlueprint" WHERE "userId"=${userId} AND "requestKey"=${requestKey}
        AND "actorId"=${actorId} AND (input - 'evidence' - 'pages') = (${payload}::jsonb - 'evidence' - 'pages')`;
    if (!previous) throw new InputError('That request already belongs to another blueprint. Start a new one.', 409);
    return previous.id;
  }, { timeout: 30_000 });
  return getBlueprint(userId, id);
}

function missing(): never { throw new InputError('This blueprint is unavailable in the current account.', 404); }

export async function listBlueprints(userId: string): Promise<Summary[]> {
  const db = await database();
  if (!await blueprintStoreExists(db)) return [];
  const rows = await db.$queryRaw<(Omit<Summary, 'updatedAt'> & {updatedAt: Date})[]>`
    SELECT b.id, b."updatedAt", b.input->>'business' AS business, b.input->>'keyword' AS keyword,
      COALESCE(b.input->>'scope','') AS scope,
      (SELECT COUNT(*)::int FROM "OfficeBlueprintAttempt" a
        WHERE a."userId"=b."userId" AND a."blueprintId"=b.id AND a.result IS NOT NULL) AS completed
    FROM "OfficeBlueprint" b WHERE b."userId"=${userId} ORDER BY b."updatedAt" DESC, b.id LIMIT 100`;
  return rows.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
}

export async function getBlueprint(userId: string, id: string): Promise<BlueprintRow> {
  const db = await database();
  if (!await blueprintStoreExists(db)) missing();
  type Raw = Omit<BlueprintRow, 'createdAt' | 'updatedAt' | 'costMicros' | 'reservedMicros'> & {
    createdAt: Date; updatedAt: Date; costMicros: bigint; reservedMicros: bigint;
  };
  // A dropped response never proves that a provider call was free. Show stale attempts as
  // uncertain after the request window, and retain the reservation until reconciled.
  const [run] = await db.$queryRaw<Raw[]>`
    SELECT b.id, b."userId", b."actorId", b.input, b."createdAt", b."updatedAt", b.provider, b.model, b."fundingMode",
      COALESCE(jsonb_object_agg(a.section::text, a.result) FILTER (WHERE a.result IS NOT NULL), '{}'::jsonb) AS results,
      COALESCE(SUM(a."costMicros"),0)::bigint AS "costMicros",
      COALESCE(SUM(a."reservedMicros") FILTER (WHERE a.state IN ('RESERVED','HELD_UNCERTAIN')),0)::bigint AS "reservedMicros",
      MAX(a.section) FILTER (WHERE a.state='RESERVED' AND a."createdAt" > NOW() - interval '2 minutes') AS busy,
      COALESCE(array_agg(a.section ORDER BY a.section) FILTER (WHERE a.state='HELD_UNCERTAIN'
        OR (a.state='RESERVED' AND a."createdAt" <= NOW() - interval '2 minutes')), '{}'::int[]) AS uncertain
    FROM "OfficeBlueprint" b LEFT JOIN "OfficeBlueprintAttempt" a ON b.id=a."blueprintId" AND b."userId"=a."userId"
    WHERE b."userId"=${userId} AND b.id=${id} GROUP BY b.id`;
  if (!run) missing();
  return { ...run, createdAt: run.createdAt.toISOString(), updatedAt: run.updatedAt.toISOString(),
    costMicros: Number(run.costMicros), reservedMicros: Number(run.reservedMicros) };
}

type Attempt = {
  section: number; state: Usage['state'] | 'RESERVED'; active: boolean; complete: boolean; costMicros: bigint;
};

/** Called while holding the account budget lock and the blueprint row lock. */
export function nextBlueprintAttempt(run: Run,
  section: number, attempts: Attempt[], selection: OfficeModelSelection, reservedMicros: number): number {
  if (!Number.isInteger(section) || section < 1 || section > 34 || !validOfficeModelSelection(selection))
    throw new InputError('Choose a supported section and model.');
  if (run.provider && (run.provider !== selection.provider || run.model !== selection.model || run.fundingMode !== selection.fundingMode))
    throw new InputError('Restore this blueprint’s original model and funding settings or start a new blueprint.', 409);
  // Versions change on a key, Google project or Claude workspace change. Never
  // forward saved evidence to a different connection mid-run.
  if (run.provider && run.credentialVersion !== selection.credentialVersion)
    throw new InputError('The model connection changed. Start a new blueprint to use the current connection.', 409);
  const prior = attempts.filter(a => a.section === section);
  if (prior.some(a => a.complete)) throw new InputError('This section is already saved. Reload the blueprint.', 409);
  if (attempts.some(a => a.active)) throw new InputError('Another section is running. Reload shortly to check its progress.', 409);
  if (prior.some(a => a.state === 'HELD_UNCERTAIN' || a.state === 'RESERVED'))
    throw new InputError('An earlier provider request is unresolved. Its allowance is held and the section cannot run again.', 409);
  if (prior.length >= OFFICE_MODEL_LIMITS.maxRequests)
    throw new InputError('This section has used all model attempts. Start a new blueprint to try again.', 409);
  const spent = prior.reduce((sum, a) => sum + Number(a.costMicros), 0);
  if (!officeBudgetAllows(spent, 0, reservedMicros, selection.maxCostMicros))
    throw new InputError('This request exceeds the remaining model allowance for this section.', 409);
  return prior.length + 1;
}

export async function reserveBlueprint(userId: string, actorId: string, id: string, section: number,
  selection: OfficeModelSelection, reservedMicros: number): Promise<string> {
  const db = await database();
  if (!await blueprintStoreExists(db)) missing();
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-model-budget'),hashtext(${userId}))`;
    const [run] = await tx.$queryRaw<Run[]>`SELECT provider, model, "fundingMode", "credentialVersion"
      FROM "OfficeBlueprint" WHERE "userId"=${userId} AND id=${id} FOR UPDATE`;
    if (!run) missing();
    const attempts = await tx.$queryRaw<Attempt[]>`
      SELECT section, state, "costMicros", result IS NOT NULL AS complete,
        (state='RESERVED' AND "createdAt" > NOW() - interval '2 minutes') AS active
      FROM "OfficeBlueprintAttempt" WHERE "userId"=${userId} AND "blueprintId"=${id}`;
    const attempt = nextBlueprintAttempt(run, section, attempts, selection, reservedMicros);
    const daily = await officeDailyUsage(tx, userId);
    if (!officeBudgetAllows(daily.costMicros, daily.reservedMicros, reservedMicros, dailyLimit()))
      throw new InputError('The Office daily model allowance is full. Saved sections remain available.', 409);
    await tx.$executeRaw`UPDATE "OfficeBlueprint" SET provider=${selection.provider}, model=${selection.model},
      "fundingMode"=${selection.fundingMode}, "credentialVersion"=${selection.credentialVersion},
      "updatedAt"=NOW() WHERE "userId"=${userId} AND id=${id}`;
    const attemptId = randomUUID();
    await tx.$executeRaw`INSERT INTO "OfficeBlueprintAttempt" (id, "userId", "actorId", "blueprintId", section, attempt, state, "reservedMicros")
      VALUES (${attemptId}, ${userId}, ${actorId}, ${id}, ${section}, ${attempt}, 'RESERVED', ${reservedMicros})`;
    return attemptId;
  }, { timeout: 15_000 });
}

export async function settleBlueprint(userId: string, attemptId: string, usage: Usage, result?: Payload): Promise<void> {
  const { costMicros = 0, inputTokens = 0, outputTokens = 0, state } = usage;
  if (!['SETTLED', 'HELD_UNCERTAIN', 'RELEASED'].includes(state)
    || ![costMicros, inputTokens, outputTokens].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2_147_483_647)
    || (state !== 'SETTLED' && (result !== undefined || costMicros || inputTokens || outputTokens)))
    throw new InputError('Invalid model usage. The prior reservation is still held.', 409);
  const json = result ? JSON.stringify(result) : null;
  if (json && Buffer.byteLength(json) > 250_000) throw new InputError('The model output is too large to save.', 413);
  const db = await database();
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-model-budget'),hashtext(${userId}))`;
    // The unguessable attempt ID is also a one-use fence. A late callback cannot
    // rewrite an earlier outcome, and the result and usage move together.
    const [attempt] = await tx.$queryRaw<{blueprintId: string}[]>`
      UPDATE "OfficeBlueprintAttempt" SET state=${state}, "costMicros"=${costMicros}, "inputTokens"=${inputTokens},
        "outputTokens"=${outputTokens}, result=${json}::jsonb, "finishedAt"=NOW()
      WHERE id=${attemptId} AND "userId"=${userId} AND state='RESERVED' RETURNING "blueprintId"`;
    if (!attempt) throw new InputError('This section has already been settled or is unavailable.', 409);
    await tx.$executeRaw`UPDATE "OfficeBlueprint" SET "updatedAt"=NOW() WHERE "userId"=${userId} AND id=${attempt.blueprintId}`;
  }, { timeout: 15_000 });
}
