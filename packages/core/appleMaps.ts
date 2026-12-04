/**
 * Apple Maps scans: the search runs on maps.apple.com in Firefox Focus on the phone. Apple's site
 * does not read the phone's GPS for a search; it searches the part of the map on screen. So each
 * grid point opens one address that holds both the map centred on its own coordinates and the
 * keyword: the page opens straight on Apple's results for that spot, with nothing to tap or type.
 */
/** The map's height and width in degrees around a point: Apple's own default view (about 3.5 miles tall). */
export const APPLE_SPAN = { lat: 0.05, lng: 0.082 };

/** maps.apple.com opened on one grid point, searching the keyword there (spaces as "+", as Apple writes them). */
export function appleStartUrl(lat: number, lng: number, keyword: string, env: Record<string, string | undefined> = process.env): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('APPLE_BAD_COORDINATES');
  const q = keyword.trim().replace(/\s+/g, ' ');
  if (!q) throw new Error('APPLE_NO_KEYWORD');
  // The size of the map searched can be set on the worker (APPLE_SPAN_LAT / APPLE_SPAN_LNG, in degrees).
  const span = (v: string | undefined, d: number) => (Number(v) > 0 && Number(v) <= 2 ? Number(v) : d);
  const s = { lat: span(env.APPLE_SPAN_LAT, APPLE_SPAN.lat), lng: span(env.APPLE_SPAN_LNG, APPLE_SPAN.lng) };
  return `https://maps.apple.com/search?center=${lat.toFixed(6)}%2C${lng.toFixed(6)}&span=${s.lat.toFixed(6)}%2C${s.lng.toFixed(6)}&query=${encodeURIComponent(q).replace(/%20/g, '+')}`;
}
