import type { OfficeGbpSnapshot } from './officeGbp';
import { buildOfficeGbpReport, validateOfficeGbpSnapshot } from './officeGbp';
import type { OfficeReportingSnapshot } from './officeReporting';
import { buildOfficeReportingReport, validateOfficeReportingSnapshot } from './officeReporting';
import { buildOfficeAdvancedReport, isOfficeAdvancedSpecialist, validateOfficeAdvancedSnapshot, type OfficeAdvancedSnapshot } from './officeAdvancedSpecialists';
import { OFFICE_SPECIALIST_WORKFLOWS, type OfficeSpecialist, type OfficeSpecialistReport, type OfficeSpecialistWorkflowVersion } from './officeSpecialistTypes';

/** Source data is collected by the authorized web request. The worker receives no credentials. */
export type OfficeSpecialistInput = {
  kind: 'specialist';
  specialist: OfficeSpecialist;
  userId: string;
  clientId: string;
  locationId: string | null;
  selectionHash: string;
  snapshot: OfficeGbpSnapshot | OfficeReportingSnapshot | OfficeAdvancedSnapshot;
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
export function specialistWorkflow(role: OfficeSpecialist): OfficeSpecialistWorkflowVersion {
  return OFFICE_SPECIALIST_WORKFLOWS[role];
}
export function validateOfficeSpecialistInput(input: OfficeSpecialistInput, userId: string, version: string): boolean {
  if (!input || input.kind !== 'specialist' || input.userId !== userId
    || typeof input.clientId !== 'string' || !input.clientId || input.clientId.length > 160
    || (input.locationId !== null && (typeof input.locationId !== 'string' || !input.locationId || input.locationId.length > 160))
    || typeof input.selectionHash !== 'string' || !/^[a-f0-9]{64}$/.test(input.selectionHash)
    || !Object.hasOwn(OFFICE_SPECIALIST_WORKFLOWS, input.specialist) || specialistWorkflow(input.specialist) !== version
    || input.snapshot?.userId !== userId || input.snapshot?.specialist !== input.specialist
    || input.current !== undefined || input.baseline !== undefined || input.analysisMode !== undefined
    || input.modelSelection !== undefined || input.modelDeadlineAt !== undefined || input.automation !== undefined) return false;
  return input.specialist === 'gbp' ? validateOfficeGbpSnapshot(input.snapshot)
    : input.specialist === 'reporting' ? validateOfficeReportingSnapshot(input.snapshot) : validateOfficeAdvancedSnapshot(input.snapshot);
}
export function buildOfficeSpecialistReport(input: OfficeSpecialistInput): OfficeSpecialistReport {
  return input.specialist === 'gbp'
    ? buildOfficeGbpReport(input.snapshot as OfficeGbpSnapshot)
    : input.specialist === 'reporting' ? buildOfficeReportingReport(input.snapshot as OfficeReportingSnapshot)
      : buildOfficeAdvancedReport(input.snapshot as OfficeAdvancedSnapshot);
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
  if (isOfficeAdvancedSpecialist(role) && r.drafts.length) return false;
  if (r.evidence !== undefined && (!Array.isArray(r.evidence) || r.evidence.length > 450
    || !r.evidence.every(pin => object(pin) && typeof pin.id === 'string' && typeof pin.pinId === 'string' && typeof pin.scanId === 'string'
      && typeof pin.reportUrl === 'string' && pin.reportUrl === '/scans/' + encodeURIComponent(pin.scanId)
      && !('artifacts' in pin) && !('videoKey' in pin) && !('rawEvidenceKey' in pin)))) return false;
  const evidenceIds = new Set((r.evidence ?? []).map(pin => pin.id));
  if (evidenceIds.size !== (r.evidence?.length ?? 0) || !r.findings.every(finding => finding.evidenceIds === undefined
    || (Array.isArray(finding.evidenceIds) && finding.evidenceIds.length > 0 && finding.evidenceIds.every(id => typeof id === 'string' && evidenceIds.has(id))))) return false;
  return r.metrics.every(m=>references(m.sourceIds) && (m.value === null || Number.isFinite(m.value)) && (m.previous === null || Number.isFinite(m.previous)))
    && [...r.findings,...r.tables,...r.drafts].every(item=>references(item.sourceIds));
}

export function officeSpecialistStepLabel(key: string, role: OfficeSpecialist): string {
  if (key === 'SNAPSHOT') return 'Verify connected source snapshots';
  if (isOfficeAdvancedSpecialist(role)) {
    const labels = {
      'data-science': ['Analyze measurement quality and recorded drivers', 'Save the measurement and performance analysis'],
      conversion: ['Audit conversion measurements and design experiments', 'Save the conversion experiment brief'],
      'ai-visibility': ['Analyze AI naming, placement and citation evidence', 'Save the AI visibility strategy'],
      'maps-onebox': ['Analyze geographic ranks and explicit result formats', 'Save the map and OneBox brief'],
    } as const;
    return labels[role][key === 'COMPUTE' ? 0 : 1];
  }
  if (key === 'COMPUTE') return role === 'gbp' ? 'Audit the profile and prepare reviewable drafts' : 'Compare source metrics and build the client report';
  return role === 'gbp' ? 'Save the profile audit and drafts' : 'Save the client performance report';
}
