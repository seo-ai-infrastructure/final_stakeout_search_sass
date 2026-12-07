/** Public Office DTOs. No credentials, raw device bundles or operational URLs belong here. */
import type { OfficeAnalysisReport } from './officeAnalysis';

export const OFFICE_WORKFLOW_VERSION = 'visibility_analyst.v1' as const;
export const OFFICE_STEP_KEYS = ['SNAPSHOT', 'COMPUTE', 'PUBLISH'] as const;
export type OfficeStepKey = typeof OFFICE_STEP_KEYS[number];
export type OfficeWorkStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_GAPS' | 'FAILED' | 'CANCELLED';
export type OfficeStepStatus = 'WAITING' | 'READY' | 'RUNNING' | 'RETRY_WAIT' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export const OFFICE_STEP_LABELS: Record<OfficeStepKey, string> = {
  SNAPSHOT: 'Verify saved scan evidence',
  COMPUTE: 'Measure visibility and evidence gaps',
  PUBLISH: 'Save the evidence brief',
};

export type OfficeWorkOrder = {
  id: string;
  userId: string;
  clientId: string | null;
  locationId: string | null;
  scanId: string;
  baselineScanId: string | null;
  workflowVersion: typeof OFFICE_WORKFLOW_VERSION;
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
  modelTokens: 0;
  executionMode: 'deterministic';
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
};

export type OfficeWorkerHealth = {
  state: 'available' | 'unavailable';
  heartbeatAt: string | null;
};
