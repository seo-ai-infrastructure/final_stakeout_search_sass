import type { JobsOptions } from 'bullmq';
import { CONVERSATION_PILOT_COUNTS } from '@stakeout/core/conversationPilot';

/** Queue identity for one authorized execution of a Conversation Loop point. */
export function conversationMeasureJob(pinId: string, retryKey: string | null) {
  return retryKey
    ? { jobId: pinId + '-' + retryKey, data: { pinId, conversationRetryKey: retryKey } }
    : { jobId: pinId, data: { pinId } };
}

export function conversationJobMatches(data: { conversationRetryKey?: unknown }, retryKey: string | null) {
  return (data.conversationRetryKey ?? null) === retryKey;
}

type RetryQueue = {
  getJob(id:string):Promise<{getState():Promise<string>; remove():Promise<void>} | undefined>;
  add(name:string, data:{pinId:string; conversationRetryKey?:string}, options:JobsOptions):Promise<unknown>;
};

/** A pre-release consumer acknowledges unknown pin states. Replace only those completed, unclaimed jobs.
 * Identical job IDs let the database intent survive a crash between discovering it and queueing it. */
export async function queueUnclaimedConversationRetry(queue:RetryQueue, pinId:string, retryKey:string, options:JobsOptions) {
  const {jobId,data} = conversationMeasureJob(pinId,retryKey);
  const old = await queue.getJob(jobId);
  if (old) {
    if (await old.getState() !== 'completed') return;
    await old.remove();
  }
  await queue.add('measure',data,{...options,jobId});
}

type PilotPin = {
  id: string; scanId: string;
  scan: {userId:string; totalPins:number; creditsCharged:number};
};

/** First runs are admin pilots. Each new execution requires the debit for that owner, pin and generation. */
export async function mayRunConversationPin(pin: PilotPin, role: string | undefined, retryKey: string | null,
  paid: (scanId:string, pinId:string, userId:string, retryKey:string) => Promise<boolean>,
) {
  if (role !== 'ADMIN' || !CONVERSATION_PILOT_COUNTS.some(n=>n === pin.scan.totalPins)) return false;
  return retryKey ? paid(pin.scanId, pin.id, pin.scan.userId, retryKey) : pin.scan.creditsCharged === 0;
}
