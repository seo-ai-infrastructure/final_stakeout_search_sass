import { OFFICE_STEP_LABELS, type OfficeWorkerHealth, type OfficeWorkOrder } from '@stakeout/core/officeTypes';
import { clientKey } from '@stakeout/core/clientNames';
import { officeSpecialistForWorkflow, type OfficeGbpSourceOption, type OfficeRole } from '@stakeout/core/officeSpecialistTypes';
import type { OfficePresentation } from './types';

/** Keep this aligned with officeWorkerHealthFromHeartbeats in the core runtime. */
const WORKER_FRESH_MS = 90_000;
const NEEDS_ATTENTION = new Set(['blocked', 'failed', 'unknown']);
const ROLE_DESCRIPTION: Record<OfficeRole, string> = {
  visibility: 'Choose an existing scan to prepare an evidence brief.',
  gbp: 'Choose a connected listing to review its profile, reviews and recent activity.',
  reporting: 'Choose a client source and reporting period to prepare a sourced client update.',
  'data-science': 'Choose authorized sources and a period to inspect measured changes, daily anomalies and coverage.',
  conversion: 'Choose an Analytics property to review engagement, configured key events and landing-page opportunities.',
  'ai-visibility': 'Choose a saved Google AI capture to review verified mentions, citations and pin receipts.',
  'maps-onebox': 'Choose a saved Google Maps or Search scan to inspect local rankings and explicitly captured result formats.',
};
const COMPUTE_LABEL: Record<Exclude<OfficeRole, 'visibility'>, string> = {
  gbp: 'Review listing evidence and prepare drafts', reporting: 'Compare the reporting periods',
  'data-science': 'Inspect measured changes and daily coverage', conversion: 'Review landing-page engagement and key events',
  'ai-visibility': 'Audit verified AI mentions and citations', 'maps-onebox': 'Analyze local ranks and captured result formats',
};

export type OfficePresentationInput = {
  /** The caller has already applied its authorized client/location view. */
  orders: readonly OfficeWorkOrder[];
  worker: OfficeWorkerHealth | null;
  loaded: boolean;
  canAnalyze: boolean;
  loadError?: string | null;
  now?: number;
  role?: OfficeRole;
};

export const officeOrderRole = (order: Pick<OfficeWorkOrder, 'workflowVersion' | 'specialist'>): OfficeRole =>
  order.specialist ?? officeSpecialistForWorkflow(order.workflowVersion);
export const officeOrderNeedsAttention = (order: OfficeWorkOrder) => order.status === 'FAILED' || NEEDS_ATTENTION.has(order.modelStatus)
  || (officeOrderRole(order) !== 'visibility' && order.status === 'COMPLETED_WITH_GAPS');

type ClientScan = { id: string; client?: string; targetBusiness: string; clientId?: string | null };
const displayKey = clientKey;
const CLIENT_PREFIX = 'office-client:';
export const officeListingKey = (listing: Pick<OfficeGbpSourceOption, 'profileId' | 'locationId'>) =>
  `office-listing:${encodeURIComponent(listing.profileId)}:${encodeURIComponent(listing.locationId)}`;
export const officeSourceClientKey = (source: { clientId?: string | null; client?: string; targetBusiness?: string }) =>
  source.clientId ? CLIENT_PREFIX + source.clientId : displayKey(source.client || source.targetBusiness || '');

/** Client choices are a view filter. Mutations always submit exact source IDs to the API. */
export function officeScanInClient(scan: ClientScan, selected: string, listings: readonly OfficeGbpSourceOption[] = []): boolean {
  if (!selected) return true;
  if (selected.startsWith(CLIENT_PREFIX)) return scan.clientId === selected.slice(CLIENT_PREFIX.length);
  if (selected.startsWith('office-listing:')) {
    const listing = listings.find(item => officeListingKey(item) === selected);
    return Boolean(listing?.clientId && scan.clientId === listing.clientId);
  }
  return displayKey(scan.client || scan.targetBusiness) === selected;
}
export function officeListingInClient(listing: OfficeGbpSourceOption, selected: string, scans: readonly ClientScan[] = []): boolean {
  if (!selected) return true;
  if (selected.startsWith(CLIENT_PREFIX)) return listing.clientId === selected.slice(CLIENT_PREFIX.length);
  if (selected.startsWith('office-listing:')) return officeListingKey(listing) === selected;
  // A legacy display-name URL can include a listing only through an existing exact binding.
  return Boolean(listing.clientId && scans.some(scan => scan.clientId === listing.clientId && officeScanInClient(scan, selected)));
}
export function officeOrderInClient(order: OfficeWorkOrder, selected: string, scans: readonly ClientScan[]): boolean {
  if (!selected) return true;
  if (selected.startsWith(CLIENT_PREFIX)) return order.clientId === selected.slice(CLIENT_PREFIX.length);
  if (selected.startsWith('office-listing:')) return Boolean(order.specialistSource && officeListingKey(order.specialistSource) === selected);
  const scan = scans.find(item => item.id === order.scanId);
  return displayKey(scan?.client || order.targetBusiness) === selected;
}

const timestamp = (value: string | null): number | null => {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const latest = (orders: readonly OfficeWorkOrder[]) => orders.slice().sort((a, b) =>
  (timestamp(b.completedAt) ?? timestamp(b.updatedAt) ?? timestamp(b.createdAt) ?? 0) -
  (timestamp(a.completedAt) ?? timestamp(a.updatedAt) ?? timestamp(a.createdAt) ?? 0) || a.id.localeCompare(b.id))[0] ?? null;

/**
 * Pure view of loaded records, never a scheduler or a claim that an individual
 * step is heartbeating. The list DTO exposes only the worker heartbeat; opening
 * an assignment supplies its detailed execution record.
 */
export function deriveOfficePresentation({ orders, worker, loaded, canAnalyze, loadError, role, now = Date.now() }: OfficePresentationInput): OfficePresentation {
  // Identity de-duplication also handles an optimistic POST record overlapping
  // its first inventory refresh. Counts describe only this loaded recent list.
  const recent = loaded ? [...new Map(orders.filter(order => !role || officeOrderRole(order) === role).map(order => [order.id, order])).values()] : [];
  const running = recent.filter(order => order.status === 'RUNNING');
  const queued = recent.filter(order => order.status === 'QUEUED');
  const ready = recent.filter(order => order.status === 'COMPLETED' || order.status === 'COMPLETED_WITH_GAPS');
  const attention = recent.filter(officeOrderNeedsAttention);
  const failedRefresh = Boolean(loadError?.trim());
  const heartbeatTime = timestamp(worker?.heartbeatAt ?? null);
  const heartbeatAt = heartbeatTime === null ? null : worker!.heartbeatAt;
  // Do not turn a stale server response into an indefinitely working desk.
  // A timestamp farther in the future than the same heartbeat window is also
  // unusable; ordinary client/server clock skew within that window is tolerated.
  const fresh = heartbeatTime !== null && Number.isFinite(now) &&
    now - heartbeatTime < WORKER_FRESH_MS && heartbeatTime - now < WORKER_FRESH_MS;
  const workerAvailable = worker?.state === 'available' && fresh;
  const workerLabel = !loaded || failedRefresh || !worker || heartbeatTime === null
    ? 'Worker status unavailable'
    : worker.state === 'unavailable' ? 'Worker unavailable'
    : !fresh ? 'Worker heartbeat stale' : 'Worker available';

  const firstQueued = queued.slice().sort((a, b) =>
    (timestamp(a.createdAt) ?? Infinity) - (timestamp(b.createdAt) ?? Infinity) || a.id.localeCompare(b.id))[0] ?? null;
  const current = loaded && !failedRefresh
    ? latest(running) ?? firstQueued ?? latest(attention) ?? latest(ready)
    : null;
  const currentActive = current?.status === 'RUNNING' || current?.status === 'QUEUED';
  const result: OfficePresentation = {
    analystState: 'idle',
    analystLabel: 'Ready for an assignment',
    analystDescription: ROLE_DESCRIPTION[role ?? 'visibility'],
    currentOrderId: current?.id ?? null,
    currentStepLabel: currentActive && current?.currentStep ? role && role !== 'visibility'
      ? ({ SNAPSHOT: 'Verify the saved source snapshot', COMPUTE: COMPUTE_LABEL[role], ENRICH: 'Interpret verified evidence', PUBLISH: 'Save the specialist brief' })[current.currentStep]
      : OFFICE_STEP_LABELS[current.currentStep] ?? null : null,
    currentClient: current?.targetBusiness.trim() || null,
    activeCount: running.length + queued.length,
    queuedCount: queued.length,
    workingCount: running.length,
    readyCount: ready.length,
    attentionCount: attention.length,
    loadedOrderCount: recent.length,
    heartbeatAt,
    workerLabel,
    countsAvailable: loaded && !failedRefresh,
  };

  if (failedRefresh) return {
    ...result, analystState: 'offline', analystLabel: 'Status unavailable',
    analystDescription: 'Office could not refresh the recent assignments. Recorded activity will be shown when current status is available.',
  };
  if (!loaded) return {
    ...result, analystState: 'loading', analystLabel: 'Loading Office',
    analystDescription: 'Loading recent assignments and worker status.', workerLabel: 'Checking worker status',
  };
  if (!canAnalyze) return {
    ...result, analystState: 'locked', analystLabel: 'Office access required',
    analystDescription: 'Office access is required to assign work. Existing records remain available in this view.',
  };
  if (!workerAvailable) return {
    ...result, analystState: 'offline', analystLabel: 'Worker unavailable',
    analystDescription: running.length || queued.length
      ? 'Assignments are recorded as active, but current execution cannot be confirmed until the worker reports again.'
      : 'Worker status is unavailable. Saved assignments and briefs remain available.',
  };
  if ((role === 'gbp' && !worker?.supportsGbpSpecialist) || (role === 'reporting' && !worker?.supportsReportingSpecialist)
    || (role && !['visibility', 'gbp', 'reporting'].includes(role) && !worker?.supportsAdvancedSpecialists)) return {
    ...result, analystState: 'offline', analystLabel: 'Connecting specialist',
    analystDescription: 'The updated specialist worker is not available yet. Saved work remains available, and new assignments can be created when it connects.',
  };
  if (running.length) return {
    ...result, analystState: 'working', analystLabel: 'Working on saved evidence',
    analystDescription: 'Showing the latest recorded step. Open the assignment to inspect its execution history.',
  };
  if (queued.length) return {
    ...result, analystState: 'queued', analystLabel: 'Assignment queued',
    analystDescription: 'Saved work is waiting for the worker to claim its next step.',
  };
  if (attention.length) return {
    ...result, analystState: 'needs_attention', analystLabel: 'Needs attention',
    analystDescription: 'An assignment or its optional AI interpretation needs review. Open its recorded outcome for details.',
  };
  if (ready.length) return {
    ...result, analystLabel: role === 'reporting' ? 'Report ready' : role === 'gbp' ? 'GBP brief ready' : 'Brief ready',
    analystDescription: 'A saved evidence brief is ready to review. No assignment is currently recorded as active.',
  };
  return result;
}
