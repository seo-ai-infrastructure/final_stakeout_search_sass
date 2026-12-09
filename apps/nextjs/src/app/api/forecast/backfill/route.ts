// Backfill with AIO-weighted Local Visibility Score.
// Uses hasAiOverview, targetCitedInAi, and proxyMeta.aiPosition from GridPin.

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

    // AI place from proxyMeta when available
    let aiPlaceSum = 0;
    let aiPlaceN = 0;
    let oneBox = 0;
    for (const p of pins) {
      const meta = p.proxyMeta as any;
      const pos = meta?.aiPosition;
      if (typeof pos === 'number' && pos > 0) {
        aiPlaceSum += pos;
        aiPlaceN++;
        if (pos === 1) oneBox++;
      }
    }
    const avgAiPlace = aiPlaceN ? aiPlaceSum / aiPlaceN : null;
    const oneBoxRate = (oneBox / n) * 100;
    const aiPlaceScore = avgAiPlace ? Math.max(0, 100 - (avgAiPlace - 1) * 20) : aioCiteRate;

    // Local Visibility Score: Map 40% + AIO presence 30% + AI place 20% + OneBox 10%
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
        pins: n,
        top3,
        soLv,
        avgRank,
        aioRate,
        aioCiteRate,
        avgAiPlace,
        oneBoxRate,
        aiPlaceScore,
        lvs,
      },
      receiptLineage: { scanIds: [scan.id], pinCount: n },
      soLvQ50: lvs,
      baselineSoLv: soLv,
      baselineRank: avgRank,
      rankQ50: Math.round(avgRank),
      aioProb: aioCiteRate / 100,
      oneBoxProb: oneBoxRate / 100,
      modelVersion: 'v2-aio-lvs',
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
