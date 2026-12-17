/** Short Chrome-specific preference hold; never modifies a device's operator or safety pause. */
export const MOBILE_REFRESH_REST_MS = 5 * 60_000;
export const MOBILE_REFRESH_HISTORY_MS = 30 * 60_000;
export type MobileRefreshHistory = { streak: number; started: number; at: number; until: number };
export const mobileRefreshKey = (imageId: string) => 'stakeout:mobile-refresh:' + imageId;
export const mobileRefreshIssue = (kind: string | null) =>
  kind === 'LOCATION_REFRESH_UNSUCCESSFUL' || kind === 'LOCATION_FROM_IP';

export function parseMobileRefreshHistory(raw: string | null): MobileRefreshHistory | null {
  try {
    if (!raw) return null;
    const v = JSON.parse(raw);
    return ['streak','started','at','until'].every(k => Number.isFinite(v[k])) ? v : null;
  } catch { return null; }
}

/** Out-of-order evidence from a previous phone lease cannot overwrite a newer outcome. */
export function nextMobileRefreshHistory(previous: MobileRefreshHistory | null, kind: string | null, started: number, now: number): MobileRefreshHistory | null {
  if (previous && started <= previous.started) return null;
  if (kind !== null && !mobileRefreshIssue(kind)) return null;
  const streak = kind === null ? 0 :
    (previous && now - previous.at <= MOBILE_REFRESH_HISTORY_MS ? previous.streak : 0) + 1;
  return { streak, started, at: now, until: streak >= 3 ? now + MOBILE_REFRESH_REST_MS : 0 };
}

/** Only avoid held phones when an otherwise eligible, non-held phone exists.
 * If all eligible phones have this issue, allow the fleet circuit to run a probe. */
export function preferHealthyMobilePhones<T extends { imageId: string; cooldownUntil: Date }>(phones: T[], histories: Array<string | null>, now: number): T[] {
  const healthy = phones.filter((d, i) => (parseMobileRefreshHistory(histories[i])?.until ?? 0) <= now);
  return healthy.some(d => d.cooldownUntil.getTime() <= now) ? healthy : phones;
}
