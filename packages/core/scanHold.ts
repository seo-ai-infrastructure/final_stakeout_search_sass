import { redis } from './redis';

/**
 * A scan that fails the same way on several phones is held, and one point tests it before the rest
 * go on (apps/worker/src/mobileCircuit.ts). Where that hold is kept, one key for each scan.
 */
export const scanHoldKey = (scanId: string) => 'stakeout:mobile-circuit:' + scanId;

/** The hold's state after a person asked for a re-run: nothing held, and searches begun before now no longer count. */
export const releasedHold = (now: number) => ({ attempts: [], ignoreBefore: now });

/**
 * A person re-ran the scan: whatever stopped it has been looked at, so its hold ends and every healthy
 * phone starts at once. This is about the scan alone. A phone that is switched off, paused, resting or
 * set aside for its own failures stays so (those live with the phone, in DevicePool and its own keys),
 * and three more matching failures hold the scan again. Never stops the re-run itself.
 */
export async function releaseScanHold(scanId: string): Promise<boolean> {
  return (await redis().set(scanHoldKey(scanId), JSON.stringify(releasedHold(Date.now())), 'EX', 86400, 'XX').catch(() => null)) === 'OK';
}
