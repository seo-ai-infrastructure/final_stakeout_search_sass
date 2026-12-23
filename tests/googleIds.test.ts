import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as conversation from '../packages/core/conversationCapture';
import * as listing from '../packages/core/googleListing';
import * as locations from '../packages/core/locations';
import * as numbers from '../packages/core/scanNumbers';

// packages/core/googleIds.ts as it is, over accounts kept in memory.
type Row = Record<string, any>;
const HOME = { centerLat: 40.75, centerLng: -74.05 }, FAR = { centerLat: 33.45, centerLng: -112.07 };
const day = (n: number) => new Date(Date.UTC(2026, 11, n));
function setup() {
  const users: Row[] = [{ id: 'a', email: 'a@example.com', role: 'AGENCY' }, { id: 'b', email: 'b@example.com', role: 'ADMIN' }, { id: 'x', email: 'x@example.com', role: 'BLOCKED' }];
  const saved: Row[] = [], scans: Row[] = [], pins: Row[] = [], kept: string[] = [];
  const business = (id: string, userId: string, name: string, over: Row = {}) => saved.push({ id, userId, name, kgmid: null, domain: null, centerLabel: 'Saved town', createdAt: day(1), ...HOME, ...over });
  const scan = (id: string, userId: string, targetBusiness: string, over: Row = {}) =>
    scans.push({ id, userId, targetBusiness, targetKgmid: null, targetDomain: null, targetType: 'mobile_chrome', city: 'Town', stateCode: 'NJ', status: 'COMPLETED', arp: 1, atrp: 1, solv: 100, createdAt: day(2), ...HOME, ...over });
  const fits = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([k, want]) => {
      const has = k === 'user' ? users.find((u) => u.id === row.userId) : row[k];
      if (k === 'user') return fits(has as Row, want);
      if (want instanceof Date) return (has as Date).getTime() === want.getTime();
      if (want && typeof want === 'object') return ('in' in want ? want.in.includes(has) : true) && ('not' in want ? has !== want.not : true);
      return has === want;
    });
  const table = (rows: Row[]) => ({
    findMany: async ({ where, distinct }: { where: Row; distinct?: string[] }) => {
      const out = rows.filter((r) => fits(r, where));
      const once = new Set<string>();
      return (distinct ? out.filter((r) => { const k = JSON.stringify(distinct.map((d) => r[d])); return once.has(k) ? false : (once.add(k), true); }) : out)
        .map((r) => ({ ...r, ...(rows === pins ? { scan: { targetBusiness: scans.find((s) => s.id === r.scanId)!.targetBusiness } } : {}) }));
    },
    findFirst: async ({ where }: { where: Row }) => { const r = rows.find((x) => fits(x, where)); return r ? { ...r } : null; },
    findUnique: async ({ where }: { where: Row }) => { const r = rows.find((x) => fits(x, where)); return r ? { ...r } : null; },
    update: async ({ where, data }: { where: Row; data: Row }) => Object.assign(rows.find((x) => fits(x, where))!, data),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => { const hit = rows.filter((r) => fits(r, where)); for (const r of hit) Object.assign(r, data); return { count: hit.length }; },
  });
  const db = {
    savedBusiness: table(saved), gridScan: table(scans), gridPin: table(pins), user: table(users),
    $queryRaw: async (sql: TemplateStringsArray) => {
      assert.match(sql.join('?'), /suggestedId/);
      return pins.filter((p) => p.suggestedId && scans.find((s) => s.id === p.scanId)!.targetKgmid === null).map((p) => ({ scanId: p.scanId, id: p.suggestedId }));
    },
    $executeRaw: async (sql: TemplateStringsArray, ...v: unknown[]) => void (assert.match(sql.join('?'), /INSERT INTO "Kept"/), kept.push(v.join(' '))),
  };
  const deps: Record<string, unknown> = { '@stakeout/db': { db }, './conversationCapture': conversation, './googleListing': listing, './locations': locations, './scanNumbers': numbers };
  const js = ts.transpileModule(readFileSync(new URL('../packages/core/googleIds.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const out: Record<string, any> = {};
  new Function('exports', 'require', js)(out, (name: string) => { assert.ok(name in deps, 'Unexpected import: ' + name); return deps[name]; });
  const ids = out as typeof import('../packages/core/googleIds');
  return { ...ids, business, scan, pins, saved, scans, kept, id: (rows: Row[], key: string) => { const r = rows.find((x) => x.id === key)!; return r.kgmid ?? r.targetKgmid ?? null; } };
}

test('a scan an agent starts by name takes the ID of the saved business, never another account’s', async () => {
  const s = setup();
  s.business('b1', 'a', 'Acme Repair', { kgmid: '/g/main' });
  assert.equal(await s.knownGoogleId('a', 'acme repair', 40.76, -74.05), '/g/main');
  assert.equal(await s.knownGoogleId('b', 'Acme Repair', 40.75, -74.05), null);
});

test('scans made without the ID get it once, and a shop that stood in for the business gives its rank back', async () => {
  const s = setup(), shop = 'Acme Repair - Uptown';
  s.business('b1', 'a', 'Acme Repair', { kgmid: '/g/main' });
  s.business('twice', 'a', 'Acme Repair');
  s.scan('agent', 'a', 'Acme Repair');
  s.scan('elsewhere', 'a', 'Acme Repair', FAR);
  s.scan('talk', 'a', 'Acme Repair', { targetType: conversation.CONVERSATION_SURFACE });
  s.scan('running', 'a', 'Acme Repair', { status: 'RUNNING' });
  const at = day(3), pin = (id: string, scanId: string, topCompetitors: string[], rankFound: number) =>
    s.pins.push({ id, scanId, status: 'COMPLETED', topCompetitors, rankFound, proxyMeta: {}, insights: null, hasAiOverview: false, targetCitedInAi: false, updatedAt: at });
  pin('p1', 'agent', ['Acme Repair', shop], 1);
  pin('p2', 'agent', [shop, 'Other', 'Acme Repair'], 1);
  pin('p3', 'running', [shop, 'Acme Repair'], 1);
  assert.deepEqual(await s.fillKnownIds(), { saved: 1, scans: 2, ranks: 1 });
  assert.deepEqual(['twice', 'b1'].map((k) => s.id(s.saved, k)), ['/g/main', '/g/main']);
  assert.deepEqual(['agent', 'elsewhere', 'talk', 'running'].map((k) => s.id(s.scans, k)), ['/g/main', null, null, '/g/main']);
  assert.deepEqual(s.pins.map((p) => p.rankFound), [1, 3, 1], 'a scan still being searched is settled when it finishes');
  assert.equal(s.pins[1].updatedAt, at, 'the time the phone searched stays');
  assert.equal(s.scans[0].arp, 2);
  assert.match(s.kept[0], /listing:agent .*"was":\{"arp":1,"atrp":1,"solv":100\},"now":\{"arp":2/);
  assert.deepEqual(await s.fillKnownIds(), { saved: 0, scans: 0, ranks: 0 }, 'nothing is left to do the second time');
});

test('the list of businesses without an ID: one line for each, the last scanned first, with an ID Google itself gave', async () => {
  const s = setup();
  s.business('b1', 'a', 'Acme Repair', { centerLabel: 'Default town' });
  s.scan('s1', 'a', 'Acme Repair', { ...FAR, city: 'Phoenix', stateCode: 'AZ', createdAt: day(5), targetDomain: 'acme.example' });
  s.scan('s2', 'a', 'Acme Repair', { ...FAR, city: 'Phoenix', stateCode: 'AZ', createdAt: day(9) });
  s.business('b2', 'b', 'Beta Roofing');
  s.scan('s3', 'b', 'Gamma Dental', { createdAt: day(10) });
  s.scan('s4', 'x', 'Blocked Co', { createdAt: day(11) });
  s.business('known', 'b', 'Delta HVAC', { kgmid: '/g/delta' });
  s.scan('s5', 'b', 'Delta HVAC');
  s.pins.push({ id: 'p', scanId: 's3', suggestedId: '/g/gamma' }, { id: 'q', scanId: 's1', suggestedId: '/g/one' }, { id: 'r', scanId: 's2', suggestedId: '/g/two' });
  assert.deepEqual(await s.missingGoogleIds(), [
    { key: 's3', account: 'b@example.com', name: 'Gamma Dental', place: 'Town, NJ', website: null, saved: false, scans: 1, lastScan: day(10).toISOString(), suggested: { id: '/g/gamma', from: 'ai_answer' } },
    // Two different IDs in Google's answers say nothing.
    { key: 'b1', account: 'a@example.com', name: 'Acme Repair', place: 'Phoenix, AZ', website: 'acme.example', saved: true, scans: 2, lastScan: day(9).toISOString(), suggested: null },
    { key: 'b2', account: 'b@example.com', name: 'Beta Roofing', place: 'Saved town', website: null, saved: true, scans: 0, lastScan: null, suggested: null },
  ]);
});

test('an ID known for the business in another place is offered, not used', async () => {
  const s = setup();
  s.business('b1', 'a', 'Acme Repair');
  s.scan('s1', 'a', 'Acme Repair', { ...FAR, targetKgmid: '/g/far' });
  assert.deepEqual((await s.missingGoogleIds()).map((b) => [b.key, b.suggested]), [['b1', { id: '/g/far', from: 'other_scan' }]]);
  assert.deepEqual(await s.fillKnownIds(), { saved: 0, scans: 0, ranks: 0 });
});

test('giving a business its ID puts it on that business and its scans only', async () => {
  const s = setup();
  s.business('b1', 'a', 'Acme Repair');
  s.scan('s1', 'a', 'Acme Repair, LLC');
  s.scan('s2', 'a', 'Acme Repair', FAR);
  s.scan('s3', 'a', 'Acme Roofing');
  s.scan('s4', 'b', 'Acme Repair');
  assert.equal(await s.giveGoogleId('b1', '/g/main', 'b'), null, 'not another account’s');
  assert.deepEqual(await s.giveGoogleId('b1', '/g/main', 'a'), { saved: 1, scans: 1, ranks: 0 });
  assert.deepEqual(['s1', 's2', 's3', 's4'].map((k) => s.id(s.scans, k)), ['/g/main', null, null, null]);
  assert.equal(await s.giveGoogleId('b1', '/g/other', 'a'), null, 'one that has an ID keeps it');
  // A business that was scanned and never saved.
  assert.deepEqual(await s.giveGoogleId('s2', '/g/west'), { saved: 0, scans: 1, ranks: 0 });
});
