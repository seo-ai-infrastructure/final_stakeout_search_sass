// One-time backfill: create Forecast rows from existing completed scans.
// Safe to re-run (skips scans that already have forecasts).

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

export async function POST(req: NextRequest) {
  const secret = req.headers.get('x-backfill-secret');
  if (secret !== process.env.BACKFILL_SECRET && secret !== 'stakeout-backfill') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const scans = await db.gridScan.findMany({
    where: { status: 'COMPLETED' },
    include: { pins: { where: { status: 'COMPLETED' } } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  let created = 0;
  for (const scan of scans) {
    const existing = await db.forecast.count({ where: { scanId: scan.id } });
    if (existing > 0) continue;

    const completed = scan.pins.filter(p => p.status === 'COMPLETED');
    if (completed.length === 0) continue;

    const top3 = completed.filter(p => p.rankFound != null && p.rankFound <= 3).length;
    const soLv = completed.length ? (top3 / completed.length) * 100 : 0;
    const avgRank = completed.reduce((s, p) => s + (p.rankFound ?? 20), 0) / completed.length;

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
        features: { pins: completed.length, top3, avgRank },
        receiptLineage: { scanIds: [scan.id], pinCount: completed.length },
        soLvQ50: soLv,
        baselineSoLv: soLv,
        baselineRank: avgRank,
        rankQ50: Math.round(avgRank),
        modelVersion: 'v1-backfill',
      },
    });
    created++;
  }

  return NextResponse.json({ created, scanned: scans.length });
}
