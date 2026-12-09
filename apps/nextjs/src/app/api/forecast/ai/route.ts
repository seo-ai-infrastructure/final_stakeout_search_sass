import { NextRequest, NextResponse } from 'next/server';
import { db } from '@stakeout/db';
import { AI_FORECAST_MODEL, AI_FORECAST_SURFACES } from '@stakeout/core/aiForecast';
import { getSettings } from '@stakeout/core/settings';
import { getAuthenticatedUser } from '@/lib/auth';

const response = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export async function GET(req: NextRequest) {
  let user;
  try { user = await getAuthenticatedUser(); } catch { return response({ error: 'Unauthorized' }, 401); }
  const scanId = req.nextUrl.searchParams.get('scanId');
  const horizonDays = Number(req.nextUrl.searchParams.get('horizonDays') ?? 7);
  if (!scanId || ![7,14,30].includes(horizonDays)) return response({ error: 'Valid scanId and horizonDays required' }, 400);
  const scan = await db.gridScan.findFirst({ where: { id: scanId, userId: user.id }, select: { id: true, userId: true, campaignId: true, keyword: true, targetType: true, status: true, completedAt: true, completedPins: true, totalPins: true, failedPins: true } });
  if (!scan) return response({ error: 'Not found' }, 404);
  if (!AI_FORECAST_SURFACES.includes(scan.targetType)) return response({ status: 'unsupported' });
  if (scan.status === 'PARTIAL' || scan.status === 'FAILED') return response({ status: 'incomplete' });
  if (scan.status !== 'COMPLETED' || !scan.completedAt || scan.failedPins || scan.completedPins !== scan.totalPins) return response({ status: 'pending' });
  const flags = user.role === 'ADMIN' || (await getSettings().catch(() => null))?.aiFlagsForCustomers === true;
  const rows = await db.aiForecast.findMany({ where: { userId: user.id, scanId, horizonDays, modelVersion: AI_FORECAST_MODEL, asOfTimestamp: scan.completedAt }, orderBy: [{ rowIdx: 'asc' }, { colIdx: 'asc' }] });
  const history = await db.aiForecast.findMany({ where: { userId: user.id, campaignId: scan.campaignId, keyword: scan.keyword, horizonDays, modelVersion: AI_FORECAST_MODEL, rowIdx: -1, colIdx: -1, asOfTimestamp: { lte: scan.completedAt } }, orderBy: { asOfTimestamp: 'desc' }, take: 30 });
  const project = (r: typeof rows[number]) => {
    const all = (r.metrics ?? {}) as Record<string, unknown>;
    const metrics = flags ? all : { trigger: all.trigger, visible: all.visible, overallVisibility: all.overallVisibility };
    return { rowIdx: r.rowIdx, colIdx: r.colIdx, asOf: r.asOfTimestamp.toISOString(), metrics, observed: r.observed, sampleScans: r.sampleScans };
  };
  const rollup = rows.find(r => r.rowIdx === -1 && r.colIdx === -1);
  return response({ status: rollup ? 'ready' : 'pending', rollup: rollup ? project(rollup) : null, pins: rows.filter(r => r.rowIdx >= 0).map(project), history: history.reverse().map(project) });
}
