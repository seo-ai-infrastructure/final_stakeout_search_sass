import { redis } from '@stakeout/core/redis';
import { pushAlert, nudgeAlerts } from '@stakeout/core/alerts';
import { kindLabel } from '@stakeout/core/runLog';
import { createHash } from 'node:crypto';
import { emptyCircuit, circuitBlocked, claimCircuit, finishCircuit, type CircuitState } from './mobileCircuitState';

const key = (scanId: string) => 'stakeout:mobile-circuit:' + scanId;
const TTL = 86400;
// Atomic compare/write: concurrent worker replicas cannot double-claim a probe or lose
// one another's completed attempts. TTL prevents abandoned state from living forever.
const CAS = `
local old = redis.call('GET', KEYS[1])
if (old or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1`;
const parse = (raw: string | null): CircuitState => raw ? JSON.parse(raw) as CircuitState : emptyCircuit();
async function mutate<T extends { state: CircuitState }>(scanId: string, update: (state: CircuitState) => T): Promise<T> {
  const r = redis();
  for (let attempt = 0; attempt < 32; attempt++) {
    const raw = await r.get(key(scanId));
    const state = parse(raw);
    const result = update(state);
    if (result.state === state || Number(await r.eval(CAS, 1, key(scanId), raw ?? '', JSON.stringify(result.state), TTL)) === 1) return result;
  }
  throw new Error('MOBILE_CIRCUIT_CONTENTION');
}
export async function mobileCircuitWaiting(scanId: string, refreshPerPin = false) {
  return circuitBlocked(parse(await redis().get(key(scanId))), Date.now(), refreshPerPin);
}
export async function beginMobileAttempt(scanId: string, token: string, refreshPerPin = false) {
  return mutate(scanId, state => claimCircuit(state, token, Date.now(), refreshPerPin));
}
export async function endMobileAttempt(scanId: string, token: string, imageId: string, started: number, reason: string | null | undefined, refreshPerPin = false) {
  const phone = createHash('sha256').update(imageId).digest('hex').slice(0, 20);
  const result = await mutate(scanId, state => finishCircuit(state, { token, phone, started, reason }, Date.now(), refreshPerPin));
  if (result.transition === 'opened' || result.transition === 'reopened') {
    const why = result.state.hold?.reason ?? 'Technical failure';
    console.warn('[mobile-circuit]', result.transition, 'scan', scanId, why);
    if (await pushAlert('mobile-circuit:' + scanId, {
      subject: 'Stakeout: repeated mobile scan failure · ' + kindLabel(why),
      lines: ['A single scan is temporarily held after repeated technical failures on multiple phones.',
        'Reason: ' + kindLabel(why) + '.', 'In-flight searches finish normally. No pins were cancelled or refunded by the circuit.',
        'After five minutes a single search will test recovery. The normal queue resumes only after a successful probe.'],
      path: '/scans/' + scanId,
    }, 1800)) void nudgeAlerts();
  } else if (result.transition === 'closed') {
    console.info('[mobile-circuit] recovered scan', scanId);
  }
}
