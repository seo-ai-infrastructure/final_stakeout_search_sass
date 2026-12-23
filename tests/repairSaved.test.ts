import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as zlib from 'node:zlib';
import ts from 'typescript';
import * as evidence from '../packages/core/serpEvidence';
import * as numbers from '../packages/core/scanNumbers';
import * as rereadPoint from '../apps/worker/src/rereadPoint';
import { parseWebResults } from '../apps/worker/src/xmlParser';
import { buildPinInsights } from '../packages/core/pinInsights';

// The whole job over three saved points kept in memory: the real "plumber near me" list, with its
// fourth business without reviews. One point skipped it, one points at files that are gone, and one
// is being searched again while the job reads it.
const finder = readFileSync(new URL('./fixtures/chrome-finder-plumber-near-me.xml', import.meta.url), 'utf8');
const ten = parseWebResults(finder, [], [], 'x').orderedBusinesses, unrated = ten[3], nine = ten.filter((n) => n !== unrated);
const page = finder.replace(new RegExp(`(${unrated} About this result )Rated [\\d.]+ out of 5 [\\d,.K]+ reviews for ${unrated}`), '$1No ratings or reviews');
function bundle(files: Record<string, string>): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'repair-'));
  try {
    mkdirSync(join(dir, 'pin'));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'pin', name), text);
    return execFileSync('tar', ['-czf', '-', '-C', dir, 'pin'], { maxBuffer: 64 * 1024 * 1024 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type Row = Record<string, unknown> & { id: string; status: string; updatedAt: Date };
function setup() {
  const saved = new Date('2026-12-20T10:00:00Z');
  const insights = { ...buildPinInsights({ serp: null, finder: page, target: 'Champion Plumbing' }), you: { pos: 9, miles: null } };
  const point = (id: string, over: object = {}): Row => ({
    id, scanId: 's', status: 'COMPLETED', rowIdx: 0, colIdx: Number(id[1]), rankFound: 9, topCompetitors: nine, insights, proxyMeta: { rankSource: 'local_pack_full', kept: id },
    hasAiOverview: false, targetCitedInAi: false, aiCitations: [], aiOverviewText: null, dumpsTarUrl: `scans/s/${id}/raw.tar.gz`, updatedAt: saved, ...over,
  });
  const pins = [point('p1'), point('p2', { rankFound: 1 }), point('p3')];
  const scan = { id: 's', keyword: 'plumber near me', targetBusiness: 'Champion Plumbing', targetKgmid: null, targetPlaceId: null, targetDomain: null, trackAiOverviews: true, status: 'COMPLETED', arp: 6.33, atrp: 6.33, solv: 33.33, aioTriggerRate: 0, aioCitationRate: 0 };
  const kept = new Map<string, string>(), seen: string[] = [], files = bundle({ 'final.xml': page });
  const db = {
    $executeRaw: async (sql: TemplateStringsArray, ...v: unknown[]) => {
      const text = sql.join('?');
      assert.match(text, /INSERT INTO "Kept"[\s\S]*ON CONFLICT \(scope, key\) DO NOTHING/);
      const key = text.includes("'saved-before'") ? 'saved-before' : String(v[1]);
      if (!kept.has(key)) kept.set(key, String(v[v.length - 1]));
    },
    $queryRaw: async (sql: TemplateStringsArray) => {
      const text = sql.join('?');
      if (text.includes("'saved-before'")) return [{ value: kept.get('saved-before')! }];
      if (text.includes("'mobile_maps'")) return [];
      return pins.filter((p) => p.status === 'COMPLETED' && !(p.proxyMeta as { repaired?: unknown }).repaired).map((p) => ({ id: p.id, scanId: 's' }));
    },
    gridScan: { count: async () => 0, findUnique: async () => ({ ...scan }), update: async ({ data }: { data: object }) => Object.assign(scan, data) },
    gridPin: {
      findUnique: async ({ where }: { where: { id: string } }) => ({ ...pins.find((p) => p.id === where.id)! }),
      findMany: async () => pins.filter((p) => p.status === 'COMPLETED').map((p) => ({ ...p })),
      updateMany: async ({ where, data }: { where: { id: string; status?: string; updatedAt: Date }; data: Partial<Row> }) => {
        const p = pins.find((x) => x.id === where.id)!;
        if ((where.status && p.status !== where.status) || p.updatedAt.getTime() !== where.updatedAt.getTime()) return { count: 0 };
        Object.assign(p, data);
        return { count: 1 };
      },
    },
  };
  const r2 = () => ({
    send: async ({ Key }: { Key: string }) => {
      seen.push(Key);
      if (Key.includes('/p2/')) throw Object.assign(new Error('The specified key does not exist.'), { name: 'NoSuchKey' });
      if (Key.includes('/p3/')) Object.assign(pins[2], { status: 'PENDING', updatedAt: new Date() });
      return { Body: { transformToByteArray: async () => new Uint8Array(files) } };
    },
  });
  const deps: Record<string, unknown> = {
    'node:zlib': zlib, '@aws-sdk/client-s3': { GetObjectCommand: class { Key: string; constructor(x: { Key: string }) { this.Key = x.Key; } } },
    '@stakeout/db': { db }, '@stakeout/core/r2': { r2, bucket: 'b', put: async () => undefined }, '@stakeout/core/settings': { getSettings: async () => ({ aiFlagsForCustomers: true }) },
    '@stakeout/core/scanNumbers': numbers, '@stakeout/core/serpEvidence': evidence, './rereadPoint': rereadPoint,
  };
  const js = ts.transpileModule(readFileSync(new URL('../apps/worker/src/repairSaved.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const job = {} as typeof import('../apps/worker/src/repairSaved');
  new Function('require', 'exports', js)((id: string) => { if (!(id in deps)) throw new Error('Unexpected import: ' + id); return deps[id]; }, job);
  return { job, pins, scan, kept, seen, saved };
}

test('saved points are read again once from their own files, and their scan counted again', async () => {
  const { job, pins, scan, kept, seen, saved } = setup();
  await job.repairSavedPoints(() => false);
  const [a, gone, busy] = pins;
  assert.deepEqual([a.rankFound, a.topCompetitors, a.updatedAt], [10, ten, saved], 'its time stays: it says when the phone searched');
  const meta = a.proxyMeta as { kept: string; repaired: { v: number; was: { rank: number; list: string[] } } };
  assert.deepEqual([meta.kept, meta.repaired.v, meta.repaired.was.rank, meta.repaired.was.list.length], ['p1', 1, 9, 9]);
  assert.deepEqual([gone.rankFound, (gone.proxyMeta as { repaired: unknown }).repaired], [1, { v: 1, missing: true }], 'files gone: left as it is, and not asked for again');
  assert.deepEqual([busy.status, busy.rankFound, busy.topCompetitors, (busy.proxyMeta as { repaired?: unknown }).repaired], ['PENDING', 9, nine, undefined], 'being searched again: the new search wins');
  assert.deepEqual([scan.arp, scan.solv], [5.5, 50]);
  const numbersKept = JSON.parse(kept.get('scan:s')!) as { was: { arp: number }; now: { arp: number } };
  assert.deepEqual([numbersKept.was.arp, numbersKept.now.arp], [6.33, 5.5]);
  // The next start finds nothing left to read.
  const reads = seen.length;
  await job.repairSavedPoints(() => false);
  assert.deepEqual([seen.length, a.rankFound], [reads, 10]);
});

test('it can be switched off, and stops with the worker', async () => {
  const off = setup();
  process.env.SAVED_REPAIR = 'off';
  try {
    await off.job.repairSavedPoints(() => false);
  } finally {
    delete process.env.SAVED_REPAIR;
  }
  assert.deepEqual([off.seen, off.pins[0].rankFound], [[], 9]);
  const closing = setup();
  await closing.job.repairSavedPoints(() => true);
  assert.deepEqual([closing.seen, closing.pins[0].rankFound], [[], 9]);
});

test('a scan with answers nobody could read: only its citation rate changes', async () => {
  const { job, pins, scan } = setup();
  for (const p of pins) Object.assign(p, { hasAiOverview: true, topCompetitors: ten, rankFound: 10, dumpsTarUrl: 'scans/s/p2/raw.tar.gz', insights: { v: 1, ai: { presence: { status: 'unparsed' } } } });
  Object.assign(scan, { arp: 1, solv: 100, aioCitationRate: 0 });
  await job.repairSavedPoints(() => false);
  assert.deepEqual([scan.arp, scan.solv, scan.aioCitationRate], [1, 100, null]);
});
