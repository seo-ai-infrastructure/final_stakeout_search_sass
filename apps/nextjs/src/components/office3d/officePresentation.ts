import { OFFICE_STEP_LABELS, type OfficeWorkerHealth, type OfficeWorkOrder } from '@stakeout/core/officeTypes';
import type { OfficePresentation } from './types';

/** Keep this aligned with officeWorkerHealthFromHeartbeats in the core runtime. */
const WORKER_FRESH_MS = 90_000;
const NEEDS_ATTENTION = new Set(['blocked', 'failed', 'unknown']);

export type OfficePresentationInput = {
  /** The caller has already applied its authorized client/location view. */
  orders: readonly OfficeWorkOrder[];
  worker: OfficeWorkerHealth | null;
  loaded: boolean;
  canAnalyze: boolean;
  loadError?: string | null;
  now?: number;
};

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
export function deriveOfficePresentation({ orders, worker, loaded, canAnalyze, loadError, now = Date.now() }: OfficePresentationInput): OfficePresentation {
  // Identity de-duplication also handles an optimistic POST record overlapping
  // its first inventory refresh. Counts describe only this loaded recent list.
  const recent = loaded ? [...new Map(orders.map(order => [order.id, order])).values()] : [];
  const running = recent.filter(order => order.status === 'RUNNING');
  const queued = recent.filter(order => order.status === 'QUEUED');
  const ready = recent.filter(order => order.status === 'COMPLETED' || order.status === 'COMPLETED_WITH_GAPS');
  const attention = recent.filter(order => order.status === 'FAILED' || NEEDS_ATTENTION.has(order.modelStatus));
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
    analystDescription: 'Choose an existing scan to prepare an evidence brief.',
    currentOrderId: current?.id ?? null,
    currentStepLabel: currentActive && current?.currentStep ? OFFICE_STEP_LABELS[current.currentStep] ?? null : null,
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
    ...result, analystLabel: 'Brief ready',
    analystDescription: 'A saved evidence brief is ready to review. No assignment is currently recorded as active.',
  };
  return result;
}
