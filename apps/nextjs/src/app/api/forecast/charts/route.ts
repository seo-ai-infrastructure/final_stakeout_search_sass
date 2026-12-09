// Charts API — returns forecasts for the same campaign + keyword.
// Requires the scan to exist. Add session/share-token ownership check as needed.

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

  // TODO: verify session userId === scan.userId or valid share token
  // For now we only return data for an existing scan (no open enumeration).

  const forecasts = await db.forecast.findMany({
    where: {
      campaignId: scan.campaignId,
      keyword: scan.keyword,
    },
    orderBy: { asOfTimestamp: 'asc' },
    take: 60,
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
