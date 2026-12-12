import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import {
  isPrivateReportViewer,
  privateReportConfiguration,
  privateReportIndexResponse,
  privateReportResponse,
  type PrivateReportDependencies,
} from '../apps/nextjs/src/lib/privateReportAccess';
import * as index from '../apps/nextjs/src/lib/private-reports/privateChromeIndex';

const config = { ownerId: 'test-owner', scanId: 'test-scan' };

function setup(overrides: Partial<PrivateReportDependencies> = {}) {
  const calls: string[] = [];
  const deps: PrivateReportDependencies = {
    config, scanId: config.scanId, agent: false,
    getViewer: async () => ({ id: config.ownerId, role: 'ADMIN' }),
    ownsScan: async () => { calls.push('ownership'); return true; },
    render: async (_scope, nonce) => { calls.push('render'); return `<html><script nonce="${nonce}">/* private content */</script></html>`; },
    ...overrides,
  };
  return { deps, calls };
}

function assertPrivate(response: Response) {
  assert.match(response.headers.get('cache-control') ?? '', /private, no-store/);
  assert.equal(response.headers.get('vary'), 'Cookie');
  assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
  assert.match(response.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
}

test('configuration requires the individual owner; the optional legacy scan is only a shortcut', () => {
  assert.equal(privateReportConfiguration({}), null);
  assert.equal(privateReportConfiguration({ PRIVATE_REPORT_OWNER_ID: '../owner' }), null);
  assert.deepEqual(privateReportConfiguration({ PRIVATE_REPORT_OWNER_ID: 'owner' }), { ownerId: 'owner' });
  assert.deepEqual(privateReportConfiguration({ PRIVATE_REPORT_OWNER_ID: 'owner', PRIVATE_REPORT_SCAN_ID: '../scan' }), { ownerId: 'owner' });
  assert.deepEqual(privateReportConfiguration({ PRIVATE_REPORT_OWNER_ID: ' test-owner ', PRIVATE_REPORT_SCAN_ID: 'test-scan' }), config);
});

test('only the exact human account can view the configured report', async () => {
  const { deps, calls } = setup();
  const response = await privateReportResponse(deps);
  assert.equal(response.status, 200);
  assert.deepEqual(calls, ['ownership', 'render']);
  assertPrivate(response);
  const body = await response.text();
  const nonce = body.match(/nonce="([^"]+)"/)?.[1];
  assert.ok(nonce);
  assert.ok(response.headers.get('content-security-policy')?.includes(`'nonce-${nonce}'`));
});

test('other admins, team members, and blocked owners cannot trigger data loading', async () => {
  for (const viewer of [
    { id: 'another-admin', role: 'ADMIN' },
    { id: 'team-member', role: 'USER', teamOf: config.ownerId },
    { id: config.ownerId, role: 'BLOCKED' },
  ]) {
    const { deps, calls } = setup({ getViewer: async () => viewer });
    const response = await privateReportResponse(deps);
    assert.equal(response.status, 404);
    assert.deepEqual(calls, []);
    assertPrivate(response);
    assert.equal(await response.text(), 'Not found');
  }
});

test('agent context, invalid scan identifiers and disabled configuration fail before identity or data access', async () => {
  for (const override of [{ agent: true }, { scanId: '../other-scan' }, { scanId: '' }, { scanId: 'x'.repeat(129) }, { config: null }]) {
    const { deps, calls } = setup({ ...override, getViewer: async () => { throw new Error('identity must not be loaded'); } });
    const response = await privateReportResponse(deps);
    assert.equal(response.status, 404);
    assert.deepEqual(calls, []);
    assertPrivate(response);
  }
});

test('multiple requested scans use current owner authorization rather than the legacy seed', async () => {
  for (const scanId of ['test-scan', 'new-owned-scan', 'another-owned-scan']) {
    const scopes: unknown[] = [];
    const { deps } = setup({
      scanId,
      ownsScan: async scope => { scopes.push(scope); return true; },
      render: async scope => { scopes.push(scope); return '<html>Allowed</html>'; },
    });
    const response = await privateReportResponse(deps);
    assert.equal(response.status, 200);
    assert.deepEqual(scopes, [{ ownerId: config.ownerId, scanId }, { ownerId: config.ownerId, scanId }]);
    assertPrivate(response);
  }
});

test('missing, invalid and expired sessions return to sign-in without reading the scan', async () => {
  const { deps, calls } = setup({ getViewer: async () => { throw new Error('UNAUTHORIZED'); } });
  const response = await privateReportResponse(deps);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), '/login?next=%2Fscans%2Ftest-scan%2Freport-v2');
  assert.deepEqual(calls, []);
  assertPrivate(response);
  assert.equal(await response.text(), '');
});

test('a deleted or transferred scan cannot load the renderer', async () => {
  let renders = 0;
  const { deps } = setup({ ownsScan: async () => false, render: async () => { renders++; return 'private'; } });
  const response = await privateReportResponse(deps);
  assert.equal(response.status, 404);
  assert.equal(renders, 0);
  assertPrivate(response);
});

test('infrastructure failures return no database details or partial report', async () => {
  for (const override of [
    { getViewer: async () => { throw new Error('database secret'); } },
    { ownsScan: async () => { throw new Error('database secret'); } },
    { render: async () => { throw new Error('private partial report'); } },
  ]) {
    const { deps } = setup(override);
    const response = await privateReportResponse(deps);
    assert.equal(response.status, 503);
    assert.equal(await response.text(), 'Report temporarily unavailable');
    assertPrivate(response);
  }
});

test('the discoverable link follows the same identity rule, never an admin role alone', () => {
  assert.equal(isPrivateReportViewer(config, config.scanId, { id: config.ownerId }, false), true);
  assert.equal(isPrivateReportViewer(config, config.scanId, { id: 'admin', role: 'ADMIN' }, false), false);
  assert.equal(isPrivateReportViewer(config, config.scanId, { id: config.ownerId }, true), false);
});

test('an expired executive-report session returns to the executive view without loading data', async () => {
  const { deps, calls } = setup({
    view: 'executive',
    getViewer: async () => { throw new Error('UNAUTHORIZED'); },
  });
  const response = await privateReportResponse(deps);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), '/login?next=%2Fscans%2Ftest-scan%2Freport-v2%2Fexecutive');
  assert.equal(await response.text(), '');
  assert.deepEqual(calls, []);
  assertPrivate(response);
});

test('the executive renderer runs only after exact identity and current ownership are verified', async () => {
  const events: string[] = [];
  const { deps } = setup({
    view: 'executive',
    getViewer: async () => { events.push('identity'); return { id: config.ownerId, role: 'USER' }; },
    ownsScan: async scope => { assert.deepEqual(scope, config); events.push('ownership'); return true; },
    render: async (scope, nonce) => {
      assert.deepEqual(scope, config);
      assert.match(nonce, /^[A-Za-z0-9+/=]+$/);
      events.push('executive-render');
      return '<html><body>Authorized executive report</body></html>';
    },
  });
  const response = await privateReportResponse(deps);
  assert.equal(response.status, 200);
  assert.deepEqual(events, ['identity', 'ownership', 'executive-render']);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  assertPrivate(response);
});

test('executive mode grants no exception to other users, admins, team members or agents', async () => {
  const scenarios: Partial<PrivateReportDependencies>[] = [
    { getViewer: async () => ({ id: 'other-user', role: 'USER' }) },
    { getViewer: async () => ({ id: 'other-admin', role: 'ADMIN' }) },
    { getViewer: async () => ({ id: 'team-member', role: 'USER', teamOf: config.ownerId }) },
    { getViewer: async () => ({ id: config.ownerId, role: 'BLOCKED' }) },
    { agent: true, getViewer: async () => { throw new Error('Agent identity must not be read'); } },
  ];
  for (const scenario of scenarios) {
    const { deps, calls } = setup({ view: 'executive', ...scenario });
    const response = await privateReportResponse(deps);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), 'Not found');
    assert.deepEqual(calls, []);
    assertPrivate(response);
  }
});

test('an executive report for a deleted or transferred scan cannot invoke its data renderer', async () => {
  const events: string[] = [];
  const { deps } = setup({
    view: 'executive',
    ownsScan: async () => { events.push('ownership'); return false; },
    render: async () => { events.push('private-data'); return 'Must not be loaded'; },
  });
  const response = await privateReportResponse(deps);
  assert.equal(response.status, 404);
  assert.deepEqual(events, ['ownership']);
  assertPrivate(response);
});

test('view selection is a closed suffix and cannot supply a redirect URL or query', async () => {
  for (const unsafe of ['https://external.invalid', '//external.invalid', '/executive', 'executive?next=https://external.invalid', '../executive']) {
    const { deps, calls } = setup({
      view: unsafe as PrivateReportDependencies['view'],
      getViewer: async () => { throw new Error('UNAUTHORIZED'); },
    });
    const response = await privateReportResponse(deps);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), '/login?next=%2Fscans%2Ftest-scan%2Freport-v2');
    assert.deepEqual(calls, []);
    assertPrivate(response);
  }
});

test('private workspace reads its scan list only for the exact individual owner', async () => {
  for (const viewer of [{ id: 'other-admin', role: 'ADMIN' }, { id: 'team-member' }, { id: config.ownerId, role: 'BLOCKED' }]) {
    let loaded = false;
    const response = await privateReportIndexResponse({
      config, agent: false, getViewer: async () => viewer,
      render: async () => { loaded = true; return 'private'; },
    });
    assert.equal(response.status, 404);
    assert.equal(loaded, false);
    assertPrivate(response);
  }
  for (const disabled of [{ config: null, agent: false }, { config, agent: true }]) {
    const response = await privateReportIndexResponse({
      ...disabled, getViewer: async () => { throw new Error('Identity must not be read'); },
      render: async () => { throw new Error('Data must not be read'); },
    });
    assert.equal(response.status, 404);
    assertPrivate(response);
  }
  const scopes: unknown[] = [];
  const allowed = await privateReportIndexResponse({
    config, agent: false, getViewer: async () => ({ id: config.ownerId }),
    render: async scope => { scopes.push(scope); return '<html>Private index</html>'; },
  });
  assert.equal(allowed.status, 200);
  assert.deepEqual(scopes, [{ ownerId: config.ownerId }]);
  assertPrivate(allowed);
  assert.match(allowed.headers.get('content-security-policy') ?? '', /form-action 'self'/);
});

test('private workspace session and failure paths expose no scan details', async () => {
  let loaded = false;
  const signedOut = await privateReportIndexResponse({
    config, agent: false, getViewer: async () => { throw new Error('UNAUTHORIZED'); },
    render: async () => { loaded = true; return 'must not load'; },
  });
  assert.equal(signedOut.status, 307);
  assert.equal(signedOut.headers.get('location'), '/login?next=%2Fprivate%2Fchrome-reports');
  assert.equal(loaded, false);
  assertPrivate(signedOut);
  const unavailable = await privateReportIndexResponse({
    config, agent: false, getViewer: async () => ({ id: config.ownerId }),
    render: async () => { throw new Error('private database details'); },
  });
  assert.equal(unavailable.status, 503);
  assert.equal(await unavailable.text(), 'Report workspace temporarily unavailable');
  assertPrivate(unavailable);
});

const sampleScan: index.PrivateChromeScanRow = {
  id: 'owned-scan', keyword: 'example service', targetBusiness: 'Example Business', city: 'Example City', stateCode: 'EX',
  status: 'COMPLETED', totalPins: 9, completedPins: 9, failedPins: 0, gridSize: 3,
  createdAt: '2020-01-02T18:00:00Z', _count: { pins: 9 },
};

test('workspace search and pagination keep the fixed account and Chrome surface constraints', () => {
  for (const status of ['all', 'ready', 'active', 'attention', 'other']) {
    const query = index.privateChromeIndexQuery(new URL('https://example.test/private/chrome-reports?q=Example&status=' + status + '&userId=other&targetType=mobile_maps&page=999999999'));
    const where = index.privateChromeIndexWhere(config.ownerId, query);
    assert.equal(where.userId, config.ownerId);
    assert.equal(where.targetType, 'mobile_chrome');
    assert.equal(query.page, 10000);
    assert.ok(!index.privateChromeIndexUrl(query).includes('userId'));
    assert.ok(!index.privateChromeIndexUrl(query).includes('targetType'));
  }
  for (const page of ['0', '-1', 'NaN', '2.5']) assert.equal(index.privateChromeIndexQuery(new URL('https://example.test/?page=' + page)).page, 1);
  assert.equal(index.privateChromeIndexQuery(new URL('https://example.test/?q=' + 'x'.repeat(500))).query.length, 120);
});

test('terminal previews require saved locations; running and zero-pin scans get useful status pages', () => {
  for (const status of ['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELED', 'CANCELLED']) {
    assert.equal(index.privateChromePreviewAvailable({ ...sampleScan, status }), true);
    assert.equal(index.privateChromePreviewAvailable({ ...sampleScan, status, _count: { pins: 0 } }), false);
  }
  assert.equal(index.privateChromePreviewAvailable({ ...sampleScan, status: 'RUNNING' }), false);
  const pending = index.renderPrivateChromePending({ ...sampleScan, status: 'RUNNING', completedPins: 2 }, 'executive');
  assert.match(pending, /http-equiv="refresh" content="20"/);
  assert.match(pending, /\/scans\/owned-scan\/report-v2\/executive/);
  assert.match(pending, /Your capture is in progress/);
  const empty = index.renderPrivateChromePending({ ...sampleScan, status: 'FAILED', _count: { pins: 0 }, completedPins: 0 });
  assert.doesNotMatch(empty, /http-equiv="refresh"/);
  assert.match(empty, /No saved locations to report/);
});

test('workspace names and search text cannot inject HTML or external actions', () => {
  const attack = '\"><script src="https://evil.invalid/steal">alert(1)</script>';
  const html = index.renderPrivateChromeIndex({
    scans: [{ ...sampleScan, targetBusiness: attack, keyword: attack, city: attack }], total: 1,
    query: { query: attack, filter: 'all', page: 1 }, logoDataUrl: 'https://evil.invalid/image',
  });
  assert.doesNotMatch(html, /<script|src="https:\/\/evil|action="https:/);
  assert.match(html, /&lt;script/);
  assert.match(html, /action="\/private\/chrome-reports"/);
  assert.match(html, /href="\/scans\/owned-scan\/report-v2"/);
  assert.match(html, /PRIVATE TO YOU/);
  assert.match(html, /href="\/new-scan"/);
});

test('both private report routes enforce owner plus Chrome before rendering any scan data', async () => {
  for (const executive of [false, true]) {
    const file = join(__dirname, '../apps/nextjs/src/app/(dashboard)/scans/[scanId]/report-v2', executive ? 'executive/route.ts' : 'route.ts');
    const output = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }, fileName: file,
    }).outputText;
    for (const scenario of ['owned-chrome', 'foreign-owner', 'wrong-surface', 'running']) {
      const queries: unknown[] = [];
      let rendered = 0;
      const module = { exports: {} as { GET: (request: Request, context: { params: Promise<{ scanId: string }> }) => Promise<Response> } };
      const dependencies: Record<string, unknown> = {
        '@stakeout/db': { db: { gridScan: { findFirst: async ({ where }: { where: unknown }) => {
          queries.push(where);
          return scenario === 'foreign-owner' || scenario === 'wrong-surface' ? null : { ...sampleScan, status: scenario === 'running' ? 'RUNNING' : 'COMPLETED' };
        } } } },
        '@/lib/auth': { getSignedInUser: async () => ({ id: config.ownerId }) },
        '@/lib/acting': { isAgent: () => false },
        '@/lib/privateReportAccess': { privateReportConfiguration: () => config, privateReportResponse },
        '@/lib/private-reports/privateChromeIndex': index,
        '@/lib/private-reports/renderChromeReport': { renderPrivateChromeReport: async () => { rendered++; return 'authorized private report'; } },
        '@/lib/private-reports/renderExecutiveReport': { renderPrivateExecutiveReport: async () => { rendered++; return 'authorized executive report'; } },
      };
      new Function('require', 'module', 'exports', output)((id: string) => {
        if (!Object.hasOwn(dependencies, id)) throw new Error('Unstubbed dependency: ' + id);
        return dependencies[id];
      }, module, module.exports);
      const response = await module.exports.GET(new Request('https://example.test/scans/owned-scan/report-v2'), { params: Promise.resolve({ scanId: 'owned-scan' }) });
      assert.deepEqual(queries, [{ id: 'owned-scan', userId: config.ownerId, targetType: 'mobile_chrome' }]);
      assert.equal(response.status, scenario === 'foreign-owner' || scenario === 'wrong-surface' ? 404 : 200);
      assert.equal(rendered, scenario === 'owned-chrome' ? 1 : 0);
      assertPrivate(response);
    }
  }
});
