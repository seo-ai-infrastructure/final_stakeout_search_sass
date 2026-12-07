/**
 * Durable, bounded Office analysis. Postgres owns runnable state; Redis only delivers attempts.
 * This workflow reads saved scans. It never starts a scan, debits sessions or calls a model.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@stakeout/db';
import { InputError } from './grid';
import { buildOfficeScanSnapshot, analyzeOfficeSnapshot, validateOfficeSnapshot, validateOfficeAnalysis, type OfficeScanSnapshot, type OfficeAnalysisReport, type OfficeEvidence, type OfficeArtifactLocator } from './officeAnalysis';
import {
  OFFICE_WORKFLOW_VERSION, OFFICE_STEP_KEYS, OFFICE_STEP_LABELS,
  type OfficeStepKey, type OfficeStepStatus, type OfficeWorkStatus,
  type OfficeWorkOrder, type OfficeWorkOrderDetail, type OfficeWorkerHealth,
} from './officeTypes';

export const OFFICE_QUEUE_NAME = 'stakeout-office-steps';
export const OFFICE_MAX_ATTEMPTS = 3;
export const OFFICE_LEASE_MS = 120_000;
const DISPATCH_LEASE_MS = 30_000;
const RECOVERY_AGE_MS = 60_000;
const MAX_INPUT_BYTES = 2_000_000;
const MAX_OUTPUT_BYTES = 2_000_000;
const MAX_ACCOUNT_ACTIVE = 2;
const database = async () => (await import('@stakeout/db')).db;
type Tx = Prisma.TransactionClient;

export class OfficeRuntimeError extends InputError {
  constructor(public code: string, message: string, status = 400) { super(message, status); this.name = 'OfficeRuntimeError'; }
}

/** The migration is additive and explicit. API reads never create tables. */
export const OFFICE_SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS "OfficeWorkOrder" (
    "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "actorId" TEXT, "clientId" TEXT, "locationId" TEXT, "scanId" TEXT NOT NULL, "baselineScanId" TEXT,
    "workflowVersion" TEXT NOT NULL, "requestKey" TEXT NOT NULL,
    "status" TEXT NOT NULL CHECK ("status" IN ('QUEUED','RUNNING','COMPLETED','COMPLETED_WITH_GAPS','FAILED','CANCELLED')),
    "inputJson" JSONB NOT NULL, "inputHash" TEXT NOT NULL, "reportJson" JSONB,
    "targetBusiness" TEXT NOT NULL, "keyword" TEXT NOT NULL, "city" TEXT NOT NULL, "stateCode" TEXT NOT NULL,
    "errorCode" TEXT, "errorMessage" TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "completedAt" TIMESTAMPTZ, "cancelledAt" TIMESTAMPTZ,
    UNIQUE ("userId", "requestKey")
  )`,
  `CREATE INDEX IF NOT EXISTS "OfficeWorkOrder_owner_created" ON "OfficeWorkOrder" ("userId", "createdAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS "OfficeWorkOrder_client" ON "OfficeWorkOrder" ("userId", "clientId", "createdAt" DESC)`,
  `CREATE TABLE IF NOT EXISTS "OfficeWorkOrderStep" (
    "id" TEXT PRIMARY KEY, "workOrderId" TEXT NOT NULL REFERENCES "OfficeWorkOrder"("id") ON DELETE CASCADE,
    "key" TEXT NOT NULL CHECK ("key" IN ('SNAPSHOT','COMPUTE','PUBLISH')), "position" INTEGER NOT NULL,
    "status" TEXT NOT NULL CHECK ("status" IN ('WAITING','READY','RUNNING','RETRY_WAIT','SUCCEEDED','FAILED','CANCELLED')),
    "attempts" INTEGER NOT NULL DEFAULT 0, "fence" INTEGER NOT NULL DEFAULT 0,
    "dispatchGeneration" INTEGER NOT NULL DEFAULT 0, "nextAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "leaseUntil" TIMESTAMPTZ, "lastDispatchedAt" TIMESTAMPTZ, "startedAt" TIMESTAMPTZ,
    "heartbeatAt" TIMESTAMPTZ, "completedAt" TIMESTAMPTZ, "outputJson" JSONB, "lastError" TEXT,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE ("workOrderId", "key")
  )`,
  `CREATE INDEX IF NOT EXISTS "OfficeWorkOrderStep_runnable" ON "OfficeWorkOrderStep" ("status", "nextAttemptAt")`,
  `CREATE TABLE IF NOT EXISTS "OfficeDispatch" (
    "id" TEXT PRIMARY KEY, "stepId" TEXT NOT NULL REFERENCES "OfficeWorkOrderStep"("id") ON DELETE CASCADE,
    "generation" INTEGER NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "leaseToken" TEXT, "leaseUntil" TIMESTAMPTZ, "publishedAt" TIMESTAMPTZ,
    UNIQUE ("stepId", "generation")
  )`,
  `CREATE INDEX IF NOT EXISTS "OfficeDispatch_pending" ON "OfficeDispatch" ("createdAt") WHERE "publishedAt" IS NULL`,
  `CREATE TABLE IF NOT EXISTS "OfficeProgressEvent" (
    "id" BIGSERIAL PRIMARY KEY, "workOrderId" TEXT NOT NULL REFERENCES "OfficeWorkOrder"("id") ON DELETE CASCADE,
    "stepKey" TEXT, "kind" TEXT NOT NULL, "message" TEXT NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "OfficeProgressEvent_order" ON "OfficeProgressEvent" ("workOrderId", "id")`,
  `CREATE TABLE IF NOT EXISTS "OfficeRuntimeHeartbeat" ("name" TEXT PRIMARY KEY, "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
] as const;

export async function bootstrapOfficeRuntime(): Promise<void> {
  const db = await database();
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-schema-v1'))`;
    for (const sql of OFFICE_SCHEMA_SQL) await tx.$executeRawUnsafe(sql);
  }, { timeout: 30_000 });
}

export type OfficeFrozenInput = {
  current: OfficeScanSnapshot;
  baseline: OfficeScanSnapshot | null;
};
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, canonical(v)]));
  return value;
}
/** JSONB does not preserve object insertion order. Hash a canonical representation. */
export function officeInputHash(input: unknown): string { return createHash('sha256').update(JSON.stringify(canonical(input))).digest('hex'); }
export function officeInputIsIntact(input: unknown, expectedHash: string): boolean {
  return /^[a-f0-9]{64}$/.test(expectedHash) && officeInputHash(input) === expectedHash;
}
export function officeRetryDelayMs(attempt: number): number { return Math.min(60_000, 5_000 * 2 ** Math.max(0, attempt - 1)); }
export function officeTerminal(status: string): boolean { return ['COMPLETED', 'COMPLETED_WITH_GAPS', 'FAILED', 'CANCELLED'].includes(status); }
export function officeClaimIsCurrent(step: { status: string; fence: number; leaseUntil: Date | string | null }, fence: number, now = new Date()): boolean {
  return step.status === 'RUNNING' && step.fence === fence && step.leaseUntil !== null && new Date(step.leaseUntil).getTime() > now.getTime();
}

const iso = (v: Date | string | null | undefined): string | null => v ? new Date(v).toISOString() : null;
const boundedId = (v: string, name: string) => {
  if (typeof v !== 'string' || !v.trim() || v.length > 160 || /[\u0000-\u001f]/.test(v)) throw new OfficeRuntimeError('INVALID_INPUT', `A valid ${name} is required.`);
  return v;
};
const jsonSize = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8');

type OrderRow = {
  id: string; userId: string; clientId: string | null; locationId: string | null; scanId: string; baselineScanId: string | null;
  workflowVersion: string; status: OfficeWorkStatus; targetBusiness: string; keyword: string; city: string; stateCode: string;
  createdAt: Date; updatedAt: Date; completedAt: Date | null; cancelledAt: Date | null; errorCode: string | null; errorMessage: string | null;
  currentStep?: OfficeStepKey | null; inputJson: OfficeFrozenInput; inputHash: string; reportJson: OfficeAnalysisReport | null;
};
type StepRow = {
  id: string; workOrderId: string; key: OfficeStepKey; position: number; status: OfficeStepStatus; attempts: number; fence: number;
  dispatchGeneration: number; leaseUntil: Date | null; startedAt: Date | null; heartbeatAt: Date | null; completedAt: Date | null;
  lastError: string | null; outputJson: unknown;
};

function orderDto(row: OrderRow): OfficeWorkOrder {
  return {
    id: row.id, userId: row.userId, clientId: row.clientId, locationId: row.locationId, scanId: row.scanId, baselineScanId: row.baselineScanId,
    workflowVersion: OFFICE_WORKFLOW_VERSION, status: row.status, currentStep: row.currentStep ?? null,
    title: `Visibility brief · ${row.targetBusiness}`, targetBusiness: row.targetBusiness, keyword: row.keyword, city: row.city, stateCode: row.stateCode,
    createdAt: iso(row.createdAt)!, updatedAt: iso(row.updatedAt)!, completedAt: iso(row.completedAt), cancelledAt: iso(row.cancelledAt),
    errorCode: row.errorCode, errorMessage: row.errorMessage, phoneSessions: 0, modelTokens: 0, executionMode: 'deterministic',
  };
}

async function event(tx: Tx, orderId: string, key: OfficeStepKey | null, kind: string, message: string): Promise<void> {
  await tx.$executeRaw`INSERT INTO "OfficeProgressEvent" ("workOrderId","stepKey","kind","message") VALUES (${orderId},${key},${kind},${message})`;
}
async function dispatchIntent(tx: Tx, stepId: string, generation: number): Promise<void> {
  await tx.$executeRaw`INSERT INTO "OfficeDispatch" ("id","stepId","generation") VALUES (${randomUUID()},${stepId},${generation}) ON CONFLICT ("stepId","generation") DO NOTHING`;
}

/** The same platform entitlement used by the web route, rechecked before background work. */
async function officeAccountAllowed(tx: Tx, userId: string): Promise<boolean> {
  const row = (await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT CASE WHEN u."role"='BLOCKED' THEN FALSE WHEN u."role"='ADMIN' THEN TRUE
      WHEN a.user_id IS NOT NULL THEN a.revoked_at IS NULL
      ELSE u."emailVerifiedAt" IS NOT NULL AND EXISTS (
        SELECT 1 FROM lab_seats l WHERE lower(l.email)=lower(u."email") AND l.paid_at IS NOT NULL
      ) END AS allowed
    FROM "User" u LEFT JOIN platform_product_access a ON a.user_id=u."id" AND a.product='office'
    WHERE u."id"=${userId}`)[0];
  return row?.allowed === true;
}

async function cancelForAccess(tx: Tx, orderId: string): Promise<void> {
  await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"='CANCELLED',"cancelledAt"=NOW(),"updatedAt"=NOW(),"errorCode"='ACCESS_PAUSED',"errorMessage"='Office access was paused before this assignment finished.' WHERE "id"=${orderId}`;
  await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='CANCELLED',"fence"="fence"+1,"leaseUntil"=NULL,"updatedAt"=NOW() WHERE "workOrderId"=${orderId} AND "status" NOT IN ('SUCCEEDED','FAILED','CANCELLED')`;
  await event(tx, orderId, null, 'CANCELLED', 'Office access is paused. The assignment stopped; its saved evidence remains available.');
}

export async function createOfficeWorkOrder(input: {
  userId: string; actorId?: string; scanId: string; baselineScanId?: string | null; clientId?: string | null; locationId?: string | null; requestKey: string;
}): Promise<OfficeWorkOrderDetail> {
  const userId = boundedId(input.userId, 'account'), scanId = boundedId(input.scanId, 'scan'), requestKey = boundedId(input.requestKey, 'request key');
  const baselineScanId = input.baselineScanId ? boundedId(input.baselineScanId, 'baseline scan') : null;
  if (baselineScanId === scanId) throw new OfficeRuntimeError('INVALID_BASELINE', 'Choose a different earlier scan for the comparison.');
  if (input.clientId) boundedId(input.clientId, 'client');
  if (input.locationId) boundedId(input.locationId, 'location');
  if (input.locationId && !input.clientId) throw new OfficeRuntimeError('INVALID_SCOPE', 'A location must belong to the selected client.');
  const db = await database();
  const id = await db.$transaction(async (tx) => {
    // Serializes admissions for this account, including its idempotency key and active-job cap.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-admission'), hashtext(${userId}))`;
    if (!(await officeAccountAllowed(tx, userId))) throw new OfficeRuntimeError('ACCESS_PAUSED', 'Office beta access is not active for this account.', 403);
    const duplicate = (await tx.$queryRaw<{ id: string; scanId: string; baselineScanId: string | null; clientId: string | null; locationId: string | null }[]>`
      SELECT "id","scanId","baselineScanId","clientId","locationId" FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND "requestKey"=${requestKey}`)[0];
    if (duplicate) {
      if (duplicate.scanId !== scanId || duplicate.baselineScanId !== baselineScanId || duplicate.clientId !== (input.clientId ?? null) || duplicate.locationId !== (input.locationId ?? null))
        throw new OfficeRuntimeError('REQUEST_CONFLICT', 'This request key already belongs to a different assignment.', 409);
      return duplicate.id;
    }
    const count = (await tx.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND "status" IN ('QUEUED','RUNNING')`)[0]?.n ?? 0n;
    if (Number(count) >= MAX_ACCOUNT_ACTIVE) throw new OfficeRuntimeError('ACTIVE_LIMIT', 'Two Office assignments are already in progress. Let one finish before adding another.', 409);
    if (input.clientId) {
      const binding = (await tx.$queryRaw<{ client_id: string; location_id: string | null }[]>`
        SELECT client_id,location_id FROM platform_resource_bindings WHERE user_id=${userId} AND source_type='scan' AND source_id=${scanId}`)[0];
      if (!binding || binding.client_id !== input.clientId || binding.location_id !== (input.locationId ?? null))
        throw new OfficeRuntimeError('INVALID_SCOPE', 'The selected client and location do not own this scan mapping.', 403);
    }
    // Lock scan rows in a stable order. Existing reruns update the same rows; they cannot change
    // the configuration while this transaction freezes the evidence used by the assignment.
    const ids = [scanId, ...(baselineScanId ? [baselineScanId] : [])].sort();
    for (const lockedId of ids) {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "GridScan" WHERE "id"=${lockedId} AND "userId"=${userId} FOR UPDATE`;
      if (!rows.length) throw new OfficeRuntimeError('SCAN_NOT_FOUND', 'That scan is not available in this account.', 404);
      await tx.$queryRaw`SELECT "id" FROM "GridPin" WHERE "scanId"=${lockedId} ORDER BY "id" FOR SHARE`;
    }
    const scan = await tx.gridScan.findFirst({ where: { id: scanId, userId }, include: { pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] } } });
    const baseline = baselineScanId ? await tx.gridScan.findFirst({ where: { id: baselineScanId, userId }, include: { pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] } } }) : null;
    if (!scan || (baselineScanId && !baseline)) throw new OfficeRuntimeError('SCAN_NOT_FOUND', 'That scan is not available in this account.', 404);
    if (scan.pins.length > 225 || (baseline?.pins.length ?? 0) > 225) throw new OfficeRuntimeError('INPUT_LIMIT', 'This beta supports scans of up to 225 points.');
    const frozenAt = new Date().toISOString();
    let frozen: OfficeFrozenInput;
    try {
      frozen = {
        current: buildOfficeScanSnapshot(scan, frozenAt),
        baseline: baseline ? buildOfficeScanSnapshot(baseline, frozenAt) : null,
      };
    } catch (e) {
      throw new OfficeRuntimeError('SCAN_NOT_READY', e instanceof Error ? e.message.slice(0,220) : 'Use a completed scan with readable results.');
    }
    // JSON round-trip establishes exactly the representation that Postgres persists.
    frozen = JSON.parse(JSON.stringify(frozen)) as OfficeFrozenInput;
    if (jsonSize(frozen) > MAX_INPUT_BYTES) throw new OfficeRuntimeError('INPUT_LIMIT', 'This evidence set exceeds the Office beta size limit.');
    const orderId = randomUUID();
    await tx.$executeRaw`INSERT INTO "OfficeWorkOrder" (
      "id","userId","actorId","clientId","locationId","scanId","baselineScanId","workflowVersion","requestKey","status",
      "inputJson","inputHash","targetBusiness","keyword","city","stateCode"
    ) VALUES (${orderId},${userId},${input.actorId ?? userId},${input.clientId ?? null},${input.locationId ?? null},${scanId},${baselineScanId},${OFFICE_WORKFLOW_VERSION},${requestKey},'QUEUED',
      ${JSON.stringify(frozen)}::jsonb,${officeInputHash(frozen)},${scan.targetBusiness},${scan.keyword},${scan.city},${scan.stateCode})`;
    for (const [position, key] of OFFICE_STEP_KEYS.entries()) {
      const stepId = randomUUID();
      await tx.$executeRaw`INSERT INTO "OfficeWorkOrderStep" ("id","workOrderId","key","position","status") VALUES (${stepId},${orderId},${key},${position},${position === 0 ? 'READY' : 'WAITING'})`;
      if (position === 0) await dispatchIntent(tx, stepId, 0);
    }
    await event(tx, orderId, null, 'QUEUED', 'Assignment saved with a frozen copy of the scan evidence. No new phone sessions are used.');
    return orderId;
  }, { timeout: 20_000 });
  const detail = await getOfficeWorkOrder(userId, id);
  if (!detail) throw new OfficeRuntimeError('ASSIGNMENT_NOT_FOUND', 'The saved assignment could not be loaded.', 500);
  return detail;
}

export async function listOfficeWorkOrders(userId: string, options: { limit?: number; clientId?: string | null } = {}): Promise<OfficeWorkOrder[]> {
  boundedId(userId, 'account');
  const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 30)));
  const clientId = options.clientId ?? null;
  const rows = await (await database()).$queryRaw<OrderRow[]>`
    SELECT w."id",w."userId",w."clientId",w."locationId",w."scanId",w."baselineScanId",w."workflowVersion",w."status",w."targetBusiness",w."keyword",w."city",w."stateCode",w."createdAt",w."updatedAt",w."completedAt",w."cancelledAt",w."errorCode",w."errorMessage",
      (SELECT s."key" FROM "OfficeWorkOrderStep" s WHERE s."workOrderId"=w."id" AND s."status" IN ('READY','RUNNING','RETRY_WAIT') ORDER BY s."position" LIMIT 1) AS "currentStep"
    FROM "OfficeWorkOrder" w WHERE w."userId"=${userId} AND (${clientId}::text IS NULL OR w."clientId"=${clientId}) ORDER BY w."createdAt" DESC LIMIT ${limit}`;
  return rows.map(orderDto);
}

export async function getOfficeWorkOrder(userId: string, id: string): Promise<OfficeWorkOrderDetail | null> {
  boundedId(userId, 'account'); boundedId(id, 'assignment');
  const db = await database();
  const row = (await db.$queryRaw<OrderRow[]>`SELECT "id","userId","clientId","locationId","scanId","baselineScanId","workflowVersion","status","targetBusiness","keyword","city","stateCode","createdAt","updatedAt","completedAt","cancelledAt","errorCode","errorMessage","inputHash","reportJson" FROM "OfficeWorkOrder" WHERE "id"=${id} AND "userId"=${userId}`)[0];
  if (!row) return null;
  const [steps, progress] = await Promise.all([
    db.$queryRaw<StepRow[]>`SELECT s."id",s."key",s."position",s."status",s."attempts",s."startedAt",s."completedAt",s."heartbeatAt",s."lastError"
      FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId" WHERE w."id"=${id} AND w."userId"=${userId} ORDER BY s."position"`,
    db.$queryRaw<{ id: bigint; stepKey: OfficeStepKey | null; kind: OfficeWorkOrderDetail['progress'][number]['kind']; message: string; createdAt: Date }[]>`
      SELECT e.* FROM "OfficeProgressEvent" e JOIN "OfficeWorkOrder" w ON w."id"=e."workOrderId" WHERE w."id"=${id} AND w."userId"=${userId} ORDER BY e."id" DESC LIMIT 80`,
  ]);
  row.currentStep = steps.find((s) => ['READY','RUNNING','RETRY_WAIT'].includes(s.status))?.key ?? null;
  return {
    ...orderDto(row), snapshotHash: row.inputHash,
    steps: steps.map((s) => ({ id: s.id, key: s.key, label: OFFICE_STEP_LABELS[s.key], status: s.status, attempts: s.attempts,
      startedAt: iso(s.startedAt), completedAt: iso(s.completedAt), heartbeatAt: iso(s.heartbeatAt), lastError: s.lastError })),
    progress: progress.reverse().map((p) => ({ ...p, id: p.id.toString(), createdAt: iso(p.createdAt)! })),
    report: row.reportJson,
  };
}

/** Server-only receipt access: ownership is checked again even if an order ID is already known. */
export async function getOfficeWorkOrderSnapshot(userId: string, id: string): Promise<OfficeFrozenInput | null> {
  const row = (await (await database()).$queryRaw<{ inputJson: OfficeFrozenInput; inputHash: string }[]>`
    SELECT "inputJson","inputHash" FROM "OfficeWorkOrder" WHERE "id"=${id} AND "userId"=${userId}`)[0];
  if (!row) return null;
  if (!officeInputIsIntact(row.inputJson, row.inputHash)) throw new OfficeRuntimeError('EVIDENCE_INTEGRITY', 'The saved evidence could not be verified.', 409);
  return row.inputJson;
}

export async function getOfficeEvidence(userId: string, id: string, pinId: string): Promise<{
  evidence: OfficeEvidence;
  artifact: OfficeArtifactLocator;
  snapshotHash: string;
} | null> {
  boundedId(userId, 'account'); boundedId(id, 'assignment'); boundedId(pinId, 'point');
  const frozen = await getOfficeWorkOrderSnapshot(userId, id);
  if (!frozen) return null;
  const source = [frozen.current, ...(frozen.baseline ? [frozen.baseline] : [])].find((snapshot) => snapshot.pins.some((pin) => pin.pinId === pinId));
  const evidence = source?.pins.find((pin) => pin.pinId === pinId);
  if (!evidence) return null;
  return { evidence, artifact: source!.artifacts[pinId] ?? { videoKey: null, metadataKey: null, rawEvidenceKey: null, recordingSha256: null, rawEvidenceSha256: null }, snapshotHash: officeInputHash(frozen) };
}

export async function cancelOfficeWorkOrder(userId: string, id: string): Promise<OfficeWorkOrderDetail | null> {
  const db = await database();
  await db.$transaction(async (tx) => {
    const row = (await tx.$queryRaw<{ status: OfficeWorkStatus }[]>`SELECT "status" FROM "OfficeWorkOrder" WHERE "id"=${id} AND "userId"=${userId} FOR UPDATE`)[0];
    if (!row || officeTerminal(row.status)) return;
    await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"='CANCELLED',"cancelledAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${id} AND "userId"=${userId}`;
    await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='CANCELLED',"fence"="fence"+1,"leaseUntil"=NULL,"updatedAt"=NOW() WHERE "workOrderId"=${id} AND "status" NOT IN ('SUCCEEDED','FAILED','CANCELLED')`;
    await event(tx, id, null, 'CANCELLED', 'Assignment cancelled. Its saved evidence and completed steps remain available.');
  });
  return getOfficeWorkOrder(userId, id);
}

export async function getOfficeWorkerHealth(): Promise<OfficeWorkerHealth> {
  const row = (await (await database()).$queryRaw<{ updatedAt: Date }[]>`SELECT "updatedAt" FROM "OfficeRuntimeHeartbeat" WHERE "name"='worker'`)[0];
  return { state: row && Date.now() - row.updatedAt.getTime() < 90_000 ? 'available' : 'unavailable', heartbeatAt: iso(row?.updatedAt) };
}
export async function officeWorkerHeartbeat(): Promise<void> {
  await (await database()).$executeRaw`INSERT INTO "OfficeRuntimeHeartbeat" ("name","updatedAt") VALUES ('worker',NOW()) ON CONFLICT ("name") DO UPDATE SET "updatedAt"=NOW()`;
}

export type OfficeStepClaim = { stepId: string; workOrderId: string; userId: string; key: OfficeStepKey; fence: number; attempts: number; leaseUntil: Date; input: OfficeFrozenInput; inputHash: string };
export async function claimOfficeStep(stepId: string, generation: number): Promise<OfficeStepClaim | null> {
  const db = await database();
  return db.$transaction(async (tx) => {
    const joined = (await tx.$queryRaw<(StepRow & { userId: string; workStatus: OfficeWorkStatus; inputJson: OfficeFrozenInput; inputHash: string })[]>`
      SELECT s.*,w."userId",w."status" AS "workStatus",w."inputJson",w."inputHash" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
      WHERE s."id"=${stepId} FOR UPDATE OF w,s`)[0];
    if (!joined || officeTerminal(joined.workStatus) || joined.dispatchGeneration !== generation || !['READY','RETRY_WAIT'].includes(joined.status) || joined.attempts >= OFFICE_MAX_ATTEMPTS) return null;
    if (!(await officeAccountAllowed(tx, joined.userId))) { await cancelForAccess(tx, joined.workOrderId); return null; }
    const rows = await tx.$queryRaw<StepRow[]>`UPDATE "OfficeWorkOrderStep" SET "status"='RUNNING',"attempts"="attempts"+1,"fence"="fence"+1,
      "leaseUntil"=NOW()+(${OFFICE_LEASE_MS}*INTERVAL '1 millisecond'),"startedAt"=COALESCE("startedAt",NOW()),"heartbeatAt"=NOW(),"updatedAt"=NOW()
      WHERE "id"=${stepId} AND "nextAttemptAt"<=NOW() RETURNING *`;
    const claimed = rows[0];
    if (!claimed) return null;
    await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"='RUNNING',"updatedAt"=NOW(),"errorCode"=NULL,"errorMessage"=NULL WHERE "id"=${joined.workOrderId}`;
    await event(tx, joined.workOrderId, joined.key, 'STARTED', OFFICE_STEP_LABELS[joined.key]);
    return { stepId, workOrderId: joined.workOrderId, userId: joined.userId, key: joined.key, fence: claimed.fence, attempts: claimed.attempts,
      leaseUntil: claimed.leaseUntil!, input: joined.inputJson, inputHash: joined.inputHash };
  });
}

/** Only the current, unexpired claim can checkpoint or expose a report. */
export async function completeOfficeStep(claim: OfficeStepClaim, output: unknown): Promise<boolean> {
  if (jsonSize(output) > MAX_OUTPUT_BYTES) throw new OfficeRuntimeError('OUTPUT_LIMIT', 'The analysis exceeded the Office output limit.');
  const db = await database();
  return db.$transaction(async (tx) => {
    const state = (await tx.$queryRaw<(StepRow & { workStatus: OfficeWorkStatus })[]>`
      SELECT s.*,w."status" AS "workStatus" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId" WHERE s."id"=${claim.stepId} AND w."userId"=${claim.userId} FOR UPDATE OF w,s`)[0];
    if (!state || state.workOrderId !== claim.workOrderId || state.key !== claim.key || officeTerminal(state.workStatus) || !officeClaimIsCurrent(state, claim.fence)) return false;
    if (!(await officeAccountAllowed(tx, claim.userId))) { await cancelForAccess(tx, claim.workOrderId); return false; }
    const accepted = await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='SUCCEEDED',"outputJson"=${JSON.stringify(output)}::jsonb,
      "completedAt"=NOW(),"updatedAt"=NOW(),"heartbeatAt"=NOW(),"leaseUntil"=NULL,"lastError"=NULL
      WHERE "id"=${claim.stepId} AND "fence"=${claim.fence} AND "status"='RUNNING' AND "leaseUntil">NOW()`;
    if (accepted !== 1) return false;
    await event(tx, claim.workOrderId, claim.key, 'COMPLETED', `${OFFICE_STEP_LABELS[claim.key]} — complete.`);
    if (claim.key === 'PUBLISH') {
      const report = output as OfficeAnalysisReport;
      const hasGaps = report.status === 'completed_with_gaps';
      await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"=${hasGaps ? 'COMPLETED_WITH_GAPS' : 'COMPLETED'},"reportJson"=${JSON.stringify(report)}::jsonb,"completedAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${claim.workOrderId}`;
      await event(tx, claim.workOrderId, null, 'COMPLETED', 'The evidence brief is ready. No model tokens or phone sessions were used.');
    } else {
      const next = (await tx.$queryRaw<{ id: string; dispatchGeneration: number }[]>`UPDATE "OfficeWorkOrderStep" SET "status"='READY',"nextAttemptAt"=NOW(),"updatedAt"=NOW()
        WHERE "workOrderId"=${claim.workOrderId} AND "position"=${state.position + 1} AND "status"='WAITING' RETURNING "id","dispatchGeneration"`)[0];
      if (!next) throw new OfficeRuntimeError('INVALID_TRANSITION', 'The next workflow step is not available.', 500);
      await dispatchIntent(tx, next.id, next.dispatchGeneration);
      await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "updatedAt"=NOW() WHERE "id"=${claim.workOrderId}`;
    }
    return true;
  });
}

export async function failOfficeStep(claim: OfficeStepClaim, error: unknown): Promise<void> {
  const known = error instanceof OfficeRuntimeError;
  const code = known ? error.code : 'STEP_ERROR';
  // Driver/provider errors can include connection details. Keep them out of client progress.
  const message = known ? error.message.slice(0, 240) : 'This step could not finish. Office will retry it within its saved attempt limit.';
  const retryable = !known && claim.attempts < OFFICE_MAX_ATTEMPTS;
  await (await database()).$transaction(async (tx) => {
    const state = (await tx.$queryRaw<(StepRow & { workStatus: OfficeWorkStatus })[]>`
      SELECT s.*,w."status" AS "workStatus" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId" WHERE s."id"=${claim.stepId} AND w."userId"=${claim.userId} FOR UPDATE OF w,s`)[0];
    if (!state || state.workOrderId !== claim.workOrderId || state.key !== claim.key || officeTerminal(state.workStatus) || !officeClaimIsCurrent(state, claim.fence)) return;
    if (retryable) {
      const generation = state.dispatchGeneration + 1;
      await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='RETRY_WAIT',"dispatchGeneration"=${generation},"nextAttemptAt"=NOW()+(${officeRetryDelayMs(claim.attempts)}*INTERVAL '1 millisecond'),"leaseUntil"=NULL,"lastError"=${message},"updatedAt"=NOW() WHERE "id"=${claim.stepId}`;
      await dispatchIntent(tx, claim.stepId, generation);
      await event(tx, claim.workOrderId, claim.key, 'RETRY', message);
    } else {
      await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='FAILED',"leaseUntil"=NULL,"lastError"=${message},"completedAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${claim.stepId}`;
      await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"='FAILED',"errorCode"=${code},"errorMessage"=${known ? message : 'Office reached its retry limit. The saved evidence remains available.'},"updatedAt"=NOW() WHERE "id"=${claim.workOrderId}`;
      await event(tx, claim.workOrderId, claim.key, 'FAILED', known ? message : 'Office reached its retry limit. The saved evidence remains available.');
    }
  });
}

export async function runOfficeStep(claim: OfficeStepClaim): Promise<unknown> {
  if (!officeInputIsIntact(claim.input, claim.inputHash)) throw new OfficeRuntimeError('EVIDENCE_INTEGRITY', 'The saved evidence fingerprint could not be verified.');
  if (claim.input.current.userId !== claim.userId || (claim.input.baseline && claim.input.baseline.userId !== claim.userId)) throw new OfficeRuntimeError('EVIDENCE_SCOPE', 'This evidence does not belong to the assignment account.');
  if (!validateOfficeSnapshot(claim.input.current) || (claim.input.baseline && !validateOfficeSnapshot(claim.input.baseline))) throw new OfficeRuntimeError('EVIDENCE_INTEGRITY', 'The scan evidence manifest could not be verified.');
  if (Date.now() >= claim.leaseUntil.getTime()) throw new OfficeRuntimeError('LEASE_EXPIRED', 'This attempt expired before the analysis started.');
  if (claim.key === 'SNAPSHOT') return { verified: true, snapshotHash: claim.inputHash, workflowVersion: OFFICE_WORKFLOW_VERSION };
  if (claim.key === 'COMPUTE') return analyzeOfficeSnapshot(claim.input.current, claim.input.baseline);
  const db = await database();
  const saved = (await db.$queryRaw<{ outputJson: OfficeAnalysisReport }[]>`
    SELECT s."outputJson" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
    WHERE s."workOrderId"=${claim.workOrderId} AND w."userId"=${claim.userId} AND s."key"='COMPUTE' AND s."status"='SUCCEEDED'`)[0];
  if (!saved?.outputJson) throw new OfficeRuntimeError('MISSING_CHECKPOINT', 'The measured results are missing.');
  // Recompute from the immutable input before publication. Deterministic JSON must match the
  // checkpoint; an altered output cannot be promoted to an apparently sourced finding.
  const expected = analyzeOfficeSnapshot(claim.input.current, claim.input.baseline);
  if (!validateOfficeAnalysis(saved.outputJson, claim.input.current, claim.input.baseline) || officeInputHash(saved.outputJson) !== officeInputHash(expected)) throw new OfficeRuntimeError('REPORT_INTEGRITY', 'The measured results failed their publication check.');
  return saved.outputJson;
}

/** Ready steps are durable dispatch intents; this repairs queue loss and expired claims. */
export async function recoverOfficeWork(): Promise<number> {
  const db = await database();
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<(StepRow & { workStatus: OfficeWorkStatus })[]>`
      SELECT s.*,w."status" AS "workStatus" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
      WHERE w."status" IN ('QUEUED','RUNNING') AND (
        (s."status"='RUNNING' AND s."leaseUntil"<NOW()) OR
        (s."status" IN ('READY','RETRY_WAIT') AND s."nextAttemptAt"<=NOW() AND s."updatedAt"<NOW()-(${RECOVERY_AGE_MS}*INTERVAL '1 millisecond')))
      ORDER BY s."updatedAt" LIMIT 40 FOR UPDATE OF w,s SKIP LOCKED`;
    for (const step of rows) {
      if (step.status === 'RUNNING' && step.attempts >= OFFICE_MAX_ATTEMPTS) {
        await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='FAILED',"fence"="fence"+1,"leaseUntil"=NULL,"lastError"='Worker recovery limit reached.',"updatedAt"=NOW() WHERE "id"=${step.id}`;
        await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"='FAILED',"errorCode"='RECOVERY_LIMIT',"errorMessage"='Office could not recover this assignment within its attempt limit.',"updatedAt"=NOW() WHERE "id"=${step.workOrderId}`;
        await event(tx, step.workOrderId, step.key, 'FAILED', 'Office could not recover this assignment within its attempt limit.');
        continue;
      }
      const generation = step.dispatchGeneration + 1;
      await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='READY',"fence"="fence"+1,"dispatchGeneration"=${generation},"leaseUntil"=NULL,"nextAttemptAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${step.id}`;
      await dispatchIntent(tx, step.id, generation);
      if (step.status === 'RUNNING') await event(tx, step.workOrderId, step.key, 'RECOVERING', 'Recovering the interrupted step from its last saved checkpoint.');
      await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "updatedAt"=NOW() WHERE "id"=${step.workOrderId}`;
    }
    return rows.length;
  });
}

export type OfficeDispatchMessage = { stepId: string; generation: number };
export async function dispatchOfficeWork(publish: (id: string, message: OfficeDispatchMessage) => Promise<void>, workOrderId?: string): Promise<number> {
  const db = await database();
  const token = randomUUID();
  const rows = await db.$transaction(async (tx) => {
    const pending = await tx.$queryRaw<{ id: string; stepId: string; generation: number }[]>`
      SELECT d."id",d."stepId",d."generation" FROM "OfficeDispatch" d
      JOIN "OfficeWorkOrderStep" s ON s."id"=d."stepId" JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
      WHERE d."publishedAt" IS NULL AND (d."leaseUntil" IS NULL OR d."leaseUntil"<NOW())
        AND d."generation"=s."dispatchGeneration" AND s."status" IN ('READY','RETRY_WAIT') AND s."nextAttemptAt"<=NOW()
        AND w."status" IN ('QUEUED','RUNNING') AND (${workOrderId ?? null}::text IS NULL OR w."id"=${workOrderId ?? null})
      ORDER BY d."createdAt" LIMIT 20 FOR UPDATE OF d SKIP LOCKED`;
    for (const p of pending) await tx.$executeRaw`UPDATE "OfficeDispatch" SET "leaseToken"=${token},"leaseUntil"=NOW()+(${DISPATCH_LEASE_MS}*INTERVAL '1 millisecond') WHERE "id"=${p.id}`;
    return pending;
  });
  let sent = 0;
  for (const row of rows) {
    try {
      await publish(row.id, { stepId: row.stepId, generation: row.generation });
      await db.$executeRaw`UPDATE "OfficeDispatch" SET "publishedAt"=NOW(),"leaseUntil"=NULL WHERE "id"=${row.id} AND "leaseToken"=${token}`;
      await db.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "lastDispatchedAt"=NOW() WHERE "id"=${row.stepId} AND "dispatchGeneration"=${row.generation}`;
      sent++;
    } catch {
      // Retain the outbox row for the next drain. An accepted but unacknowledged queue job is safe
      // to deliver again: its dispatch ID and fenced database claim make duplication harmless.
      await db.$executeRaw`UPDATE "OfficeDispatch" SET "leaseUntil"=NULL WHERE "id"=${row.id} AND "leaseToken"=${token}`.catch(() => {});
    }
  }
  return sent;
}

let producer: import('bullmq').Queue | null = null;
export async function enqueueOfficeWorkOrder(workOrderId: string): Promise<boolean> {
  try {
    const [{ Queue }, { redis }] = await Promise.all([import('bullmq'), import('./redis')]);
    producer ??= new Queue(OFFICE_QUEUE_NAME, { connection: redis() });
    const q = producer;
    const dispatch = dispatchOfficeWork(async (id, message) => {
      await q.add('step', message, { jobId: id, attempts: 1, removeOnComplete: 500, removeOnFail: 500 });
    }, workOrderId);
    // A missing Redis connection must not turn a durably saved assignment into a failed HTTP
    // request. The worker's reconciler will deliver it when the queue is back.
    return await Promise.race([dispatch.then((n) => n > 0), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2_000))]);
  } catch { return false; }
}
