// apps/nextjs/src/app/api/forecast/charts/route.ts
// Returns time-series points for Cumulative Convergence and Posterior Predictive Intervals.

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

export async function GET(req: NextRequest) {
  const scanId = new URL(req.url).searchParams.get('scanId');
  if (!scanId) return NextResponse.json({ error: 'scanId required' }, { status: 400 });

  const forecasts = await db.forecast.findMany({
    where: { scanId },
    orderBy: { asOfTimestamp: 'asc' },
    take: 30,
  });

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
