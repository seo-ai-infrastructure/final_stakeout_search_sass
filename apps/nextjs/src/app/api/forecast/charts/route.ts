// apps/nextjs/src/app/api/forecast/charts/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

async function getForecastEntitlement(userId: string) {
  // v1 stub: full access for everyone. Replace with real trial/plan check later.
  return { locked: false, isPro: true };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const scanId = searchParams.get('scanId');
  const horizonDays = Number(searchParams.get('horizonDays') ?? 7);

  if (!scanId) return NextResponse.json({ error: 'scanId required' }, { status: 400 });

  const anchor = await db.forecast.findFirst({
    where: { scanId },
    select: { userId: true, campaignId: true, keyword: true },
  });

  if (!anchor) return NextResponse.json({ points: [], pins: [] });

  const ent = await getForecastEntitlement(anchor.userId);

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

  const pins = await db.forecast.findMany({
    where: { scanId, userId: anchor.userId, horizonDays, rowIdx: { gte: 0 } },
    orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }],
  });

  const points = history.map((f) => ({
    date: f.asOfTimestamp.toISOString().slice(0, 10),
    forecast: f.soLvQ50 ?? 0,
    actual: f.baselineSoLv ?? 0,
    lower: ent.locked ? undefined : (f.soLvQ10 ?? f.soLvQ50 ?? 0),
    upper: ent.locked ? undefined : (f.soLvQ90 ?? f.soLvQ50 ?? 0),
    isOutlier: Boolean(f.uncertaintyReason),
  }));

  return NextResponse.json({
    points,
    pins: ent.locked ? [] : pins,
    locked: ent.locked,
  });
}
