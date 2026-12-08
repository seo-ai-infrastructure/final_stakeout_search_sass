import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { createElement, useEffect, useId, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { analyzeOfficeSnapshot, buildOfficeScanSnapshot, type OfficeScanInput } from '../packages/core/officeAnalysis';
import { pageKey, pageOf } from '../packages/core/googleExplore';
import { deriveOfficePresentation, officeListingInClient, officeListingKey, officeOrderInClient, officeOrderRole, officeScanInClient } from '../apps/nextjs/src/components/office3d/officePresentation';
import type { OfficeWorkOrder, OfficeWorkerHealth } from '../packages/core/officeTypes';
import { officeSpecialistLabel, type OfficeGbpSourceOption, type OfficeSpecialistDraft, type OfficeSpecialistReport } from '../packages/core/officeSpecialistTypes';

const NOW = Date.parse('2026-12-08T02:00:00Z');
const time = (offset = 0) => new Date(NOW + offset).toISOString();
const worker: OfficeWorkerHealth = { state: 'available', heartbeatAt: time(-1000), supportsModelInterpretation: true, supportsAutomation: true,
  supportsClaudeWorkspace: true, supportsGoogleCloud: true, supportsGbpSpecialist: true, supportsReportingSpecialist: true };
const order = (id: string, patch: Partial<OfficeWorkOrder> = {}): OfficeWorkOrder => ({ id, userId: 'owner', clientId: 'client-a', locationId: null,
  scanId: 'scan-a', baselineScanId: null, workflowVersion: 'visibility_analyst.v1', status: 'COMPLETED', currentStep: null,
  title: 'Saved brief', targetBusiness: 'Same Business', keyword: 'test', city: '', stateCode: '', createdAt: time(-50000), updatedAt: time(-1000), completedAt: time(-1000), cancelledAt: null,
  errorCode: null, errorMessage: null, phoneSessions: 0, modelTokens: 0, modelCostMicros: 0, modelReservedMicros: 0, modelStatus: 'not_requested', modelReason: null, executionMode: 'deterministic', ...patch });
const listing = (patch: Partial<OfficeGbpSourceOption> = {}): OfficeGbpSourceOption => ({ profileId: 'profile-a', locationId: 'locations/one', name: 'Same Business', placeId: null, eligible: true, ...patch });

test('listing client views use exact profile/location IDs and never infer a binding from a display name', () => {
  const a = listing(), b = listing({ profileId: 'profile-b' });
  const scans = [{ id: 'scan-a', targetBusiness: a.name, client: a.name, clientId: 'client-a' }];
  assert.notEqual(officeListingKey(a), officeListingKey(b));
  assert.equal(officeListingInClient(b, officeListingKey(a), scans), false);
  assert.equal(officeListingInClient(a, 'same business', scans), false, 'an unbound matching name is not a client association');
  assert.equal(officeListingInClient({ ...a, clientId: 'client-a' }, 'same business', scans), true);
  assert.equal(officeScanInClient(scans[0], officeListingKey(a), [a]), false);
  assert.equal(officeScanInClient(scans[0], officeListingKey(a), [{ ...a, clientId: 'client-a' }]), true);
  assert.equal(officeOrderInClient(order('a', { scanId: null, specialistSource: a }), officeListingKey(a), scans), true);
  assert.equal(officeOrderInClient(order('b', { scanId: null, specialistSource: b }), officeListingKey(a), scans), false);
});

test('canonical client views keep identically named accounts separate and preserve old visibility URL filters', () => {
  const scans = [{ id: 'scan-a', targetBusiness: 'Same Business', client: 'Same Business', clientId: 'client-a' }];
  assert.equal(officeOrderInClient(order('a'), 'office-client:client-a', scans), true);
  assert.equal(officeOrderInClient(order('b', { clientId: 'client-b' }), 'office-client:client-a', scans), false);
  assert.equal(officeScanInClient(scans[0], 'same business'), true);
  assert.equal(officeListingInClient(listing({ clientId: 'client-b' }), 'office-client:client-a'), false);
});

test('each desk shows only its actual jobs while the overview counts the full scoped team', () => {
  const orders = [order('visibility'), order('gbp', { specialist: 'gbp', workflowVersion: 'gbp_specialist.v1', scanId: null, status: 'RUNNING', currentStep: 'COMPUTE' }),
    order('reporting', { specialist: 'reporting', workflowVersion: 'reporting_specialist.v1', status: 'QUEUED', currentStep: 'SNAPSHOT' })];
  const input = { orders, worker, loaded: true, canAnalyze: true, now: NOW };
  const visibility = deriveOfficePresentation({ ...input, role: 'visibility' });
  const gbp = deriveOfficePresentation({ ...input, role: 'gbp' });
  const reporting = deriveOfficePresentation({ ...input, role: 'reporting' });
  assert.equal(visibility.analystState, 'idle'); assert.equal(visibility.activeCount, 0); assert.equal(visibility.readyCount, 1);
  assert.equal(gbp.analystState, 'working'); assert.equal(gbp.currentOrderId, 'gbp'); assert.equal(gbp.workingCount, 1);
  assert.equal(reporting.analystState, 'queued'); assert.equal(reporting.currentOrderId, 'reporting'); assert.equal(reporting.workingCount, 0);
  assert.equal(deriveOfficePresentation(input).activeCount, 2);
  assert.equal(officeOrderRole(order('historical')), 'visibility');
});

test('unsupported or stale specialist workers never display working, and source gaps need review', () => {
  const gbp = order('gbp', { workflowVersion: 'gbp_specialist.v1', specialist: 'gbp', status: 'RUNNING' });
  const input = { orders: [gbp], worker, loaded: true, canAnalyze: true, now: NOW, role: 'gbp' as const };
  assert.equal(deriveOfficePresentation({ ...input, worker: { ...worker, supportsGbpSpecialist: false } }).analystState, 'offline');
  assert.equal(deriveOfficePresentation({ ...input, now: NOW + 90000 }).analystState, 'offline');
  const gaps = deriveOfficePresentation({ ...input, orders: [{ ...gbp, status: 'COMPLETED_WITH_GAPS' }] });
  assert.equal(gaps.analystState, 'needs_attention'); assert.equal(gaps.attentionCount, 1); assert.equal(gaps.readyCount, 1);
});

const source = ts.createSourceFile('OfficeSpecialistWorkspace.tsx', readFileSync(new URL('../apps/nextjs/src/components/OfficeSpecialistWorkspace.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const requireModule = createRequire(import.meta.url);
const topFunction = (name: string) => source.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === name)!;
const draftFunction = topFunction('DraftReview');
const publishCode = draftFunction.body!.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === 'publish')!.getText(source);
function callback(code: string, context: Record<string, unknown>) {
  const js = ts.transpileModule(`export default ${code.replace(/^export\s+(?:default\s+)?/, '')}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} as { default: (...args: any[]) => any } };
  new Function(...Object.keys(context), 'module', 'exports', 'require', js)(...Object.values(context), module, module.exports, requireModule);
  return module.exports.default;
}
const selectionError = callback(topFunction('officeReportingSelectionError').getText(source), {});
const pageScope = callback(topFunction('officeReportingPageScope').getText(source), { pageKey, pageOf });
const scanEligible = callback(topFunction('officeSpecialistScanEligible').getText(source), {});
const baselineCompatible = callback(topFunction('officeSpecialistBaselineCompatible').getText(source), {});

test('advanced scan controls offer only the relevant Google surfaces and AI capture configuration', () => {
  assert.equal(scanEligible({ targetType: 'mobile_apple', trackAiOverviews: true }, 'maps-onebox'), false);
  assert.equal(scanEligible({ targetType: 'mobile_apple', trackAiOverviews: true }, 'ai-visibility'), false);
  assert.equal(scanEligible({ targetType: 'mobile_maps' }, 'maps-onebox'), true);
  assert.equal(scanEligible({ targetType: 'mobile_chrome', trackAiOverviews: true }, 'ai-visibility'), true);
  assert.equal(scanEligible({ targetType: 'mobile_chrome', trackAiOverviews: false }, 'ai-visibility'), false);
  assert.equal(scanEligible({ targetType: 'mobile_chrome', trackAiOverviews: false, hasSavedAiEvidence: true }, 'ai-visibility'), true);
  assert.equal(scanEligible({ targetType: 'desktop_aimode', trackAiOverviews: false }, 'ai-visibility'), true);
  assert.equal(scanEligible({ targetType: 'desktop_aimode' }, 'maps-onebox'), false);
});

test('advanced baseline picker checks identity and capture metadata before offering a prior scan', () => {
  const current = { id: 'new', targetBusiness: 'Example', keyword: 'plumber', completedAt: time(), targetType: 'mobile_chrome',
    targetPlaceId: 'place-a', targetKgmid: null, targetDomain: 'example.test', network: 'residential', phoneModel: 'pixel', ispMode: 'auto', isps: [], trackAiOverviews: true,
    centerLat: 20, centerLng: 10, gridSize: 1, spacingKm: 1, totalPins: 1 };
  const prior = { ...current, id: 'old', completedAt: time(-50000) };
  assert.equal(baselineCompatible(current, prior), true);
  for (const patch of [{ id: 'new' }, { targetPlaceId: 'place-b' }, { network: 'mobile' }, { trackAiOverviews: false }, { centerLat: 20.01 }, { completedAt: time(100) }, { targetDomain: undefined }]) {
    assert.equal(baselineCompatible(current, { ...prior, ...patch }), false, JSON.stringify(patch));
  }
});

test('advanced baseline ISP choices agree with frozen comparison semantics without requiring raw array order', () => {
  const scan = (id: string, isps: unknown, completedAt: string): OfficeScanInput => ({
    id, userId: 'owner', targetBusiness: 'Example', keyword: 'plumber', targetType: 'mobile_chrome', status: 'COMPLETED',
    targetPlaceId: null, targetKgmid: null, targetDomain: 'example.test', network: 'residential', phoneModel: 'pixel', ispMode: 'selected', isps,
    trackAiOverviews: false, centerLat: 20, centerLng: 10, gridSize: 1, spacingKm: 1, totalPins: 1, createdAt: completedAt, completedAt,
    pins: [{ id: id + '-pin', scanId: id, rowIdx: 0, colIdx: 0, lat: 20, lng: 10, status: 'COMPLETED', rankFound: 1 }],
  });
  const first25 = Array.from({ length: 25 }, (_, i) => 'ISP ' + i);
  const cases: [unknown, unknown, boolean][] = [
    [['ISP A', 'ISP B'], ['ISP B', 'ISP A'], true],
    [[' ISP A ', 'ISP B', 'ISP A', '', null, 1], ['ISP B', 'ISP A'], true],
    [undefined, [], true], [null, [], true],
    [['x'.repeat(240) + 'current'], ['x'.repeat(240) + 'prior'], true],
    [[...first25, 'current overflow'], [...first25, 'prior overflow'], true],
    [['ISP A'], ['isp a'], false], [['ISP A'], ['ISP B'], false],
  ];
  for (const [currentIsps, priorIsps, expected] of cases) {
    const current = scan('new', currentIsps, time()), prior = scan('old', priorIsps, time(-50000));
    const report = analyzeOfficeSnapshot(buildOfficeScanSnapshot(current, time()), buildOfficeScanSnapshot(prior, time()));
    assert.equal(report.comparison?.compatible, expected, 'fixture must establish the server comparison outcome');
    assert.equal(baselineCompatible(current, prior), expected, JSON.stringify([currentIsps, priorIsps]));
  }
});

test('all four advanced desks require the fresh advanced worker capability and derive only their own jobs', () => {
  for (const role of ['data-science', 'conversion', 'ai-visibility', 'maps-onebox'] as const) {
    const records = [order('this-role', { specialist: role, status: 'RUNNING', currentStep: 'COMPUTE' }), order('other-role', { specialist: 'gbp', status: 'RUNNING' })];
    const input = { orders: records, worker: { ...worker, supportsAdvancedSpecialists: true }, loaded: true, canAnalyze: true, role, now: NOW };
    const view = deriveOfficePresentation(input);
    assert.equal(view.workingCount, 1); assert.equal(view.currentOrderId, 'this-role'); assert.equal(view.analystState, 'working');
    assert.equal(deriveOfficePresentation({ ...input, worker: { ...worker, supportsAdvancedSpecialists: false } }).analystState, 'offline');
    assert.equal(deriveOfficePresentation({ ...input, now: NOW + 90000 }).analystState, 'offline');
  }
});

test('report selection requires one explicit client anchor and confirmation for chosen Google properties', () => {
  const base = { scanId: 'scan-a', from: '2026-11-01', to: '2026-11-30', confirmSources: false };
  assert.equal(selectionError(base), null);
  assert.match(selectionError({ ...base, profileId: 'p', locationId: 'l' }), /one saved scan/);
  assert.match(selectionError({ ...base, from: '2026-12-01' }), /valid reporting period/);
  assert.match(selectionError({ ...base, gscSiteUrl: 'sc-domain:client.example' }), /Confirm/);
  assert.equal(selectionError({ ...base, gscSiteUrl: 'sc-domain:client.example', confirmSources: true }), null);
  assert.match(selectionError({ ...base, pageUrl: 'javascript:alert(1)' }), /HTTP or HTTPS/);
  assert.match(selectionError({ ...base, pageUrl: 'https://user:secret@example.com/' }), /login information/);
  assert.equal(selectionError({ ...base, pageUrl: 'https://example.com/contact?utm_source=google#team' }), null, 'the collector ignores query strings and fragments');
});

test('page scope preview uses collector hostname and path normalization while preserving meaningful path case', () => {
  assert.equal(pageScope('https://WWW.Example.com/Contact/?utm_source=google#team'), 'example.com/Contact');
  assert.equal(pageScope('http://example.com/Contact'), 'example.com/Contact');
  assert.equal(pageScope('https://example.com/?tracking=1#top'), 'example.com/');
  assert.equal(pageScope('https://blog.example.com/contact'), 'blog.example.com/contact');
  assert.notEqual(pageScope('https://example.com/Contact'), pageScope('https://example.com/contact'));
  for (const value of ['', 'example.com/contact', 'javascript:alert(1)', 'https://user:secret@example.com/contact']) assert.equal(pageScope(value), null);
});

const draft: OfficeSpecialistDraft = { id: 'draft-a', kind: 'review_reply', title: 'Reply to a review', text: 'Thank you for your review.', note: 'Please check the wording.', sourceIds: ['reviews'],
  destination: { profileId: 'profile-a', locationId: 'locations/a', label: 'Client A · Main Street', reviewId: 'reviews/a' }, href: '/profiles?profile=profile-a', originalText: null };
function actionHarness(patch: Record<string, unknown> = {}) {
  const requests: { url: string; init: RequestInit; resolve: (value: unknown) => void; reject: (error: Error) => void }[] = [];
  const state = { busy: false, uncertain: false, succeeded: false, confirmed: true, message: '', refreshed: 0 };
  const context = { confirmed: true, canApprove: true, blocked: false, busy: false, submitLock: { current: false }, text: 'Reviewed exact text',
    request: { current: null }, draft, order: { id: 'order-a' }, mounted: { current: true }, crypto: { randomUUID },
    setBusy(value: boolean) { state.busy = value; }, setMessage(value: string) { state.message = value; }, setUncertain(value: boolean) { state.uncertain = value; },
    setConfirmed(value: boolean) { state.confirmed = value; }, setSucceeded(value: boolean) { state.succeeded = value; }, onActionChanged() { state.refreshed++; },
    fetch(url: string, init: RequestInit) { return new Promise((resolve, reject) => requests.push({ url, init, resolve, reject })); }, ...patch };
  return { requests, state, publish: callback(publishCode, context) };
}
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('publication cannot start without explicit approval or while the draft is blocked', async () => {
  for (const patch of [{ confirmed: false }, { canApprove: false }, { blocked: true }, { text: '   ' }]) {
    const h = actionHarness(patch); await h.publish({ preventDefault() {} }); assert.equal(h.requests.length, 0);
  }
});

test('one approval submits the edited text and saved draft reference once, then records the server outcome', async () => {
  const h = actionHarness();
  const pending = h.publish({ preventDefault() {} });
  await h.publish({ preventDefault() {} });
  assert.equal(h.requests.length, 1, 'the synchronous submit lock prevents duplicate clicks');
  assert.equal(h.requests[0].url, '/api/office/order-a/actions');
  const body = JSON.parse(String(h.requests[0].init.body));
  assert.deepEqual(Object.keys(body).sort(), ['confirm', 'draftId', 'requestKey', 'text']);
  assert.equal(body.confirm, true); assert.equal(body.draftId, draft.id); assert.equal(body.text, 'Reviewed exact text');
  h.requests[0].resolve(reply(200, { action: { status: 'SUCCEEDED', message: 'Saved for review in Google profiles.' } }));
  await pending;
  assert.equal(h.state.succeeded, true); assert.equal(h.state.confirmed, false);
  assert.equal(h.state.message, 'Saved for review in Google profiles.'); assert.equal(h.state.refreshed, 1);
});

test('ambiguous publication outcomes are held for checking and never trigger an automatic second request', async () => {
  for (const mode of ['network', 'unknown', 'pending'] as const) {
    const h = actionHarness(), pending = h.publish({ preventDefault() {} });
    if (mode === 'network') h.requests[0].reject(new Error('Lost response'));
    else h.requests[0].resolve(reply(mode === 'unknown' ? 409 : 202, { error: mode === 'unknown' ? 'Check Google before acting again.' : undefined,
      action: { status: mode === 'unknown' ? 'UNKNOWN' : 'RUNNING', message: 'Check the saved status.' } }));
    await pending;
    assert.equal(h.requests.length, 1); assert.equal(h.state.uncertain, true); assert.equal(h.state.confirmed, false); assert.equal(h.state.refreshed, 1);
  }
});

const styleNames = new Proxy({}, { get: (_target, name) => String(name) });
const safeHrefNode = source.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []).find(node => ts.isIdentifier(node.name) && node.name.text === 'safeHref')!;
const safeHref = callback(safeHrefNode.initializer!.getText(source), {});
const Icon = () => null;
const DraftReview = callback(draftFunction.getText(source), { useEffect, useId, useRef, useState, safeHref, styles: styleNames, ShieldCheck: Icon, Loader2: Icon, ExternalLink: Icon, Check: Icon });

function reportingForm(pageUrl: string, providers = { gsc: true, ga: true }) {
  const values = ['scan', 'scan-a', '2026-11-01', '2026-11-30', providers.gsc ? 'sc-domain:example.com' : '', providers.ga ? 'properties/123' : '', pageUrl, false, '', ''];
  let next = 0;
  const Workspace = callback(topFunction('OfficeSpecialistWorkspace').getText(source), {
    useEffect, useId, useRef, useState: (initial: unknown) => useState(values[next++] ?? initial),
    officeListingKey, officeSpecialistLabel, officeSpecialistScanEligible: scanEligible, officeSpecialistBaselineCompatible: baselineCompatible,
    officeReportingSelectionError: selectionError, officeReportingPageScope: pageScope, styles: styleNames,
    INTRO: { reporting: 'Build a client update.' }, dateOnly: (value: string) => value,
    RefreshCw: Icon, ShieldCheck: Icon, Loader2: Icon, ArrowRight: Icon,
  });
  return renderToStaticMarkup(createElement(Workspace, {
    specialist: 'reporting', scans: [{ id: 'scan-a', targetBusiness: 'Example', keyword: 'plumber', createdAt: time() }], listings: [],
    sources: { google: { connected: true, sites: [{ id: 'sc-domain:example.com', label: 'Example Search' }], properties: [{ id: 'properties/123', label: 'Example Analytics' }] }, defaultPeriod: { from: '2026-11-01', to: '2026-11-30' } },
    loading: false, error: '', actionError: '', canAnalyze: true, workerReady: true, submitting: false, onRefresh() {}, async onAssign() { return true; },
  }));
}

test('reporting form explains the normalized source scope before an unchecked account confirmation', () => {
  const html = reportingForm('https://www.example.com/Contact/?utm_source=google#team');
  const note = html.match(/<p class="scopeNote"[^>]*>([\s\S]*?)<\/p>/)![1];
  assert.match(html, /Landing-page URL/); assert.doesNotMatch(html, /Exact page URL/);
  assert.match(note, /Normalized page scope: example\.com\/Contact/);
  assert.doesNotMatch(note, /utm_source|#team/);
  assert.match(note, /Query strings and fragments are ignored/);
  assert.match(note, /GA4 includes query-string variants/);
  assert.match(note, /path matching is case-sensitive/);
  assert.match(note, /Search Console matches HTTP and HTTPS page URLs without query strings/);
  assert.ok(html.indexOf('Normalized page scope:') < html.indexOf('I confirm'));
  assert.doesNotMatch(html.match(/<input[^>]*type="checkbox"[^>]*>/)![0], /checked|disabled/);
  assert.match(html, /type="submit"[^>]*disabled=""/);
});

test('whole-property confirmation identifies web/app scope and invalid URLs cannot be confirmed', () => {
  const whole = reportingForm('');
  assert.match(whole, /Whole-property scope: all traffic/); assert.match(whole, /GA4 can include both website and app traffic/);
  assert.doesNotMatch(whole, /all pages in each/);
  const onlyGsc = reportingForm('https://example.com/contact', { gsc: true, ga: false });
  assert.match(onlyGsc, /Search Console matches/); assert.doesNotMatch(onlyGsc, /GA4 includes query-string/);
  const invalid = reportingForm('javascript:alert(1)');
  assert.match(invalid, /without login information to preview the scope/);
  assert.match(invalid.match(/<input[^>]*type="checkbox"[^>]*>/)![0], /disabled=""/);
  assert.doesNotMatch(invalid, /Normalized page scope:/);
});

test('draft review displays the exact destination and starts with a disabled publish control', () => {
  const html = renderToStaticMarkup(createElement(DraftReview, { order: { id: 'order-a' }, draft, canApprove: true, onActionChanged() {} }));
  assert.match(html, /Client A · Main Street/); assert.match(html, /Profile: .*profile-a/); assert.match(html, /Listing: .*locations\/a/); assert.match(html, /Review: .*reviews\/a/);
  assert.match(html, /type="submit"[^>]*disabled=""[^>]*>Publish review reply/);
  assert.doesNotMatch(html, /type="checkbox"[^>]*checked/);
});

test('every saved action state disables duplicate publication after reload without claiming live publication', () => {
  for (const status of ['SUCCEEDED', 'RUNNING', 'UNKNOWN', 'FAILED']) {
    const html = renderToStaticMarkup(createElement(DraftReview, { order: { id: 'order-a', actions: [{ id: 'action-a', draftId: draft.id, status, message: 'Recorded provider outcome.' }] }, draft, canApprove: true, onActionChanged() {} }));
    assert.doesNotMatch(html, /type="submit"/); assert.match(html, /Recorded provider outcome/); assert.doesNotMatch(html, />Published</);
    if (status === 'SUCCEEDED') assert.match(html, /Approval recorded/);
  }
});
