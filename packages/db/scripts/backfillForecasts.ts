// Replay eligible historical scans with the same queue and worker used for new scans.
import { db } from '@stakeout/db';
import { redis } from '@stakeout/core/redis';
import { enqueueScanForecast, closeForecastQueue, FORECAST_SURFACES } from '@stakeout/core/forecastQueue';

async function main() {
  const scans = await db.gridScan.findMany({
    where: { status: 'COMPLETED', completedAt: { not: null }, solv: { not: null }, failedPins: 0, targetType: { in: FORECAST_SURFACES } },
    orderBy: { completedAt: 'asc' }, select: { id: true },
  });
  let queued = 0;
  for (const scan of scans) if (await enqueueScanForecast(scan.id)) queued++;
  console.info('[forecast] submitted historical scans', queued);
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await closeForecastQueue();
  await redis().quit();
  await db.$disconnect();
});
