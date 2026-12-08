/** Public Office DTOs. No credentials, raw device bundles or operational URLs belong here. */
import type { OfficeAnalysisReport } from './officeAnalysis';
import type { OfficeModelEnrichment } from './officeModelTypes';
import type { OfficeRole, OfficeSpecialistReport, OfficeActionState } from './officeSpecialistTypes';
import type { OFFICE_GBP_WORKFLOW_VERSION, OFFICE_REPORTING_WORKFLOW_VERSION } from './officeSpecialistTypes';

export const OFFICE_WORKFLOW_VERSION = 'visibility_analyst.v1' as const;
export const OFFICE_AI_WORKFLOW_VERSION = 'visibility_analyst.ai.v1' as const;
export const OFFICE_STEP_KEYS = ['SNAPSHOT', 'COMPUTE', 'PUBLISH'] as const;
export const OFFICE_AI_STEP_KEYS = ['SNAPSHOT', 'COMPUTE', 'ENRICH', 'PUBLISH'] as const;
export type OfficeStepKey = typeof OFFICE_AI_STEP_KEYS[number];
export type OfficeAnalysisMode = 'verified' | 'ai-assisted';
export type OfficeModelStatus = 'not_requested' | 'pending' | 'running' | 'succeeded' | 'blocked' | 'failed' | 'unknown' | 'cancelled';
export type OfficeWorkStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_GAPS' | 'FAILED' | 'CANCELLED';
export type OfficeStepStatus = 'WAITING' | 'READY' | 'RUNNING' | 'RETRY_WAIT' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export const OFFICE_STEP_LABELS: Record<OfficeStepKey, string> = {
  SNAPSHOT: 'Verify saved scan evidence',
  COMPUTE: 'Measure visibility and evidence gaps',
  ENRICH: 'Interpret the verified evidence with AI',
  PUBLISH: 'Save the evidence brief',
};

export type OfficeWorkOrder = {
  id: string;
  userId: string;
  clientId: string | null;
  locationId: string | null;
  scanId: string | null;
  baselineScanId: string | null;
  workflowVersion: typeof OFFICE_WORKFLOW_VERSION | typeof OFFICE_AI_WORKFLOW_VERSION | typeof OFFICE_GBP_WORKFLOW_VERSION | typeof OFFICE_REPORTING_WORKFLOW_VERSION;
  specialist?: OfficeRole;
  specialistSource?: { profileId: string; locationId: string };
  status: OfficeWorkStatus;
  currentStep: OfficeStepKey | null;
  title: string;
  targetBusiness: string;
  keyword: string;
  city: string;
  stateCode: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  phoneSessions: 0;
  modelTokens: number;
  modelCostMicros: number;
  modelReservedMicros: number;
  modelStatus: OfficeModelStatus;
  modelReason: string | null;
  executionMode: 'deterministic' | 'ai-assisted';
};

export type OfficeWorkOrderStep = {
  id: string;
  key: OfficeStepKey;
  label: string;
  status: OfficeStepStatus;
  attempts: number;
  startedAt: string | null;
  completedAt: string | null;
  heartbeatAt: string | null;
  lastError: string | null;
};

export type OfficeProgressEvent = {
  id: string;
  stepKey: OfficeStepKey | null;
  kind: 'QUEUED' | 'STARTED' | 'COMPLETED' | 'RETRY' | 'FAILED' | 'CANCELLED' | 'RECOVERING';
  message: string;
  createdAt: string;
};

export type OfficeWorkOrderDetail = OfficeWorkOrder & {
  snapshotHash: string;
  steps: OfficeWorkOrderStep[];
  progress: OfficeProgressEvent[];
  report: OfficeAnalysisReport | null;
  specialistReport?: OfficeSpecialistReport | null;
  actions?: OfficeActionState[];
  enrichment: OfficeModelEnrichment | null;
};

export type OfficeWorkerHealth = {
  state: 'available' | 'unavailable';
  heartbeatAt: string | null;
  supportsModelInterpretation: boolean;
  supportsAutomation: boolean;
  supportsGoogleCloud: boolean;
  supportsClaudeWorkspace: boolean;
  supportsGbpSpecialist?: boolean;
  supportsReportingSpecialist?: boolean;
};
