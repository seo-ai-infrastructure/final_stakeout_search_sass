import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const scanId = new URL(req.url).searchParams.get('scanId') ?? '';
  try {
    const { db } = await import('@stakeout/db');
    const anyDb = db as any;
    if (!anyDb.forecast) {
      return NextResponse.json({ error: 'no forecast on client', scanId, points: [] });
    }
    const scan = await anyDb.gridScan.findUnique({
      where: { id: scanId },
      select: { campaignId: true, keyword: true, userId: true },
    });
    if (!scan) return NextResponse.json({ error: 'scan not found', points: [] });

    const forecasts = await anyDb.forecast.findMany({
      where: { userId: scan.userId, keyword: scan.keyword },
      orderBy: { asOfTimestamp: 'asc' },
      take: 30,
    });
    return NextResponse.json({
      points: forecasts.map((f: any) => ({
        date: f.asOfTimestamp?.toISOString?.().slice(0, 10),
        forecast: f.soLvQ50 ?? 0,
        actual: f.baselineSoLv ?? 0,
      })),
      count: forecasts.length,
    });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e), scanId, points: [] });
  }
}
