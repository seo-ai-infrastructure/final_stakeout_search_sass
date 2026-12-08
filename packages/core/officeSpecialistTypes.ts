/** Public, credential-free contracts shared by the Office specialist workflows. */
export const OFFICE_GBP_WORKFLOW_VERSION = 'gbp_specialist.v1' as const;
export const OFFICE_REPORTING_WORKFLOW_VERSION = 'reporting_specialist.v1' as const;
export type OfficeSpecialist = 'gbp' | 'reporting';
export type OfficeRole = 'visibility' | OfficeSpecialist;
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
  return version === OFFICE_GBP_WORKFLOW_VERSION ? 'gbp' : version === OFFICE_REPORTING_WORKFLOW_VERSION ? 'reporting' : 'visibility';
}
export function officeSpecialistLabel(role: OfficeRole): string {
  return role === 'gbp' ? 'GBP Specialist' : role === 'reporting' ? 'Reporting Specialist' : 'Visibility Analyst';
}
