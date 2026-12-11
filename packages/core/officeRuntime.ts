/**
 * Durable, bounded Office analysis. Postgres owns runnable state; Redis only delivers attempts.
 * Analysis reads saved scans and never starts scans or debits phone sessions. Model interpretation
 * is an explicit, separately funded bounded step; verified observations remain deterministic.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@stakeout/db';
import { InputError } from './grid';
import { buildOfficeScanSnapshot, analyzeOfficeSnapshot, validateOfficeSnapshot, validateOfficeAnalysis, type OfficeScanSnapshot, type OfficeAnalysisReport, type OfficeEvidence, type OfficeArtifactLocator } from './officeAnalysis';
import type { OfficeModelSelection, OfficeModelEnrichment } from './officeModelTypes';
import { validOfficeModelSelection, normalizeOfficeGoogleConnection, normalizeOfficeAnthropicConnection } from './officeModelStore';
import { OFFICE_GBP_WORKFLOW_VERSION, OFFICE_REPORTING_WORKFLOW_VERSION, OFFICE_DATA_SCIENTIST_WORKFLOW_VERSION, OFFICE_CONVERSION_WORKFLOW_VERSION, OFFICE_AI_VISIBILITY_WORKFLOW_VERSION, OFFICE_MAP_ONEBOX_WORKFLOW_VERSION, OFFICE_SPECIALIST_WORKFLOWS, officeSpecialistForWorkflow, officeSpecialistLabel, type OfficeRole, type OfficeSpecialist, type OfficeSpecialistReport } from './officeSpecialistTypes';
import { OFFICE_SPECIALISTS_SCHEMA_SQL, isOfficeSpecialistInput, validateOfficeSpecialistInput, buildOfficeSpecialistReport, validOfficeSpecialistReport, officeSpecialistStepLabel, specialistWorkflow, type OfficeSpecialistInput } from './officeSpecialists';
import { OFFICE_BILLING_SCHEMA_SQL } from './officePlan';
import {
  OFFICE_WORKFLOW_VERSION, OFFICE_AI_WORKFLOW_VERSION, OFFICE_STEP_KEYS, OFFICE_AI_STEP_KEYS, OFFICE_STEP_LABELS,
  type OfficeStepKey, type OfficeStepStatus, type OfficeWorkStatus,
  type OfficeWorkOrder, type OfficeWorkOrderDetail, type OfficeWorkerHealth, type OfficeAnalysisMode, type OfficeModelStatus,
} from './officeTypes';

export const OFFICE_QUEUE_NAME = 'stakeout-office-steps';
export const OFFICE_MAX_ATTEMPTS = 3;
export const OFFICE_LEASE_MS = 120_000;
const DISPATCH_LEASE_MS = 30_000;
const RECOVERY_AGE_MS = 60_000;
const MAX_INPUT_BYTES = 2_000_000;
const MAX_OUTPUT_BYTES = 2_000_000;
const MAX_ACCOUNT_ACTIVE = 2;
const MODEL_JOB_DEADLINE_MS = 15 * 60_000;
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

/** Widen the workflow without rewriting existing orders, checkpoints or evidence. */
export const OFFICE_AI_UPGRADE_SQL = [
  `ALTER TABLE "OfficeWorkOrder" ADD COLUMN IF NOT EXISTS "modelStatus" TEXT NOT NULL DEFAULT 'not_requested'`,
  `ALTER TABLE "OfficeWorkOrder" ADD COLUMN IF NOT EXISTS "modelJson" JSONB`,
  `ALTER TABLE "OfficeWorkOrderStep" DROP CONSTRAINT IF EXISTS "OfficeWorkOrderStep_key_check"`,
  `ALTER TABLE "OfficeWorkOrderStep" ADD CONSTRAINT "OfficeWorkOrderStep_key_check" CHECK ("key" IN ('SNAPSHOT','COMPUTE','ENRICH','PUBLISH'))`,
] as const;

export async function bootstrapOfficeRuntime(): Promise<void> {
  const db = await database();
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-schema-v1'))`;
    for (const sql of OFFICE_SCHEMA_SQL) await tx.$executeRawUnsafe(sql);
    for (const sql of OFFICE_AI_UPGRADE_SQL) await tx.$executeRawUnsafe(sql);
    for (const sql of OFFICE_SPECIALISTS_SCHEMA_SQL) await tx.$executeRawUnsafe(sql);
    for (const sql of OFFICE_BILLING_SCHEMA_SQL) await tx.$executeRawUnsafe(sql);
  }, { timeout: 30_000 });
}

export type OfficeFrozenInput = {
  current: OfficeScanSnapshot;
  baseline: OfficeScanSnapshot | null;
  /** Absent on v1 assignments. No credential secret is frozen, only the versioned reference. */
  analysisMode?: OfficeAnalysisMode;
  modelSelection?: OfficeModelSelection | null;
  modelDeadlineAt?: string | null;
  automation?: { ruleId: string; eventId: string; ruleVersion: number; revision: number };
};
export type OfficeWorkInput = OfficeFrozenInput | OfficeSpecialistInput;
export function officeWorkflow(mode: OfficeAnalysisMode) {
  return mode === 'ai-assisted'
    ? { version: OFFICE_AI_WORKFLOW_VERSION, steps: OFFICE_AI_STEP_KEYS }
    : { version: OFFICE_WORKFLOW_VERSION, steps: OFFICE_STEP_KEYS };
}
export function officeWorkflowSupported(version: string): boolean {
  return version === OFFICE_WORKFLOW_VERSION || version === OFFICE_AI_WORKFLOW_VERSION || Object.values(OFFICE_SPECIALIST_WORKFLOWS).some(value => value === version);
}
const OFFICE_BRIEF_TITLES: Record<OfficeRole, string> = {
  visibility: 'Visibility brief', gbp: 'GBP audit', reporting: 'Client performance report',
  'data-science': 'Data science brief', conversion: 'Conversion optimization brief',
  'ai-visibility': 'AI visibility strategy', 'maps-onebox': 'Map & OneBox brief',
};
function stepLabel(key: OfficeStepKey, version: string): string {
  const role = officeSpecialistForWorkflow(version);
  return role === 'visibility' ? OFFICE_STEP_LABELS[key] : officeSpecialistStepLabel(key, role);
}
/** Freeze only reviewed model fields; connection scope is part of the idempotent job input. */
export function freezeOfficeModelSelection(selected: OfficeModelSelection | null | undefined): OfficeModelSelection {
  if (!selected || !validOfficeModelSelection(selected))
    throw new OfficeRuntimeError('MODEL_NOT_CONFIGURED', 'Choose an available Office model connection before requesting AI interpretation.');
  return {
    profileVersion: selected.profileVersion, fundingMode: selected.fundingMode, provider: selected.provider, model: selected.model,
    credentialId: selected.credentialId, credentialVersion: selected.credentialVersion, maxCostMicros: selected.maxCostMicros, maxOutputTokens: selected.maxOutputTokens,
    ...(selected.provider === 'google' ? { google: normalizeOfficeGoogleConnection(selected.google) } : {}),
    ...(selected.provider === 'anthropic' && selected.anthropic !== undefined ? { anthropic: normalizeOfficeAnthropicConnection(selected.anthropic) } : {}),
  };
}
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
  id: string; userId: string; clientId: string | null; locationId: string | null; scanId: string | null; baselineScanId: string | null;
  workflowVersion: string; status: OfficeWorkStatus; targetBusiness: string; keyword: string; city: string; stateCode: string;
  createdAt: Date; updatedAt: Date; completedAt: Date | null; cancelledAt: Date | null; errorCode: string | null; errorMessage: string | null;
  currentStep?: OfficeStepKey | null; inputJson: OfficeWorkInput; inputHash: string; reportJson: OfficeAnalysisReport | OfficeSpecialistReport | null;
  specialistProfileId?: string | null; specialistLocationId?: string | null;
  modelStatus: OfficeModelStatus; modelJson: OfficeModelEnrichment | null;
};
type StepRow = {
  id: string; workOrderId: string; key: OfficeStepKey; position: number; status: OfficeStepStatus; attempts: number; fence: number;
  dispatchGeneration: number; leaseUntil: Date | null; startedAt: Date | null; heartbeatAt: Date | null; completedAt: Date | null;
  lastError: string | null; outputJson: unknown;
};

type OfficeUsage = OfficeModelEnrichment['usage'];
const zeroModelUsage = (): OfficeUsage => ({ inputTokens: 0, outputTokens: 0, costMicros: 0, reservedMicros: 0 });
function orderDto(row: OrderRow, usage: OfficeUsage = row.modelJson?.usage ?? zeroModelUsage()): OfficeWorkOrder {
  const specialist = officeSpecialistForWorkflow(row.workflowVersion);
  return {
    id: row.id, userId: row.userId, clientId: row.clientId, locationId: row.locationId, scanId: row.scanId, baselineScanId: row.baselineScanId,
    workflowVersion: row.workflowVersion as OfficeWorkOrder['workflowVersion'], status: row.status, currentStep: row.currentStep ?? null,
    specialist,
    ...(specialist !== 'visibility' && row.specialistProfileId && row.specialistLocationId ? { specialistSource: { profileId: row.specialistProfileId, locationId: row.specialistLocationId } } : {}),
    title: `${OFFICE_BRIEF_TITLES[specialist]} · ${row.targetBusiness}`, targetBusiness: row.targetBusiness, keyword: row.keyword, city: row.city, stateCode: row.stateCode,
    createdAt: iso(row.createdAt)!, updatedAt: iso(row.updatedAt)!, completedAt: iso(row.completedAt), cancelledAt: iso(row.cancelledAt),
    errorCode: row.errorCode, errorMessage: row.errorMessage, phoneSessions: 0,
    modelTokens: usage.inputTokens + usage.outputTokens, modelCostMicros: usage.costMicros, modelReservedMicros: usage.reservedMicros,
    modelStatus: row.modelStatus ?? 'not_requested', modelReason: row.modelJson?.reason ?? null,
    executionMode: row.workflowVersion === OFFICE_AI_WORKFLOW_VERSION ? 'ai-assisted' : 'deterministic',
  };
}

async function event(tx: Tx, orderId: string, key: OfficeStepKey | null, kind: string, message: string): Promise<void> {
  await tx.$executeRaw`INSERT INTO "OfficeProgressEvent" ("workOrderId","stepKey","kind","message") VALUES (${orderId},${key},${kind},${message})`;
}
async function dispatchIntent(tx: Tx, stepId: string, generation: number): Promise<void> {
  await tx.$executeRaw`INSERT INTO "OfficeDispatch" ("id","stepId","generation") VALUES (${randomUUID()},${stepId},${generation}) ON CONFLICT ("stepId","generation") DO NOTHING`;
}

/** The same platform entitlement used by the web route, rechecked before background work. */
export async function officeAccountAllowed(tx: Tx, userId: string): Promise<boolean> {
  const row = (await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT CASE WHEN u."role"='BLOCKED' THEN FALSE WHEN u."role"='ADMIN' THEN TRUE
      WHEN EXISTS (
        SELECT 1 FROM "GbpSub" g WHERE g."userId"=u."id"
          AND g."accountPlan"='P_MAX' AND g."status" IN ('active','trialing')
      ) THEN TRUE
      WHEN a.user_id IS NOT NULL THEN a.revoked_at IS NULL
      ELSE u."emailVerifiedAt" IS NOT NULL AND EXISTS (
        SELECT 1 FROM lab_seats l WHERE lower(l.email)=lower(u."email") AND l.paid_at IS NOT NULL
      ) END AS allowed
    FROM "User" u LEFT JOIN platform_product_access a ON a.user_id=u."id" AND a.product='office'
    WHERE u."id"=${userId}`)[0];
  if (row?.allowed === true) return true;
  // Also honor direct active OfficeSubscription rows (e.g., if webhook updated subscription first).
  try {
    const sub = (await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT (u."role" <> 'BLOCKED' AND s."status" IN ('active','trialing')) AS allowed
      FROM "User" u JOIN "OfficeSubscription" s ON s."userId"=u."id"
      WHERE u."id"=${userId}`)[0];
    return sub?.allowed === true;
  } catch {
    return false;
  }
}

async function cancelForAccess(tx: Tx, orderId: string, rulePaused = false): Promise<void> {
  const message = rulePaused ? 'The standing assignment was paused or changed. This saved brief stopped before its next checkpoint.' : 'Office access was paused before this assignment finished.';
  await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"='CANCELLED',"cancelledAt"=NOW(),"updatedAt"=NOW(),"modelStatus"=CASE WHEN "modelStatus" IN ('pending','running') THEN 'cancelled' ELSE "modelStatus" END,"errorCode"=${rulePaused ? 'RULE_PAUSED' : 'ACCESS_PAUSED'},"errorMessage"=${message} WHERE "id"=${orderId}`;
  await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='CANCELLED',"fence"="fence"+1,"leaseUntil"=NULL,"updatedAt"=NOW() WHERE "workOrderId"=${orderId} AND "status" NOT IN ('SUCCEEDED','FAILED','CANCELLED')`;
  await event(tx, orderId, null, 'CANCELLED', message + ' Its saved evidence remains available.');
}

async function officeStandingRuleAllowed(tx: Tx,userId: string,input: OfficeWorkInput): Promise<boolean> {
  if (!input.automation) return true;
  const rule = input.automation;
  const rows = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "OfficeAssignment" WHERE id=${rule.ruleId} AND "userId"=${userId} AND active=TRUE AND version=${rule.ruleVersion}`;
  return rows.length === 1;
}

export async function createOfficeWorkOrder(input: {
  userId: string; actorId?: string; scanId: string; baselineScanId?: string | null; clientId?: string | null; locationId?: string | null; requestKey: string;
  analysisMode?: OfficeAnalysisMode; modelSelection?: OfficeModelSelection | null;
  /** Server-only event identity. Public routes must not forward this field from request bodies. */
  internalAutomation?: { ruleId: string; eventId: string; ruleVersion: number };
}): Promise<OfficeWorkOrderDetail> {
  const userId = boundedId(input.userId, 'account'), scanId = boundedId(input.scanId, 'scan'), requestKey = boundedId(input.requestKey, 'request key');
  const baselineScanId = input.baselineScanId ? boundedId(input.baselineScanId, 'baseline scan') : null;
  if (baselineScanId === scanId) throw new OfficeRuntimeError('INVALID_BASELINE', 'Choose a different earlier scan for the comparison.');
  if (input.clientId) boundedId(input.clientId, 'client');
  if (input.locationId) boundedId(input.locationId, 'location');
  if (input.locationId && !input.clientId) throw new OfficeRuntimeError('INVALID_SCOPE', 'A location must belong to the selected client.');
  const analysisMode = input.analysisMode ?? 'verified';
  if (!['verified','ai-assisted'].includes(analysisMode)) throw new OfficeRuntimeError('INVALID_MODE', 'Choose a supported Office analysis mode.');
  const modelSelection = analysisMode === 'ai-assisted' ? freezeOfficeModelSelection(input.modelSelection) : null;
  const workflow = officeWorkflow(analysisMode);
  if (input.internalAutomation && (analysisMode !== 'verified' || baselineScanId || modelSelection))
    throw new OfficeRuntimeError('AUTOMATION_MODE', 'Automatic assignments only use verified saved scan evidence.');
  const db = await database();
  const id = await db.$transaction(async (tx) => {
    // Serializes admissions for this account, including its idempotency key and active-job cap.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-admission'), hashtext(${userId}))`;
    if (!(await officeAccountAllowed(tx, userId))) throw new OfficeRuntimeError('ACCESS_PAUSED', 'Office beta access is not active for this account.', 403);
    const duplicate = (await tx.$queryRaw<{ id: string; scanId: string; baselineScanId: string | null; clientId: string | null; locationId: string | null; workflowVersion: string; modelSelection: OfficeModelSelection | null }[]>`
      SELECT "id","scanId","baselineScanId","clientId","locationId","workflowVersion","inputJson"->'modelSelection' AS "modelSelection" FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND "requestKey"=${requestKey}`)[0];
    if (duplicate) {
      if (duplicate.scanId !== scanId || duplicate.baselineScanId !== baselineScanId || duplicate.clientId !== (input.clientId ?? null) || duplicate.locationId !== (input.locationId ?? null)
        || duplicate.workflowVersion !== workflow.version || officeInputHash(duplicate.modelSelection ?? null) !== officeInputHash(modelSelection))
        throw new OfficeRuntimeError('REQUEST_CONFLICT', 'This request key already belongs to a different assignment.', 409);
      return duplicate.id;
    }
    const count = (await tx.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND "status" IN ('QUEUED','RUNNING')`)[0]?.n ?? 0n;
    if (Number(count) >= MAX_ACCOUNT_ACTIVE) throw new OfficeRuntimeError('ACTIVE_LIMIT', 'Two Office assignments are already in progress. Let one finish before adding another.', 409);
    const automatic = input.internalAutomation ? await (await import('./officeAutomation')).loadOfficeAutomationInput(tx, {
      userId, scanId, clientId: input.clientId ?? null, locationId: input.locationId ?? null, ...input.internalAutomation,
    }) : null;
    if (input.clientId && !automatic) {
      const binding = (await tx.$queryRaw<{ client_id: string; location_id: string | null }[]>`
        SELECT client_id,location_id FROM platform_resource_bindings WHERE user_id=${userId} AND source_type='scan' AND source_id=${scanId}`)[0];
      if (!binding || binding.client_id !== input.clientId || binding.location_id !== (input.locationId ?? null))
        throw new OfficeRuntimeError('INVALID_SCOPE', 'The selected client and location do not own this scan mapping.', 403);
    }
    // Lock scan rows in a stable order. Existing reruns update the same rows; they cannot change
    // the configuration while this transaction freezes the evidence used by the assignment.
    const ids = automatic ? [] : [scanId, ...(baselineScanId ? [baselineScanId] : [])].sort();
    for (const lockedId of ids) {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "GridScan" WHERE "id"=${lockedId} AND "userId"=${userId} FOR UPDATE`;
      if (!rows.length) throw new OfficeRuntimeError('SCAN_NOT_FOUND', 'That scan is not available in this account.', 404);
      await tx.$queryRaw`SELECT "id" FROM "GridPin" WHERE "scanId"=${lockedId} ORDER BY "id" FOR SHARE`;
    }
    const scan = automatic ? null : await tx.gridScan.findFirst({ where: { id: scanId, userId }, include: { pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] } } });
    const baseline = baselineScanId ? await tx.gridScan.findFirst({ where: { id: baselineScanId, userId }, include: { pins: { orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] } } }) : null;
    if ((!scan && !automatic) || (baselineScanId && !baseline)) throw new OfficeRuntimeError('SCAN_NOT_FOUND', 'That scan is not available in this account.', 404);
    if ((scan?.pins.length ?? 0) > 225 || (baseline?.pins.length ?? 0) > 225) throw new OfficeRuntimeError('INPUT_LIMIT', 'This beta supports scans of up to 225 points.');
    const frozenAt = new Date().toISOString();
    let frozen: OfficeFrozenInput;
    try {
      frozen = {
        current: automatic ? automatic.snapshot : buildOfficeScanSnapshot(scan!, frozenAt),
        baseline: baseline ? buildOfficeScanSnapshot(baseline, frozenAt) : null,
        analysisMode, modelSelection,
        modelDeadlineAt: modelSelection ? new Date(Date.now() + MODEL_JOB_DEADLINE_MS).toISOString() : null,
        ...(automatic ? { automation: { ...input.internalAutomation!, revision: automatic.revision } } : {}),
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
      "inputJson","inputHash","targetBusiness","keyword","city","stateCode","modelStatus"
    ) VALUES (${orderId},${userId},${input.actorId ?? userId},${input.clientId ?? null},${input.locationId ?? null},${scanId},${baselineScanId},${workflow.version},${requestKey},'QUEUED',
      ${JSON.stringify(frozen)}::jsonb,${officeInputHash(frozen)},${automatic ? automatic.snapshot.business : scan!.targetBusiness},${automatic ? automatic.snapshot.keyword : scan!.keyword},${automatic ? automatic.city : scan!.city},${automatic ? automatic.stateCode : scan!.stateCode},${modelSelection ? 'pending' : 'not_requested'})`;
    for (const [position, key] of workflow.steps.entries()) {
      const stepId = randomUUID();
      await tx.$executeRaw`INSERT INTO "OfficeWorkOrderStep" ("id","workOrderId","key","position","status") VALUES (${stepId},${orderId},${key},${position},${position === 0 ? 'READY' : 'WAITING'})`;
      if (position === 0) await dispatchIntent(tx, stepId, 0);
    }
    await event(tx, orderId, null, 'QUEUED', 'Assignment saved with a frozen copy of the scan evidence. No new phone sessions are used.');
    if (automatic) {
      await tx.$executeRaw`UPDATE "OfficeAutoDispatch" SET status='ADMITTED',"workOrderId"=${orderId},reason=NULL,"updatedAt"=NOW() WHERE id=${automatic.dispatchId} AND "userId"=${userId}`;
      await tx.$executeRaw`UPDATE "OfficeAssignment" SET "lastRunAt"=NOW(),"updatedAt"=NOW() WHERE id=${input.internalAutomation!.ruleId} AND "userId"=${userId}`;
    }
    return orderId;
  }, { timeout: 20_000 });
  const detail = await getOfficeWorkOrder(userId, id);
  if (!detail) throw new OfficeRuntimeError('ASSIGNMENT_NOT_FOUND', 'The saved assignment could not be loaded.', 500);
  return detail;
}

/** Check retries and capacity before collecting connected-provider data. */
export async function existingOfficeSpecialistRequest(userId: string, requestKey: string, selectionHash: string): Promise<OfficeWorkOrderDetail | null> {
  boundedId(userId, 'account'); boundedId(requestKey, 'request key');
  const db = await database();
  const row = (await db.$queryRaw<{id:string; selectionHash:string|null}[]>`
    SELECT id,"inputJson"->>'selectionHash' AS "selectionHash" FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND "requestKey"=${requestKey}`)[0];
  if (row) {
    if (row.selectionHash !== selectionHash) throw new OfficeRuntimeError('REQUEST_CONFLICT', 'This request key belongs to a different assignment.', 409);
    return getOfficeWorkOrder(userId, row.id);
  }
  if (!(await officeAccountAllowed(db as unknown as Tx, userId))) throw new OfficeRuntimeError('ACCESS_PAUSED', 'Office access is not active for this account.', 403);
  const count = (await db.$queryRaw<{n:bigint}[]>`SELECT COUNT(*) AS n FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND status IN ('QUEUED','RUNNING')`)[0]?.n ?? 0n;
  if (Number(count) >= MAX_ACCOUNT_ACTIVE) throw new OfficeRuntimeError('ACTIVE_LIMIT', 'Two Office assignments are already in progress. Let one finish before adding another.', 409);
  return null;
}

export async function createOfficeSpecialistWorkOrder(input: {userId:string;actorId?:string;requestKey:string;frozen:OfficeSpecialistInput}): Promise<OfficeWorkOrderDetail> {
  const userId=boundedId(input.userId,'account'), requestKey=boundedId(input.requestKey,'request key');
  const frozen=JSON.parse(JSON.stringify(input.frozen)) as OfficeSpecialistInput;
  const version=specialistWorkflow(frozen.specialist);
  if (!validateOfficeSpecialistInput(frozen,userId,version)) throw new OfficeRuntimeError('EVIDENCE_SCOPE','The selected source snapshot could not be verified.');
  if (jsonSize(frozen)>MAX_INPUT_BYTES) throw new OfficeRuntimeError('INPUT_LIMIT','The connected source data exceeds the saved assignment limit.');
  const db=await database();
  const id=await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-admission'),hashtext(${userId}))`;
    if (!(await officeAccountAllowed(tx,userId))) throw new OfficeRuntimeError('ACCESS_PAUSED','Office access is not active for this account.',403);
    const duplicate=(await tx.$queryRaw<{id:string;selectionHash:string|null}[]>`SELECT id,"inputJson"->>'selectionHash' AS "selectionHash" FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND "requestKey"=${requestKey}`)[0];
    if (duplicate) {
      if (duplicate.selectionHash!==frozen.selectionHash) throw new OfficeRuntimeError('REQUEST_CONFLICT','This request key belongs to a different assignment.',409);
      return duplicate.id;
    }
    const count=(await tx.$queryRaw<{n:bigint}[]>`SELECT COUNT(*) AS n FROM "OfficeWorkOrder" WHERE "userId"=${userId} AND status IN ('QUEUED','RUNNING')`)[0]?.n??0n;
    if (Number(count)>=MAX_ACCOUNT_ACTIVE) throw new OfficeRuntimeError('ACTIVE_LIMIT','Two Office assignments are already in progress. Let one finish before adding another.',409);
    const binding=(await tx.$queryRaw<{id:string}[]>`SELECT id FROM platform_clients WHERE user_id=${userId} AND id=${frozen.clientId}`)[0];
    if (!binding) throw new OfficeRuntimeError('INVALID_SCOPE','The selected client does not belong to this account.',403);
    if (frozen.locationId) {
      const owned=(await tx.$queryRaw<{id:string}[]>`SELECT id FROM platform_locations WHERE user_id=${userId} AND client_id=${frozen.clientId} AND id=${frozen.locationId}`)[0];
      if (!owned) throw new OfficeRuntimeError('INVALID_SCOPE','The selected location does not belong to this client.',403);
    }
    const source=frozen.snapshot as {scanId?:string|null;profileId?:string|null;locationId?:string|null;subject:string;current?:OfficeScanSnapshot;baseline?:OfficeScanSnapshot};
    const scanId=source.scanId||null;
    const baselineScanId=source.baseline?.scanId??null;
    if (scanId) {
      const mapped=(await tx.$queryRaw<{id:string}[]>`SELECT s.id FROM "GridScan" s JOIN platform_resource_bindings b ON b.user_id=s."userId" AND b.source_type='scan' AND b.source_id=s.id WHERE s.id=${scanId} AND s."userId"=${userId} AND b.client_id=${frozen.clientId}`)[0];
      if (!mapped) throw new OfficeRuntimeError('INVALID_SCOPE','The selected scan does not belong to this client mapping.',403);
    }
    if (source.profileId && source.locationId) {
      const mapped=(await tx.$queryRaw<{source_id:string}[]>`SELECT source_id FROM platform_resource_bindings WHERE user_id=${userId} AND source_type='gbp' AND source_id=${source.profileId+'|'+source.locationId} AND client_id=${frozen.clientId}`)[0];
      if (!mapped) throw new OfficeRuntimeError('INVALID_SCOPE','The selected Google listing does not belong to this client mapping.',403);
    }
    if (baselineScanId) {
      const mapped=(await tx.$queryRaw<{id:string}[]>`SELECT s.id FROM "GridScan" s JOIN platform_resource_bindings b ON b.user_id=s."userId" AND b.source_type='scan' AND b.source_id=s.id WHERE s.id=${baselineScanId} AND s."userId"=${userId} AND b.client_id=${frozen.clientId}`)[0];
      if (!mapped) throw new OfficeRuntimeError('INVALID_SCOPE','The baseline scan does not belong to this client mapping.',403);
    }
    if (!scanId && !(source.profileId && source.locationId)) throw new OfficeRuntimeError('INVALID_SCOPE','Choose a verified scan or connected Google listing.');
    const orderId=randomUUID();
    await tx.$executeRaw`INSERT INTO "OfficeWorkOrder" (id,"userId","actorId","clientId","locationId","scanId","baselineScanId","workflowVersion","requestKey",status,"inputJson","inputHash","targetBusiness",keyword,city,"stateCode","modelStatus")
      VALUES (${orderId},${userId},${input.actorId??userId},${frozen.clientId},${frozen.locationId},${scanId},${baselineScanId},${version},${requestKey},'QUEUED',${JSON.stringify(frozen)}::jsonb,${officeInputHash(frozen)},${source.subject},${frozen.specialist==='gbp'?'Profile audit and reviewable drafts':OFFICE_BRIEF_TITLES[frozen.specialist]},'','','not_requested')`;
    for (const [position,key] of OFFICE_STEP_KEYS.entries()) {
      const stepId=randomUUID();
      await tx.$executeRaw`INSERT INTO "OfficeWorkOrderStep" (id,"workOrderId",key,position,status) VALUES (${stepId},${orderId},${key},${position},${position===0?'READY':'WAITING'})`;
      if(position===0) await dispatchIntent(tx,stepId,0);
    }
    await event(tx,orderId,null,'QUEUED',`${officeSpecialistLabel(frozen.specialist)} assignment saved with its selected source snapshots.${frozen.specialist==='gbp'?' Drafts require a separate review and approval.':''}`);
    return orderId;
  },{timeout:20_000});
  const detail=await getOfficeWorkOrder(userId,id);
  if(!detail) throw new OfficeRuntimeError('ASSIGNMENT_NOT_FOUND','The saved assignment could not be loaded.',500);
  return detail;
}

export async function listOfficeWorkOrders(userId: string, options: { limit?: number; clientId?: string | null } = {}): Promise<OfficeWorkOrder[]> {
  boundedId(userId, 'account');
  const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 30)));
  const clientId = options.clientId ?? null;
  const rows = await (await database()).$queryRaw<OrderRow[]>`
    SELECT w."id",w."userId",w."clientId",w."locationId",w."scanId",w."baselineScanId",w."workflowVersion",w."status",w."targetBusiness",w."keyword",w."city",w."stateCode",w."createdAt",w."updatedAt",w."completedAt",w."cancelledAt",w."errorCode",w."errorMessage",w."modelStatus",w."modelJson",
      w."inputJson"->'snapshot'->>'profileId' AS "specialistProfileId",w."inputJson"->'snapshot'->>'locationId' AS "specialistLocationId",
      (SELECT s."key" FROM "OfficeWorkOrderStep" s WHERE s."workOrderId"=w."id" AND s."status" IN ('READY','RUNNING','RETRY_WAIT') ORDER BY s."position" LIMIT 1) AS "currentStep"
    FROM "OfficeWorkOrder" w WHERE w."userId"=${userId} AND (${clientId}::text IS NULL OR w."clientId"=${clientId}) ORDER BY w."createdAt" DESC LIMIT ${limit}`;
  const modelIds = rows.filter((r) => r.workflowVersion === OFFICE_AI_WORKFLOW_VERSION).map((r) => r.id);
  const usage = modelIds.length ? await (await import('./officeModelStore')).readOfficeModelUsage(userId, modelIds) : {};
  return rows.map((row) => orderDto(row, usage[row.id]));
}

export async function getOfficeWorkOrder(userId: string, id: string): Promise<OfficeWorkOrderDetail | null> {
  boundedId(userId, 'account'); boundedId(id, 'assignment');
  const db = await database();
  const row = (await db.$queryRaw<OrderRow[]>`SELECT "id","userId","clientId","locationId","scanId","baselineScanId","workflowVersion","status","targetBusiness","keyword","city","stateCode","createdAt","updatedAt","completedAt","cancelledAt","errorCode","errorMessage","inputHash","reportJson","modelStatus","modelJson",
    "inputJson"->'snapshot'->>'profileId' AS "specialistProfileId", "inputJson"->'snapshot'->>'locationId' AS "specialistLocationId"
    FROM "OfficeWorkOrder" WHERE "id"=${id} AND "userId"=${userId}`)[0];
  if (!row) return null;
  const [steps, progress] = await Promise.all([
    db.$queryRaw<StepRow[]>`SELECT s."id",s."key",s."position",s."status",s."attempts",s."startedAt",s."completedAt",s."heartbeatAt",s."lastError"
      FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId" WHERE w."id"=${id} AND w."userId"=${userId} ORDER BY s."position"`,
    db.$queryRaw<{ id: bigint; stepKey: OfficeStepKey | null; kind: OfficeWorkOrderDetail['progress'][number]['kind']; message: string; createdAt: Date }[]>`
      SELECT e.* FROM "OfficeProgressEvent" e JOIN "OfficeWorkOrder" w ON w."id"=e."workOrderId" WHERE w."id"=${id} AND w."userId"=${userId} ORDER BY e."id" DESC LIMIT 80`,
  ]);
  row.currentStep = steps.find((s) => ['READY','RUNNING','RETRY_WAIT'].includes(s.status))?.key ?? null;
  const usage = row.workflowVersion === OFFICE_AI_WORKFLOW_VERSION ? (await (await import('./officeModelStore')).readOfficeModelUsage(userId, [id]))[id] : zeroModelUsage();
  return {
    ...orderDto(row, usage), snapshotHash: row.inputHash,
    steps: steps.map((s) => ({ id: s.id, key: s.key, label: stepLabel(s.key, row.workflowVersion), status: s.status, attempts: s.attempts,
      startedAt: iso(s.startedAt), completedAt: iso(s.completedAt), heartbeatAt: iso(s.heartbeatAt), lastError: s.lastError })),
    progress: progress.reverse().map((p) => ({ ...p, id: p.id.toString(), createdAt: iso(p.createdAt)! })),
    report: officeSpecialistForWorkflow(row.workflowVersion) === 'visibility' ? row.reportJson as OfficeAnalysisReport | null : null,
    specialistReport: officeSpecialistForWorkflow(row.workflowVersion) !== 'visibility' ? row.reportJson as OfficeSpecialistReport | null : null,
    actions: officeSpecialistForWorkflow(row.workflowVersion) !== 'visibility' ? await (await import('./officeActions')).listOfficeActions(userId,id) : [],
    enrichment: row.modelJson,
  };
}

/** Only validated, account-owned saved scans can back the existing receipt drawer. */
export function officeScanReceiptInput(input: OfficeWorkInput, userId: string, workflowVersion: string): OfficeFrozenInput | null {
  if (isOfficeSpecialistInput(input)) {
    if (!validateOfficeSpecialistInput(input,userId,workflowVersion)) throw new OfficeRuntimeError('EVIDENCE_INTEGRITY','The saved specialist evidence could not be verified.',409);
    const snapshot=input.snapshot as {current?:OfficeScanSnapshot;baseline?:OfficeScanSnapshot};
    return snapshot.current ? {current:snapshot.current,baseline:snapshot.baseline??null} : null;
  }
  if (!officeWorkflowSupported(workflowVersion) || officeSpecialistForWorkflow(workflowVersion)!=='visibility' ||
    input.current.userId!==userId || !validateOfficeSnapshot(input.current) ||
    (input.baseline && (input.baseline.userId!==userId || !validateOfficeSnapshot(input.baseline))))
    throw new OfficeRuntimeError('EVIDENCE_INTEGRITY','The saved scan evidence could not be verified.',409);
  return input;
}
async function readOfficeReceiptSource(userId:string,id:string):Promise<{frozen:OfficeFrozenInput;snapshotHash:string}|null> {
  const row=(await (await database()).$queryRaw<{inputJson:OfficeWorkInput;inputHash:string;workflowVersion:string}[]>`
    SELECT "inputJson","inputHash","workflowVersion" FROM "OfficeWorkOrder" WHERE "id"=${id} AND "userId"=${userId}`)[0];
  if(!row)return null;
  if(!officeInputIsIntact(row.inputJson,row.inputHash))throw new OfficeRuntimeError('EVIDENCE_INTEGRITY','The saved evidence could not be verified.',409);
  const frozen=officeScanReceiptInput(row.inputJson,userId,row.workflowVersion);
  return frozen ? {frozen,snapshotHash:row.inputHash} : null;
}
/** Server-only receipt access: ownership is checked again even if an order ID is already known. */
export async function getOfficeWorkOrderSnapshot(userId: string, id: string): Promise<OfficeFrozenInput | null> {
  return (await readOfficeReceiptSource(userId,id))?.frozen??null;
}

export async function getOfficeEvidence(userId: string, id: string, pinId: string): Promise<{
  evidence: OfficeEvidence;
  artifact: OfficeArtifactLocator;
  snapshotHash: string;
} | null> {
  boundedId(userId, 'account'); boundedId(id, 'assignment'); boundedId(pinId, 'point');
  const sourceInput = await readOfficeReceiptSource(userId,id);
  if (!sourceInput) return null;
  const {frozen,snapshotHash}=sourceInput;
  const source = [frozen.current, ...(frozen.baseline ? [frozen.baseline] : [])].find((snapshot) => snapshot.pins.some((pin) => pin.pinId === pinId));
  const evidence = source?.pins.find((pin) => pin.pinId === pinId);
  if (!evidence) return null;
  return { evidence, artifact: source!.artifacts[pinId] ?? { videoKey: null, metadataKey: null, rawEvidenceKey: null, recordingSha256: null, rawEvidenceSha256: null }, snapshotHash };
}

export async function cancelOfficeWorkOrder(userId: string, id: string): Promise<OfficeWorkOrderDetail | null> {
  const db = await database();
  await db.$transaction(async (tx) => {
    const row = (await tx.$queryRaw<{ status: OfficeWorkStatus }[]>`SELECT "status" FROM "OfficeWorkOrder" WHERE "id"=${id} AND "userId"=${userId} FOR UPDATE`)[0];
    if (!row || officeTerminal(row.status)) return;
    await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"='CANCELLED',"cancelledAt"=NOW(),"updatedAt"=NOW(),"modelStatus"=CASE WHEN "modelStatus" IN ('pending','running') THEN 'cancelled' ELSE "modelStatus" END WHERE "id"=${id} AND "userId"=${userId}`;
    await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='CANCELLED',"fence"="fence"+1,"leaseUntil"=NULL,"updatedAt"=NOW() WHERE "workOrderId"=${id} AND "status" NOT IN ('SUCCEEDED','FAILED','CANCELLED')`;
    await event(tx, id, null, 'CANCELLED', 'Assignment cancelled. Its saved evidence and completed steps remain available.');
  });
  return getOfficeWorkOrder(userId, id);
}

export function officeWorkerHealthFromHeartbeats(rows: readonly { name: string; updatedAt: Date }[], now = Date.now()): OfficeWorkerHealth {
  const row = rows.find((r) => r.name === 'worker');
  const fresh = (name: string) => {
    const heartbeat = rows.find((r) => r.name === name);
    return Boolean(heartbeat && now - heartbeat.updatedAt.getTime() < 90_000);
  };
  return {
    state: fresh('worker') ? 'available' : 'unavailable', heartbeatAt: iso(row?.updatedAt),
    supportsModelInterpretation: fresh('worker-ai-v1'), supportsAutomation: fresh('worker-automation-v1'), supportsGoogleCloud: fresh('worker-google-v1'),
    supportsClaudeWorkspace: fresh('worker') && fresh('worker-ai-v1') && fresh('worker-claude-workspace-v1'),
    supportsGbpSpecialist: fresh('worker') && fresh('worker-specialists-v1'),
    supportsReportingSpecialist: fresh('worker') && fresh('worker-specialists-v1'),
    supportsAdvancedSpecialists: fresh('worker') && fresh('worker-specialists-v2'),
  };
}
export async function getOfficeWorkerHealth(): Promise<OfficeWorkerHealth> {
  const rows = await (await database()).$queryRaw<{ name: string; updatedAt: Date }[]>`SELECT "name","updatedAt" FROM "OfficeRuntimeHeartbeat" WHERE "name" IN ('worker','worker-ai-v1','worker-automation-v1','worker-google-v1','worker-claude-workspace-v1','worker-specialists-v1','worker-specialists-v2')`;
  return officeWorkerHealthFromHeartbeats(rows);
}
export async function officeWorkerHeartbeat(): Promise<void> {
  await (await database()).$executeRaw`INSERT INTO "OfficeRuntimeHeartbeat" ("name","updatedAt") VALUES ('worker',NOW()),('worker-ai-v1',NOW()),('worker-google-v1',NOW()) ON CONFLICT ("name") DO UPDATE SET "updatedAt"=NOW()`;
  if (process.env.OFFICE_MODEL_ENABLED === 'true') await (await database()).$executeRaw`INSERT INTO "OfficeRuntimeHeartbeat" ("name","updatedAt") VALUES ('worker-claude-workspace-v1',NOW()) ON CONFLICT ("name") DO UPDATE SET "updatedAt"=NOW()`;
  if (process.env.OFFICE_AUTOMATION_ENABLED === 'true') await (await database()).$executeRaw`INSERT INTO "OfficeRuntimeHeartbeat" ("name","updatedAt") VALUES ('worker-automation-v1',NOW()) ON CONFLICT ("name") DO UPDATE SET "updatedAt"=NOW()`;
  if (process.env.OFFICE_SPECIALISTS_ENABLED === 'true') await (await database()).$executeRaw`INSERT INTO "OfficeRuntimeHeartbeat" ("name","updatedAt") VALUES ('worker-specialists-v1',NOW()) ON CONFLICT ("name") DO UPDATE SET "updatedAt"=NOW()`;
  // Admission remains closed until the compatible worker has replaced older consumers.
  if (process.env.OFFICE_ADVANCED_SPECIALISTS_ENABLED === 'true') await (await database()).$executeRaw`INSERT INTO "OfficeRuntimeHeartbeat" ("name","updatedAt") VALUES ('worker-specialists-v2',NOW()) ON CONFLICT ("name") DO UPDATE SET "updatedAt"=NOW()`;
}

export type OfficeStepClaim = { stepId: string; workOrderId: string; userId: string; key: OfficeStepKey; fence: number; attempts: number; leaseUntil: Date; input: OfficeWorkInput; inputHash: string; workflowVersion: string };
export async function claimOfficeStep(stepId: string, generation: number): Promise<OfficeStepClaim | null> {
  const db = await database();
  return db.$transaction(async (tx) => {
    const joined = (await tx.$queryRaw<(StepRow & { userId: string; workStatus: OfficeWorkStatus; inputJson: OfficeWorkInput; inputHash: string; workflowVersion: string })[]>`
      SELECT s.*,w."userId",w."status" AS "workStatus",w."inputJson",w."inputHash",w."workflowVersion" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
      WHERE s."id"=${stepId} FOR UPDATE OF w,s`)[0];
    if (!joined || !officeWorkflowSupported(joined.workflowVersion) || officeTerminal(joined.workStatus) || joined.dispatchGeneration !== generation || !['READY','RETRY_WAIT'].includes(joined.status) || joined.attempts >= OFFICE_MAX_ATTEMPTS) return null;
    if (!(await officeAccountAllowed(tx, joined.userId))) { await cancelForAccess(tx, joined.workOrderId); return null; }
    if (!(await officeStandingRuleAllowed(tx, joined.userId, joined.inputJson))) { await cancelForAccess(tx, joined.workOrderId, true); return null; }
    const rows = await tx.$queryRaw<StepRow[]>`UPDATE "OfficeWorkOrderStep" SET "status"='RUNNING',"attempts"="attempts"+1,"fence"="fence"+1,
      "leaseUntil"=NOW()+(${OFFICE_LEASE_MS}*INTERVAL '1 millisecond'),"startedAt"=COALESCE("startedAt",NOW()),"heartbeatAt"=NOW(),"updatedAt"=NOW()
      WHERE "id"=${stepId} AND "nextAttemptAt"<=NOW() RETURNING *`;
    const claimed = rows[0];
    if (!claimed) return null;
    await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"='RUNNING',"updatedAt"=NOW(),"errorCode"=NULL,"errorMessage"=NULL WHERE "id"=${joined.workOrderId}`;
    if (joined.key === 'ENRICH') await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "modelStatus"='running' WHERE "id"=${joined.workOrderId}`;
    await event(tx, joined.workOrderId, joined.key, 'STARTED', stepLabel(joined.key, joined.workflowVersion));
    return { stepId, workOrderId: joined.workOrderId, userId: joined.userId, key: joined.key, fence: claimed.fence, attempts: claimed.attempts,
      leaseUntil: claimed.leaseUntil!, input: joined.inputJson, inputHash: joined.inputHash, workflowVersion: joined.workflowVersion };
  });
}

export function officeModelFallback(selection: OfficeModelSelection, status: 'blocked' | 'failed' | 'unknown', reason: string): OfficeModelEnrichment {
  return { status, reason, retryable: false, provider: selection.provider, model: selection.model, fundingMode: selection.fundingMode, usage: zeroModelUsage() };
}

class OfficeEnrichmentRetry extends Error {
  constructor(public outcome: OfficeModelEnrichment) { super(outcome.reason ?? 'The model provider asked Office to retry.'); }
}
type OfficePublishOutput = { report: OfficeAnalysisReport; enrichment: OfficeModelEnrichment };

async function validateEnrichmentCheckpoint(claim: OfficeStepClaim, enrichment: OfficeModelEnrichment, report: OfficeAnalysisReport): Promise<OfficeModelEnrichment> {
  if (isOfficeSpecialistInput(claim.input)) throw new OfficeRuntimeError('MODEL_INPUT_INVALID', 'This workflow does not request model interpretation.');
  const selection = claim.input.modelSelection;
  if (!selection) throw new OfficeRuntimeError('MODEL_INPUT_INVALID', 'The frozen model configuration is missing.');
  if (enrichment.status !== 'succeeded') return enrichment;
  const { validateOfficeModelInterpretation } = await import('./officeModel');
  if (enrichment.provider === selection.provider && enrichment.model === selection.model && enrichment.fundingMode === selection.fundingMode
    && validateOfficeModelInterpretation(enrichment.interpretation, report, claim.input.current)) return enrichment;
  return { ...officeModelFallback(selection, 'failed', 'The AI interpretation did not pass its evidence check. The verified brief is preserved.'), usage: enrichment.usage };
}

/** External-request admission rechecks cancellation, entitlement, the lease and current fence. */
export async function officeClaimMayCall(claim: OfficeStepClaim): Promise<boolean> {
  if (claim.key !== 'ENRICH' || Date.now() >= claim.leaseUntil.getTime() - 2_000
    || (claim.input.modelDeadlineAt && Date.now() >= Date.parse(claim.input.modelDeadlineAt))) return false;
  const db = await database();
  return db.$transaction(async (tx) => {
    const row = (await tx.$queryRaw<{ permitted: boolean }[]>`
      SELECT TRUE AS permitted FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w.id=s."workOrderId"
      WHERE s.id=${claim.stepId} AND s."workOrderId"=${claim.workOrderId} AND s.key='ENRICH'
        AND s.status='RUNNING' AND s.fence=${claim.fence} AND s."leaseUntil">NOW()+INTERVAL '2 seconds'
        AND w."userId"=${claim.userId} AND w.status='RUNNING'`)[0];
    return row?.permitted === true && await officeAccountAllowed(tx, claim.userId);
  });
}

async function runOfficeEnrichment(claim: OfficeStepClaim, report: OfficeAnalysisReport): Promise<OfficeModelEnrichment> {
  if (isOfficeSpecialistInput(claim.input)) throw new OfficeRuntimeError('MODEL_INPUT_INVALID', 'This workflow does not request model interpretation.');
  const selection = claim.input.modelSelection;
  if (!selection) throw new OfficeRuntimeError('MODEL_INPUT_INVALID', 'The frozen model configuration is missing.');
  if (claim.input.modelDeadlineAt && Date.now() >= Date.parse(claim.input.modelDeadlineAt))
    return officeModelFallback(selection, 'blocked', 'The AI interpretation deadline elapsed. The verified brief is still available.');
  const controller = new AbortController();
  const timeoutAt = Math.min(claim.leaseUntil.getTime() - 2_000, claim.input.modelDeadlineAt ? Date.parse(claim.input.modelDeadlineAt) : Infinity);
  const timeout = setTimeout(() => controller.abort(), Math.max(1, timeoutAt - Date.now()));
  timeout.unref();
  let watching = false;
  const monitor = setInterval(() => {
    if (watching || controller.signal.aborted) return;
    watching = true;
    void officeClaimMayCall(claim).then((allowed) => { if (!allowed) controller.abort(); })
      .catch(() => controller.abort()).finally(() => { watching = false; });
  }, 2_000);
  monitor.unref();
  try {
    if (!(await officeClaimMayCall(claim))) return officeModelFallback(selection, 'blocked', 'The assignment is no longer authorized to start an AI request.');
    const { enrichOfficeReport } = await import('./officeModel');
    const outcome = await enrichOfficeReport({
      workOrderId: claim.workOrderId, userId: claim.userId, stepId: claim.stepId, fence: claim.fence, attempt: claim.attempts,
      selection, report, snapshot: claim.input.current, signal: controller.signal,
      beforeRequest: async () => !controller.signal.aborted && await officeClaimMayCall(claim),
    });
    if (outcome.retryable && outcome.status !== 'unknown' && claim.attempts < OFFICE_MAX_ATTEMPTS) throw new OfficeEnrichmentRetry(outcome);
    return { ...outcome, retryable: false };
  } finally { clearTimeout(timeout); clearInterval(monitor); }
}

/** Only the current, unexpired claim can checkpoint or expose a report. */
export async function completeOfficeStep(claim: OfficeStepClaim, output: unknown): Promise<boolean> {
  if (jsonSize(output) > MAX_OUTPUT_BYTES) throw new OfficeRuntimeError('OUTPUT_LIMIT', 'The analysis exceeded the Office output limit.');
  const specialistInput = isOfficeSpecialistInput(claim.input) ? claim.input : null;
  if (specialistInput) {
    if (!officeInputIsIntact(specialistInput, claim.inputHash) || !validateOfficeSpecialistInput(specialistInput, claim.userId, claim.workflowVersion))
      throw new OfficeRuntimeError('EVIDENCE_INTEGRITY', 'The saved specialist evidence could not be verified.');
    if (claim.key === 'ENRICH') throw new OfficeRuntimeError('WORKFLOW_UNSUPPORTED', 'This specialist workflow has no model step.');
    if (claim.key === 'COMPUTE' || claim.key === 'PUBLISH') {
      const expected = buildOfficeSpecialistReport(specialistInput);
      if (!validOfficeSpecialistReport(output, specialistInput.specialist) || officeInputHash(output) !== officeInputHash(expected))
        throw new OfficeRuntimeError('REPORT_INTEGRITY', 'The specialist report changed before publication.');
    }
  } else if (!isOfficeSpecialistInput(claim.input) && (claim.key === 'ENRICH' || claim.key === 'PUBLISH')) {
    if (!officeInputIsIntact(claim.input, claim.inputHash)) throw new OfficeRuntimeError('EVIDENCE_INTEGRITY', 'The saved evidence changed before checkpointing.');
    const expected = analyzeOfficeSnapshot(claim.input.current, claim.input.baseline);
    if (claim.key === 'ENRICH') output = await validateEnrichmentCheckpoint(claim, output as OfficeModelEnrichment, expected);
    else {
      const assisted = claim.workflowVersion === OFFICE_AI_WORKFLOW_VERSION;
      const report = assisted ? (output as OfficePublishOutput).report : output as OfficeAnalysisReport;
      if (!validateOfficeAnalysis(report, claim.input.current, claim.input.baseline) || officeInputHash(report) !== officeInputHash(expected))
        throw new OfficeRuntimeError('REPORT_INTEGRITY', 'The verified report changed before publication.');
      if (assisted) output = { report, enrichment: await validateEnrichmentCheckpoint(claim, (output as OfficePublishOutput).enrichment, expected) } satisfies OfficePublishOutput;
    }
  }
  const db = await database();
  return db.$transaction(async (tx) => {
    const state = (await tx.$queryRaw<(StepRow & { workStatus: OfficeWorkStatus })[]>`
      SELECT s.*,w."status" AS "workStatus" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId" WHERE s."id"=${claim.stepId} AND w."userId"=${claim.userId} FOR UPDATE OF w,s`)[0];
    if (!state || state.workOrderId !== claim.workOrderId || state.key !== claim.key || officeTerminal(state.workStatus) || !officeClaimIsCurrent(state, claim.fence)) return false;
    if (!(await officeAccountAllowed(tx, claim.userId))) { await cancelForAccess(tx, claim.workOrderId); return false; }
    if (!(await officeStandingRuleAllowed(tx, claim.userId, claim.input))) { await cancelForAccess(tx, claim.workOrderId, true); return false; }
    const accepted = await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET "status"='SUCCEEDED',"outputJson"=${JSON.stringify(output)}::jsonb,
      "completedAt"=NOW(),"updatedAt"=NOW(),"heartbeatAt"=NOW(),"leaseUntil"=NULL,"lastError"=NULL
      WHERE "id"=${claim.stepId} AND "fence"=${claim.fence} AND "status"='RUNNING' AND "leaseUntil">NOW()`;
    if (accepted !== 1) return false;
    const modelOutcome = claim.key === 'ENRICH' ? output as OfficeModelEnrichment : null;
    await event(tx, claim.workOrderId, claim.key, 'COMPLETED', modelOutcome
      ? modelOutcome.status === 'succeeded' ? 'AI interpretation saved with supporting evidence.' : modelOutcome.reason ?? 'AI interpretation was unavailable. The verified brief will still be saved.'
      : `${stepLabel(claim.key, claim.workflowVersion)} — complete.`);
    if (modelOutcome) await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "modelStatus"=${modelOutcome.status},"modelJson"=${JSON.stringify(modelOutcome)}::jsonb WHERE id=${claim.workOrderId}`;
    if (claim.key === 'PUBLISH') {
      const assisted = claim.workflowVersion === OFFICE_AI_WORKFLOW_VERSION;
      const report = assisted ? (output as OfficePublishOutput).report : output as OfficeAnalysisReport | OfficeSpecialistReport;
      const enrichment = assisted ? (output as OfficePublishOutput).enrichment : null;
      const hasGaps = ('hasGaps' in report ? report.hasGaps : report.status === 'completed_with_gaps') || Boolean(assisted && enrichment?.status !== 'succeeded');
      await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "status"=${hasGaps ? 'COMPLETED_WITH_GAPS' : 'COMPLETED'},"reportJson"=${JSON.stringify(report)}::jsonb,"completedAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${claim.workOrderId}`;
      if (enrichment) await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "modelStatus"=${enrichment.status},"modelJson"=${JSON.stringify(enrichment)}::jsonb WHERE id=${claim.workOrderId}`;
      await event(tx, claim.workOrderId, null, 'COMPLETED', assisted
        ? enrichment?.status === 'succeeded' ? 'The verified brief and AI interpretation are ready. No new phone sessions were used.' : 'The verified brief is ready with a note about the unavailable AI interpretation. No new phone sessions were used.'
        : 'The evidence brief is ready. No model tokens or phone sessions were used.');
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
  const enrichmentRetry = error instanceof OfficeEnrichmentRetry;
  if (claim.key === 'ENRICH' && !enrichmentRetry && claim.input.modelSelection
    && !(error instanceof OfficeRuntimeError && ['EVIDENCE_INTEGRITY','EVIDENCE_SCOPE','REPORT_INTEGRITY','MISSING_CHECKPOINT','MODEL_INPUT_INVALID'].includes(error.code))) {
    // An unexpected exception may follow provider acceptance. Never repeat it speculatively.
    // The model ledger retains any reservation or late usage even if this checkpoint is stale.
    await completeOfficeStep(claim, officeModelFallback(claim.input.modelSelection, 'unknown', 'The AI request outcome could not be confirmed. It will not be repeated automatically; the verified brief is preserved.'));
    return;
  }
  const known = error instanceof OfficeRuntimeError;
  const code = known ? error.code : 'STEP_ERROR';
  // Driver/provider errors can include connection details. Keep them out of client progress.
  const message = enrichmentRetry ? error.message.slice(0,240) : known ? error.message.slice(0, 240) : 'This step could not finish. Office will retry it within its saved attempt limit.';
  const retryable = (!known || enrichmentRetry) && claim.attempts < OFFICE_MAX_ATTEMPTS;
  await (await database()).$transaction(async (tx) => {
    const state = (await tx.$queryRaw<(StepRow & { workStatus: OfficeWorkStatus })[]>`
      SELECT s.*,w."status" AS "workStatus" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId" WHERE s."id"=${claim.stepId} AND w."userId"=${claim.userId} FOR UPDATE OF w,s`)[0];
    if (!state || state.workOrderId !== claim.workOrderId || state.key !== claim.key || officeTerminal(state.workStatus) || !officeClaimIsCurrent(state, claim.fence)) return;
    if (retryable) {
      if (enrichmentRetry) await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "modelStatus"='pending',"modelJson"=${JSON.stringify(error.outcome)}::jsonb WHERE id=${claim.workOrderId}`;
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
  if (!officeWorkflowSupported(claim.workflowVersion)) throw new OfficeRuntimeError('WORKFLOW_UNSUPPORTED', 'This worker does not support the saved workflow version.');
  if (!officeInputIsIntact(claim.input, claim.inputHash)) throw new OfficeRuntimeError('EVIDENCE_INTEGRITY', 'The saved evidence fingerprint could not be verified.');
  if (isOfficeSpecialistInput(claim.input)) return runOfficeSpecialistStep(claim, claim.input);
  if (claim.input.current.userId !== claim.userId || (claim.input.baseline && claim.input.baseline.userId !== claim.userId)) throw new OfficeRuntimeError('EVIDENCE_SCOPE', 'This evidence does not belong to the assignment account.');
  if (!validateOfficeSnapshot(claim.input.current) || (claim.input.baseline && !validateOfficeSnapshot(claim.input.baseline))) throw new OfficeRuntimeError('EVIDENCE_INTEGRITY', 'The scan evidence manifest could not be verified.');
  if (Date.now() >= claim.leaseUntil.getTime()) throw new OfficeRuntimeError('LEASE_EXPIRED', 'This attempt expired before the analysis started.');
  if (claim.key === 'SNAPSHOT') return { verified: true, snapshotHash: claim.inputHash, workflowVersion: claim.workflowVersion };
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
  if (claim.key === 'ENRICH') return runOfficeEnrichment(claim, saved.outputJson);
  if (claim.workflowVersion === OFFICE_AI_WORKFLOW_VERSION) {
    const enriched = (await db.$queryRaw<{ outputJson: OfficeModelEnrichment }[]>`
      SELECT s."outputJson" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w.id=s."workOrderId"
      WHERE s."workOrderId"=${claim.workOrderId} AND w."userId"=${claim.userId} AND s.key='ENRICH' AND s.status='SUCCEEDED'`)[0]?.outputJson;
    const selection = claim.input.modelSelection;
    if (!selection) throw new OfficeRuntimeError('MODEL_INPUT_INVALID', 'The frozen model configuration is missing.');
    const enrichment = await validateEnrichmentCheckpoint(claim,
      enriched ?? officeModelFallback(selection, 'failed', 'The AI interpretation checkpoint is unavailable. The verified brief is preserved.'), saved.outputJson);
    return { report: saved.outputJson, enrichment } satisfies OfficePublishOutput;
  }
  return saved.outputJson;
}

async function runOfficeSpecialistStep(claim: OfficeStepClaim,input: OfficeSpecialistInput): Promise<unknown> {
  if (!validateOfficeSpecialistInput(input,claim.userId,claim.workflowVersion)) throw new OfficeRuntimeError('EVIDENCE_SCOPE','The specialist source snapshot does not match this assignment.');
  if (Date.now()>=claim.leaseUntil.getTime()) throw new OfficeRuntimeError('LEASE_EXPIRED','This attempt expired before the analysis started.');
  if (claim.key==='SNAPSHOT') return {verified:true,snapshotHash:claim.inputHash,workflowVersion:claim.workflowVersion};
  if (claim.key!=='COMPUTE' && claim.key!=='PUBLISH') throw new OfficeRuntimeError('WORKFLOW_UNSUPPORTED','This specialist workflow does not support that step.');
  const expected=buildOfficeSpecialistReport(input);
  if (!validOfficeSpecialistReport(expected,input.specialist)) throw new OfficeRuntimeError('REPORT_INTEGRITY','The specialist result failed its source-reference check.');
  if (claim.key==='COMPUTE') return expected;
  const saved=(await (await database()).$queryRaw<{outputJson:OfficeSpecialistReport}[]>`SELECT s."outputJson" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w.id=s."workOrderId" WHERE s."workOrderId"=${claim.workOrderId} AND w."userId"=${claim.userId} AND s.key='COMPUTE' AND s.status='SUCCEEDED'`)[0];
  if (!saved?.outputJson || officeInputHash(saved.outputJson)!==officeInputHash(expected) || !validOfficeSpecialistReport(saved.outputJson,input.specialist)) throw new OfficeRuntimeError('REPORT_INTEGRITY','The saved specialist result failed its publication check.');
  return saved.outputJson;
}

/** Ready steps are durable dispatch intents; this repairs queue loss and expired claims. */
export async function recoverOfficeWork(): Promise<number> {
  const db = await database();
  return db.$transaction(async (tx) => {
    // Unsupported rows must be excluded before LIMIT so they cannot fill every recovery batch.
    const rows = await tx.$queryRaw<(StepRow & { workStatus: OfficeWorkStatus; workflowVersion: string; inputJson: OfficeWorkInput })[]>`
      SELECT s.*,w."status" AS "workStatus",w."workflowVersion",w."inputJson" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
      WHERE w."status" IN ('QUEUED','RUNNING')
        AND w."workflowVersion" IN (${OFFICE_WORKFLOW_VERSION},${OFFICE_AI_WORKFLOW_VERSION},${OFFICE_GBP_WORKFLOW_VERSION},${OFFICE_REPORTING_WORKFLOW_VERSION},${OFFICE_DATA_SCIENTIST_WORKFLOW_VERSION},${OFFICE_CONVERSION_WORKFLOW_VERSION},${OFFICE_AI_VISIBILITY_WORKFLOW_VERSION},${OFFICE_MAP_ONEBOX_WORKFLOW_VERSION})
        AND (
        (s."status"='RUNNING' AND s."leaseUntil"<NOW()) OR
        (s."status" IN ('READY','RETRY_WAIT') AND s."nextAttemptAt"<=NOW() AND s."updatedAt"<NOW()-(${RECOVERY_AGE_MS}*INTERVAL '1 millisecond')))
      ORDER BY s."updatedAt" LIMIT 40 FOR UPDATE OF w,s SKIP LOCKED`;
    for (const step of rows) {
      if (!officeWorkflowSupported(step.workflowVersion)) continue;
      if (step.key === 'ENRICH' && step.status === 'RUNNING' && step.inputJson.modelSelection) {
        // The provider may have accepted the request before the worker disappeared. Keep its
        // reservation in the model ledger and finish the verified report without another call.
        const outcome = officeModelFallback(step.inputJson.modelSelection, 'unknown', 'The worker stopped before the AI request outcome was confirmed. The request will not be repeated automatically.');
        await tx.$executeRaw`UPDATE "OfficeWorkOrderStep" SET status='SUCCEEDED',fence=fence+1,"leaseUntil"=NULL,"outputJson"=${JSON.stringify(outcome)}::jsonb,"completedAt"=NOW(),"updatedAt"=NOW(),"lastError"=${outcome.reason ?? null} WHERE id=${step.id}`;
        await tx.$executeRaw`UPDATE "OfficeWorkOrder" SET "modelStatus"='unknown',"modelJson"=${JSON.stringify(outcome)}::jsonb,"updatedAt"=NOW() WHERE id=${step.workOrderId}`;
        const next = (await tx.$queryRaw<{ id: string; dispatchGeneration: number }[]>`
          UPDATE "OfficeWorkOrderStep" SET status='READY',"nextAttemptAt"=NOW(),"updatedAt"=NOW()
          WHERE "workOrderId"=${step.workOrderId} AND position=${step.position + 1} AND status='WAITING' RETURNING id,"dispatchGeneration"`)[0];
        if (next) await dispatchIntent(tx, next.id, next.dispatchGeneration);
        await event(tx, step.workOrderId, step.key, 'RECOVERING', outcome.reason!);
        continue;
      }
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
        AND w."status" IN ('QUEUED','RUNNING') AND w."workflowVersion" IN (${OFFICE_WORKFLOW_VERSION},${OFFICE_AI_WORKFLOW_VERSION},${OFFICE_GBP_WORKFLOW_VERSION},${OFFICE_REPORTING_WORKFLOW_VERSION},${OFFICE_DATA_SCIENTIST_WORKFLOW_VERSION},${OFFICE_CONVERSION_WORKFLOW_VERSION},${OFFICE_AI_VISIBILITY_WORKFLOW_VERSION},${OFFICE_MAP_ONEBOX_WORKFLOW_VERSION})
        AND (${workOrderId ?? null}::text IS NULL OR w."id"=${workOrderId ?? null})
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
