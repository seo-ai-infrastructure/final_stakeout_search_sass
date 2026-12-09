// apps/nextjs/src/app/api/forecast/charts/route.ts
// Returns chart history (grid rollup) and pin-level forecasts for the Inference view.

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const scanId = searchParams.get('scanId');
  const horizonDays = Number(searchParams.get('horizonDays') ?? 7);

  if (!scanId) {
    return NextResponse.json({ error: 'scanId required' }, { status: 400 });
  }

  const anchor = await db.forecast.findFirst({
    where: { scanId },
    select: { userId: true, campaignId: true, keyword: true },
  });

  if (!anchor) {
    return NextResponse.json({ points: [], pins: [] });
  }

  // Grid-rollup history for top charts
  const history = await db.forecast.findMany({
    where: {
      userId: anchor.userId,
      campaignId: anchor.campaignId,
      keyword: anchor.keyword,
      horizonDays,
      rowIdx: -1,
      colIdx: -1,
    },
    orderBy: { asOfTimestamp: 'asc' },
    take: 30,
  });

  // Pin-level rows for the active scan
  const pins = await db.forecast.findMany({
    where: {
      scanId,
      userId: anchor.userId,
      horizonDays,
      rowIdx: { gte: 0 },
    },
    orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }],
  });

  const points = history.map((f) => ({
    date: f.asOfTimestamp.toISOString().slice(0, 10),
    forecast: f.soLvQ50 ?? 0,
    actual: f.baselineSoLv ?? 0,
    lower: f.soLvQ10 ?? f.soLvQ50 ?? 0,
    upper: f.soLvQ90 ?? f.soLvQ50 ?? 0,
    isOutlier: Boolean(f.uncertaintyReason),
  }));

  return NextResponse.json({ points, pins });
}
