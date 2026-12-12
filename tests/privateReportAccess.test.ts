import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPrivateReportViewer,
  privateReportConfiguration,
  privateReportResponse,
  type PrivateReportDependencies,
} from '../apps/nextjs/src/lib/privateReportAccess';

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

test('configuration fails closed unless both server-side identifiers are present', () => {
  assert.equal(privateReportConfiguration({}), null);
  assert.equal(privateReportConfiguration({ PRIVATE_REPORT_OWNER_ID: 'owner' }), null);
  assert.equal(privateReportConfiguration({ PRIVATE_REPORT_OWNER_ID: 'owner', PRIVATE_REPORT_SCAN_ID: '../scan' }), null);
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

test('agent context, different scans and disabled configuration fail before identity or data access', async () => {
  for (const override of [{ agent: true }, { scanId: 'other-scan' }, { config: null }]) {
    const { deps, calls } = setup({ ...override, getViewer: async () => { throw new Error('identity must not be loaded'); } });
    const response = await privateReportResponse(deps);
    assert.equal(response.status, 404);
    assert.deepEqual(calls, []);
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
