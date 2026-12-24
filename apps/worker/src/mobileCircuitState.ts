import { refusedOnWater } from '@stakeout/core/fleetHealth';

/** Per-scan protection. No durable scan state, phone state, or billing is changed here. */
export const CIRCUIT_COOLDOWN_MS = 5 * 60_000;
export const CIRCUIT_PROBE_MS = 30 * 60_000;
export const CIRCUIT_WINDOW_MS = 30 * 60_000;
type Attempt = { phone: string; reason: string | null; at: number };
export type CircuitState = {
  attempts: Attempt[];
  ignoreBefore?: number;
  hold?: { reason: string; retryAt: number; probe?: { token: string; expiresAt: number } };
};
export const emptyCircuit = (): CircuitState => ({ attempts: [] });

/** Cancellation/lease loss is not a technical result. Other failures count in the
 * denominator but only specific, stable technical categories can trip the circuit. */
export function circuitReason(kind: string | null, message = ''): string | null | undefined {
  if (kind === null) return null;
  if (kind === 'PROXY_HUB_PENDING' || kind === 'PROXY_HUB_PARTIAL') return 'PROXY_HUB_PENDING';
  if (/^(CANCELLED|DEVICE_LEASE|DelayedError|RPA_TASK_FAILED cancelled)/i.test(kind) || /^(CANCELLED|ADMIN_STOP)/i.test(message)) return undefined;
  if (/^LOCATION_(GPS_|REFRESH_|SOURCE_|CAPTURE_|FROM_IP|UNVERIFIED)/.test(kind)) return kind;
  if (/^PROXY_(MOBILE_|GATE_REJECTED|SUPPLY_DOWN|EXIT_CHANGED)/.test(kind)) return kind;
  // About one point on water, not about the phones or the service: it never holds the rest of the scan.
  if (refusedOnWater(message)) return 'OTHER';
  if (/^(ADB_CONNECT_FAILED|DEVICE_BUNDLE_TIMEOUT|EMPTY_VIDEO|RPA_TASK_TIMEOUT|POINT_TIME_CAP|WRONG_QUERY|UNRECOGNIZED_RESULT_LAYOUT|CHROME_BLOCKED)$/.test(kind)) return kind;
  return 'OTHER';
}

const refreshOnly = (reason: string | null | undefined) => reason === 'LOCATION_REFRESH_UNSUCCESSFUL';

export function circuitBlocked(state: CircuitState, now: number, refreshPerPin = false) {
  if (refreshPerPin && refreshOnly(state.hold?.reason)) return false;
  return !!state.hold && (state.hold.retryAt > now || (state.hold.probe?.expiresAt ?? 0) > now);
}

export function claimCircuit(state: CircuitState, token: string, now: number, refreshPerPin = false) {
  // Expire only our obsolete refresh-only circuit; independent GPS, IP-source,
  // proxy and other circuit holds retain their original behavior.
  if (refreshPerPin && refreshOnly(state.hold?.reason)) {
    return { allowed: true, state: { attempts: [], ignoreBefore: now } as CircuitState, probe: false };
  }
  if (!state.hold) return { allowed: true, state, probe: false };
  if (circuitBlocked(state, now)) return { allowed: false, state, probe: false };
  return { allowed: true, probe: true, state: { ...state,
    hold: { ...state.hold, probe: { token, expiresAt: now + CIRCUIT_PROBE_MS } } } };
}

export function finishCircuit(state: CircuitState, event: { token: string; phone: string; started: number; reason: string | null | undefined }, now: number, refreshPerPin = false): { state: CircuitState; transition: 'opened' | 'reopened' | 'closed' | null } {
  if (event.reason === 'PROXY_HUB_PENDING') {
    // Another worker is testing the city. Relinquish only our probe, without
    // recording a failed search or extending a five-minute recovery hold.
    const hold = state.hold;
    if (hold?.probe?.token !== event.token) return { state, transition: null };
    return { state: { ...state, hold: { reason: hold.reason, retryAt: hold.retryAt } }, transition: null };
  }
  if (refreshPerPin && refreshOnly(state.hold?.reason)) {
    return { state: { attempts: [], ignoreBefore: now }, transition: 'closed' };
  }
  if (state.hold) {
    // Only the half-open probe resolves or extends a hold. Outstanding searches
    // finish normally; they don't reopen/close the circuit behind the probe.
    if (state.hold.probe?.token !== event.token) return { state, transition: null };
    if (event.reason === null) return { state: { attempts: [], ignoreBefore: now }, transition: 'closed' as const };
    return { state: { ...state, hold: { reason: event.reason && event.reason !== 'OTHER' && !(refreshPerPin && refreshOnly(event.reason)) ? event.reason : state.hold.reason,
      retryAt: now + CIRCUIT_COOLDOWN_MS } }, transition: event.reason === undefined ? null : 'reopened' as const };
  }
  if (event.reason === undefined || event.started < (state.ignoreBefore ?? 0)) return { state, transition: null };
  const attempts = [...state.attempts.filter(a => now - a.at <= CIRCUIT_WINDOW_MS), { phone: event.phone, reason: event.reason, at: now }].slice(-5);
  // Three matching failures in the most recent five, across at least two phones.
  const reason = [...new Set(attempts.map(a => a.reason))].find(r => {
    if (!r || r === 'OTHER' || (refreshPerPin && refreshOnly(r))) return false;
    const matching = attempts.filter(a => a.reason === r);
    // Refresh/IP-source errors often follow a small group of phones. Do not
    // block an otherwise succeeding scan after only three such failures.
    if (/^LOCATION_(REFRESH_UNSUCCESSFUL|FROM_IP)$/.test(r))
      return matching.length === 5 && new Set(matching.map(a => a.phone)).size >= 3;
    return matching.length >= 3 && new Set(matching.map(a => a.phone)).size >= 2;
  });
  const next = { ...state, attempts };
  return reason ? { state: { ...next, hold: { reason, retryAt: now + CIRCUIT_COOLDOWN_MS } }, transition: 'opened' as const }
    : { state: next, transition: null };
}
