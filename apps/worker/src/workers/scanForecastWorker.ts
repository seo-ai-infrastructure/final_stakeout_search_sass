import { Job, Worker } from 'bullmq';
import { createRedisClient } from '@stakeout/core/redis';
import { FORECAST_QUEUE, type ForecastJobData } from '@stakeout/core/forecastQueue';
import { computeAndPersistMultiHorizonForecasts } from '../jobs/computeScanForecasts';
import { loadForecastScan } from '../jobs/loadForecastScan';

export async function handleScanForecastJob(job: Job<ForecastJobData>) {
  const { scanId, completedAt } = job.data;
  if (!scanId) throw new Error('Missing scanId');
  const payload = await loadForecastScan(scanId, completedAt);
  if (!payload) {
    await job.log('Skipped: scan is ineligible, changed, or has no local-rank observations.');
    return { scanId, upsertedCount: 0, horizons: [] };
  }
  const startedAt = Date.now();
  const horizons = await computeAndPersistMultiHorizonForecasts(payload);
  const upsertedCount = horizons.reduce((sum, result) => sum + result.upsertedCount, 0);
  console.info('[forecast] compute_succeeded', { scanId, upsertedCount, horizons: horizons.map(h => h.horizonDays), durationMs: Date.now() - startedAt });
  await job.log(`Persisted ${upsertedCount} forecast rows across 7, 14 and 30 days`);
  return { scanId, upsertedCount, horizons };
}

export function createScanForecastWorker(connection = createRedisClient('worker:scan-forecasts')) {
  const worker = new Worker<ForecastJobData>(FORECAST_QUEUE, handleScanForecastJob, { connection, concurrency: 1 });
  worker.on('ready', () => console.info('[forecast] scan-forecasts worker ready'));
  worker.on('failed', (job, error) => console.error('[forecast] job_failed', job?.id, error.message));
  worker.on('error', error => console.error('[forecast] worker_connection_error', error.message));
  return worker;
}
