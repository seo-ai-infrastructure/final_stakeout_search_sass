import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const scanId = new URL(req.url).searchParams.get('scanId') ?? '';
  try {
    const { db } = await import('@stakeout/db');
    const anyDb = db as any;

    const scan = await anyDb.gridScan.findUnique({
      where: { id: scanId },
      select: { campaignId: true, keyword: true, userId: true, targetBusiness: true },
    });
    if (!scan) return NextResponse.json({ error: 'scan not found', points: [] });

    // 1. Exact campaign + keyword
    let forecasts = await anyDb.forecast.findMany({
      where: { campaignId: scan.campaignId, keyword: scan.keyword },
      orderBy: { asOfTimestamp: 'asc' },
      take: 60,
    });

    // 2. Same user + keyword
    if (forecasts.length < 2) {
      forecasts = await anyDb.forecast.findMany({
        where: { userId: scan.userId, keyword: scan.keyword },
        orderBy: { asOfTimestamp: 'asc' },
        take: 60,
      });
    }

    // 3. Same user + target business (any keyword)
    if (forecasts.length < 2) {
      forecasts = await anyDb.forecast.findMany({
        where: { userId: scan.userId, targetBusiness: scan.targetBusiness },
        orderBy: { asOfTimestamp: 'asc' },
        take: 60,
      });
    }

    const points = forecasts.map((f: any) => ({
      date: f.asOfTimestamp?.toISOString?.().slice(0, 10),
      forecast: f.soLvQ50 ?? 0,
      actual: f.baselineSoLv ?? 0,
      lower: f.rankQ10,
      upper: f.rankQ90,
    }));

    return NextResponse.json({
      points,
      count: points.length,
      matchedOn: forecasts.length ? 'yes' : 'none',
      keyword: scan.keyword,
    });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e), points: [] });
  }
}
