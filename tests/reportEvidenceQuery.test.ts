import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { reportEvidenceQuery } from '../apps/nextjs/src/lib/reportEvidenceQuery';

test('point deep links select the supplied point and open only the explicit evidence tab', () => {
  const pin = 'cm4abcde000001xyz123456789';
  assert.deepEqual(reportEvidenceQuery({ pin, tab: 'evidence' }), { initialPin: pin, initialTab: 'evidence' });
  assert.deepEqual(reportEvidenceQuery({ pin, tab: 'ai' }), { initialPin: pin, initialTab: 'overview' });
  assert.deepEqual(reportEvidenceQuery(), { initialPin: null, initialTab: 'overview' });
});

test('malformed and duplicate point queries fall back without granting another route or tab', () => {
  for (const pin of ['', '../other-scan', 'x?scan=another', '<script>', 'point with spaces', 'x'.repeat(129), ['point', 'other']]) {
    assert.deepEqual(reportEvidenceQuery({ pin, tab: 'evidence', scan: 'foreign' }), { initialPin: null, initialTab: 'evidence' });
  }
  assert.deepEqual(reportEvidenceQuery({ pin: 'valid-point_1', tab: ['evidence', 'overview'] }), { initialPin: 'valid-point_1', initialTab: 'overview' });
  assert.deepEqual(Object.keys(reportEvidenceQuery({ pin: 'foreign-point', scan: 'other', token: 'other', shared: 'true' })).sort(), ['initialPin', 'initialTab']);
});

test('both page entry points retain their route identifier and pass the same validated evidence options', async () => {
  for (const shared of [false, true]) {
    const path = shared ? 'src/app/share/[scanId]/page.tsx' : 'src/app/(dashboard)/scans/[scanId]/page.tsx';
    const filename = join(__dirname, '../apps/nextjs', path);
    const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }, fileName: filename,
    }).outputText;
    const loaded = { exports: {} as { default?: (input: unknown) => Promise<{ props: Record<string, unknown> }> } };
    let optedIn = false;
    const dependencies: Record<string, unknown> = {
      'react/jsx-runtime': { jsx: (type: unknown, props: unknown) => ({ type, props }) },
      '@/components/GeoGridDashboard': { GeoGridDashboard: () => null },
      '@/lib/reportEvidenceQuery': { reportEvidenceQuery },
      '@/lib/auth': { getSignedInUser: async () => { throw new Error('Private preview is not configured in this route-options test'); } },
      '@/lib/acting': { isAgent: () => false },
      '@/lib/privateReportAccess': { privateReportConfiguration: () => null },
      'next/headers': { headers: async () => new Headers() },
      'next/navigation': { redirect: (path: string) => { throw new Error(path); } },
      '@stakeout/core/brandHost': { hostOf: () => 'example.org' }, '@/lib/brandShare': {}, '@/lib/sharePreview': {}, '@stakeout/core/clients': {},
      '@/lib/chromeShare': { chromeShare: async () => optedIn ? { scanId: 'current', ownerId: 'owner' } : null },
      '@stakeout/db': { db: { gridPin: { findFirst: async ({ where }: any) => {
        assert.equal(where.scanId, 'current');
        assert.equal(where.status, 'COMPLETED');
        return where.id === 'point-2' ? { rowIdx: 0, colIdx: 1 } : null;
      } } } },
    };
    new Function('require', 'module', 'exports', output)((id: string) => {
      if (!Object.hasOwn(dependencies, id)) throw new Error('Unstubbed dependency: ' + id);
      return dependencies[id];
    }, loaded, loaded.exports);
    const view = await loaded.exports.default!({ params: Promise.resolve({ scanId: 'authorized-route' }), searchParams: Promise.resolve({ pin: 'point-2', tab: 'evidence', scanId: 'foreign-route', shared: String(!shared) }) });
    assert.equal(view.props.identifier, 'authorized-route');
    assert.equal(Boolean(view.props.shared), shared);
    assert.equal(view.props.initialPin, 'point-2');
    assert.equal(view.props.initialTab, 'evidence');
    if (shared) {
      optedIn = true;
      const open = (query: Record<string, string>) => loaded.exports.default!({
        params: Promise.resolve({ scanId: 'authorized-route' }), searchParams: Promise.resolve(query),
      });
      await assert.rejects(open({}), { message: '/share/authorized-route/report-v2' });
      await assert.rejects(open({ pin: 'point-2' }), { message: '/share/authorized-route/report-v2#recording/R1C2' });
      await assert.rejects(open({ pin: 'foreign', tab: 'evidence' }), { message: '/share/authorized-route/report-v2#evidence' });
      assert.equal((await open({ classic: '1' })).props.identifier, 'authorized-route');
    }
  }
});

test('the dashboard accepts only point IDs in the fetched scan and falls back for foreign points', () => {
  // Exercise the production selection callback, including its existing scan-membership check.
  const source = ts.createSourceFile('GeoGridDashboard.tsx', readFileSync(join(__dirname, '../apps/nextjs/src/components/GeoGridDashboard.tsx'), 'utf8'), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  let callback: ts.ArrowFunction | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'select' && node.arguments[0] && ts.isArrowFunction(node.arguments[0]) && node.arguments[0].getText(source).includes('d.pins?.some')) callback = node.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(callback, 'the loaded report must validate point membership');
  const output = ts.transpileModule('const choose = ' + callback.getText(source), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const pins = [{ id: 'center', rowIdx: 1, colIdx: 1 }, { id: 'edge', rowIdx: 0, colIdx: 0 }];
  const choose = new Function('d', output + '; return choose;')({ gridSize: 3, pins });
  assert.equal(choose('edge'), 'edge');
  assert.equal(choose('foreign-point'), 'center');
  assert.equal(choose(null), 'center');
  const empty = new Function('d', output + '; return choose;')({ gridSize: 3, pins: [] });
  assert.equal(empty('foreign-point'), null);
});
