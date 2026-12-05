import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { Prisma } from '@prisma/client';
import { InputError } from '../packages/core/grid';
import * as core from '../apps/nextjs/src/lib/prospectCore';
import * as analytics from '../apps/nextjs/src/lib/prospectAnalytics';

const root = join(__dirname, '..');
type Statement = { text: string; values: unknown[] };
const zeroSummary = () => Object.fromEntries([
  'unlocked', 'with_email', 'contacted', 'opened', 'read', 'watched', 'replied', 'won', 'skipped', 'views', 'plays',
  'hot', 'not_sent', 'matched', 'all_events', 'contact_open_prospects', 'contact_open_events', 'contact_read_prospects',
  'contact_read_events', 'contact_best_prospects', 'contact_best_events', 'contact_worst_prospects', 'contact_worst_events',
].map((name) => [name, 0n]));
const fact = (id = 'own-prospect') => ({
  id, scan_id: 'own-scan', name: 'Example Plumbing', status: 'contacted',
  created_at: new Date('2026-12-01T15:00:00Z'), updated_at: new Date('2026-12-02T15:00:00Z'),
  email: 'office@example.test', phone: null, lsa: 2, ads: 3, pos: 7,
  keyword: 'plumber near me', city: 'Lakeland', state_code: 'FL',
  opens: 1n, reads: 1n, plays: 3n, best_plays: 2n, worst_plays: 1n,
  first_open: new Date('2026-12-03T19:55:00Z'), last_open: new Date('2026-12-03T19:55:00Z'),
  last_play: new Date('2026-12-04T09:31:00Z'), last_at: new Date('2026-12-04T09:31:00Z'), last_device: 'phone',
});
const recording = (o: Record<string, unknown> = {}) => ({
  prospect_id: 'own-prospect', pin_id: 'best-pin', role: 'best', plays: 2n,
  last_played: new Date('2026-12-04T09:31:00Z'), last_device: 'phone',
  seconds: 23, duration: 28, at: new Date('2026-12-04T09:31:00Z'), id: 9007199254740993n, ...o,
});

/** Execute production query construction/mapping with database IO replaced, never a live connection. */
function harness(overrides: Record<string, unknown[]> = {}) {
  const statements: Statement[] = [], settings: string[] = [];
  let transactionCount = 0;
  const read = async (raw: Prisma.Sql | TemplateStringsArray, ...args: unknown[]) => {
    const q = Array.isArray(raw) ? Prisma.sql(raw as TemplateStringsArray, ...args) : raw as Prisma.Sql;
    statements.push({ text: q.text, values: q.values });
    assert.ok(q.values.includes('owner-account'), 'every analytics data read is explicitly scoped to the effective account');
    assert.match(q.text, /(?:p\.)?user_id\s*=\s*\$\d+/, 'scope is a SQL predicate, not an unused parameter');
    const name = /prospect-analytics:([a-z-]+)/.exec(q.text)?.[1];
    if (!name) throw new Error('Unrecognized analytics read');
    if (name in overrides) return overrides[name];
    if (name === 'summary') return [{ ...zeroSummary(), first_created: null }];
    return [];
  };
  const reader = {
    $queryRaw: read,
    async $executeRaw(parts: TemplateStringsArray) {
      const text = parts.join('');
      assert.ok(text === 'SET TRANSACTION READ ONLY' || text === "SET LOCAL TIME ZONE 'UTC'", 'no data mutation is permitted');
      settings.push(text); return 0;
    },
  };
  const db = {
    async $transaction(fn: (tx: typeof reader) => unknown, options: { isolationLevel: string }) {
      transactionCount++;
      assert.equal(options.isolationLevel, 'RepeatableRead');
      return await fn(reader);
    },
  };
  const filename = join(root, 'apps/nextjs/src/lib/prospectAnalyticsServer.ts');
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true }, fileName: filename,
  }).outputText;
  const deps: Record<string, unknown> = { '@stakeout/db': { db, Prisma }, '@stakeout/core/grid': { InputError }, './prospectCore': core, './prospectAnalytics': analytics };
  const loaded = { exports: {} as typeof import('../apps/nextjs/src/lib/prospectAnalyticsServer') };
  new Function('require', 'module', 'exports', output)((name: string) => {
    if (!(name in deps)) throw new Error('Unexpected dependency: ' + name);
    return deps[name];
  }, loaded, loaded.exports);
  return { api: loaded.exports, statements, settings, transactionCount: () => transactionCount };
}

test('analytics options reject invalid windows, filters and pagination before any database read', async () => {
  const h = harness();
  for (const bad of [{ window: '365' }, { filter: 'anything' }, { page: '-1' }, { page: '1.5' }, { pageSize: '101' }, { query: 'x'.repeat(201) }, { page: true }]) {
    await assert.rejects(h.api.readProspectOverview('owner-account', bad), (e: unknown) => e instanceof InputError && e.status === 400);
  }
  assert.equal(h.transactionCount(), 0);
  const now = new Date('2026-12-05T17:30:00Z');
  const parsed = h.api.parseProspectOverviewOptions({ window: '7', filter: 'hot', query: '  %_ plumbing  ', page: '2', pageSize: '7' }, now);
  assert.equal(parsed.from!.toISOString(), '2026-11-28T17:30:00.000Z');
  assert.deepEqual([parsed.query, parsed.page, parsed.pageSize], ['%_ plumbing', 2, 7]);
  assert.equal(h.api.parseProspectOverviewOptions(undefined, now).pageSize, 100, 'agent callers retain their historical 100-row consumption');
  assert.equal(h.api.parseProspectOverviewOptions({}, now).pageSize, 10);
});

test('complete cohort totals and contacted-event charts do not depend on a pipeline page or recent-event limit', async () => {
  const h = harness({
    summary: [{ ...zeroSummary(), first_created: new Date('2026-01-01T15:00:00Z'), unlocked: 601n, contacted: 290n,
      opened: 180n, watched: 150n, views: 1200n, plays: 450n, hot: 99n, matched: 601n, all_events: 1900n,
      contact_open_prospects: 150n, contact_open_events: 950n, contact_read_prospects: 80n, contact_read_events: 170n,
      contact_best_prospects: 100n, contact_best_events: 220n, contact_worst_prospects: 90n, contact_worst_events: 160n }],
    pipeline: [fact()], engaged: [fact()], balance: [{ remaining: 7 }],
    creation: [{ date: '2026-01-01', unlocked: 601n, contacted: 290n }],
    recordings: [recording(), recording({ pin_id: 'worst-pin', role: 'worst', plays: 1n, seconds: 18, duration: 32, id: 8n })],
  });
  const out = await h.api.readProspectOverview('owner-account', { page: 9999, pageSize: 10 });
  assert.equal(out.totals.unlocked, 601);
  assert.equal(out.prospects.length, 1);
  assert.deepEqual(out.pagination, { page: 61, pageSize: 10, total: 601, pages: 61 });
  assert.equal(out.recentTotal, 1900);
  assert.equal(out.recentTruncated, true);
  assert.equal(out.creation.unit, 'month');
  assert.equal(out.creation.buckets.reduce((n, b) => n + b.unlocked, 0), 601);
  assert.equal(out.contactedEngagement.contacted, 290);
  assert.deepEqual(out.contactedEngagement.rows.map((r) => [r.kind, r.prospects, r.events]), [
    ['open', 150, 950], ['read', 80, 170], ['worst', 90, 160], ['best', 100, 220],
  ]);
  assert.equal(out.engaged.total, 99);
  assert.equal(out.held, 7);
  assert.deepEqual([out.prospects[0].watchedSeconds, out.prospects[0].recordingSeconds], [23, 28], 'legacy summary also keeps progress paired, never 23/32');
  assert.equal(out.prospects[0].recordings[0].progressEventId, '9007199254740993', 'bigint event IDs never lose precision');
  assert.equal(out.scope.timeZone, 'America/New_York');
  assert.equal('contactedAt' in out.prospects[0], false);
  assert.ok(h.settings.includes('SET TRANSACTION READ ONLY'));
  const summary = h.statements.find((s) => s.text.includes(':summary'))!;
  assert.doesNotMatch(summary.text, /LIMIT\s+500/);
  const creation = h.statements.find((s) => s.text.includes(':creation'))!;
  assert.match(creation.text, /created_at AT TIME ZONE 'UTC'\) AT TIME ZONE 'America\/New_York'/);
  assert.doesNotMatch(creation.text, /updated_at|contacted_at/);
});

test('search and pipeline filters remain parameterized and do not rewrite cohort totals', async () => {
  const h = harness({ summary: [{ ...zeroSummary(), first_created: null, unlocked: 12n, contacted: 5n, matched: 0n }] });
  const query = "%' OR user_id <> 'owner-account' --";
  const out = await h.api.readProspectOverview('owner-account', { filter: 'contacted', query, page: 10 });
  assert.equal(out.totals.unlocked, 12);
  assert.equal(out.filterCounts.contacted, 5);
  assert.deepEqual(out.pagination, { page: 1, pageSize: 10, total: 0, pages: 1 });
  const pipeline = h.statements.find((s) => s.text.includes(':pipeline'))!;
  assert.ok(pipeline.values.includes(query));
  assert.ok(!pipeline.text.includes(query));
  assert.match(pipeline.text, /STRPOS\(LOWER\(CONCAT_WS/);
  assert.match(pipeline.text, /status IN \('contacted', 'replied', 'won'\)/);
  assert.match(pipeline.text, /s\."userId"\s*=\s*\$\d+/, 'scan labels cannot come from another account');
});

test('detail keeps strongest twice and weakest once with same-pin progress pairs and chronological events', async () => {
  const h = harness({
    'activity-counts': [
      { kind: 'open', n: 1n, first: new Date('2026-12-03T19:55:00Z'), last: new Date('2026-12-03T19:55:00Z') },
      { kind: 'read', n: 1n, first: new Date('2026-12-03T19:56:00Z'), last: new Date('2026-12-03T19:56:00Z') },
      { kind: 'play', n: 3n, first: new Date('2026-12-03T19:55:30Z'), last: new Date('2026-12-04T09:31:00Z') },
    ],
    timeline: [
      { id: 6n, pin_id: 'worst-pin', kind: 'play', detail: 'worst', at: new Date('2026-12-04T09:31:00Z'), device: 'phone', seconds: 18, duration: 32 },
      { id: 5n, pin_id: 'best-pin', kind: 'play', detail: 'best', at: new Date('2026-12-04T09:30:00Z'), device: 'desktop', seconds: 23, duration: 28 },
      { id: 4n, pin_id: null, kind: 'read', detail: null, at: new Date('2026-12-03T19:56:00Z'), device: 'phone', seconds: null, duration: null },
      { id: 3n, pin_id: 'best-pin', kind: 'play', detail: 'best', at: new Date('2026-12-03T19:55:30Z'), device: 'phone', seconds: 19, duration: 28 },
      { id: 2n, pin_id: null, kind: 'open', detail: null, at: new Date('2026-12-03T19:55:00Z'), device: 'phone', seconds: null, duration: null },
    ],
    recordings: [recording(), recording({ pin_id: 'worst-pin', role: 'worst', plays: 1n, seconds: 18, duration: 32, id: 6n })],
  });
  const out = await h.api.readProspectActivity('own-prospect', 'owner-account');
  assert.deepEqual([out.opens, out.reads, out.plays, out.bestPlays, out.worstPlays], [1, 1, 3, 2, 1]);
  assert.deepEqual(out.timeline.map((e) => e.id), ['2', '3', '4', '5', '6']);
  assert.deepEqual(out.recordings.map((r) => [r.role, r.plays, r.watchedSeconds, r.lengthSeconds]), [['best', 2, 23, 28], ['worst', 1, 18, 32]]);
  assert.equal(out.lastDevice, 'phone');
  assert.equal(out.timelineTotal, 5);
  assert.equal(out.timelineTruncated, false);
  assert.equal(out.readApproximate, true);
  const recordings = h.statements.find((s) => s.text.includes(':recordings'))!;
  assert.match(recordings.text, /PARTITION BY prospect_id, pin_id, role/);
  assert.match(recordings.text, /position_row = 1/);
  assert.doesNotMatch(recordings.text, /max\(seconds\)|max\(duration\)/i);
});

test('different recording pins keep independent pairs; unknown pins and absent progress stay unknown', async () => {
  const h = harness({
    recordings: [recording(), recording({ pin_id: 'replacement-best', seconds: 80, duration: 100, plays: 1n, id: 11n }),
      recording({ pin_id: null, role: 'other', seconds: 77, duration: 90, plays: 1n, id: 12n })],
    'activity-counts': [{ kind: 'play', n: 4n, first: new Date(), last: new Date() }],
  });
  const out = await h.api.readProspectActivity('own-prospect', 'owner-account');
  assert.equal(out.recordings.length, 3);
  assert.deepEqual(out.recordings.slice(0, 2).map((r) => [r.pinId, r.watchedSeconds, r.lengthSeconds]), [['best-pin', 23, 28], ['replacement-best', 80, 100]]);
  assert.deepEqual([out.recordings[2].watchedSeconds, out.recordings[2].lengthSeconds, out.recordings[2].progressEventId], [null, null, null]);
  assert.equal(out.bestPlays, 3);
  assert.equal(out.timelineTruncated, true);
  assert.deepEqual(analytics.progressPair('pin', null, null), { watchedSeconds: null, lengthSeconds: null });
  assert.deepEqual(analytics.progressPair('pin', 90, 30), { watchedSeconds: 90, lengthSeconds: null }, 'do not manufacture a greater-than-100% completion claim');
});

test('creation buckets respect ET across midnight/DST and keep zero periods and current-stage counts', () => {
  assert.equal(analytics.analyticsDay(new Date('2026-11-01T02:00:00Z')), '2026-10-31');
  assert.equal(analytics.analyticsDay(new Date('2026-11-01T06:30:00Z')), '2026-11-01');
  const daily = analytics.fillCreationBuckets([
    { date: '2026-10-31', unlocked: 2, contacted: 1 }, { date: '2026-11-02', unlocked: 1, contacted: 0 },
  ], new Date('2026-11-01T02:00:00Z'), new Date('2026-11-02T20:00:00Z'), 'day');
  assert.deepEqual(daily.buckets, [
    { date: '2026-10-31', unlocked: 2, contacted: 1 }, { date: '2026-11-01', unlocked: 0, contacted: 0 },
    { date: '2026-11-02', unlocked: 1, contacted: 0 },
  ]);
  const monthly = analytics.fillCreationBuckets([{ date: '2026-11-01', unlocked: 3, contacted: 2 }], new Date('2026-10-31T12:00:00Z'), new Date('2026-12-05T12:00:00Z'), 'month');
  assert.deepEqual(monthly.buckets.map((b) => [b.date, b.unlocked, b.contacted]), [['2026-10-01', 0, 0], ['2026-11-01', 3, 2], ['2026-12-01', 0, 0]]);
});
