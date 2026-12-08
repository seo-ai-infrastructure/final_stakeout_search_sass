import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';
import { OFFICE_MODEL_VALIDATION_LABELS, sanitizeOfficeModelValidation } from '../packages/core/officeModelTypes';
import { officeOrderRole } from '../apps/nextjs/src/components/office3d/officePresentation';

// Exercise the shipped callbacks with deferred requests, without a DOM package or live network.
const source = ts.createSourceFile('StakeoutOffice.tsx', readFileSync(
  new URL('../apps/nextjs/src/components/StakeoutOffice.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = source.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === 'StakeoutOffice')!;
const requireModule = createRequire(import.meta.url);
const topFunction = (name: string) => source.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source);
const insideFunction = (name: string) => component.body!.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source);
const declaration = (nodes: ts.NodeArray<ts.Statement>, name: string) => nodes.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []).find(node => ts.isIdentifier(node.name) && node.name.text === name)!.initializer!;
const inventoryLoader = (declaration(component.body!.statements, 'loadInventory') as ts.CallExpression).arguments[0].getText(source);
const selectionEffect = component.body!.statements.flatMap(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
  && node.expression.expression.getText(source) === 'useEffect' ? [node.expression.arguments[0]] : [])
  .find(node => node.getText(source).includes('const created = createdSelection.current'))!.getText(source);

function callback(code: string, context: Record<string, unknown>) {
  const js = ts.transpileModule(`export default ${code}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} as { default: (...args: any[]) => any } };
  new Function(...Object.keys(context), 'module', 'exports', 'require', js)(...Object.values(context), module, module.exports, requireModule);
  return module.exports.default;
}

type Request = { url: string; init: RequestInit; reply: (body: unknown) => void; fail: (error: Error) => void };
const oldOrder = { id: 'old-a', scanId: 'scan-a', targetBusiness: 'Client A', status: 'COMPLETED' };
const otherOrder = { id: 'old-b', scanId: 'scan-b', targetBusiness: 'Client B', status: 'COMPLETED' };
const newOrder = { ...oldOrder, id: 'new-a', status: 'QUEUED' };
const inventory = (orders = [oldOrder]) => ({ scans: [{ id: 'scan-a', client: 'Client A' }, { id: 'scan-b', client: 'Client B' }],
  orders, worker: { state: 'available' }, capabilities: { canAnalyze: true } });
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function harness() {
  const requests: Request[] = [];
  const state = { inventory: inventory(), activeId: oldOrder.id, refreshing: false, loadError: '', actionError: '', submitting: false, orderRole: 'all', assignmentRole: 'visibility' };
  const context: Record<string, any> = {
    inventoryRequest: { current: null }, pendingCreatedOrders: { current: new Map() }, createdSelection: { current: null },
    mounted: { current: true }, clientScope: { current: { key: 'client a', revision: 0 } },
    requestKey: { current: null }, actualScanId: 'scan-a', actualBaselineId: '', selectedClient: 'client a',
    submitting: false, canAnalyze: true, addAi: false, canUseAi: false, modelSettings: null,
    crypto: { randomUUID }, searchParams: new URLSearchParams('client=client+a'), router: { replace() {} },
    setScanId() {}, setBaselineId() {}, setDetailRevision() {},
    assignmentRole: 'visibility', orderRole: 'all', specialistSources: {}, loadSpecialistSources() {}, officeOrderRole,
    setOrderRole(value: string) { state.orderRole = value; }, setAssignmentRole(value: string) { state.assignmentRole = value; },
    setRefreshing(value: boolean) { state.refreshing = value; },
    setLoadError(value: string) { state.loadError = value; },
    setActionError(value: string) { state.actionError = value; },
    setSubmitting(value: boolean) { state.submitting = value; },
    setInventory(value: any) { state.inventory = typeof value === 'function' ? value(state.inventory) : value; },
    setActiveId(value: any) { state.activeId = typeof value === 'function' ? value(state.activeId) : value; },
    fetch(url: string, init: RequestInit = {}) {
      return new Promise((resolve, reject) => requests.push({ url, init,
        reply: body => resolve({ ok: true, status: 200, json: async () => body }), fail: reject }));
    },
  };
  context.readJson = callback(topFunction('readJson'), {});
  context.loadInventory = callback(inventoryLoader, context);
  const assign = callback(insideFunction('assign'), context);
  const changeClient = callback(insideFunction('changeClient'), context);
  const assignSpecialist = callback(insideFunction('assignSpecialist'), context);
  const changeRole = callback(insideFunction('changeRole'), context);
  const select = (orders = state.inventory.orders) => callback(selectionEffect, { ...context, inventory: state.inventory, orders, visibleOrders: orders });
  return { context, state, requests, assign, assignSpecialist, changeRole, changeClient, select };
}

test('new assignment survives an older poll and a temporarily lagging refresh, then adopts fresh status', async () => {
  const h = harness();
  const staleSelect = h.select();
  const oldPoll = h.context.loadInventory();
  const assigned = h.assign({ preventDefault() {} });
  h.requests[1].reply({ order: newOrder });
  await flush();
  assert.equal(h.requests[0].init.signal?.aborted, true, 'POST success must supersede the in-flight inventory poll');
  assert.equal(h.requests.length, 3, 'POST success starts a fresh inventory request');
  assert.equal(h.state.activeId, newOrder.id);
  assert.ok(h.state.inventory.orders.some(order => order.id === newOrder.id));
  staleSelect();
  assert.equal(h.state.activeId, newOrder.id, 'An old render cannot undo explicit creation selection');
  h.requests[0].reply(inventory()); // Intentionally ignore AbortSignal to exercise the stale-response guard.
  await oldPoll;
  assert.equal(h.state.refreshing, true, 'Old request completion cannot clear the new request loading state');
  assert.ok(h.state.inventory.orders.some(order => order.id === newOrder.id));
  h.requests[2].reply(inventory()); // New inventory has not acknowledged the admitted order yet.
  await assigned;
  h.select()();
  assert.equal(h.state.activeId, newOrder.id);
  assert.ok(h.state.inventory.orders.some(order => order.id === newOrder.id));
  const fresh = h.context.loadInventory();
  h.requests[3].reply(inventory([{ ...newOrder, status: 'RUNNING' }, oldOrder]));
  await fresh;
  h.select()();
  assert.equal(h.state.activeId, newOrder.id);
  assert.equal(h.state.inventory.orders.filter(order => order.id === newOrder.id).length, 1);
  assert.equal(h.state.inventory.orders[0].status, 'RUNNING');
  assert.equal(h.context.pendingCreatedOrders.current.size, 0);
});

test('a successful POST stays selected when its inventory refresh fails', async () => {
  const h = harness();
  const assigned = h.assign({ preventDefault() {} });
  h.requests[0].reply({ order: newOrder });
  await flush();
  h.requests[1].fail(new Error('Temporary inventory failure'));
  await assigned;
  h.select()();
  assert.equal(h.state.activeId, newOrder.id);
  assert.ok(h.state.inventory.orders.some(order => order.id === newOrder.id));
  assert.equal(h.state.loadError, 'Temporary inventory failure');
  assert.equal(h.state.actionError, '', 'A saved assignment must not be reported as failed');
  assert.equal(h.state.submitting, false);
});

test('a POST from the previous client cannot steal selection after a client change', async () => {
  const h = harness();
  const assigned = h.assign({ preventDefault() {} });
  h.changeClient('client b');
  h.context.clientScope.current.key = 'client b';
  h.state.activeId = otherOrder.id;
  h.requests[0].reply({ order: newOrder });
  await flush();
  assert.equal(h.state.activeId, otherOrder.id);
  h.requests[1].reply(inventory([newOrder, oldOrder, otherOrder]));
  await assigned;
  h.select([otherOrder])();
  assert.equal(h.state.activeId, otherOrder.id);
  assert.equal(h.context.createdSelection.current, null);
});

test('a specialist POST uses exact source IDs and remains selected through a lagging inventory', async () => {
  const h = harness();
  const body = { specialist: 'gbp', profileId: 'profile-a', locationId: 'location-a', requestKey: randomUUID() };
  const saved = { ...newOrder, id: 'gbp-a', specialist: 'gbp', workflowVersion: 'gbp_specialist.v1', scanId: null };
  const pending = h.assignSpecialist(body);
  assert.equal(h.requests[0].url, '/api/office/specialists');
  assert.deepEqual(JSON.parse(String(h.requests[0].init.body)), body);
  h.requests[0].reply({ order: saved });
  await flush();
  assert.equal(h.state.activeId, saved.id);
  assert.equal(h.state.orderRole, 'gbp');
  h.requests[1].reply(inventory());
  assert.equal(await pending, true);
  h.select()();
  assert.equal(h.state.activeId, saved.id);
  assert.ok(h.state.inventory.orders.some(order => order.id === saved.id));
});

test('a specialist response from the previous role cannot take over the next role selection', async () => {
  const h = harness();
  const pending = h.assignSpecialist({ specialist: 'gbp', profileId: 'profile-a', locationId: 'location-a', requestKey: randomUUID() });
  h.changeRole('reporting');
  h.state.activeId = 'reporting-current';
  h.requests[0].reply({ order: { ...newOrder, id: 'gbp-a', specialist: 'gbp', workflowVersion: 'gbp_specialist.v1', scanId: null } });
  await flush();
  assert.equal(h.state.activeId, 'reporting-current');
  assert.equal(h.state.orderRole, 'reporting');
  assert.equal(h.context.createdSelection.current, null);
  h.requests[1].reply(inventory());
  assert.equal(await pending, true);
});

test('validation rejection shows safe human guidance and aggregate usage without reconnect or resubmit controls', () => {
  const validationField = callback(declaration(source.statements, 'validationField').getText(source), {});
  const Icon = () => null;
  const render = callback(topFunction('ModelInterpretation'), {
    OFFICE_MODEL_VALIDATION_LABELS, sanitizeOfficeModelValidation, validationField,
    styles: new Proxy({}, { get: (_target, name) => String(name) }), Sparkles: Icon, ArrowUpRight: Icon,
    officeModelMoney: (value: number) => '$' + (value / 1_000_000).toFixed(4),
  });
  const element = render({ order: { modelStatus: 'failed', modelTokens: 3456, modelCostMicros: 12345,
    modelReservedMicros: 0, modelReason: 'The draft did not pass output validation.', report: {},
    enrichment: { status: 'failed', provider: 'anthropic', model: 'synthetic-model', fundingMode: 'byok',
      usage: { inputTokens: 0, outputTokens: 0, costMicros: 0, reservedMicros: 0 },
      validation: { issues: [{ code: 'NUMERIC_PROSE', path: 'findings[0].interpretation' },
        { code: 'TEXT_REQUIRED', path: 'findings[1].title' }, { code: 'UNKNOWN_RAW_ERROR', path: 'secret-like-raw-path' }] } } },
    onEvidence() {}, onSettings() {} });
  const html = renderToStaticMarkup(element);
  assert.match(html, /Output needs review/);
  assert.match(html, /Finding 1 · Interpretation/);
  assert.match(html, /Finding 2 · Title/);
  assert.match(html, /Your verified scan brief and its receipts remain available/);
  assert.match(html, /3,456/);
  assert.match(html, /\$0\.0123/);
  assert.doesNotMatch(html, /Review model settings|<button|NUMERIC_PROSE|findings\[|secret-like-raw-path|UNKNOWN_RAW_ERROR/);
});
