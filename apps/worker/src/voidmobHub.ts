import { randomUUID } from 'node:crypto';
import { hubCooldownKey } from '@stakeout/core/mobileTargets';

type HubStore = {
  set(key: string, token: string, ex: 'EX', seconds: number, nx: 'NX'): Promise<unknown>;
  get(key: string): Promise<string | null>;
  eval(script: string, count: 1, key: string, token: string, value: string, ttl: number): Promise<unknown>;
};

// Don't let an expired owner release a replacement probe or overwrite its verdict.
const finish = `
  if redis.call('get', KEYS[1]) ~= ARGV[1] then return 0 end
  if ARGV[2] == '' then return redis.call('del', KEYS[1]) end
  return redis.call('set', KEYS[1], ARGV[2], 'EX', ARGV[3])
`;

export function availabilityRefused(error: unknown) {
  return /proxy must detect availability/i.test(error instanceof Error ? error.message : String(error));
}

/**
 * Only the first phone tries a cold city, including alternate transports.
 * A warm city permits independent updates for each phone. It never supplies
 * a session, an IP or a preflight verdict. A lost worker cannot hold the hub.
 */
export async function updateHub(
  store: HubStore,
  target: { rung: string; place?: string },
  hasCarrier: boolean,
  update: () => Promise<void>,
): Promise<'updated' | 'checking' | 'cooling'> {
  const key = hubCooldownKey(target);
  if (!key) {
    await update();
    return 'updated';
  }
  const id = randomUUID();
  const token = 'checking:' + id;
  let ownsProbe = false;
  try {
    if (await store.set(key, token, 'EX', 120, 'NX')) {
      ownsProbe = true;
    } else {
      const state = await store.get(key);
      if (state?.startsWith('checking:')) return 'checking';
      // Keep all local choices if there is no authorized carrier alternative.
      if (state === 'unavailable' && hasCarrier) return 'cooling';
    }
  } catch {
    // Coordination is optional. A Redis failure cannot authorize a carrier,
    // suppress a local fallback or bypass the normal on-phone checks.
  }

  const publish = async (value: string, ttl: number) => {
    if (ownsProbe) await store.eval(finish, 1, key, token, value, ttl).catch(() => null);
  };
  try {
    await update();
  } catch (error) {
    // A single warm session can fail while its peers succeed. Only the
    // exclusive cold probe gets to publish a hub-wide negative result.
    if (availabilityRefused(error)) await publish('unavailable', 300);
    else await publish('', 0);
    throw error;
  }
  await publish('ready', 30);
  return 'updated';
}
