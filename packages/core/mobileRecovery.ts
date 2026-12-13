/** A metered-only point has no alternate route to wait for. Use its existing
 * per-job backoff without suspending an entire state's other mobile work. */
export function meteredOnlyRecovery(pin: { isRefunded: boolean; scan: {
  targetType: string; network: string; laneOnly: boolean; proxyRegion: string | null;
} }, lanes: boolean) {
  return !lanes && pin.isRefunded && !pin.scan.laneOnly && !pin.scan.proxyRegion &&
    pin.scan.network === 'mobile' && ['mobile_maps', 'mobile_chrome'].includes(pin.scan.targetType);
}

export function needsMapsRecovery(meta: unknown) {
  const attempts = (meta as { attempts?: unknown } | null)?.attempts;
  return Array.isArray(attempts) && attempts.some((attempt) =>
    attempt?.kind === 'UNRECOGNIZED_RESULT_LAYOUT' || attempt?.reason === 'UNRECOGNIZED_RESULT_LAYOUT');
}
