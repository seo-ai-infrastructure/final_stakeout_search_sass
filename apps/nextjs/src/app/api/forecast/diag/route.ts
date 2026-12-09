import { NextResponse } from 'next/server';

export async function GET() {
  try {
    const { db } = await import('@stakeout/db');
    const anyDb = db as any;
    const hasForecast = !!anyDb.forecast;
    let forecastCount = null;
    let sample = null;
    let error = null;
    if (hasForecast) {
      try {
        forecastCount = await anyDb.forecast.count();
        sample = await anyDb.forecast.findFirst({ orderBy: { createdAt: 'desc' } });
      } catch (e: any) {
        error = e.message;
      }
    }
    const scanCount = await anyDb.gridScan.count({ where: { status: 'COMPLETED' } });
    return NextResponse.json({
      hasForecastModel: hasForecast,
      forecastCount,
      sampleScanId: sample?.scanId ?? null,
      sampleKeyword: sample?.keyword ?? null,
      completedScans: scanCount,
      error,
    });
  } catch (e: any) {
    return NextResponse.json({ fatal: e.message });
  }
}
