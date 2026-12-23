import { gzipSync } from 'node:zlib';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { db, type Prisma } from '@stakeout/db';
import { r2, bucket, put } from '@stakeout/core/r2';
import { getSettings } from '@stakeout/core/settings';
import { aiUnread, scanNumbers } from '@stakeout/core/scanNumbers';
import { untarGz } from '@stakeout/core/serpEvidence';
import type { AioCaptureResult } from '@stakeout/core/aioCapture';
import { plainNames, reread, type SavedPoint, type SavedScan } from './rereadPoint';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const keyOf = (v: string) => (v.startsWith('https://') ? decodeURIComponent(new URL(v).pathname.slice(1)) : v);
const SCOPE = 'saved-repair';

/** What a point is read from: everything the rules in rereadPoint.ts look at. */
const pointFields = {
  id: true, scanId: true, status: true, rowIdx: true, colIdx: true, rankFound: true, topCompetitors: true, insights: true, proxyMeta: true,
  hasAiOverview: true, targetCitedInAi: true, aiCitations: true, aiOverviewText: true, dumpsTarUrl: true, updatedAt: true,
} as const;

/**
 * Points saved before the reader was put right, read again once from their own stored files, and
 * corrected where they come out different. No search is run, nothing is charged or sent. What is
 * looked at, and what is changed:
 *  - a list that holds fewer than Google's ten, or a name in decorative letters: the businesses the
 *    reader used to skip are put back, and the rank follows (rereadPoint.ts);
 *  - a page saved without a map pack: the packs headed "Locations" or "Nearby places" are read;
 *  - an AI Overview that could not be read: read from the saved page, where it was open to its end.
 *
 * Each point is read once (`proxyMeta.repaired`), and keeps what it said before in there. A scan's
 * own numbers are worked out again the way they were first, and the earlier ones kept (Kept table,
 * scope "saved-repair", by scan). Waits while a scan runs. SAVED_REPAIR=off stops it.
 */
export async function repairSavedPoints(stopping: () => boolean) {
  if (process.env.SAVED_REPAIR === 'off') return;
  await plainMapsNames();
  // Points saved until shortly after this first ran (the worker it replaced finishes what it was on).
  await db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt") VALUES (${SCOPE}, 'saved-before', ${new Date(Date.now() + 20 * 60000).toISOString()}, now()) ON CONFLICT (scope, key) DO NOTHING`;
  const [since] = await db.$queryRaw<{ value: string }[]>`SELECT value FROM "Kept" WHERE scope = ${SCOPE} AND key = 'saved-before'`;
  const before = new Date(since.value);
  const todo = await db.$queryRaw<{ id: string; scanId: string }[]>`
    SELECT p.id, p."scanId"
    FROM "GridPin" p JOIN "GridScan" s ON s.id = p."scanId"
    WHERE s."targetType" = 'mobile_chrome' AND p.status = 'COMPLETED' AND p."dumpsTarUrl" IS NOT NULL
      AND p."updatedAt" < ${before} AND p."proxyMeta"->'repaired' IS NULL
      AND (
        (p."proxyMeta"->>'finderShown' = 'false' AND COALESCE(p."proxyMeta"->>'rankFrom', 'none') IN ('none', 'ai_overview_list', 'single_business'))
        OR p.insights#>>'{ai,presence,status}' = 'unparsed'
        OR (p."proxyMeta"->>'finderShown' IS DISTINCT FROM 'false'
          AND (SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p.insights->'finder') = 'array' THEN p.insights->'finder' ELSE '[]'::jsonb END) l WHERE l->>'ad' = 'false') BETWEEN 1 AND 9)
        OR p.insights->>'finder' ~ '[\\U0001D400-\\U0001D7FF]' OR p."topCompetitors"::text ~ '[\\U0001D400-\\U0001D7FF]'
      )
    ORDER BY s."createdAt" DESC, p."scanId", p."rowIdx", p."colIdx"`;
  if (!todo.length) return;
  const byScan = new Map<string, string[]>();
  for (const t of todo) byScan.set(t.scanId, [...(byScan.get(t.scanId) ?? []), t.id]);
  console.log('[repair]', todo.length, 'saved point(s) of', byScan.size, 'scan(s) to read again');
  const flagsLive = await getSettings().then((x) => x.aiFlagsForCustomers).catch(() => false);
  const n = { read: 0, lists: 0, ranks: 0, packs: 0, answers: 0, differs: 0, missing: 0, failed: 0 };
  for (const [scanId, ids] of byScan) {
    const scan = await db.gridScan.findUnique({ where: { id: scanId }, select: { keyword: true, targetBusiness: true, targetKgmid: true, targetPlaceId: true, targetDomain: true, trackAiOverviews: true } });
    if (!scan) continue;
    for (const id of ids) {
      // Out of the way of scans: wait (up to an hour) while one runs.
      if (n.read++ % 5 === 0)
        for (let waited = 0; waited < 3600_000 && !stopping(); waited += 30_000) {
          if (!(await db.gridScan.count({ where: { status: 'RUNNING' } }).catch(() => 0))) break;
          await sleep(30_000);
        }
      if (stopping()) return;
      await sleep(100);
      try {
        const done = await repairPoint(id, scan, flagsLive);
        if (done) for (const k of done) n[k]++;
      } catch (e) {
        // Anything but a file that is gone is tried again at the next start.
        n.failed++;
        console.warn('[repair]', id, 'not read:', (e as Error).message.slice(0, 160));
      }
    }
    await recount(scanId).catch((e) => console.warn('[repair] scan', scanId, 'not recounted:', (e as Error).message.slice(0, 160)));
  }
  console.log(`[repair] read ${n.read} point(s): ${n.lists} list(s) filled in (${n.ranks} rank(s) moved), ${n.packs} map pack(s) found, ${n.answers} AI Overview(s) read · ${n.differs} list(s) left as saved, ${n.missing} without files, ${n.failed} to try again`);
}

type Done = 'lists' | 'ranks' | 'packs' | 'answers' | 'differs' | 'missing';
async function repairPoint(id: string, s: { keyword: string; targetBusiness: string; targetKgmid: string | null; targetPlaceId: string | null; targetDomain: string | null; trackAiOverviews: boolean }, flagsLive: boolean): Promise<Done[] | null> {
  const p = await db.gridPin.findUnique({ where: { id }, select: pointFields });
  if (!p?.dumpsTarUrl || p.status !== 'COMPLETED') return null;
  // Written only on the point as it was read here (a new search of it wins), and its time is kept: it
  // says when the phone searched.
  const save = async (data: Prisma.GridPinUpdateManyMutationInput) =>
    (await db.gridPin.updateMany({ where: { id, status: 'COMPLETED', updatedAt: p.updatedAt }, data: { ...data, updatedAt: p.updatedAt } })).count > 0;
  const meta = (p.proxyMeta as Record<string, unknown> | null) ?? {};
  let files: Map<string, Buffer>;
  try {
    const obj = await r2().send(new GetObjectCommand({ Bucket: bucket, Key: keyOf(p.dumpsTarUrl) }));
    files = untarGz(await obj.Body!.transformToByteArray());
  } catch (e) {
    const err = e as Error & { name?: string };
    if (err.name !== 'NoSuchKey' && !/specified key does not exist/i.test(err.message)) throw e;
    await save({ proxyMeta: { ...meta, repaired: { v: 1, missing: true } } as Prisma.InputJsonValue });
    return ['missing'];
  }
  const scan: SavedScan = { keyword: s.keyword, target: s.targetBusiness, kgmid: s.targetKgmid, placeId: s.targetPlaceId, domain: s.targetDomain, tracksAi: s.trackAiOverviews };
  const r = reread(p as SavedPoint, scan, files, { flagsLive });
  // The capture file first: the point never names one that is not there.
  if (r.capture) await put(r.capture.key, gzipSync(JSON.stringify(r.capture.result satisfies AioCaptureResult)), 'application/gzip');
  if (!(await save(r.data as Prisma.GridPinUpdateManyMutationInput))) return null;
  if (r.what.length) console.log('[repair] point', `${p.rowIdx + 1},${p.colIdx + 1}`, 'of', p.scanId + ':', r.what.join(', '), '· rank', p.rankFound ?? 'none', '→', (r.data.rankFound === undefined ? p.rankFound : r.data.rankFound) ?? 'none');
  return r.what;
}

/**
 * A scan's own numbers once its points were looked at, worked out as when it finished; the ones it had
 * are kept once. With no point corrected only the citation rate can be wrong: answers nobody could
 * read used to count as "not cited" in it.
 */
async function recount(scanId: string) {
  const was = await db.gridScan.findUnique({ where: { id: scanId }, select: { status: true, arp: true, atrp: true, solv: true, aioTriggerRate: true, aioCitationRate: true } });
  // (A scan being searched again works its numbers out when it finishes.)
  if (!was || !['COMPLETED', 'PARTIAL'].includes(was.status)) return;
  const completed = await db.gridPin.findMany({ where: { scanId, status: 'COMPLETED' }, select: { rankFound: true, hasAiOverview: true, targetCitedInAi: true, proxyMeta: true, insights: true } });
  const corrected = completed.some((c) => Boolean((c.proxyMeta as { repaired?: { was?: unknown } } | null)?.repaired?.was));
  if (!corrected && !completed.some(aiUnread)) return;
  const all = scanNumbers(completed), now = corrected ? all : { aioCitationRate: all.aioCitationRate };
  const { status: _status, ...numbers } = was;
  void _status;
  await db.$executeRaw`INSERT INTO "Kept" (scope, key, value, "updatedAt") VALUES (${SCOPE}, ${'scan:' + scanId}, ${JSON.stringify({ was: numbers, now })}, now()) ON CONFLICT (scope, key) DO NOTHING`;
  await db.gridScan.update({ where: { id: scanId }, data: now });
}

/** Maps points saved with a name's letters as number codes ("&#119832;…"): the names in plain letters. Ranks stay. */
async function plainMapsNames() {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM "GridPin" p JOIN "GridScan" s ON s.id = p."scanId"
    WHERE s."targetType" = 'mobile_maps' AND p.status = 'COMPLETED'
      AND (p."topCompetitors"::text ~ '&#[0-9]{4,7};|[\\U0001D400-\\U0001D7FF]' OR p.insights->>'finder' ~ '&#[0-9]{4,7};|[\\U0001D400-\\U0001D7FF]')`;
  let done = 0;
  for (const { id } of rows) {
    const p = await db.gridPin.findUnique({ where: { id }, select: { topCompetitors: true, insights: true, updatedAt: true } });
    if (!p) continue;
    const now = plainNames(p.topCompetitors, p.insights);
    done += (await db.gridPin.updateMany({ where: { id, updatedAt: p.updatedAt }, data: { topCompetitors: now.list as Prisma.InputJsonValue, ...(now.insights ? { insights: now.insights as unknown as Prisma.InputJsonValue } : {}), updatedAt: p.updatedAt } })).count;
  }
  if (rows.length) console.log('[repair] names in plain letters on', done, 'Maps point(s)');
}
