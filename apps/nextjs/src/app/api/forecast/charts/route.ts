// Charts API — campaign+keyword first, falls back to userId+keyword
// so historical backfill data still shows.

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

export async function GET(req: NextRequest) {
  const scanId = new URL(req.url).searchParams.get('scanId');
  if (!scanId) return NextResponse.json({ error: 'scanId required' }, { status: 400 });

  const scan = await db.gridScan.findUnique({
    where: { id: scanId },
    select: { id: true, campaignId: true, keyword: true, userId: true },
  });
  if (!scan) return NextResponse.json({ error: 'not found' }, { status: 404 });

  let forecasts = await db.forecast.findMany({
    where: { campaignId: scan.campaignId, keyword: scan.keyword },
    orderBy: { asOfTimestamp: 'asc' },
    take: 60,
  });

  // Fallback: same user + keyword (covers backfill rows with different campaignIds)
  if (forecasts.length < 2) {
    forecasts = await db.forecast.findMany({
      where: { userId: scan.userId, keyword: scan.keyword },
      orderBy: { asOfTimestamp: 'asc' },
      take: 60,
    });
  }

  const points = forecasts.map((f) => ({
    date: f.asOfTimestamp.toISOString().slice(0, 10),
    forecast: f.soLvQ50 ?? 0,
    actual: f.baselineSoLv ?? 0,
    lower: f.rankQ10,
    upper: f.rankQ90,
    isOutlier: false,
  }));

  return NextResponse.json({ points });
}
