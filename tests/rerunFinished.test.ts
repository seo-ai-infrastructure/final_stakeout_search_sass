import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as grid from '../packages/core/grid';
import * as googleListing from '../packages/core/googleListing';
import * as conversation from '../packages/core/conversationCapture';
import * as rerun from '../packages/core/rerun';
import * as scanNumbers from '../packages/core/scanNumbers';

// packages/core/scans.ts as it is, over a scan of three finished points kept in memory.
type Row = Record<string, unknown> & { id: string; status: string };
function setup() {
  const pin = (id: string, rank: number): Row => ({
    id, scanId: 's', rowIdx: 0, colIdx: Number(id[1]), status: 'COMPLETED', rankFound: rank, isRefunded: false, isp: null, lastError: null, hasAiOverview: false, targetCitedInAi: false,
    insights: null, proxyMeta: { rankFrom: 'none', attempts: [{ reason: 'offline' }] }, dumpsTarUrl: id + '/first/raw.tar.gz', videoUrl: id + '/first/video.mp4', evidenceSha256: 'sha-' + id,
  });
  const pins = [pin('p1', 4), pin('p2', 1), pin('p3', 1)];
  const scan: Row = { id: 's', userId: 'owner', status: 'COMPLETED', targetType: 'mobile_chrome', creditsCharged: 3, totalPins: 3, completedPins: 3, failedPins: 0, creditsRefunded: 0, network: 'mobile', ispMode: 'any', isps: [], speed: 'now', arp: 2, requestKey: null };
  const ledger: unknown[] = [];
  const apply = (row: Row, data: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(data)) {
      const change = v as { increment?: number; decrement?: number } | null;
      row[k] = change && typeof change === 'object' && ('increment' in change || 'decrement' in change) ? Number(row[k]) + (change.increment ?? 0) - (change.decrement ?? 0) : v;
    }
    return row;
  };
  const match = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([k, v]) => (v && typeof v === 'object' && 'in' in v ? (v as { in: unknown[] }).in.includes(row[k]) : row[k] === v));
  const tx = {
    gridPin: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => pins.filter((p) => match(p, where)).map((p) => ({ ...p })),
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => ({ ...pins.find((p) => p.id === where.id)!, scan: { ...scan } }),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => apply(pins.find((p) => p.id === where.id)!, data),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => ({ count: pins.filter((p) => match(p, where)).map((p) => apply(p, data)).length }),
    },
    gridScan: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => (match(scan, where) ? { ...scan } : null),
      findUnique: async () => ({ ...scan }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({ ...apply(scan, data) }),
    },
    creditLedger: { create: async ({ data }: { data: unknown }) => void ledger.push(data), count: async () => 0, updateMany: async () => ({ count: 0 }) },
    user: { updateMany: async () => ({ count: 1 }), update: async () => ({}) },
    // The one raw statement here: chosen finished points put back in line, with what they rest on kept.
    $executeRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
      assert.match(sql.join('?'), /SET status = 'PENDING'[\s\S]*finishedBefore[\s\S]*'bundle', "dumpsTarUrl", 'video', "videoUrl", 'sha256', "evidenceSha256"[\s\S]*AND status = 'COMPLETED'/);
      const [marker, ids] = values as [string, string[]];
      for (const p of pins) if (ids.includes(p.id) && p.status === 'COMPLETED')
        apply(p, { status: 'PENDING', lastError: marker, proxyMeta: { ...(p.proxyMeta as object), finishedBefore: { bundle: p.dumpsTarUrl, video: p.videoUrl, sha256: p.evidenceSha256 } } });
    },
  };
  const db = { ...tx, $transaction: async (run: (t: typeof tx) => Promise<unknown>) => run(tx) };
  const quiet = async () => undefined;
  const deps: Record<string, unknown> = {
    'node:crypto': crypto, './grid': grid, './conversationCapture': conversation, './rerun': rerun, './scanNumbers': scanNumbers, './googleListing': googleListing,
    '@stakeout/db': { db, Prisma: { join: (x: unknown) => x, PrismaClientKnownRequestError: class extends Error {} } },
    './alerts': { nudgeAlerts: quiet, pushAlert: quiet, scanAlert: () => null, nudgePocket: quiet }, './webhooks': { queueScanWebhook: quiet },
    './forecastQueue': { enqueueScanForecast: quiet }, './officeScanEvents': { recordOfficeScanFinalized: quiet },
  };
  const js = ts.transpileModule(readFileSync(new URL('../packages/core/scans.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const core = {} as typeof import('../packages/core/scans');
  new Function('require', 'exports', js)((id: string) => deps[id] ?? {}, core);
  return { core, pins, scan, ledger };
}

test('an admin puts a finished point back in line; its owner cannot', async () => {
  const { core, pins, scan } = setup();
  await assert.rejects(core.requestRerun('s', 'owner', ['p1']), /no failed points/);
  await assert.rejects(core.requestRerun('s', 'owner', ['p1'], { free: false, finished: true }), /no failed points/, 'never at the owner\'s price');
  await assert.rejects(core.requestRerun('s', 'owner', undefined, { free: true, finished: true }), /no failed points/, 'only points that were named');
  assert.deepEqual(await core.requestRerun('s', 'owner', ['p1'], { free: true, finished: true }), { points: 1, credits: 0, free: true });
  assert.deepEqual([pins.map((p) => p.status), pins[0].lastError, pins[0].rankFound], [['PENDING', 'COMPLETED', 'COMPLETED'], rerun.RERUN_MARKER, 4]);
  assert.deepEqual([scan.status, scan.completedPins, scan.failedPins], ['QUEUED', 2, 0]);
});

test('the new search fails: the point goes back to what it was, finished, with its own evidence and nothing refunded', async () => {
  const { core, pins, scan, ledger } = setup();
  await core.requestRerun('s', 'owner', ['p1'], { free: true, finished: true });
  Object.assign(pins[0], { dumpsTarUrl: 'p1/refused/raw.tar.gz', videoUrl: 'p1/refused/video.mp4' }); // a refused try links its own
  await core.settlePin('p1', { error: 'RPA_SURFACE_ERROR nothing on the page' });
  const p = pins[0];
  assert.deepEqual([p.status, p.rankFound, p.dumpsTarUrl, p.videoUrl, p.evidenceSha256, p.lastError, p.isRefunded], ['COMPLETED', 4, 'p1/first/raw.tar.gz', 'p1/first/video.mp4', 'sha-p1', null, false]);
  const meta = p.proxyMeta as { finishedBefore?: unknown; rerunFailed: { reason: string }; rankFrom: string };
  assert.deepEqual([meta.finishedBefore, meta.rerunFailed.reason, meta.rankFrom], [undefined, 'RPA_SURFACE_ERROR nothing on the page', 'none']);
  assert.deepEqual([scan.status, scan.completedPins, scan.failedPins, scan.creditsRefunded, ledger], ['COMPLETED', 3, 0, 0, []]);
  // Settled once: a second word about the same try changes nothing.
  await core.settlePin('p1', { error: 'late' });
  assert.deepEqual([scan.completedPins, scan.failedPins], [3, 0]);
});

test('the new search succeeds: its result takes the place of the old one', async () => {
  const { core, pins, scan } = setup();
  await core.requestRerun('s', 'owner', ['p1'], { free: true, finished: true });
  await core.settlePin('p1', { data: { rankFound: 2, proxyMeta: { finderShown: true }, dumpsTarUrl: 'p1/new/raw.tar.gz' } as never });
  assert.deepEqual([pins[0].status, pins[0].rankFound, pins[0].dumpsTarUrl, pins[0].proxyMeta], ['COMPLETED', 2, 'p1/new/raw.tar.gz', { finderShown: true }]);
  assert.deepEqual([scan.status, scan.completedPins, scan.arp], ['COMPLETED', 3, 1.33]);
});

test('a point that had failed is charged, refunded and failed as always', async () => {
  const { core, pins, scan, ledger } = setup();
  Object.assign(pins[0], { status: 'FAILED', isRefunded: true, rankFound: null, lastError: 'DEVICE_OFFLINE' });
  Object.assign(scan, { status: 'PARTIAL', completedPins: 2, failedPins: 1, creditsRefunded: 1 });
  assert.deepEqual(await core.requestRerun('s', 'owner'), { points: 1, credits: 1, free: false });
  await core.settlePin('p1', { error: 'DEVICE_OFFLINE' });
  assert.deepEqual([pins[0].status, pins[0].isRefunded, scan.status, scan.completedPins, scan.failedPins, scan.creditsRefunded], ['FAILED', true, 'PARTIAL', 2, 1, 1]);
  assert.equal(ledger.length, 2, 'one charge, one refund');
});

test('the last point is in: on a scan made for one listing, another shop of the business gives its rank back', async () => {
  const shop = 'Acme Repair - Uptown', at = new Date('2026-12-20T10:00:00Z');
  const finish = async (targetKgmid: string | null) => {
    const { core, pins, scan } = setup();
    Object.assign(scan, { targetBusiness: 'Acme Repair', targetKgmid, status: 'RUNNING', completedPins: 2 });
    Object.assign(pins[0], { status: 'PENDING' });
    Object.assign(pins[1], { rankFound: 1, topCompetitors: [shop, 'Other'], proxyMeta: { finderShown: true }, updatedAt: at });
    Object.assign(pins[2], { rankFound: 1, topCompetitors: [shop, 'Other', 'Acme Repair'], proxyMeta: { finderShown: true }, updatedAt: at });
    await core.settlePin('p1', { data: { rankFound: 2, topCompetitors: ['Other', 'Acme Repair'], proxyMeta: { finderShown: true } } as never });
    return { ranks: pins.map((p) => p.rankFound), scan, pins };
  };
  const own = await finish('/g/11c5wk8bxd');
  assert.deepEqual([own.ranks, own.scan.status, own.scan.arp], [[2, null, 3], 'COMPLETED', 2.5]);
  assert.equal(own.pins[1].updatedAt, at);
  assert.deepEqual((await finish(null)).ranks, [2, 1, 1], 'made for a name alone: the business’s first listing counts');
});
