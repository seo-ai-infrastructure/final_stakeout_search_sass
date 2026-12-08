/**
 * Server-only telemetry read models over the original durable records. A scan settlement,
 * assignment admission, report publication, or GBP action write is immediately visible here
 * without an asynchronous dual-write that could lose or duplicate its baseline.
 * Provider submission is never treated as an attributed call, lead, sale, or ranking lift.
 */
import type { Prisma } from '@stakeout/db';

export const OFFICE_TELEMETRY_SCHEMA_SQL = [
  `CREATE OR REPLACE VIEW "ScanObservationSnapshot" AS
    SELECT 'scan-event:' || e.id AS id, e."userId", b.client_id AS "clientId", b.location_id AS "locationId",
      NULL::text AS "workOrderId", e."scanId", 'scan_finalization'::text AS origin, 'scan'::text AS "sourceKind",
      NULL::text AS "workflowVersion", e.revision, e."snapshotHash", e."snapshotJson",
      e.eligibility AS "observationStatus", e.reason, e."sourceCompletedAt", e."createdAt"
    FROM "OfficeScanEvent" e
    LEFT JOIN platform_resource_bindings b ON b.user_id=e."userId" AND b.source_type='scan' AND b.source_id=e."scanId"
    UNION ALL
    SELECT 'assignment:' || w.id || ':' || s.kind AS id, w."userId", w."clientId", w."locationId", w.id,
      s.snapshot->>'scanId', 'assignment'::text, s.kind, w."workflowVersion", NULL::integer,
      COALESCE(s.snapshot->>'hash', w."inputHash"), s.snapshot, 'FROZEN'::text, NULL::text,
      NULL::timestamptz, w."createdAt"
    FROM "OfficeWorkOrder" w
    CROSS JOIN LATERAL (VALUES
      ('current_scan'::text, COALESCE(w."inputJson"->'current', w."inputJson"#>'{snapshot,current}')),
      ('baseline_scan'::text, COALESCE(w."inputJson"->'baseline', w."inputJson"#>'{snapshot,baseline}')),
      ('specialist_sources'::text, w."inputJson"->'snapshot')
    ) AS s(kind,snapshot)
    WHERE jsonb_typeof(s.snapshot)='object'`,
  `CREATE OR REPLACE VIEW "ActionOutcomeRecord" AS
    SELECT 'recommendation:' || w.id || ':' || (f.item->>'id') AS id, w."userId", w."clientId", w."locationId",
      w.id AS "workOrderId", w."workflowVersion", 'recommendation'::text AS kind,
      f.item->>'id' AS "recommendationId", f.item AS recommendation,
      w."inputHash" AS "baselineSnapshotHash", COALESCE(w."reportJson"->'metrics','[]'::jsonb) AS "baselineMetrics",
      w."reportJson"->'period' AS period, NULL::text AS "actionId", NULL::text AS "actionPayloadHash",
      'RECOMMENDED'::text AS "executionStatus", 'NOT_MEASURED'::text AS "outcomeStatus", NULL::jsonb AS "observedOutcome",
      '["No executed treatment or attributed business outcome has been recorded."]'::jsonb AS confounders,
      COALESCE(w."completedAt",w."updatedAt") AS "createdAt", COALESCE(w."completedAt",w."updatedAt") AS "updatedAt"
    FROM "OfficeWorkOrder" w
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w."reportJson"->'findings','[]'::jsonb)) AS f(item)
    WHERE w.status IN ('COMPLETED','COMPLETED_WITH_GAPS')
      AND (NULLIF(f.item->>'nextStep','') IS NOT NULL OR NULLIF(f.item->>'recommendedAction','') IS NOT NULL)
    UNION ALL
    SELECT 'draft:' || w.id || ':' || (d.item->>'id'), w."userId", w."clientId", w."locationId", w.id,
      w."workflowVersion", 'gbp_draft'::text, d.item->>'id', d.item, w."inputHash",
      COALESCE(w."reportJson"->'metrics','[]'::jsonb), w."reportJson"->'period', a.id, a."inputHash",
      COALESCE(a.status,'DRAFT'), 'NOT_MEASURED'::text, NULL::jsonb,
      '["Draft content is the prepared baseline, and an approved edited payload is identified by its action hash.","Provider-confirmed submission is not proof of moderation, live publication, or business impact.","No attributed call, lead, sale, or ranking outcome has been measured."]'::jsonb,
      COALESCE(w."completedAt",w."updatedAt"), COALESCE(a."updatedAt",w."completedAt",w."updatedAt")
    FROM "OfficeWorkOrder" w
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w."reportJson"->'drafts','[]'::jsonb)) AS d(item)
    LEFT JOIN "OfficeActionExecution" a ON a."userId"=w."userId" AND a."workOrderId"=w.id AND a."draftId"=d.item->>'id'
    WHERE w.status IN ('COMPLETED','COMPLETED_WITH_GAPS') AND w."workflowVersion"='gbp_specialist.v1'`,
] as const;

/** Explicit migration only; application reads and worker startup never change the schema. */
export async function bootstrapOfficeTelemetry(tx: Prisma.TransactionClient): Promise<void> {
  for (const sql of OFFICE_TELEMETRY_SCHEMA_SQL) await tx.$executeRawUnsafe(sql);
}

function scope(userId: string, clientId: string | null, limit: number) {
  if (!userId || userId.length > 160 || /[\u0000-\u001f]/.test(userId) ||
    (clientId !== null && (!clientId || clientId.length > 160 || /[\u0000-\u001f]/.test(clientId))))
    throw new Error('A valid telemetry account and client scope is required.');
  return Math.max(1, Math.min(100, Number.isFinite(limit) ? Math.floor(limit) : 50));
}

export type OfficeObservationRecord = {
  id: string; userId: string; clientId: string | null; locationId: string | null;
  workOrderId: string | null; scanId: string | null; origin: 'scan_finalization' | 'assignment';
  sourceKind: string; workflowVersion: string | null; revision: number | null;
  snapshotHash: string | null; snapshotJson: unknown; observationStatus: string; reason: string | null;
  sourceCompletedAt: Date | null; createdAt: Date;
};
/** Private source manifests can contain capture locators. Never return these rows as a public DTO. */
export async function readOfficeObservationRecords(userId: string, clientId: string | null = null, limit = 50): Promise<OfficeObservationRecord[]> {
  const bounded = scope(userId, clientId, limit), db = (await import('@stakeout/db')).db;
  return db.$queryRaw<OfficeObservationRecord[]>`SELECT * FROM "ScanObservationSnapshot" WHERE "userId"=${userId}
    AND (${clientId}::text IS NULL OR "clientId"=${clientId}) ORDER BY "createdAt" DESC,id LIMIT ${bounded}`;
}

export type OfficeOutcomeRecord = {
  id: string; userId: string; clientId: string | null; locationId: string | null; workOrderId: string;
  workflowVersion: string; kind: 'recommendation' | 'gbp_draft'; recommendationId: string; recommendation: unknown;
  baselineSnapshotHash: string; baselineMetrics: unknown[]; period: unknown;
  actionId: string | null; actionPayloadHash: string | null; executionStatus: string;
  outcomeStatus: 'NOT_MEASURED'; observedOutcome: null; confounders: string[]; createdAt: Date; updatedAt: Date;
};
export async function readOfficeOutcomeRecords(userId: string, clientId: string | null = null, limit = 50): Promise<OfficeOutcomeRecord[]> {
  const bounded = scope(userId, clientId, limit), db = (await import('@stakeout/db')).db;
  return db.$queryRaw<OfficeOutcomeRecord[]>`SELECT * FROM "ActionOutcomeRecord" WHERE "userId"=${userId}
    AND (${clientId}::text IS NULL OR "clientId"=${clientId}) ORDER BY "createdAt" DESC,id LIMIT ${bounded}`;
}
