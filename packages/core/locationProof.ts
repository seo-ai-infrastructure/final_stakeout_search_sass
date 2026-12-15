import zipcodes from 'zipcodes';

type Coordinate = { lat: number; lng: number };
type Fix = Coordinate & { provider: 'gps' | 'fused'; accuracyM: number; elapsedMs: number; mock: boolean };
type ZipPlace = { latitude: number; longitude: number; country: string; state: string; city: string };
const MAX_FIX_AGE_MS = 120_000;
const MAX_FIX_DISTANCE_M = 100;
const MAX_FIX_ACCURACY_M = 100;
// A ZIP centroid is only a coarse plausibility screen, never the measured location.
const MAX_LABEL_DISTANCE_M = 5_000;

function metres(a: Coordinate, b: Coordinate) {
  const rad = Math.PI / 180;
  const h = Math.sin((a.lat - b.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((a.lng - b.lng) * rad / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

function coordinateValid(p: Coordinate) {
  return Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}

// Android Location.toString() formats elapsed realtime as +1d2h3m4s005ms.
function durationMs(s: string) {
  const m = /^\+(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?(?:(\d+)ms)?$/.exec(s);
  if (!m || !m.slice(1).some(Boolean)) return null;
  const [d,h,min,sec,ms] = m.slice(1).map(x => Number(x ?? 0));
  const n = (((d * 24 + h) * 60 + min) * 60 + sec) * 1000 + ms;
  return Number.isSafeInteger(n) ? n : null;
}

function readUptime(meta: string, key: string) {
  const matches = [...meta.matchAll(new RegExp('^' + key + '=(\\d+(?:\\.\\d+)?)$', 'gm'))];
  if (matches.length !== 1) return null;
  const ms = Number(matches[0][1]) * 1000;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function readElapsedMs(meta: string, key: string) {
  const matches = [...meta.matchAll(new RegExp('^' + key + '=(\\d+)$', 'gm'))];
  if (matches.length !== 1) return null;
  const n = Number(matches[0][1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseFix(line: string): Fix | null {
  const m = /^gps_fix=last location=Location\[(gps|fused) (-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?) ([^\r\n\]]*)\]/.exec(line);
  if (!m) return null;
  const accuracy = /\bhAcc=(\d+(?:\.\d+)?)(?=\s|$)/.exec(m[4]);
  const elapsed = /\bet=(\+[0-9dhms]+)(?=\s|$)/.exec(m[4]);
  if (!accuracy || !elapsed) return null;
  const elapsedMs = durationMs(elapsed[1]);
  const fix: Fix = {
    provider: m[1] as Fix['provider'], lat: Number(m[2]), lng: Number(m[3]),
    accuracyM: Number(accuracy[1]), elapsedMs: elapsedMs ?? -1,
    mock: /(?:^|\s)mock(?:\s|$)/.test(m[4]),
  };
  return coordinateValid(fix) && Number.isFinite(fix.accuracyM) && fix.accuracyM > 0 && elapsedMs !== null ? fix : null;
}

/**
 * Only a narrow exception to the existing footer gate. Never accept an IP-derived,
 * missing, stale, or geographically implausible location. The observer reads Android's
 * own current provider cache BEFORE the phone lease is released. It cannot be replaced
 * by the requested coordinates, the proxy ZIP, or the refresh marker alone.
 */
export function coordinateBackedLocation(
  point: Coordinate, footer: string | null | undefined, meta: string,
  lookup: (zip: string) => ZipPlace | null | undefined = zip => zipcodes.lookup(zip),
) {
  if (!coordinateValid(point) || !/^location_refreshed=1$/m.test(meta) || /^(?:surface_error|blocked)=.+$|^done_status=failed$/m.test(meta)) return null;
  const line = (footer ?? '').trim();
  const source = /^(.+?)\s+[-–—]\s+From your device$/i.exec(line);
  if (!source || /IP address/i.test(line)) return null;
  const zips = [...source[1].matchAll(/\b\d{5}\b/g)];
  if (zips.length !== 1) return null;
  const observedZip = zips[0][0];
  const place = lookup(observedZip);
  if (!place || place.country !== 'US') return null;
  const statedRegion = /,\s*([A-Z]{2})(?:\s+\d{5})?\s*$/.exec(source[1]);
  if (statedRegion && statedRegion[1] !== place.state) return null;
  const label = { lat: place.latitude, lng: place.longitude };
  if (!coordinateValid(label)) return null;
  const labelDistanceM = metres(point, label);
  if (labelDistanceM > MAX_LABEL_DISTANCE_M) return null;
  const proof = deviceCoordinateFix(point, meta);
  if (!proof) return null;
  return {
    observedZip, observedCity: place.city, observedState: place.state,
    labelDistanceM: Math.round(labelDistanceM), ...proof,
  };
}


/** Same-run independent on-device fix; never use the configured or proxy coordinates as evidence. */
export function deviceCoordinateFix(point: Coordinate, meta: string) {
  if (!coordinateValid(point) || !/^location_refreshed=1$/m.test(meta) || /^(?:surface_error|blocked)=.+$|^done_status=failed$/m.test(meta)) return null;
  // When the Android framework clock is captured, use both ends of THAT clock.
  // Never mix framework elapsed time and kernel uptime, including partial receipts.
  const framework = /^(?:gps_capture_start_elapsed_ms|gps_observed_elapsed_ms)=/m.test(meta);
  const startMs = framework ? readElapsedMs(meta, 'gps_capture_start_elapsed_ms') : readUptime(meta, 'gps_capture_start_uptime');
  const endMs = framework ? readElapsedMs(meta, 'gps_observed_elapsed_ms') : readUptime(meta, 'gps_observed_uptime');
  if (startMs === null || endMs === null || endMs < startMs) return null;
  const fixes = meta.split(/\r?\n/).map(parseFix).filter((f): f is Fix => f !== null)
    .filter(f => f.elapsedMs >= startMs && f.elapsedMs <= endMs && endMs - f.elapsedMs <= MAX_FIX_AGE_MS);
  if (!fixes.length) return null;
  // Conflicting recent precise fixes are not trustworthy, even if one matches the target.
  const precise = fixes.filter(f => f.accuracyM <= MAX_FIX_ACCURACY_M);
  if (!precise.length || precise.some(f => metres(point, f) > MAX_FIX_DISTANCE_M)) return null;
  const best = precise.sort((a,b) => b.elapsedMs - a.elapsedMs)[0];
  return {
    deviceFix: best, fixAgeMs: Math.round(endMs - best.elapsedMs),
    fixDistanceM: Math.round(metres(point, best)), source: 'android_last_location' as const,
    clockSource: framework ? 'android_framework_elapsed' as const : 'legacy_kernel_uptime' as const,
  };
}


/** The metro exception needs a plausible device-sourced label and independent GPS.
 * Washington's ZIPs (including federal/agency ZIPs) and neighborhoods are only
 * display labels, not coordinates. Retain the existing regional plausibility
 * checks for MD/VA labels, including refusal of distant or IP-derived labels. */
export function dcMetroLocationProof(
  point: Coordinate, footer: string | null | undefined, meta: string,
  cityCoords: (city: string, state: string) => Coordinate | null,
) {
  const line = (footer ?? '').trim();
  const source = /^(.+?)\s+[-–—]\s+From your device$/i.exec(line);
  if (!source || /IP address/i.test(line)) return null;
  // Google's common "Woodley Park, Washington, DC" and "20003, Washington, DC"
  // labels are valid regional corroboration; precise location is the Android fix.
  const washington = /^(?:(?:.+?),\s*)?Washington,\s*(?:DC|District of Columbia)(?:\s+\d{5})?$/i.exec(source[1]);
  if (washington) {
    const proof = deviceCoordinateFix(point, meta);
    if (!proof) return null;
    const zips = [...source[1].matchAll(/\b\d{5}\b/g)];
    return { ...proof, observedZip: zips.length === 1 ? zips[0][0] : null, observedCity: 'Washington', observedState: 'DC', labelDistanceM: null, labelVerification: 'dc_region' as const };
  }
  if (/\b\d{5}\b/.test(source[1])) return coordinateBackedLocation(point, footer, meta);
  const place = /^(.+?),\s*(DC|MD|VA|District of Columbia|Maryland|Virginia)$/i.exec(source[1]);
  if (!place) return null;
  const states: Record<string, string> = { dc: 'DC', 'district of columbia': 'DC', md: 'MD', maryland: 'MD', va: 'VA', virginia: 'VA' };
  const state = states[place[2].toLowerCase()];
  const center = cityCoords(place[1].trim(), state);
  if (!center || !coordinateValid(center)) return null;
  const distance = metres(point, center);
  if (distance > MAX_LABEL_DISTANCE_M) return null;
  const proof = deviceCoordinateFix(point, meta);
  return proof ? { ...proof, observedZip: null, observedCity: place[1].trim(), observedState: state, labelDistanceM: Math.round(distance) } : null;
}
