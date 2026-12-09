// apps/nextjs/src/app/api/forecast/charts/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';
import { getAuthenticatedUser } from '@/lib/auth';

async function getForecastEntitlement(userId: string) {
  return { locked: false, isPro: true };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const scanId = searchParams.get('scanId');
  const horizonDays = Number(searchParams.get('horizonDays') ?? 7);

  if (!scanId || ![7, 14, 30].includes(horizonDays)) return NextResponse.json({ error: 'Valid scanId and horizonDays required' }, { status: 400 });

  let userId: string;
  try {
    userId = (await getAuthenticatedUser()).id;
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const scan = await db.gridScan.findFirst({
    where: { id: scanId, userId },
    select: { id: true, userId: true, campaignId: true, keyword: true, status: true, targetType: true, completedAt: true, totalPins: true, completedPins: true, failedPins: true, solv: true, aioTriggerRate: true, aioCitationRate: true },
  });
  if (!scan) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const ent = await getForecastEntitlement(userId);
  const observed = { completedPins: scan.completedPins, totalPins: scan.totalPins, solv: scan.solv, aioTriggerRate: scan.aioTriggerRate, aioCitationRate: scan.aioCitationRate };
  const supported = ['mobile_maps', 'mobile_chrome', 'mobile_google'].includes(scan.targetType);
  const eligibility = !supported ? 'unsupported_surface'
    : scan.status === 'FAILED' || scan.status === 'PARTIAL' ? 'incomplete_scan'
    : scan.status !== 'COMPLETED' || !scan.completedAt ? 'scan_in_progress'
    : scan.solv == null ? 'no_local_results'
    : scan.failedPins !== 0 || scan.completedPins !== scan.totalPins ? 'incomplete_scan'
    : null;
  if (eligibility) return NextResponse.json({ points: [], pins: [], locked: ent.locked, source: 'unavailable', status: eligibility, observed }, { headers: { 'Cache-Control': 'no-store' } });

  const history = await db.forecast.findMany({
    where: {
      userId,
      campaignId: scan.campaignId,
      keyword: scan.keyword,
      horizonDays,
      rowIdx: -1,
      colIdx: -1,
      modelVersion: 'v1-gamma-poisson',
      asOfTimestamp: { lte: scan.completedAt! },
    },
    orderBy: { asOfTimestamp: 'desc' },
    take: 30,
  });

  // Forecast and observed SoLV are stored in percentage points (0–100).
  // Do not substitute actual scans for missing model predictions.
  const points = history.reverse().filter(f => f.soLvQ50 != null && f.baselineSoLv != null).map(f => ({
    date: f.asOfTimestamp.toISOString().slice(0, 10),
    forecast: f.soLvQ50!,
    actual: f.baselineSoLv!,
    lower: ent.locked ? undefined : f.soLvQ10 ?? undefined,
    upper: ent.locked ? undefined : f.soLvQ90 ?? undefined,
    isOutlier: Boolean(f.uncertaintyReason),
  }));

  const pins = await db.forecast.findMany({
    where: { scanId, userId, horizonDays, rowIdx: { gte: 0 }, modelVersion: 'v1-gamma-poisson', asOfTimestamp: scan.completedAt! },
    orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }],
  });

  return NextResponse.json({
    points,
    pins: ent.locked ? [] : pins.map(p => { const { deviceId: _device, ...lineage } = (p.receiptLineage ?? {}) as Record<string, unknown>; return { ...p, receiptLineage: lineage }; }),
    locked: ent.locked,
    source: points.length ? 'forecast' : 'pending',
    status: history.some(f => f.scanId === scanId && f.asOfTimestamp.getTime() === scan.completedAt!.getTime()) ? 'ready' : 'pending',
    observed,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
