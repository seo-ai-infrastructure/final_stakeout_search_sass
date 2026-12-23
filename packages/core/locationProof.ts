import zipcodes from 'zipcodes';

/** The RPA's marker may be surfaced verbatim or with the worker's filename prefix. */
export function isChromeRefreshFailure(reason: string) {
  return /^RPA_SURFACE_ERROR (?:surface_error:\s*)?location_not_refreshed\b/i.test(reason);
}

type Coordinate = { lat: number; lng: number };
type Fix = Coordinate & { provider: 'gps' | 'fused'; accuracyM: number; elapsedMs: number; mock: boolean };
type ZipPlace = { latitude: number; longitude: number; country: string; state: string; city: string };
const MAX_FIX_AGE_MS = 120_000;
/** A position older than that still counts when it can only have been taken for this point (settledFixProof). */
const MAX_SETTLED_AGE_MS = 600_000;
const MOVED_M = 1_000;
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


/**
 * A point refused only because Android's position was older than two minutes. The phone's GPS is moved to
 * the point before the run starts, and Chrome keeps using a position it was given then without asking for
 * a new one. When the phone's previous search was somewhere else, a position on this point can only have
 * been taken after that move, so its age says nothing against it. The newest position must be the one on
 * the point, Google must say it used the device, and the page must be this keyword's. (23 Dec 2026: a
 * phone fresh from Colorado was placed on its New York point by Google and refused for a 2-minute-old fix.)
 */
export function settledFixProof(point: Coordinate, footer: string | null | undefined, meta: string, previous: Coordinate | null | undefined, queryConfirmed: boolean) {
  const source = /^(.+?)\s+[-–—]\s+From your device$/i.exec((footer ?? '').trim());
  if (!source || !queryConfirmed || !previous || !coordinateValid(previous) || !coordinateValid(point) || metres(previous, point) < MOVED_M) return null;
  if (/^(?:surface_error|blocked)=.+$|^done_status=failed$/m.test(meta)) return null;
  const end = readElapsedMs(meta, 'gps_observed_elapsed_ms');
  if (end === null) return null;
  const fixes = meta.split(/\r?\n/).map((l) => parseFix(l.replace(/^gps_search_fix=/, 'gps_fix='))).filter((f): f is Fix => f !== null);
  if (!fixes.length || fixes.some((f) => f.elapsedMs > end)) return null;
  const newest = fixes.sort((a, b) => b.elapsedMs - a.elapsedMs)[0];
  const away = metres(point, newest);
  if (end - newest.elapsedMs > MAX_SETTLED_AGE_MS || away > (newest.accuracyM <= MAX_FIX_ACCURACY_M ? MAX_FIX_DISTANCE_M : 25)) return null;
  const zips = [...source[1].matchAll(/\b\d{5}\b/g)];
  return {
    deviceFix: newest, fixAgeMs: Math.round(end - newest.elapsedMs), fixDistanceM: Math.round(away),
    source: 'android_last_location' as const, clockSource: 'android_framework_elapsed' as const,
    accuracyVerification: newest.accuracyM <= MAX_FIX_ACCURACY_M ? 'precise' as const : 'coarse_reported_accuracy_coordinate_match' as const,
    observedZip: zips.length === 1 ? zips[0][0] : null, googleLabel: source[1], observedState: /,\s*([A-Z]{2})(?:\s+\d{5})?\s*$/.exec(source[1])?.[1] ?? null,
    observedCity: null, labelDistanceM: null, labelVerification: 'device_source_only' as const,
    proofTiming: 'after_move' as const, movedM: Math.round(metres(previous, point)), chromeRefreshConfirmed: /^location_refreshed=1$/m.test(meta),
  };
}

/** Each position Android gave in the run, for the log of a refused point: how far it is from the point, and how old it was. */
export function describeFixes(point: Coordinate, meta: string): string {
  const start = readElapsedMs(meta, 'gps_capture_start_elapsed_ms'), typed = readElapsedMs(meta, 'gps_search_started_elapsed_ms'), end = readElapsedMs(meta, 'gps_observed_elapsed_ms');
  const secs = (from: number | null, at: number) => (from === null ? '?' : String(Math.round((from - at) / 1000)));
  const one = (prefix: string, name: string, now: number | null) => meta.split(/\r?\n/).filter((l) => l.startsWith(prefix)).map((l) => parseFix(l.replace(prefix, 'gps_fix='))).filter((f): f is Fix => f !== null)
    .map((f) => `${name} ${f.provider}: ${Math.round(metres(point, f))} m from the point, ${secs(now, f.elapsedMs)} s old, taken ${secs(start, f.elapsedMs)} s before the run, ±${Math.round(f.accuracyM)} m`);
  return [...one('gps_search_fix=', 'at the keyword', typed), ...one('gps_fix=', 'at the end', end)].join(' · ') || 'no position in the run';
}

/** Same-run independent on-device fix; never use configured or proxy coordinates as evidence. */
export function assessDeviceCoordinateFix(point: Coordinate, meta: string) {
  if (!coordinateValid(point)) return { ok: false, reason: 'LOCATION_GPS_OUTSIDE_TOLERANCE' } as const;
  if (!/^location_refreshed=1$/m.test(meta)) return { ok: false, reason: 'LOCATION_REFRESH_UNSUCCESSFUL' } as const;
  if (/^(?:surface_error|blocked)=.+$|^done_status=failed$/m.test(meta)) return { ok: false, reason: 'LOCATION_CAPTURE_FAILED' } as const;
  return assessFixSample(point, meta);
}

function assessFixSample(point: Coordinate, meta: string, accuracyDiagnostic = false) {
  if (!coordinateValid(point)) return { ok: false, reason: 'LOCATION_GPS_OUTSIDE_TOLERANCE' } as const;
  // Both ends must use the same Android framework clock; never mix partial receipts.
  const framework = /^(?:gps_capture_start_elapsed_ms|gps_observed_elapsed_ms)=/m.test(meta);
  const startMs = framework ? readElapsedMs(meta, 'gps_capture_start_elapsed_ms') : readUptime(meta, 'gps_capture_start_uptime');
  const endMs = framework ? readElapsedMs(meta, 'gps_observed_elapsed_ms') : readUptime(meta, 'gps_observed_uptime');
  if (startMs === null || endMs === null || endMs < startMs) return { ok: false, reason: 'LOCATION_GPS_CLOCK_MISMATCH' } as const;
  const observed = meta.split(/\r?\n/).map(parseFix).filter((f): f is Fix => f !== null);
  if (!observed.length) return { ok: false, reason: 'LOCATION_GPS_MISSING' } as const;
  const fixes = observed.filter(f => f.elapsedMs >= startMs && f.elapsedMs <= endMs && endMs - f.elapsedMs <= MAX_FIX_AGE_MS);
  if (!fixes.length) return { ok: false, reason: observed.some(f => f.elapsedMs > endMs) ? 'LOCATION_GPS_CLOCK_MISMATCH' : 'LOCATION_GPS_STALE' } as const;
  const precise = fixes.filter(f => f.accuracyM <= MAX_FIX_ACCURACY_M);
  if (precise.some(f => metres(point, f) > MAX_FIX_DISTANCE_M)) return { ok: false, reason: 'LOCATION_GPS_OUTSIDE_TOLERANCE' } as const;
  // On the keyword-start sample the provider's measured coordinates are compared
  // with the requested pin; a large reported uncertainty alone is diagnostic.
  // Only a very close matching fix (25m) can use this path, and the receipt retains
  // the original hAcc. Do not let a coarse location far away establish a result.
  const near = accuracyDiagnostic ? fixes.filter(f => metres(point, f) <= 25) : [];
  const candidates = precise.length ? precise : near;
  if (!candidates.length) return { ok: false, reason: 'LOCATION_GPS_INACCURATE' } as const;
  const best = candidates.sort((a,b) => b.elapsedMs - a.elapsedMs)[0];
  return { ok: true, proof: {
    deviceFix: best, fixAgeMs: Math.round(endMs - best.elapsedMs),
    fixDistanceM: Math.round(metres(point, best)), source: 'android_last_location' as const,
    clockSource: framework ? 'android_framework_elapsed' as const : 'legacy_kernel_uptime' as const,
    accuracyVerification: best.accuracyM <= MAX_FIX_ACCURACY_M ? 'precise' as const : 'coarse_reported_accuracy_coordinate_match' as const,
  } } as const;
}
export function deviceCoordinateFix(point: Coordinate, meta: string) {
  const assessment = assessDeviceCoordinateFix(point, meta);
  return assessment.ok ? assessment.proof : null;
}

/**
 * The observer samples Android at the RPA's real keyword-start marker, not after
 * recording and scrolling. The elapsed clocks and fix still come from Android.
 * A missing/timeout marker never proves that a search took place.
 */
export function assessSearchTimeFix(point: Coordinate, meta: string) {
  const realMarker = /^rec_trigger=marker$/m.test(meta) ||
    (/^rec_trigger=timeout$/m.test(meta) && /^gps_search_marker_late=1$/m.test(meta));
  if (!realMarker) return { ok: false, reason: 'LOCATION_GPS_MISSING' } as const;
  const start = readElapsedMs(meta, 'gps_capture_start_elapsed_ms');
  const marker = readElapsedMs(meta, 'gps_search_started_elapsed_ms');
  const end = readElapsedMs(meta, 'gps_search_observed_elapsed_ms');
  if (start === null || marker === null || end === null || marker < start ||
      end < marker || end - marker > 15000)
    return { ok: false, reason: 'LOCATION_GPS_CLOCK_MISMATCH' } as const;
  const fixes = meta.split(/\r?\n/).filter(l => l.startsWith('gps_search_fix='))
    .map(l => l.replace(/^gps_search_fix=/, 'gps_fix='));
  return assessFixSample(point, [
    'gps_capture_start_elapsed_ms=' + start,
    'gps_observed_elapsed_ms=' + end, ...fixes,
  ].join('\n'), true);
}

/** Only for verified VoidMob Chrome RPA captures. Google's display label is not a coordinate. */
export function mobileChromeLocationProof(point: Coordinate, footer: string | null | undefined, meta: string, verifiedTop?: string | null, queryConfirmed = false) {
  const line = (footer ?? '').trim();
  if (/IP address/i.test(line)) return { ok: false, reason: 'LOCATION_FROM_IP' } as const;
  // "Based on your past activity" (or "your places"): Google says it did not use the phone's
  // location, so a correct GPS fix proves nothing about where this search was answered.
  if (/[-–—]\s+Based on your\b/i.test(line)) return { ok: false, reason: 'LOCATION_SOURCE_UNVERIFIED' } as const;
  if (/^(?:surface_error|blocked)=.+$|^done_status=failed$/m.test(meta))
    return { ok: false, reason: 'LOCATION_CAPTURE_FAILED' } as const;
  const source = /^(.+?)\s+[-–—]\s+From your device$/i.exec(line);
  const top = !line ? verifiedTop : null;
  const refreshed = /^location_refreshed=1$/m.test(meta);
  const atSearch = assessSearchTimeFix(point, meta);
  // A precise fix at the wrong coordinate cannot be rescued by a later fix.
  if (!atSearch.ok && atSearch.reason === 'LOCATION_GPS_OUTSIDE_TOLERANCE') return atSearch;
  // DuoPlus established the location; the independent Android fix at the
  // actual keyword-start marker and affirmative keyword match verify the run.
  // Chrome's optional refresh marker and footer are diagnostic, not extra gates.
  const useSearch = atSearch.ok && queryConfirmed;
  // For older/missing marker samples, still require actual Chrome evidence when
  // using the completion-only fix. A device-sourced result can corroborate it
  // even without a refresh action. Never accept an explicit IP-derived search.
  const useCompletionSource = !useSearch && queryConfirmed && Boolean(source || top);
  const assessed = useSearch ? atSearch : useCompletionSource ? assessFixSample(point, meta) : assessDeviceCoordinateFix(point, meta);
  if (!assessed.ok) return assessed;
  // Legacy or completion-only receipts still need both original checks.
  if (!useSearch && !source && !top) return { ok: false, reason: 'LOCATION_SOURCE_UNVERIFIED' } as const;
  const label = source?.[1] ?? top ?? (line || null);
  const zips = [...(label ?? '').matchAll(/\b\d{5}\b/g)];
  const state = /,\s*([A-Z]{2})(?:\s+\d{5})?\s*$/.exec(label ?? '')?.[1] ?? null;
  return { ok: true, proof: {
    ...assessed.proof, observedZip: zips.length === 1 ? zips[0][0] : null,
    googleLabel: label, observedState: state, observedCity: null, labelDistanceM: null,
    labelVerification: source ? 'device_source_only' as const : top ? 'verified_top_line' as const : 'search_time_gps' as const,
    proofTiming: useSearch ? 'keyword_start' as const : 'completion' as const,
    chromeRefreshConfirmed: refreshed,
  } } as const;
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
