import { Queue, Worker } from 'bullmq';
import { createRedisClient, redis } from '@stakeout/core/redis';
import { processOfficeAutomations } from '@stakeout/core/officeAutomation';
import {
  OFFICE_QUEUE_NAME, claimOfficeStep, completeOfficeStep, dispatchOfficeWork,
  failOfficeStep, officeWorkerHeartbeat, recoverOfficeWork, runOfficeStep,
  type OfficeDispatchMessage,
} from '@stakeout/core/officeRuntime';

/**
 * Independent queue and claim limits keep Office analysis away from the phone queue. The
 * migration is run explicitly before enabling this worker; startup never changes the schema.
 */
export async function startOfficeWorker(): Promise<{ close(): Promise<void> }> {
  const connection = createRedisClient('worker:stakeout-office');
  const queue = new Queue<OfficeDispatchMessage>(OFFICE_QUEUE_NAME, { connection: redis() });
  let closing = false, ticking = false;
  const publish = async (id: string, message: OfficeDispatchMessage) => {
    await queue.add('step', message, { jobId: id, attempts: 1, removeOnComplete: 500, removeOnFail: 500 });
  };
  const worker = new Worker<OfficeDispatchMessage>(OFFICE_QUEUE_NAME, async (job) => {
    if (closing) return;
    const data = job.data;
    if (!data || typeof data.stepId !== 'string' || !Number.isInteger(data.generation)) return;
    const claim = await claimOfficeStep(data.stepId, data.generation);
    if (!claim) return;
    try {
      const output = await runOfficeStep(claim);
      await completeOfficeStep(claim, output);
    } catch (error) {
      await failOfficeStep(claim, error);
    }
    if (!closing) await dispatchOfficeWork(publish);
  }, {
    connection,
    concurrency: 2,
    // Postgres owns recovery and its fencing token. BullMQ must not independently retry steps.
    maxStalledCount: 0,
    lockDuration: 150_000,
  });
  worker.on('error', () => console.warn('[office] queue connection unavailable; durable assignments remain saved'));
  worker.on('failed', () => console.warn('[office] delivery interrupted; durable recovery will inspect the step'));

  const tick = async () => {
    if (closing || ticking) return;
    ticking = true;
    try {
      await recoverOfficeWork();
      await processOfficeAutomations();
      await dispatchOfficeWork(publish);
      if (connection.status === 'ready' && worker.isRunning()) await officeWorkerHeartbeat();
    } catch {
      console.warn('[office] recovery temporarily unavailable; no assignment state discarded');
    } finally { ticking = false; }
  };
  await worker.waitUntilReady();
  await tick();
  const interval = setInterval(() => void tick(), 15_000);
  interval.unref();
  console.log('[office] Seven specialist workflows ready; saved-source briefs and optional bounded AI interpretation, zero new phone sessions');
  return {
    async close() {
      closing = true;
      clearInterval(interval);
      await worker.close();
      await queue.close();
      await connection.quit();
    },
  };
}
