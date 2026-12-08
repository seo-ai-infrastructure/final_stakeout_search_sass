import type { OfficeEvidence } from './officeAnalysis';

/** Public, credential-free contracts shared by the Office specialist workflows. */
export const OFFICE_GBP_WORKFLOW_VERSION = 'gbp_specialist.v1' as const;
export const OFFICE_REPORTING_WORKFLOW_VERSION = 'reporting_specialist.v1' as const;
export const OFFICE_DATA_SCIENTIST_WORKFLOW_VERSION = 'data_scientist.v1' as const;
export const OFFICE_CONVERSION_WORKFLOW_VERSION = 'conversion_optimization.v1' as const;
export const OFFICE_AI_VISIBILITY_WORKFLOW_VERSION = 'ai_visibility_strategist.v1' as const;
export const OFFICE_MAP_ONEBOX_WORKFLOW_VERSION = 'map_onebox.v1' as const;
export const OFFICE_ADVANCED_SPECIALISTS = ['data-science', 'conversion', 'ai-visibility', 'maps-onebox'] as const;
export type OfficeAdvancedSpecialist = typeof OFFICE_ADVANCED_SPECIALISTS[number];
export type OfficeSpecialist = 'gbp' | 'reporting' | OfficeAdvancedSpecialist;
export type OfficeRole = 'visibility' | OfficeSpecialist;
export const OFFICE_SPECIALIST_WORKFLOWS = {
  gbp: OFFICE_GBP_WORKFLOW_VERSION,
  reporting: OFFICE_REPORTING_WORKFLOW_VERSION,
  'data-science': OFFICE_DATA_SCIENTIST_WORKFLOW_VERSION,
  conversion: OFFICE_CONVERSION_WORKFLOW_VERSION,
  'ai-visibility': OFFICE_AI_VISIBILITY_WORKFLOW_VERSION,
  'maps-onebox': OFFICE_MAP_ONEBOX_WORKFLOW_VERSION,
} as const satisfies Record<OfficeSpecialist, string>;
export type OfficeSpecialistWorkflowVersion = typeof OFFICE_SPECIALIST_WORKFLOWS[OfficeSpecialist];
export type OfficeSourceStatus = 'available' | 'partial' | 'not_connected' | 'not_selected' | 'unavailable';

export type OfficeSpecialistSource = {
  id: string;
  label: string;
  kind: 'gbp' | 'reviews' | 'posts' | 'changes' | 'gsc' | 'ga4' | 'scans' | 'listing';
  status: OfficeSourceStatus;
  capturedAt: string;
  note: string;
  scope?: string;
  href?: string;
};
export type OfficeSpecialistMetric = {
  id: string;
  label: string;
  value: number | null;
  previous: number | null;
  unit: 'count' | 'percent' | 'position' | 'number';
  note: string;
  sourceIds: string[];
};
export type OfficeSpecialistFinding = {
  id: string;
  title: string;
  text: string;
  priority: 'high' | 'medium' | 'low' | 'info';
  nextStep?: string;
  sourceIds: string[];
  /** Frozen pin references, when a finding is backed by a captured search result. */
  evidenceIds?: string[];
};
export type OfficeSpecialistTable = {
  id: string;
  title: string;
  note?: string;
  columns: { key: string; label: string }[];
  rows: Record<string, string | number | null>[];
  sourceIds: string[];
};
export type OfficeSpecialistDraft = {
  id: string;
  kind: 'review_reply' | 'post' | 'description';
  title: string;
  text: string;
  note: string;
  sourceIds: string[];
  destination: { profileId: string; locationId: string; label: string; reviewId?: string };
  /** Frozen existing text protects against silently overwriting a changed destination. */
  originalText?: string | null;
  href?: string;
};
export type OfficeSpecialistReport = {
  schemaVersion: 1;
  specialist: OfficeSpecialist;
  title: string;
  subject: string;
  generatedAt: string;
  summary: string;
  period?: { from: string; to: string; previousFrom: string; previousTo: string };
  metrics: OfficeSpecialistMetric[];
  findings: OfficeSpecialistFinding[];
  tables: OfficeSpecialistTable[];
  drafts: OfficeSpecialistDraft[];
  sources: OfficeSpecialistSource[];
  limitations: string[];
  hasGaps: boolean;
  /** Public receipt projections only. Private artifact locators remain in the saved input. */
  evidence?: OfficeEvidence[];
};

export type OfficeGbpSourceOption = {
  profileId: string;
  locationId: string;
  name: string;
  placeId: string | null;
  website?: string | null;
  clientId?: string | null;
  officeLocationId?: string | null;
  eligible: boolean;
  note?: string;
};
export type OfficeGoogleSourceOptions = {
  connected: boolean;
  sites: { id: string; label: string }[];
  properties: { id: string; label: string }[];
  note?: string;
};
export type OfficeReportingSelection = {
  scanId?: string;
  profileId?: string;
  locationId?: string;
  from: string;
  to: string;
  gscSiteUrl?: string;
  gaPropertyId?: string;
  /** Optional exact page scope; no hidden name or substring matching. */
  pageUrl?: string;
  confirmSources: boolean;
};
export type OfficeActionState = {
  id: string;
  draftId: string;
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';
  message: string;
  updatedAt: string;
};

export function officeSpecialistForWorkflow(version: string): OfficeRole {
  return (Object.entries(OFFICE_SPECIALIST_WORKFLOWS).find(([, workflow]) => workflow === version)?.[0] as OfficeSpecialist | undefined) ?? 'visibility';
}
export function officeSpecialistLabel(role: OfficeRole): string {
  return {
    visibility: 'Visibility Analyst', gbp: 'GBP Specialist', reporting: 'Reporting Specialist',
    'data-science': 'Data Scientist', conversion: 'Conversion Optimization Specialist',
    'ai-visibility': 'AI Visibility Strategist', 'maps-onebox': 'Map & OneBox Specialist',
  }[role];
}
