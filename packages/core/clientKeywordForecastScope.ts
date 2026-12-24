import { clientKey, clientName, listingKeys, type NamedListing } from './clientNames';

export const FORECAST_SURFACES = ['mobile_chrome', 'mobile_google', 'mobile_maps'] as const;
export const MARKET_RADIUS_KM = [10, 25, 50] as const;
/** Zero selects all available history; source-count bounds are enforced separately. */
export const MARKET_WINDOW_DAYS = [0, 90, 180, 365] as const;
export type MarketForecastOptions = { radiusKm?: number; windowDays: number };
export type ForecastScopeScan = {
  id: string; userId: string; keyword: string; targetBusiness: string; targetType: string;
  network: string; centerLat: number; centerLng: number; gridSize: number; spacingKm: number;
  status: string; totalPins: number; completedPins: number; failedPins: number;
  completedAt: Date | null; targetKgmid?: string | null;
};

export function parseMarketForecastOptions(params: URLSearchParams): MarketForecastOptions | null {
  // Legacy radiusKm query parameters are ignored: client + keyword is the cohort.
  const windowInput = params.get('windowDays');
  if (windowInput !== null && !windowInput.trim()) return null;
  const windowDays = windowInput === null ? 0 : Number(windowInput);
  if (!(MARKET_WINDOW_DAYS as readonly number[]).includes(windowDays)) return null;
  return { windowDays };
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(Math.max(0, Math.min(1, h))), Math.sqrt(Math.max(0, 1 - h)));
}

export const forecastClientKey = (name: string, merges: Record<string, string>) => clientKey(clientName(name, merges));

/** Admission deliberately has no campaign, grid-size, spacing or exact-coordinate equality.
 * Location, capture network and supported search surface do not partition the client/keyword cohort.
 * The listing does: branches merged into one client keep a market each (listingKeys; the caller passes
 * the one made from all the client's scans).
 * The caller's verified owner is required even when the input came from an owner-scoped query.
 */
export function belongsToForecastMarket(
  candidate: ForecastScopeScan,
  anchor: ForecastScopeScan,
  userId: string,
  merges: Record<string, string>,
  options: MarketForecastOptions,
  asOf: Date,
  listing: (scan: NamedListing) => string = listingKeys([anchor, candidate]),
) {
  if (anchor.userId !== userId || candidate.userId !== userId
    || forecastClientKey(candidate.targetBusiness, merges) !== forecastClientKey(anchor.targetBusiness, merges)
    || listing(candidate) !== listing(anchor)
    || clientKey(candidate.keyword) !== clientKey(anchor.keyword)
    || !(FORECAST_SURFACES as readonly string[]).includes(candidate.targetType)
    || candidate.status !== 'COMPLETED' || !candidate.completedAt || candidate.failedPins !== 0
    || candidate.totalPins <= 0 || candidate.completedPins !== candidate.totalPins) return false;
  const time = candidate.completedAt.getTime();
  if (!Number.isFinite(time) || time > asOf.getTime()
    || (options.windowDays > 0 && time < asOf.getTime() - options.windowDays * 86400000)) return false;
  return true;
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
