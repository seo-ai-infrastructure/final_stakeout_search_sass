import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { clientKey } from '../packages/core/clientNames';
import { deriveOfficePresentation, officeOrderInClient, officeOrderNeedsAttention, officeOrderRole } from '../apps/nextjs/src/components/office3d/officePresentation';
import type { OfficeWorkOrder } from '../packages/core/officeTypes';

// Exercise the shipped view derivations with out-of-order inventory/detail replies.
const source = ts.createSourceFile('StakeoutOffice.tsx', readFileSync(
  new URL('../apps/nextjs/src/components/StakeoutOffice.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = source.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === 'StakeoutOffice')!;
const declarations = component.body!.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []);
const code = ['orders', 'visibleOrders', 'activeOrder', 'attentionOrders', 'presentation'].map(name => {
  const declaration = declarations.find(node => ts.isIdentifier(node.name) && node.name.text === name)!;
  return `const ${declaration.getText(source)};`;
}).join('\n');
const evaluate = new Function('inventory', 'detail', 'selectedClient', 'activeId', 'clientKey', 'deriveOfficePresentation',
  'useMemo', 'canAnalyze', 'loadError', 'presentationTime', 'officeOrderInClient', 'officeOrderNeedsAttention', 'officeOrderRole', 'orderRole', ts.transpileModule(
    code + '\nreturn { orders, activeOrder, attentionOrders, presentation };',
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
  ).outputText);

const NOW = Date.parse('2026-12-08T01:00:00Z');
const time = (offset = 0) => new Date(NOW + offset).toISOString();
const order = (id: string, patch: Partial<OfficeWorkOrder> = {}): OfficeWorkOrder => ({
  id, userId: 'account', clientId: 'client', locationId: 'location', scanId: 'scan-a', baselineScanId: null,
  workflowVersion: 'visibility_analyst.v1', status: 'RUNNING', currentStep: 'ENRICH',
  title: 'Review evidence', targetBusiness: 'Client A', keyword: 'plumber near me', city: 'Lakeland', stateCode: 'FL',
  createdAt: time(-60_000), updatedAt: time(-30_000), completedAt: null, cancelledAt: null,
  errorCode: null, errorMessage: null, phoneSessions: 0, modelTokens: 0, modelCostMicros: 0, modelReservedMicros: 0,
  modelStatus: 'running', modelReason: null, executionMode: 'ai-assisted', ...patch,
});
function view(orders: OfficeWorkOrder[], detail: OfficeWorkOrder | null, selectedClient = 'client a', activeId = 'job-a') {
  return evaluate({
    scans: [{ id: 'scan-a', client: 'Client A' }, { id: 'scan-b', client: 'Client B' }],
    orders, worker: { state: 'available', heartbeatAt: time(-5_000) },
  }, detail, selectedClient, activeId, clientKey, deriveOfficePresentation, (read: () => unknown) => read(), true, '', NOW, officeOrderInClient, officeOrderNeedsAttention, officeOrderRole, 'all');
}

test('a newer detail outcome updates the overview, saved list, active order and attention destination together', () => {
  const inventoryOrder = order('job-a');
  const detail = order('job-a', { status: 'COMPLETED_WITH_GAPS', currentStep: null, modelStatus: 'blocked', updatedAt: time(-1_000), completedAt: time(-1_000) });
  const result = view([inventoryOrder], detail);
  assert.equal(result.orders[0], detail);
  assert.equal(result.activeOrder, detail);
  assert.deepEqual(result.attentionOrders, [detail]);
  assert.equal(result.presentation.activeCount, 0);
  assert.equal(result.presentation.readyCount, 1);
  assert.equal(result.presentation.attentionCount, result.attentionOrders.length);
  assert.equal(result.presentation.currentOrderId, result.attentionOrders[0].id);
  assert.equal(inventoryOrder.status, 'RUNNING', 'Read reconciliation must not mutate the received inventory');
});

test('a late older detail cannot regress a newer inventory outcome in any view', () => {
  const inventoryOrder = order('job-a', { status: 'FAILED', currentStep: null, modelStatus: 'failed', updatedAt: time(-1_000) });
  const oldDetail = order('job-a');
  const result = view([inventoryOrder], oldDetail);
  assert.equal(result.orders[0], inventoryOrder);
  assert.equal(result.activeOrder, inventoryOrder);
  assert.deepEqual(result.attentionOrders, [inventoryOrder]);
  assert.equal(result.presentation.activeCount, 0);
  assert.equal(result.presentation.attentionCount, 1);
});

test('detail reconciliation keeps the selected client boundary and cannot insert an unlisted order', () => {
  const a = order('job-a');
  const b = order('job-b', { scanId: 'scan-b', targetBusiness: 'Client B' });
  const lateDetailA = order('job-a', { status: 'FAILED', updatedAt: time(-1_000) });
  const result = view([a, b], lateDetailA, 'client b');
  assert.deepEqual(result.orders, [b]);
  assert.equal(result.activeOrder, null);
  assert.equal(result.attentionOrders.length, 0);
  assert.equal(result.presentation.currentOrderId, b.id);
  const absent = view([], lateDetailA);
  assert.equal(absent.orders.length, 0);
  assert.equal(absent.activeOrder, null);
  assert.equal(absent.presentation.loadedOrderCount, 0);
});

test('matching revisions can use detailed fields while invalid detail timestamps preserve inventory', () => {
  const inventoryOrder = order('job-a');
  const matchingDetail = { ...inventoryOrder, modelReason: 'Additional detail' };
  assert.equal(view([inventoryOrder], matchingDetail).activeOrder, matchingDetail);
  const invalidDetail = { ...inventoryOrder, updatedAt: 'invalid', status: 'FAILED' as const };
  assert.equal(view([inventoryOrder], invalidDetail).activeOrder, inventoryOrder);
});
