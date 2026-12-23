import { GetObjectCommand } from '@aws-sdk/client-s3';
import { db } from '@stakeout/db';
import { r2, bucket } from '@stakeout/core/r2';
import { openingWords, readScreenAnswer } from '@stakeout/core/aioScreen';
import { aiNamesFirst, fullestAnswerPage, untarGz, rankWithoutFinder } from '@stakeout/core/serpEvidence';
import { scanNumbers } from '@stakeout/core/scanNumbers';
import { buildPinInsights } from '@stakeout/core/pinInsights';

/**
 * Points finished before insights existed get them once, read from their stored evidence bundle.
 * Runs in the background after the worker starts; a point that fails is retried at the next start.
 */
export async function backfillInsights(limit = 500) {
  // Points with an AI Overview read before the copy reader found businesses named without a
  // Google link (the AI's list could be missing names, which shifts everyone's place in it) are
  // cleared once too.
  await db.$executeRaw`
    UPDATE "GridPin" p SET insights = NULL
    WHERE p.insights IS NOT NULL AND p.insights->'ai'->>'shown' = 'true' AND p.insights->>'c' IS NULL AND p."dumpsTarUrl" IS NOT NULL`;
  // And once more for points read before each cited page's own address was kept (only the website
  // was): the AI citations checklist needs the pages.
  await db.$executeRaw`
    UPDATE "GridPin" p SET insights = NULL
    WHERE p.insights IS NOT NULL AND p.insights->'ai'->>'shown' = 'true' AND p.insights->>'u' IS NULL AND p."dumpsTarUrl" IS NOT NULL
      AND p."updatedAt" > now() - interval '120 days'`;
  const pins = await db.$queryRaw<{ id: string; scanId: string; dumpsTarUrl: string; target: string; kgmid: string | null }[]>`
    SELECT p.id, p."scanId", p."dumpsTarUrl", s."targetBusiness" AS target, s."targetKgmid" AS kgmid
    FROM "GridPin" p JOIN "GridScan" s ON s.id = p."scanId"
    WHERE p.status = 'COMPLETED' AND p.insights IS NULL AND p."dumpsTarUrl" IS NOT NULL
    ORDER BY p."updatedAt" DESC
    LIMIT ${limit}`;
  if (!pins.length) return;
  let done = 0,
    failed = 0,
    missing = 0;
  for (const p of pins) {
    try {
      let key = p.dumpsTarUrl;
      if (key.startsWith('https://')) key = decodeURIComponent(new URL(key).pathname.slice(1));
      const obj = await r2().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const files = untarGz(await obj.Body!.transformToByteArray());
      const read = (name: string) => {
        for (const [path, data] of files) if (path === name || path.endsWith('/' + name)) return data.toString('utf8');
        return null;
      };
      const dumps = [...files]
        .filter(([path]) => /(^|\/)dump_\d+\.xml$/.test(path))
        .sort((a, b) => Number(/dump_(\d+)/.exec(a[0])![1]) - Number(/dump_(\d+)/.exec(b[0])![1]))
        .map(([, data]) => data.toString('utf8'));
      const insights = buildPinInsights({
        serp: read('serp.xml'),
        finder: read('final.xml'),
        aiExpanded: fullestAnswerPage([read('aio_expanded.xml'), read('aio_initial.xml'), read('serp.xml')]),
        aiCopy: read('aio_copy.txt'),
        mapsScreens: [...dumps, read('final.xml')],
        target: p.target,
        targetKgmid: p.kgmid,
      });
      await db.gridPin.update({ where: { id: p.id }, data: { insights } });
      done++;
    } catch (e) {
      const err = e as Error & { name?: string };
      if (err.name === 'NoSuchKey' || /specified key does not exist/i.test(err.message)) {
        // The bundle is gone (older scans): record that, so it is not retried at every start.
        await db.gridPin.update({ where: { id: p.id }, data: { insights: { v: 0, unavailable: 'bundle_missing' } } }).catch(() => {});
        missing++;
        continue;
      }
      failed++;
      console.error('[insights] backfill', p.id, err.message);
    }
  }
  console.log(
    `[insights] backfilled ${done} of ${pins.length} point(s)` +
      (missing ? ` · ${missing} without a stored bundle` : '') +
      (failed ? ` · ${failed} failed, retried next start` : ''),
  );
}

/**
 * Points saved as "no local results" before the worker read the results page's own map pack
 * (when no Local Finder opened) are re-read once from their stored bundle. A point whose page
 * did hold a map pack, or an AI Overview list, gets its rank and competitor list, and its scan's
 * headline numbers are recomputed the same way they were first computed. Each point is checked
 * once (proxyMeta.packChecked), whatever the outcome.
 */
export async function backfillPackRanks(limit = 200) {
  const pins = await db.$queryRaw<{ id: string; scanId: string; dumpsTarUrl: string; target: string; kgmid: string | null; was: string }[]>`
    SELECT p.id, p."scanId", p."dumpsTarUrl", s."targetBusiness" AS target, s."targetKgmid" AS kgmid, p."proxyMeta"->>'rankFrom' AS was
    FROM "GridPin" p JOIN "GridScan" s ON s.id = p."scanId"
    WHERE s."targetType" = 'mobile_chrome' AND p.status = 'COMPLETED'
      AND p."proxyMeta"->>'finderShown' = 'false' AND p."dumpsTarUrl" IS NOT NULL
      AND ((p."rankFound" IS NULL AND p."proxyMeta"->>'rankFrom' = 'none' AND p."proxyMeta"->>'packChecked' IS NULL)
        -- Points ranked from an AI Overview's list before single-business panels were read (and again
        -- once the panel without its tab strip was): checked once for one.
        OR (p."proxyMeta"->>'rankFrom' = 'ai_overview_list' AND p."proxyMeta"->>'soloChecked2' IS NULL))
    LIMIT ${limit}`;
  if (!pins.length) return;
  let fixed = 0;
  const scans = new Set<string>();
  for (const p of pins) {
    let found: ReturnType<typeof rankWithoutFinder> | null = null;
    try {
      let key = p.dumpsTarUrl;
      if (key.startsWith('https://')) key = decodeURIComponent(new URL(key).pathname.slice(1));
      const obj = await r2().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const files = untarGz(await obj.Body!.transformToByteArray());
      const read = (name: string) => {
        for (const [path, data] of files) if (path === name || path.endsWith('/' + name)) return data.toString('utf8');
        return null;
      };
      const serp = read('serp.xml'),
        final = read('final.xml');
      found = rankWithoutFinder([serp, final], [read('aio_expanded.xml'), read('aio_initial.xml'), serp, final], p.target, read('aio_copy.txt'), p.kgmid);
    } catch (e) {
      const err = e as Error & { name?: string };
      // A bundle that is gone cannot be re-read: mark the point checked. Anything else is retried next time.
      if (!(err.name === 'NoSuchKey' || /specified key does not exist/i.test(err.message))) {
        console.error('[rank] re-read', p.id, err.message);
        continue;
      }
    }
    const current = await db.gridPin.findUnique({ where: { id: p.id }, select: { proxyMeta: true } });
    const meta = { ...((current?.proxyMeta as Record<string, unknown> | null) ?? {}), packChecked: true, soloChecked: true, soloChecked2: true };
    if (found && found.from !== 'none' && found.from !== p.was) {
      const aiOnly = found.from === 'ai_overview_list';
      await db.gridPin.update({ where: { id: p.id }, data: { rankFound: aiOnly ? null : found.rank, topCompetitors: found.list, proxyMeta: { ...meta, rankFrom: found.from, ...(aiOnly ? { aiPosition: found.rank } : {}) } } });
      scans.add(p.scanId);
      fixed++;
    } else await db.gridPin.update({ where: { id: p.id }, data: { proxyMeta: meta } });
  }
  for (const scanId of scans) {
    const completed = await db.gridPin.findMany({ where: { scanId, status: 'COMPLETED' }, select: { rankFound: true, hasAiOverview: true, targetCitedInAi: true, proxyMeta: true, insights: true } });
    await db.gridScan.update({ where: { id: scanId }, data: scanNumbers(completed) });
  }
  console.log(`[rank] re-read ${pins.length} point(s) saved as "no local results": ${fixed} had a map pack or AI list and were corrected` + (scans.size ? ` · ${scans.size} scan(s) recomputed` : ''));
}

/**
 * Re-reads the AI-answer rank of finished scans named in RERANK_SCANS (comma-separated scan ids)
 * with the current reader, and corrects points whose list or rank comes out different. For scans
 * saved before the reader knew a layout. Does nothing when the variable is empty.
 */
export async function rerankScans() {
  const ids = (process.env.RERANK_SCANS ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12);
  if (!ids.length) return;
  for (const scanId of ids) {
    const scan = await db.gridScan.findUnique({ where: { id: scanId }, select: { targetBusiness: true, targetKgmid: true } });
    if (!scan) continue;
    const pins = await db.gridPin.findMany({ where: { scanId, status: 'COMPLETED', dumpsTarUrl: { not: null } }, select: { id: true, rowIdx: true, colIdx: true, rankFound: true, topCompetitors: true, dumpsTarUrl: true, proxyMeta: true } });
    let changed = 0;
    for (const p of pins) {
      const meta = (p.proxyMeta as Record<string, unknown> | null) ?? {};
      if (meta.rankFrom !== 'ai_overview_list' && meta.rankFrom !== 'none') continue;
      try {
        let key = p.dumpsTarUrl!;
        if (key.startsWith('https://')) key = decodeURIComponent(new URL(key).pathname.slice(1));
        const obj = await r2().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        const files = untarGz(await obj.Body!.transformToByteArray());
        const read = (name: string) => {
          for (const [path, data] of files) if (path === name || path.endsWith('/' + name)) return data.toString('utf8');
          return null;
        };
        const serp = read('serp.xml'), final = read('final.xml');
        const found = rankWithoutFinder([serp, final], [read('aio_expanded.xml'), read('aio_initial.xml'), serp, final], scan.targetBusiness, read('aio_copy.txt'), scan.targetKgmid);
        const before = JSON.stringify(p.topCompetitors ?? []);
        if (found.from !== 'ai_overview_list' || (JSON.stringify(found.list) === before && p.rankFound === null && meta.aiPosition === found.rank)) continue;
        await db.gridPin.update({
          where: { id: p.id },
          data: { rankFound: null, topCompetitors: found.list, proxyMeta: { ...meta, rankFrom: found.from, aiPosition: found.rank, aiLead: aiNamesFirst(read('aio_copy.txt') ?? openingWords(readScreenAnswer(fullestAnswerPage([read('aio_expanded.xml'), read('aio_initial.xml'), serp]))), scan.targetBusiness, scan.targetKgmid), rankSource: 'ai_answer_list', reread: { at: new Date().toISOString(), rankWas: p.rankFound, listedWas: (p.topCompetitors as unknown[] | null)?.length ?? 0 } } as object },
        });
        changed++;
        console.log('[rerank]', scanId, 'point', p.rowIdx + 1 + ',' + (p.colIdx + 1) + ':', 'rank', p.rankFound ?? 'none', '→', found.rank ?? 'none', '· listed', (p.topCompetitors as unknown[] | null)?.length ?? 0, '→', found.list.length);
      } catch (e) {
        console.warn('[rerank]', p.id, (e as Error).message);
      }
    }
    if (changed) {
      const completed = await db.gridPin.findMany({ where: { scanId, status: 'COMPLETED' }, select: { rankFound: true, hasAiOverview: true, targetCitedInAi: true, proxyMeta: true, insights: true } });
      await db.gridScan.update({ where: { id: scanId }, data: scanNumbers(completed) });
    }
    console.log('[rerank]', scanId, changed, 'of', pins.length, 'point(s) corrected');
  }
}
