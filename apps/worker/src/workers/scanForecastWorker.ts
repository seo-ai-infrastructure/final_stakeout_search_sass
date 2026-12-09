import { Job, Worker } from 'bullmq';
import { db } from '@stakeout/db';
import { computeAiForecasts } from '../jobs/computeAiForecasts';
import { computeTemporalForecasts } from '@stakeout/core/temporalForecastStore';
import { persistScanDynamics } from '@stakeout/core/searchDynamicsStore';
import { createRedisClient } from '@stakeout/core/redis';
import { FORECAST_QUEUE, type ForecastJobData } from '@stakeout/core/forecastQueue';
import { computeAndPersistMultiHorizonForecasts } from '../jobs/computeScanForecasts';
import { loadForecastScan } from '../jobs/loadForecastScan';

export async function handleScanForecastJob(job: Job<ForecastJobData>) {
  const { scanId, completedAt } = job.data;
  if (!scanId) throw new Error('Missing scanId');
  const startedAt = Date.now();
  const payload = await loadForecastScan(scanId, completedAt);
  // Preserve local forecasts already complete for this exact scan revision.
  const localCount = payload ? await db.forecast.count({ where: { scanId, userId: payload.userId, rowIdx: -1, colIdx: -1, horizonDays: { in: [7, 14, 30] }, asOfTimestamp: payload.asOfTimestamp } }) : 0;
  const horizons = payload && localCount < 3 ? await computeAndPersistMultiHorizonForecasts(payload) : [];
  const upsertedCount = horizons.reduce((sum, result) => sum + result.upsertedCount, 0);
  const aiCount = await db.aiForecast.count({where:{scanId,rowIdx:-1,colIdx:-1,horizonDays:{in:[7,14,30]},asOfTimestamp:new Date(completedAt)}});
  const aiUpsertedCount = aiCount < 3 ? await computeAiForecasts(scanId, completedAt) : 0;
  const temporalCount = await computeTemporalForecasts(scanId,completedAt);
  const dynamicsSaved = await persistScanDynamics(scanId,completedAt);
  console.info('[forecast] compute_succeeded', { scanId, upsertedCount, aiUpsertedCount, durationMs: Date.now() - startedAt });
  await job.log(`Persisted ${upsertedCount} local and ${aiUpsertedCount} AI forecast rows`);
  return { scanId, upsertedCount, aiUpsertedCount, temporalCount, dynamicsSaved, horizons };
}

export function createScanForecastWorker(connection = createRedisClient('worker:scan-forecasts')) {
  const worker = new Worker<ForecastJobData>(FORECAST_QUEUE, handleScanForecastJob, { connection, concurrency: 1 });
  worker.on('ready', () => console.info('[forecast] scan-forecasts worker ready'));
  worker.on('failed', (job, error) => console.error('[forecast] job_failed', job?.id, error.message));
  worker.on('error', error => console.error('[forecast] worker_connection_error', error.message));
  return worker;
}
