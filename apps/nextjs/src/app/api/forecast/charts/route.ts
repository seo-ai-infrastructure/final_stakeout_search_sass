import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';

export async function GET(req: NextRequest) {
  const scanId = new URL(req.url).searchParams.get('scanId');
  if (!scanId) return NextResponse.json({ error: 'scanId required' }, { status: 400 });

  try {
    const scan = await db.gridScan.findUnique({
      where: { id: scanId },
      select: { id: true, campaignId: true, keyword: true, userId: true },
    });
    if (!scan) return NextResponse.json({ error: 'scan not found', points: [] });

    // @ts-ignore — forecast may not be generated yet
    if (!db.forecast) {
      return NextResponse.json({ error: 'forecast model not in client', points: [] });
    }

    let forecasts = await db.forecast.findMany({
      where: { campaignId: scan.campaignId, keyword: scan.keyword },
      orderBy: { asOfTimestamp: 'asc' },
      take: 60,
    });

    if (forecasts.length < 2) {
      forecasts = await db.forecast.findMany({
        where: { userId: scan.userId, keyword: scan.keyword },
        orderBy: { asOfTimestamp: 'asc' },
        take: 60,
      });
    }

    const points = forecasts.map((f: any) => ({
      date: f.asOfTimestamp.toISOString().slice(0, 10),
      forecast: f.soLvQ50 ?? 0,
      actual: f.baselineSoLv ?? 0,
      lower: f.rankQ10,
      upper: f.rankQ90,
    }));

    return NextResponse.json({ points, count: points.length });
  } catch (e: any) {
    return NextResponse.json({ error: e.message, points: [] }, { status: 200 });
  }
}
