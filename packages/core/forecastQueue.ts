import { Queue } from 'bullmq';
import { redis } from './redis';
import { db } from '@stakeout/db';
import { AI_FORECAST_SURFACES } from './aiForecast';

export const FORECAST_QUEUE = 'scan-forecasts';
export const FORECAST_SURFACES = ['mobile_maps', 'mobile_chrome', 'mobile_google'];
export type ForecastJobData = { scanId: string; completedAt: string };
let queue: Queue<ForecastJobData> | undefined;
function forecastQueue() {
  return queue ??= new Queue<ForecastJobData>(FORECAST_QUEUE, { connection: redis() });
}

export async function enqueueScanForecast(scanId: string) {
  const scan = await db.gridScan.findUnique({
    where: { id: scanId },
    select: { id: true, status: true, targetType: true, completedAt: true, solv: true, failedPins: true, completedPins: true, totalPins: true },
  });
  if (!scan || scan.status !== 'COMPLETED' || !scan.completedAt || (scan.solv == null && !AI_FORECAST_SURFACES.includes(scan.targetType)) ||
      scan.failedPins !== 0 || scan.completedPins !== scan.totalPins ||
      !FORECAST_SURFACES.includes(scan.targetType)) return false;
  await forecastQueue().add('compute-scan-forecast', {
    scanId, completedAt: scan.completedAt.toISOString(),
  }, {
    jobId: `forecast-v4-${scanId}-${scan.completedAt.getTime()}`,
    attempts: 3, backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: { count: 500 }, removeOnFail: { count: 1000 },
  });
  return true;
}

// Bound recovery to recent eligible scans. Missing rollups are discoverable after a
// crash between the scan transaction and enqueue, or after deployment of this feature.
export async function reconcileScanForecasts(limit = 50) {
  const scans = await db.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM "GridScan" s
    WHERE s.status = 'COMPLETED' AND s."completedAt" IS NOT NULL
      AND s."failedPins" = 0 AND s."completedPins" = s."totalPins"
      AND s."targetType" IN ('mobile_maps','mobile_chrome','mobile_google')
      AND (s.solv IS NOT NULL OR s."targetType" IN ('mobile_chrome','mobile_google'))
      AND (
        NOT EXISTS (SELECT 1 FROM "ScanDynamics" d WHERE d."scanId"=s.id AND d."userId"=s."userId" AND d."asOfTimestamp"=s."completedAt" AND d."modelVersion"='observed-dynamics-v1')
        OR (SELECT count(*) FROM "TemporalForecast" t WHERE t."scanId"=s.id AND t."userId"=s."userId"
          AND t."rowIdx"=-1 AND t."colIdx"=-1 AND t."asOfTimestamp"=s."completedAt"
          AND t."modelVersion"='temporal-damped-v1' AND t."horizonDays" IN (7,14,30)) < 3
        OR (s.solv IS NOT NULL AND (SELECT count(*) FROM "Forecast" f
          WHERE f."scanId" = s.id AND f."userId" = s."userId" AND f."rowIdx" = -1 AND f."colIdx" = -1
          AND f."horizonDays" IN (7,14,30) AND f."asOfTimestamp" = s."completedAt") < 3)
        OR (s."targetType" IN ('mobile_chrome','mobile_google') AND (SELECT count(*) FROM "AiForecast" a
          WHERE a."scanId" = s.id AND a."userId" = s."userId" AND a."rowIdx" = -1 AND a."colIdx" = -1
          AND a."horizonDays" IN (7,14,30) AND a."asOfTimestamp" = s."completedAt") < 3)
      )
    ORDER BY s."completedAt" DESC LIMIT ${limit}`;
  let queued = 0;
  for (const scan of scans.reverse()) if (await enqueueScanForecast(scan.id)) queued++;
  return queued;
}

export async function closeForecastQueue() {
  if (queue) await queue.close();
}
