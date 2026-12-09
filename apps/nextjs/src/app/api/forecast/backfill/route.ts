// Backfill with AIO-weighted LVS + SERP feature overlap.

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

export async function POST(req: NextRequest) {
  const expected = process.env.BACKFILL_SECRET;
  if (!expected) return NextResponse.json({ error: 'backfill disabled' }, { status: 410 });
  if (req.headers.get('x-backfill-secret') !== expected) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const force = new URL(req.url).searchParams.get('force') === '1';

  const scans = await db.gridScan.findMany({
    where: { status: 'COMPLETED' },
    include: { pins: { where: { status: 'COMPLETED' } } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  let created = 0;
  let updated = 0;

  for (const scan of scans) {
    const pins = scan.pins.filter(p => p.status === 'COMPLETED');
    if (!pins.length) continue;

    const n = pins.length;
    const top3 = pins.filter(p => p.rankFound != null && p.rankFound <= 3).length;
    const soLv = (top3 / n) * 100;
    const avgRank = pins.reduce((s, p) => s + (p.rankFound ?? 20), 0) / n;

    const aioTriggered = pins.filter(p => p.hasAiOverview).length;
    const aioCited = pins.filter(p => p.targetCitedInAi).length;
    const aioRate = (aioTriggered / n) * 100;
    const aioCiteRate = (aioCited / n) * 100;

    let aiPlaceSum = 0, aiPlaceN = 0, oneBox = 0;
    let packAndAio = 0, packAndCited = 0, aioOnly = 0, packOnly = 0;

    for (const p of pins) {
      const meta = p.proxyMeta as any;
      const pos = meta?.aiPosition;
      const inPack = p.rankFound != null && p.rankFound <= 3;
      const hasAio = p.hasAiOverview;
      const cited = p.targetCitedInAi;

      if (typeof pos === 'number' && pos > 0) {
        aiPlaceSum += pos;
        aiPlaceN++;
        if (pos === 1) oneBox++;
      }
      if (inPack && hasAio) packAndAio++;
      if (inPack && cited) packAndCited++;
      if (hasAio && !inPack) aioOnly++;
      if (inPack && !hasAio) packOnly++;
    }

    const avgAiPlace = aiPlaceN ? aiPlaceSum / aiPlaceN : null;
    const oneBoxRate = (oneBox / n) * 100;
    const aiPlaceScore = avgAiPlace ? Math.max(0, 100 - (avgAiPlace - 1) * 20) : aioCiteRate;

    const overlap = {
      packAndAio: (packAndAio / n) * 100,
      packAndCited: (packAndCited / n) * 100,
      aioOnly: (aioOnly / n) * 100,
      packOnly: (packOnly / n) * 100,
    };

    const lvs = soLv * 0.4 + aioCiteRate * 0.3 + aiPlaceScore * 0.2 + oneBoxRate * 0.1;

    const data = {
      userId: scan.userId,
      scanId: scan.id,
      campaignId: scan.campaignId,
      keyword: scan.keyword,
      targetBusiness: scan.targetBusiness,
      rowIdx: 0,
      colIdx: 0,
      lat: scan.centerLat,
      lng: scan.centerLng,
      asOfTimestamp: scan.completedAt ?? scan.createdAt,
      features: {
        pins: n, top3, soLv, avgRank,
        aioRate, aioCiteRate, avgAiPlace, oneBoxRate, aiPlaceScore,
        overlap, lvs,
      },
      receiptLineage: { scanIds: [scan.id], pinCount: n },
      soLvQ50: lvs,
      baselineSoLv: soLv,
      baselineRank: avgRank,
      rankQ50: Math.round(avgRank),
      aioProb: aioCiteRate / 100,
      oneBoxProb: oneBoxRate / 100,
      modelVersion: 'v3-overlap',
    };

    const existing = await db.forecast.findFirst({ where: { scanId: scan.id } });
    if (existing && !force) continue;
    if (existing && force) {
      await db.forecast.update({ where: { id: existing.id }, data });
      updated++;
    } else {
      await db.forecast.create({ data });
      created++;
    }
  }

  return NextResponse.json({ created, updated, scanned: scans.length });
}
