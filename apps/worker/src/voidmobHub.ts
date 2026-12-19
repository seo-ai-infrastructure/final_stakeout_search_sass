import { randomUUID } from 'node:crypto';
import { hubCooldownKey, mobileRejections } from '@stakeout/core/mobileTargets';

const PROBE_SECONDS = 30;
const REFUSAL_SECONDS = 30;
const SCAN_REFUSAL_SECONDS = 600;
const PEER_WAIT_MS = 6000;
const PUBLISH_MS = 1000;

// The shared Redis client permits unlimited reconnects. Include the initial
// scan lookup and NX claim in the same wait budget as the subsequent poll.
function bounded<T>(operation: Promise<T>, until: number | null): Promise<T> {
  if (until === null) return operation;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('hub deadline')), Math.max(0, until - Date.now()));
    void operation.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Preserve real failed checks without treating a still-busy city as a
 * definitive provider outage. Only the reason counts belong in the receipt. */
export function pendingHubError(tried: string[]) {
  if (!tried.length) return new Error('PROXY_HUB_PENDING another phone is checking a VoidMob city');
  return new Error('PROXY_HUB_PARTIAL ' + mobileRejections(tried).slice(0, 160) + ' hub pending');
}

type HubStore = {
  set(key: string, token: string, ex: 'EX', seconds: number, nx: 'NX'): Promise<unknown>;
  get(key: string): Promise<string | null>;
  eval(script: string, count: 1, key: string, token: string, value: string, ttl: number): Promise<unknown>;
};

// One polling loop per hub per worker, even when a whole grid arrives together.
// The deadline also covers an unresponsive Redis read. Only the availability
// hint is shared. Every phone still updates its own record and verifies its exit.
const followers = new WeakMap<HubStore, Map<string, Promise<string | null>>>();
function sharedVerdict(store: HubStore, key: string) {
  const group = followers.get(store) ?? new Map<string, Promise<string | null>>();
  followers.set(store, group);
  const current = group.get(key);
  if (current) return current;
  const result = new Promise<string | null>(resolve => {
    let reading = false;
    const deadline = setTimeout(() => finishRead(null), PEER_WAIT_MS);
    const timer = setInterval(read, 350);
    function finishRead(state: string | null) {
      clearTimeout(deadline);
      clearInterval(timer);
      resolve(state);
    }
    async function read() {
      if (reading) return;
      reading = true;
      const state = await store.get(key).catch(() => null);
      if (!state?.startsWith('checking:')) finishRead(state);
      reading = false;
    }
    void read();
  }).finally(() => group.delete(key));
  group.set(key, result);
  return result;
}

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
 * Only the first phone probes a cold city or subdivision.
 * A warm city permits independent updates for each phone. It never supplies
 * a session, an IP or a preflight verdict. A lost worker cannot hold the hub.
 */
export async function updateHub(
  store: HubStore,
  target: { rung: string; place?: string; state?: string; proximity?: boolean },
  hasCarrier: boolean,
  update: () => Promise<void>,
  options: { waitForProbe?: boolean; scanId?: string } = {},
): Promise<'updated' | 'checking' | 'cooling'> {
  const key = hubCooldownKey(target);
  if (!key) {
    await update();
    return 'updated';
  }
  const id = randomUUID();
  const token = 'checking:' + id;
  const scanKey = options.waitForProbe && options.scanId && hasCarrier
    ? key + ':scan:' + options.scanId : null;
  const until = options.waitForProbe ? Date.now() + PEER_WAIT_MS : null;
  let ownsProbe = false;
  try {
    // A later wave of the same scan should not repeat a known cold refusal.
    // A newly ready hub from a different scan takes priority over that hint.
    const refusedHere = scanKey && await bounded(store.get(scanKey), until) === 'unavailable';
    if (!refusedHere && await bounded(store.set(key, token, 'EX', PROBE_SECONDS, 'NX'), until)) {
      ownsProbe = true;
    } else {
      const state = options.waitForProbe ? await bounded(sharedVerdict(store, key), until) : await store.get(key);
      if (!state && refusedHere) return 'cooling';
      if (state?.startsWith('checking:') || (options.waitForProbe && state !== 'ready' && state !== 'unavailable')) return 'checking';
      // A proximity plan may still have a state route even without US inventory.
      if (state === 'unavailable' && (options.waitForProbe || hasCarrier)) return 'cooling';
    }
  } catch {
    if (options.waitForProbe) return 'checking';
    // Coordination is optional. A Redis failure cannot authorize a carrier,
    // suppress a local fallback or bypass the normal on-phone checks.
  }

  // An optional Redis write must not stall the phone on a refusal or after
  // a successful update. A delayed write still has to match the probe token.
  const publish = async (value: string, ttl: number) => {
    if (ownsProbe) return bounded(store.eval(finish, 1, key, token, value, ttl),
      options.waitForProbe ? Date.now() + PUBLISH_MS : null).catch(() => null);
  };
  // The shared DuoPlus rate limit can keep a healthy probe busy for over a
  // minute. Refresh only our token, with the original two-minute upper bound.
  // After a crash the remaining lease is at most 30 seconds.
  const renewUntil = Date.now() + 90_000;
  let renewing = false;
  const heartbeat = ownsProbe ? setInterval(() => {
    if (renewing || Date.now() > renewUntil) return;
    renewing = true;
    void publish(token, PROBE_SECONDS).finally(() => { renewing = false; });
  }, 10_000) : undefined;
  try {
    await update();
  } catch (error) {
    // A single warm session can fail while its peers succeed. Only the
    // exclusive cold probe gets to publish a hub-wide negative result.
    if (availabilityRefused(error)) {
      const published = await publish('unavailable', REFUSAL_SECONDS);
      if (published && scanKey) await bounded(store.set(scanKey, 'unavailable', 'EX', SCAN_REFUSAL_SECONDS, 'NX'),
        Date.now() + PUBLISH_MS).catch(() => null);
    } else await publish('', 0);
    throw error;
  } finally {
    clearInterval(heartbeat);
  }
  await publish('ready', 30);
  return 'updated';
}
