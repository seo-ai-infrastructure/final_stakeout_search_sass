import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import * as plans from '../packages/core/gbpPlans';
import { accountBrand, startingBrand, stock } from '../apps/nextjs/private-studio/brand.mjs';

const agency = { name: 'Example Agency', logo: '', color: '#112233' };
const saved = { name: 'Saved Here', logo: '', color: '#445566' };

test('a client sees the account’s brand, never one saved in their browser', () => {
  assert.deepEqual(startingBrand({ shared: true, brand: agency }, saved), agency);
  assert.deepEqual(startingBrand({ shared: true, brand: null }, saved), stock);
  assert.deepEqual(accountBrand({ brand: { name: 'Example Agency', logo: '', color: null } }), { ...agency, color: stock.color });
});

test('branding saved in the browser is used only while the plan includes white label', () => {
  assert.deepEqual(startingBrand({ whiteLabel: true, brand: null }, saved), saved);
  assert.deepEqual(startingBrand({ whiteLabel: true, brand: agency }, saved), saved);
  assert.deepEqual(startingBrand({ whiteLabel: false, brand: null }, saved), stock);
  assert.deepEqual(startingBrand({ whiteLabel: true, brand: agency }, stock), agency);
  assert.deepEqual(startingBrand({ whiteLabel: true, brand: agency }, null), agency);
});

function rules(sub: object | null, role = 'USER') {
  const source = readFileSync(join(__dirname, '../packages/core/brandInForce.ts'), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const deps: Record<string, unknown> = {
    './gbpPlans': plans,
    '@stakeout/db': { db: { gbpSub: { findUnique: async () => sub }, user: { findUnique: async () => ({ role }) } } },
  };
  const mod = { exports: {} as typeof import('../packages/core/brandInForce') };
  new Function('require', 'module', 'exports', js)((id: string) => deps[id], mod, mod.exports);
  return mod.exports;
}
const own = { domain: 'x.brand.invalid', userId: 'u', name: 'Example Agency', accent: null, hasLogo: false, updatedAt: '', self: true };

test('white label comes with Agency, Scale and Agency Max, and not with Scout or no plan', async () => {
  for (const [accountPlan, status, yes] of [
    ['P_AGENCY', 'active', true], ['P_SCALE', 'active', true], ['P_MAX', 'trialing', true],
    ['P_SCOUT', 'active', false], ['P_AGENCY', 'canceled', false],
  ] as const) {
    const r = rules({ accountPlan, status, subscriptionId: 'sub' });
    assert.equal(await r.hasWhiteLabel('u', own), yes, accountPlan + ' ' + status);
    assert.equal(Boolean(await r.brandInForce(own)), yes, accountPlan + ' ' + status);
  }
  assert.equal(await rules(null).hasWhiteLabel('u', null), false);
  assert.equal(await rules(null).hasWhiteLabel('u', { ...own, self: undefined }), true, 'a brand we set up by hand');
  assert.equal(await rules(null, 'ADMIN').hasWhiteLabel('u', null), true);
});
