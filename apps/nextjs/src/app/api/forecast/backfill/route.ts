import { NextRequest, NextResponse } from 'next/server';
import { reconcileScanForecasts } from '@stakeout/core/forecastQueue';

export async function POST(req: NextRequest) {
  const expected = process.env.BACKFILL_SECRET;
  if (!expected) return NextResponse.json({ error: 'backfill disabled' }, { status: 410 });
  if (req.headers.get('x-backfill-secret') !== expected) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  // Historical scans use the same worker as current scans. Do not overwrite
  // forecast rows with the retired volatility/competition scoring formula.
  const queued = await reconcileScanForecasts(50);
  return NextResponse.json({ queued, status: 'queued_for_processing' });
}
