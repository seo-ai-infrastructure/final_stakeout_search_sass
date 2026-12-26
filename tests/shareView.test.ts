import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import * as access from '../apps/nextjs/src/lib/privateReportAccess';
import { previewHead } from '../apps/nextjs/src/lib/sharePreview';

type View = typeof import('../apps/nextjs/src/lib/shareView');

function setup(options: { branded?: boolean; offered?: boolean } = {}) {
  const rows = new Map<string, string>();
  const source = readFileSync(join(__dirname, '../apps/nextjs/src/lib/shareView.ts'), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const deps: Record<string, unknown> = {
    'server-only': {},
    './brandShare': { ownerBrand: async () => (options.branded ? { name: 'Agency' } : null) },
    './privateReportAccess': { ...access, customerStudioEnabled: () => options.offered !== false },
    '@stakeout/db': { db: { kept: {
      findUnique: async ({ where }: any) => (rows.has(where.scope_key.key) ? { value: rows.get(where.scope_key.key) } : null),
      upsert: async ({ where, update }: any) => void rows.set(where.scope_key.key, update.value),
      createMany: async ({ data }: any) => data.forEach((d: any) => rows.has(d.key) || rows.set(d.key, d.value)),
    } } },
  };
  const mod = { exports: {} as View };
  new Function('require', 'module', 'exports', js)((id: string) => {
    if (!Object.hasOwn(deps, id)) throw Error('Unexpected dependency ' + id);
    return deps[id];
  }, mod, mod.exports);
  return { ...mod.exports, rows };
}
const scan = { id: 'scan', userId: 'owner', targetType: 'mobile_chrome', shareToken: null as string | null };

test('a new link opens Reporting 2.0; one already sent keeps opening the classic report', async () => {
  const x = setup();
  assert.equal(await x.shareViewOf(scan), 'classic');
  await x.startShareView({ ...scan, shareToken: 'sent-before' });
  assert.equal(await x.shareViewOf(scan), 'classic');
  await x.startShareView(scan);
  assert.equal(await x.shareViewOf(scan), 'v2');
});

test('the owner’s choice is kept, also when the link is turned off and made again', async () => {
  const x = setup();
  await x.startShareView(scan);
  await x.setShareView('scan', 'classic');
  await x.startShareView(scan);
  assert.equal(await x.shareViewOf(scan), 'classic');
  await x.setShareView('scan', 'v2');
  assert.equal(await x.shareViewOf(scan), 'v2');
});

test('Maps scans, white-label accounts and accounts without Reporting 2.0 have only the classic link', async () => {
  for (const [options, s] of [[{}, { ...scan, targetType: 'mobile_maps' }], [{ branded: true }, scan], [{ offered: false }, scan]] as const) {
    const x = setup(options);
    await x.startShareView(s);
    assert.equal(x.rows.size, 0);
    assert.equal(await x.shareViewOf(s), null);
  }
});

test('a pasted 2.0 link previews with the business, and a name cannot add markup', () => {
  const head = previewHead({ targetBusiness: 'A "<script>" & Co', keyword: 'example search', city: 'Town', stateCode: 'FL', totalPins: 25, network: 'mobile' }, null);
  assert.match(head, /og:title/);
  assert.match(head, /example search/);
  assert.doesNotMatch(head, /<script|"<|" &/);
});
