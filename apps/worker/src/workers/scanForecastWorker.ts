import { Job, Worker } from 'bullmq';
import {
  computeAndPersistMultiHorizonForecasts,
  type CompletedPinObservation,
  type CompletedScanPayload,
} from '../jobs/computeScanForecasts';

export interface ScanCompletedJobData {
  scanId: string;
  userId: string;
  campaignId: string;
  keyword: string;
  targetBusiness: string;
  surface?: string;
  intent?: string;
  asOfTimestamp?: string | Date;
  horizonDays?: number;
  pins: CompletedPinObservation[];
}

export interface ScanForecastJobResult {
  scanId: string;
  upsertedCount: number;
  shrinkageWeight: number;
  scanCountInPool: number;
  soLvQ50: number;
  baselineSoLv: number;
  uncertaintyReason: string | null;
  durationMs: number;
}

function logEvent(level: 'info' | 'warn' | 'error', event: string, meta: Record<string, unknown>) {
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    service: 'stakeout-worker',
    queue: 'scan-forecasts',
    level,
    event,
    ...meta,
  });
  if (level === 'error') console.error(entry);
  else if (level === 'warn') console.warn(entry);
  else console.log(entry);
}

export async function handleScanForecastJob(job: Job<ScanCompletedJobData>): Promise<ScanForecastJobResult> {
  const startedAt = Date.now();
  const {
    scanId, userId, campaignId, keyword, targetBusiness,
    surface = 'local_pack', intent = 'local_service',
    asOfTimestamp, horizonDays = 7, pins,
  } = job.data;

  const baseMeta = { jobId: job.id, attempt: job.attemptsMade + 1, scanId, userId, campaignId, keyword, pinCount: pins?.length ?? 0 };

  if (!scanId || !userId || !campaignId || !keyword) {
    throw new Error('Invalid forecast job payload: missing scanId, userId, campaignId, or keyword');
  }

  if (!Array.isArray(pins) || pins.length === 0) {
    logEvent('warn', 'forecast.skipped_empty_pins', baseMeta);
    await job.log('Skipped forecast computation: scan completed with 0 pins.');
    return { scanId, upsertedCount: 0, shrinkageWeight: 1, scanCountInPool: 0, soLvQ50: 0, baselineSoLv: 0, uncertaintyReason: 'No pin observations in completed scan', durationMs: Date.now() - startedAt };
  }

  const parsedTimestamp = asOfTimestamp instanceof Date ? asOfTimestamp : asOfTimestamp ? new Date(asOfTimestamp) : new Date();
  if (Number.isNaN(parsedTimestamp.getTime())) {
    throw new Error(`Invalid asOfTimestamp in forecast job for scanId=${scanId}`);
  }

  const payload: CompletedScanPayload = {
    userId, campaignId, scanId, keyword, targetBusiness, surface, intent,
    asOfTimestamp: parsedTimestamp, horizonDays, pins,
  };

  logEvent('info', 'forecast.compute_started', { ...baseMeta, horizonDays, surface, intent });
  await job.log(`Computing ${horizonDays}d forecast across ${pins.length} pins for "${keyword}"`);

  try {
    const result = await computeAndPersistMultiHorizonForecasts(payload);
    const durationMs = Date.now() - startedAt;
    logEvent('info', 'forecast.compute_succeeded', { ...baseMeta, ...result, durationMs });
    await job.log(`Persisted ${result.upsertedCount} forecast rows (SoLV Q50: ${result.soLvQ50}%, shrinkage: ${Math.round(result.shrinkageWeight * 100)}%) in ${durationMs}ms`);
    return { scanId, ...result, durationMs };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack : undefined;
    logEvent('error', 'forecast.compute_failed', { ...baseMeta, durationMs, error: message, stack });
    await job.log(`Forecast computation failed on attempt ${job.attemptsMade + 1}: ${message}`);
    throw err;
  }
}

export function createScanForecastWorker(redisUrl: string) {
  const worker = new Worker<ScanCompletedJobData, ScanForecastJobResult>('scan-forecasts', handleScanForecastJob, {
    connection: { url: redisUrl },
    concurrency: 5,
  });

  worker.on('failed', (job, err) => {
    logEvent('error', 'forecast.job_failed_event', {
      jobId: job?.id,
      scanId: job?.data?.scanId,
      attemptsMade: job?.attemptsMade,
      maxAttempts: job?.opts?.attempts ?? 1,
      error: err.message,
    });
  });

  worker.on('error', (err) => {
    logEvent('error', 'forecast.worker_connection_error', { error: err.message });
  });

  return worker;
}
