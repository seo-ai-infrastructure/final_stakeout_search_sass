import { randomUUID } from 'node:crypto';
import { conversationPilotReadiness } from '@stakeout/core/conversationPilot';
import { InputError } from '@stakeout/core/grid';
import { redis } from '@stakeout/core/redis';

export async function conversationWorkerReadiness() {
  const health = await redis().get('stakeout:health').then(value => value ? JSON.parse(value) : null).catch(() => null);
  return { ...conversationPilotReadiness(health), rerunPins: health?.conversation?.rerunPins === true };
}

/** A new scan and a failed-pin rerun share the same conversation launch slot for this account. */
export async function withConversationLaunchLock<T>(userId: string, run: () => Promise<T>): Promise<T> {
  const key = 'stakeout:conversation-launch:' + userId;
  const token = randomUUID();
  if (!(await redis().set(key, token, 'EX', 300, 'NX'))) {
    throw new InputError('A conversation launch is already being prepared.', 409);
  }
  try {
    return await run();
  } finally {
    await redis().eval('if redis.call("get",KEYS[1]) == ARGV[1] then return redis.call("del",KEYS[1]) else return 0 end', 1, key, token).catch(() => 0);
  }
}
