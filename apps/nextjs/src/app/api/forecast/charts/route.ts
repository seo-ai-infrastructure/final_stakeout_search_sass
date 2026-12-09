// apps/nextjs/src/app/api/forecast/charts/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

async function getForecastEntitlement(userId: string) {
  return { locked: false, isPro: true };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const scanId = searchParams.get('scanId');
  const horizonDays = Number(searchParams.get('horizonDays') ?? 7);

  if (!scanId) return NextResponse.json({ error: 'scanId required' }, { status: 400 });

  const scan = await db.gridScan.findUnique({
    where: { id: scanId },
    select: { userId: true, campaignId: true, keyword: true },
  });
  if (!scan) return NextResponse.json({ points: [], pins: [] });

  const ent = await getForecastEntitlement(scan.userId);

  // Prefer Forecast rollup rows
  let history = await db.forecast.findMany({
    where: {
      userId: scan.userId,
      campaignId: scan.campaignId,
      keyword: scan.keyword,
      horizonDays,
      rowIdx: -1,
      colIdx: -1,
    },
    orderBy: { asOfTimestamp: 'asc' },
    take: 30,
  });

  let points = history.map((f) => ({
    date: f.asOfTimestamp.toISOString().slice(0, 10),
    forecast: f.soLvQ50 ?? 0,
    actual: f.baselineSoLv ?? f.soLvQ50 ?? 0,
    lower: ent.locked ? undefined : (f.soLvQ10 ?? f.soLvQ50 ?? 0),
    upper: ent.locked ? undefined : (f.soLvQ90 ?? f.soLvQ50 ?? 0),
    isOutlier: Boolean(f.uncertaintyReason),
  }));

  // Fallback: use existing GridScan SoLV history (same as Compare)
  if (points.length < 2) {
    const scans = await db.gridScan.findMany({
      where: {
        userId: scan.userId,
        campaignId: scan.campaignId,
        keyword: scan.keyword,
        status: { in: ['COMPLETED', 'PARTIAL'] },
      },
      select: { id: true, createdAt: true, solv: true, completedAt: true },
      orderBy: { createdAt: 'asc' },
      take: 30,
    });

    points = scans
      .filter((s) => s.solv != null)
      .map((s) => ({
        date: (s.completedAt ?? s.createdAt).toISOString().slice(0, 10),
        forecast: s.solv ?? 0,
        actual: s.solv ?? 0,
        lower: ent.locked ? undefined : Math.max(0, (s.solv ?? 0) - 0.1),
        upper: ent.locked ? undefined : Math.min(1, (s.solv ?? 0) + 0.1),
        isOutlier: false,
      }));
  }

  const pins = await db.forecast.findMany({
    where: { scanId, userId: scan.userId, horizonDays, rowIdx: { gte: 0 } },
    orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }],
  });

  return NextResponse.json({
    points,
    pins: ent.locked ? [] : pins,
    locked: ent.locked,
    source: history.length >= 2 ? 'forecast' : 'scans',
  });
}
