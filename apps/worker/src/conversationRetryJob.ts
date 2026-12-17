import type { JobsOptions } from 'bullmq';
import { CONVERSATION_PILOT_COUNTS, PAID_CONVERSATION_COUNTS } from '@stakeout/core/conversationPilot';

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

/** Free pilots and paid retries keep their admin gates. A paid initial run needs its member-launch debit. */
export async function mayRunConversationPin(pin: PilotPin, role: string | undefined, retryKey: string | null,
  paid: (scanId:string, pinId:string, userId:string, retryKey:string) => Promise<boolean>,
  initialPaid: (scanId:string, userId:string, credits:number) => Promise<boolean>,
) {
  if (!role || role === 'BLOCKED' || !PAID_CONVERSATION_COUNTS.includes(pin.scan.totalPins)) return false;
  if (!pin.scan.creditsCharged && !CONVERSATION_PILOT_COUNTS.some(n => n === pin.scan.totalPins)) return false;
  if (retryKey) return role === 'ADMIN' && paid(pin.scanId, pin.id, pin.scan.userId, retryKey);
  const credits = pin.scan.creditsCharged;
  if (credits === 0) return role === 'ADMIN';
  if (!Number.isSafeInteger(credits) || credits < pin.scan.totalPins || credits % pin.scan.totalPins !== 0) return false;
  return initialPaid(pin.scanId, pin.scan.userId, credits);
}
