import { clientKey, clientName } from './clientNames';

export const FORECAST_SURFACES = ['mobile_chrome', 'mobile_google', 'mobile_maps'] as const;
export const MARKET_RADIUS_KM = [10, 25, 50] as const;
/** Zero selects all available history; source-count bounds are enforced separately. */
export const MARKET_WINDOW_DAYS = [0, 90, 180, 365] as const;
export type MarketForecastOptions = { radiusKm: number; windowDays: number };
export type ForecastScopeScan = {
  id: string; userId: string; keyword: string; targetBusiness: string; targetType: string;
  network: string; centerLat: number; centerLng: number; gridSize: number; spacingKm: number;
  status: string; totalPins: number; completedPins: number; failedPins: number;
  completedAt: Date | null;
};

export function parseMarketForecastOptions(params: URLSearchParams): MarketForecastOptions | null {
  const radiusKm = params.has('radiusKm') ? Number(params.get('radiusKm')) : 25;
  const windowInput = params.get('windowDays');
  if (windowInput !== null && !windowInput.trim()) return null;
  const windowDays = windowInput === null ? 0 : Number(windowInput);
  if (!(MARKET_RADIUS_KM as readonly number[]).includes(radiusKm)
    || !(MARKET_WINDOW_DAYS as readonly number[]).includes(windowDays)) return null;
  return { radiusKm, windowDays };
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(Math.max(0, Math.min(1, h))), Math.sqrt(Math.max(0, 1 - h)));
}

export const forecastClientKey = (name: string, merges: Record<string, string>) => clientKey(clientName(name, merges));

/** Admission deliberately has no campaign, grid-size, spacing or exact-coordinate equality.
 * Location bounds identify the market; completed pins are clipped to its circle separately.
 * The caller's verified owner is required even when the input came from an owner-scoped query.
 */
export function belongsToForecastMarket(
  candidate: ForecastScopeScan,
  anchor: ForecastScopeScan,
  userId: string,
  merges: Record<string, string>,
  options: MarketForecastOptions,
  asOf: Date,
) {
  if (anchor.userId !== userId || candidate.userId !== userId
    || forecastClientKey(candidate.targetBusiness, merges) !== forecastClientKey(anchor.targetBusiness, merges)
    || clientKey(candidate.keyword) !== clientKey(anchor.keyword)
    || candidate.targetType !== anchor.targetType || candidate.network !== anchor.network
    || !(FORECAST_SURFACES as readonly string[]).includes(candidate.targetType)
    || candidate.status !== 'COMPLETED' || !candidate.completedAt || candidate.failedPins !== 0
    || candidate.totalPins <= 0 || candidate.completedPins !== candidate.totalPins) return false;
  const time = candidate.completedAt.getTime();
  if (!Number.isFinite(time) || time > asOf.getTime()
    || (options.windowDays > 0 && time < asOf.getTime() - options.windowDays * 86400000)) return false;
  if (![candidate.centerLat, candidate.centerLng, candidate.spacingKm, candidate.gridSize,
    anchor.centerLat, anchor.centerLng].every(Number.isFinite)) return false;
  // A scan centered just outside the market may still sample points inside it.
  const reachKm = Math.max(0, candidate.gridSize - 1) * Math.max(0, candidate.spacingKm) / Math.sqrt(2);
  return distanceKm({ lat: anchor.centerLat, lng: anchor.centerLng }, { lat: candidate.centerLat, lng: candidate.centerLng }) <= options.radiusKm + reachKm;
}

export function pointInForecastMarket(
  point: { lat: number; lng: number },
  center: { centerLat: number; centerLng: number },
  radiusKm: number,
) {
  return Number.isFinite(point.lat) && Number.isFinite(point.lng)
    && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180
    && distanceKm(point, { lat: center.centerLat, lng: center.centerLng }) <= radiusKm;
}
