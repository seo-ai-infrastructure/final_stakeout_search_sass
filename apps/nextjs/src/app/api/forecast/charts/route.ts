// apps/nextjs/src/app/api/forecast/charts/route.ts
// Returns time-series points for Cumulative Convergence and Posterior Predictive Intervals.
// Safe until the Forecast model is added to the Prisma schema.

import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const scanId = new URL(req.url).searchParams.get('scanId');
  if (!scanId) return NextResponse.json({ error: 'scanId required' }, { status: 400 });

  // TODO: replace with db.forecast.findMany once the Forecast model is migrated
  return NextResponse.json({ points: [] });
}
