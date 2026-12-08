import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveOfficePresentation, type OfficePresentationInput } from '../apps/nextjs/src/components/office3d/officePresentation';
import { OFFICE_STEP_LABELS, type OfficeWorkerHealth, type OfficeWorkOrder } from '../packages/core/officeTypes';

const NOW = Date.parse('2026-12-08T18:00:00Z');
const time = (offset = 0) => new Date(NOW + offset).toISOString();
const worker = (patch: Partial<OfficeWorkerHealth> = {}): OfficeWorkerHealth => ({
  state: 'available', heartbeatAt: time(-10_000), supportsModelInterpretation: true,
  supportsAutomation: true, supportsGoogleCloud: true, supportsClaudeWorkspace: true, ...patch,
});
const order = (id: string, patch: Partial<OfficeWorkOrder> = {}): OfficeWorkOrder => ({
  id, userId: 'account', clientId: 'client', locationId: 'location', scanId: 'scan', baselineScanId: null,
  workflowVersion: 'visibility_analyst.v1', status: 'QUEUED', currentStep: 'SNAPSHOT',
  title: 'Verify saved evidence', targetBusiness: `Business ${id}`, keyword: 'plumber near me', city: 'Lakeland', stateCode: 'FL',
  createdAt: time(-60_000), updatedAt: time(-30_000), completedAt: null, cancelledAt: null,
  errorCode: null, errorMessage: null, phoneSessions: 0, modelTokens: 0, modelCostMicros: 0, modelReservedMicros: 0,
  modelStatus: 'not_requested', modelReason: null, executionMode: 'deterministic', ...patch,
});
const derive = (patch: Partial<OfficePresentationInput> = {}) => deriveOfficePresentation({
  orders: [], worker: worker(), loaded: true, canAnalyze: true, now: NOW, ...patch,
});

test('initial load and failed refresh never display working or pretend counts are current', () => {
  const active = order('active', { status: 'RUNNING', currentStep: 'COMPUTE' });
  const loading = derive({ orders: [active], loaded: false, canAnalyze: false });
  assert.equal(loading.analystState, 'loading');
  assert.equal(loading.countsAvailable, false); assert.equal(loading.loadedOrderCount, 0);
  assert.equal(loading.activeCount, 0); assert.equal(loading.currentOrderId, null);
  assert.equal(loading.currentClient, null); assert.equal(loading.currentStepLabel, null);
  assert.equal(loading.workerLabel, 'Checking worker status');

  const failed = derive({ orders: [active], loadError: 'Refresh unavailable' });
  assert.equal(failed.analystState, 'offline'); assert.equal(failed.countsAvailable, false);
  assert.equal(failed.workingCount, 1); assert.equal(failed.loadedOrderCount, 1);
  assert.equal(failed.currentOrderId, null); assert.equal(failed.currentClient, null);
  assert.equal(failed.currentStepLabel, null); assert.equal(failed.workerLabel, 'Worker status unavailable');
  assert.equal(derive({ loaded: false, loadError: 'Initial load failed' }).analystState, 'offline');
});

test('fresh worker plus a recorded running order uses that order and its actual step', () => {
  const older = order('older', { status: 'RUNNING', currentStep: 'COMPUTE', updatedAt: time(-60_000) });
  const current = order('current', { status: 'RUNNING', currentStep: 'ENRICH', updatedAt: time(-20_000), targetBusiness: 'Current client' });
  const presentation = derive({ orders: [older, order('queued'), current] });
  assert.equal(presentation.analystState, 'working'); assert.equal(presentation.currentOrderId, current.id);
  assert.equal(presentation.currentClient, 'Current client'); assert.equal(presentation.currentStepLabel, OFFICE_STEP_LABELS.ENRICH);
  assert.equal(presentation.workingCount, 2); assert.equal(presentation.queuedCount, 1); assert.equal(presentation.activeCount, 3);
  assert.equal(presentation.workerLabel, 'Worker available'); assert.equal(presentation.countsAvailable, true);
  // updatedAt is not a step heartbeat. Do not infer a per-job expiry from it.
  assert.equal(derive({ orders: [order('old-record', { status: 'RUNNING', updatedAt: time(-86_400_000) })] }).analystState, 'working');
});

test('worker freshness expires at the core 90-second boundary even without another fetch', () => {
  const input = { orders: [order('active', { status: 'RUNNING' })], worker: worker({ heartbeatAt: time(0) }) };
  assert.equal(derive({ ...input, now: NOW + 89_999 }).analystState, 'working');
  const expired = derive({ ...input, now: NOW + 90_000 });
  assert.equal(expired.analystState, 'offline'); assert.equal(expired.workerLabel, 'Worker heartbeat stale');
  assert.equal(expired.activeCount, 1); assert.equal(expired.workingCount, 1);
  assert.equal(expired.currentOrderId, 'active'); assert.equal(expired.countsAvailable, true);
  assert.match(expired.analystDescription, /cannot be confirmed/);
  assert.equal(derive({ ...input, now: NOW - 1_000 }).analystState, 'working');
  assert.equal(derive({ ...input, now: NOW - 90_000 }).analystState, 'offline');
});

test('unavailable, missing or invalid worker state cannot animate recorded work', () => {
  const orders = [order('active', { status: 'RUNNING' })];
  for (const health of [null, worker({ state: 'unavailable' }), worker({ heartbeatAt: null }), worker({ heartbeatAt: 'invalid' })]) {
    const presentation = derive({ orders, worker: health });
    assert.equal(presentation.analystState, 'offline'); assert.equal(presentation.workingCount, 1);
  }
  assert.equal(derive({ orders, now: NaN }).analystState, 'offline');
  assert.equal(derive({ orders, worker: worker({ heartbeatAt: 'invalid' }) }).heartbeatAt, null);
  assert.equal(derive({ orders, canAnalyze: false }).analystState, 'locked');
  assert.equal(derive({ orders, canAnalyze: false, worker: null }).analystState, 'locked');
});

test('queue waits truthfully and selects the oldest loaded queued assignment', () => {
  const presentation = derive({ orders: [order('newer', { createdAt: time(-30_000) }), order('older', { createdAt: time(-60_000), currentStep: 'PUBLISH' })] });
  assert.equal(presentation.analystState, 'queued'); assert.equal(presentation.workingCount, 0);
  assert.equal(presentation.currentOrderId, 'older'); assert.equal(presentation.currentClient, 'Business older');
  assert.equal(presentation.currentStepLabel, OFFICE_STEP_LABELS.PUBLISH);
  assert.equal(derive({ orders: [order('queued')], worker: null }).analystState, 'offline');
});

test('saved brief and attention counts use terminal facts, with one attention entry per order', () => {
  const orders = [
    order('done', { status: 'COMPLETED', currentStep: null, completedAt: time(-50_000) }),
    order('gaps', { status: 'COMPLETED_WITH_GAPS', currentStep: null, completedAt: time(-40_000) }),
    order('ai-blocked', { status: 'COMPLETED_WITH_GAPS', currentStep: null, modelStatus: 'blocked', completedAt: time(-30_000) }),
    order('failed', { status: 'FAILED', modelStatus: 'failed', updatedAt: time(-20_000) }),
    order('unknown', { status: 'CANCELLED', modelStatus: 'unknown', updatedAt: time(-10_000) }),
    order('cancelled', { status: 'CANCELLED', modelStatus: 'cancelled' }),
  ];
  const presentation = derive({ orders });
  assert.equal(presentation.readyCount, 3); assert.equal(presentation.attentionCount, 3);
  assert.equal(presentation.activeCount, 0); assert.equal(presentation.loadedOrderCount, 6);
  assert.equal(presentation.analystState, 'needs_attention'); assert.equal(presentation.currentOrderId, 'unknown');
  assert.equal(presentation.currentStepLabel, null);
  // Gaps in captured evidence alone do not imply an operational failure.
  const ready = derive({ orders: orders.slice(0, 2) });
  assert.equal(ready.analystState, 'idle'); assert.equal(ready.analystLabel, 'Brief ready');
  assert.equal(ready.attentionCount, 0); assert.equal(ready.currentOrderId, 'gaps'); assert.equal(ready.currentStepLabel, null);
});

test('model state alone never invents running work or extra employees', () => {
  const presentation = derive({ orders: [order('saved', { status: 'COMPLETED', modelStatus: 'running' })] });
  assert.equal(presentation.analystState, 'idle'); assert.equal(presentation.activeCount, 0);
  assert.equal(presentation.workingCount, 0); assert.equal(presentation.readyCount, 1);
  assert.equal(derive().analystState, 'idle'); assert.equal(derive().loadedOrderCount, 0);
});

test('counts are scoped to supplied unique loaded records and derivation never mutates them', () => {
  const job = Object.freeze(order('same', { status: 'FAILED', modelStatus: 'blocked' }));
  const records = Object.freeze([job, job]);
  const before = JSON.stringify(records), presentation = derive({ orders: records });
  assert.equal(presentation.loadedOrderCount, 1); assert.equal(presentation.attentionCount, 1);
  assert.equal(JSON.stringify(records), before);
  const otherView = derive({ orders: [] });
  assert.equal(otherView.loadedOrderCount, 0); assert.equal(otherView.attentionCount, 0); assert.equal(otherView.currentOrderId, null);
});
