import type { OfficeGbpSnapshot } from './officeGbp';
import { buildOfficeGbpReport, validateOfficeGbpSnapshot } from './officeGbp';
import type { OfficeReportingSnapshot } from './officeReporting';
import { buildOfficeReportingReport, validateOfficeReportingSnapshot } from './officeReporting';
import { OFFICE_GBP_WORKFLOW_VERSION, OFFICE_REPORTING_WORKFLOW_VERSION, type OfficeSpecialist, type OfficeSpecialistReport } from './officeSpecialistTypes';

/** Source data is collected by the authorized web request. The worker receives no credentials. */
export type OfficeSpecialistInput = {
  kind: 'specialist';
  specialist: OfficeSpecialist;
  userId: string;
  clientId: string;
  locationId: string | null;
  selectionHash: string;
  snapshot: OfficeGbpSnapshot | OfficeReportingSnapshot;
  current?: never;
  baseline?: never;
  analysisMode?: never;
  modelSelection?: never;
  modelDeadlineAt?: never;
  automation?: never;
};

export const OFFICE_SPECIALISTS_SCHEMA_SQL = [
  `ALTER TABLE "OfficeWorkOrder" ALTER COLUMN "scanId" DROP NOT NULL`,
  `CREATE TABLE IF NOT EXISTS "OfficeActionExecution" (
    "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "workOrderId" TEXT NOT NULL REFERENCES "OfficeWorkOrder"("id") ON DELETE CASCADE,
    "draftId" TEXT NOT NULL, "requestKey" TEXT NOT NULL, "inputHash" TEXT NOT NULL,
    "status" TEXT NOT NULL CHECK ("status" IN ('RUNNING','SUCCEEDED','FAILED','UNKNOWN')),
    "resultJson" JSONB, "errorMessage" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("userId","requestKey"), UNIQUE ("workOrderId","draftId")
  )`,
] as const;

export function isOfficeSpecialistInput(value: unknown): value is OfficeSpecialistInput {
  return Boolean(value && typeof value === 'object' && (value as {kind?:unknown}).kind === 'specialist');
}
export function specialistWorkflow(role: OfficeSpecialist): typeof OFFICE_GBP_WORKFLOW_VERSION | typeof OFFICE_REPORTING_WORKFLOW_VERSION {
  return role === 'gbp' ? OFFICE_GBP_WORKFLOW_VERSION : OFFICE_REPORTING_WORKFLOW_VERSION;
}
export function validateOfficeSpecialistInput(input: OfficeSpecialistInput, userId: string, version: string): boolean {
  if (!input || input.kind !== 'specialist' || input.userId !== userId
    || typeof input.clientId !== 'string' || !input.clientId || input.clientId.length > 160
    || (input.locationId !== null && (typeof input.locationId !== 'string' || !input.locationId || input.locationId.length > 160))
    || typeof input.selectionHash !== 'string' || !/^[a-f0-9]{64}$/.test(input.selectionHash)
    || !['gbp','reporting'].includes(input.specialist) || specialistWorkflow(input.specialist) !== version
    || input.snapshot?.userId !== userId || input.snapshot?.specialist !== input.specialist
    || input.current !== undefined || input.baseline !== undefined || input.analysisMode !== undefined
    || input.modelSelection !== undefined || input.modelDeadlineAt !== undefined || input.automation !== undefined) return false;
  return input.specialist === 'gbp' ? validateOfficeGbpSnapshot(input.snapshot) : validateOfficeReportingSnapshot(input.snapshot);
}
export function buildOfficeSpecialistReport(input: OfficeSpecialistInput): OfficeSpecialistReport {
  return input.specialist === 'gbp'
    ? buildOfficeGbpReport(input.snapshot as OfficeGbpSnapshot)
    : buildOfficeReportingReport(input.snapshot as OfficeReportingSnapshot);
}

export function validOfficeSpecialistReport(value: unknown, role: OfficeSpecialist): value is OfficeSpecialistReport {
  if (!value || typeof value !== 'object') return false;
  const r = value as OfficeSpecialistReport;
  if (r.schemaVersion !== 1 || r.specialist !== role || typeof r.title !== 'string' || !r.title.trim()
    || typeof r.subject !== 'string' || typeof r.summary !== 'string' || typeof r.generatedAt !== 'string' || !Number.isFinite(Date.parse(r.generatedAt))
    || typeof r.hasGaps !== 'boolean' || !Array.isArray(r.sources) || !Array.isArray(r.metrics)
    || !Array.isArray(r.findings) || !Array.isArray(r.tables) || !Array.isArray(r.drafts) || !Array.isArray(r.limitations)
    || r.sources.length > 100 || r.metrics.length > 100 || r.findings.length > 100 || r.tables.length > 30 || r.drafts.length > 50) return false;
  const object = (item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item));
  if (!r.sources.every(s => object(s) && typeof s.id === 'string' && s.id.length > 0)
    || ![...r.metrics, ...r.findings, ...r.tables, ...r.drafts].every(object)
    || !r.limitations.every(note => typeof note === 'string')) return false;
  const sourceIds = new Set(r.sources.map(s=>s.id));
  if (sourceIds.size !== r.sources.length) return false;
  const references = (ids: unknown): boolean => Array.isArray(ids) && ids.every(id=>typeof id === 'string' && sourceIds.has(id));
  return r.metrics.every(m=>references(m.sourceIds) && (m.value === null || Number.isFinite(m.value)) && (m.previous === null || Number.isFinite(m.previous)))
    && [...r.findings,...r.tables,...r.drafts].every(item=>references(item.sourceIds));
}

export function officeSpecialistStepLabel(key: string, role: OfficeSpecialist): string {
  if (key === 'SNAPSHOT') return 'Verify connected source snapshots';
  if (key === 'COMPUTE') return role === 'gbp' ? 'Audit the profile and prepare reviewable drafts' : 'Compare source metrics and build the client report';
  return role === 'gbp' ? 'Save the profile audit and drafts' : 'Save the client performance report';
}
