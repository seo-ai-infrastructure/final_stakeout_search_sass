// Backfill Forecast rows from completed scans, including AIO / OneBox / ad signals.

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

export async function POST(req: NextRequest) {
  const expected = process.env.BACKFILL_SECRET;
  if (!expected) return NextResponse.json({ error: 'backfill disabled' }, { status: 410 });
  if (req.headers.get('x-backfill-secret') !== expected) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const scans = await db.gridScan.findMany({
    where: { status: 'COMPLETED' },
    include: { pins: { where: { status: 'COMPLETED' } } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  let created = 0;
  for (const scan of scans) {
    const existing = await db.forecast.count({ where: { scanId: scan.id } });
    if (existing > 0) continue;

    const pins = scan.pins.filter(p => p.status === 'COMPLETED');
    if (!pins.length) continue;

    const n = pins.length;
    const top3 = pins.filter(p => p.rankFound != null && p.rankFound <= 3).length;
    const soLv = (top3 / n) * 100;
    const avgRank = pins.reduce((s, p) => s + (p.rankFound ?? 20), 0) / n;

    const aioPins = pins.filter(p => p.hasAiOverview).length;
    const aioCited = pins.filter(p => p.targetCitedInAi).length;
    const aioRate = (aioPins / n) * 100;
    const aioCiteRate = (aioCited / n) * 100;

    // OneBox / AI position from proxyMeta when present
    let oneBox = 0;
    let adPressure = 0;
    for (const p of pins) {
      const meta = p.proxyMeta as any;
      if (meta?.aiPosition === 1 || meta?.aiLead) oneBox++;
      if (meta?.finderShown === false) adPressure++; // rough proxy for heavy ads
    }
    const oneBoxRate = (oneBox / n) * 100;
    const adRate = (adPressure / n) * 100;

    // Simple blended Local Visibility Score
    const lvs = soLv * 0.5 + aioCiteRate * 0.25 + oneBoxRate * 0.15 + (100 - adRate) * 0.1;

    await db.forecast.create({
      data: {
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
          avgRank,
          aioRate,
          aioCiteRate,
          oneBoxRate,
          adRate,
          lvs,
        },
        receiptLineage: { scanIds: [scan.id], pinCount: n },
        soLvQ50: lvs,
        baselineSoLv: soLv,
        baselineRank: avgRank,
        rankQ50: Math.round(avgRank),
        aioProb: aioCiteRate / 100,
        oneBoxProb: oneBoxRate / 100,
        modelVersion: 'v1-backfill-lvs',
      },
    });
    created++;
  }

  return NextResponse.json({ created, scanned: scans.length });
}
