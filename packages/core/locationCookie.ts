/**
 * Google's own note of where the browser is. Once google.com has a position from the browser it
 * keeps it in a cookie named UULE: "a+" and base64 text holding the coordinates (degrees x 10^7)
 * and when they were taken (microseconds). Read here only to be logged: whether a phone still
 * carries its last point's position into the next one, and what replaces it, and when.
 */
export type LocationCookie = { lat: number; lng: number; /** When the position was taken, by the phone's clock. */ takenAtMs: number | null };

type Coordinate = { lat: number; lng: number };

/** The position in a UULE cookie, or null when it is written any other way. */
export function decodeLocationCookie(value: string | null | undefined): LocationCookie | null {
  if (!value) return null;
  let raw = value;
  try {
    raw = decodeURIComponent(value);
  } catch {
    /* not percent-encoded */
  }
  const m = /^a[+ ]([A-Za-z0-9+/_=-]+)$/.exec(raw.trim());
  if (!m) return null;
  const text = Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const num = (key: string) => {
    const hit = new RegExp('\\b' + key + '\\s*:\\s*(-?\\d+)').exec(text);
    return hit ? Number(hit[1]) : null;
  };
  const lat = num('latitude_e7');
  const lng = num('longitude_e7');
  if (lat === null || lng === null || Math.abs(lat) > 90e7 || Math.abs(lng) > 180e7) return null;
  const at = num('timestamp');
  return { lat: lat / 1e7, lng: lng / 1e7, takenAtMs: at !== null && at > 0 ? Math.round(at / 1000) : null };
}

/** When the cookie was looked at: Chrome just opened; the warm-up results are up; the keyword is being typed; the search is over. */
export type CookieMoment = 'opened' | 'warm-up' | 'keyword' | 'end';

/** One look. `cookie` is undefined when Chrome did not answer, null when there is none, 'unreadable' when it is written another way. */
export type CookieLook = { moment: CookieMoment; /** The phone's clock. */ atMs: number; cookie: LocationCookie | null | 'unreadable' | undefined };

function metres(a: Coordinate, b: Coordinate) {
  const rad = Math.PI / 180;
  const h = Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lng - b.lng) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

const far = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`);
const long = (ms: number) => {
  const s = Math.round(Math.abs(ms) / 1000);
  return s < 120 ? `${s} s` : s < 7200 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`;
};

/** Within this distance the cookie is on a point (the same limit the phone's own GPS fix is held to). */
const ON_POINT_M = 100;

/** Whose position the cookie holds: this point's, the phone's last point's, or neither. The two points can be one place (a retry). */
export function cookieBelongsTo(cookie: Coordinate, point: Coordinate, last: Coordinate | null): 'this point' | 'last point' | 'both' | 'neither' {
  const here = metres(cookie, point) <= ON_POINT_M;
  const there = last !== null && metres(cookie, last) <= ON_POINT_M;
  return here && there ? 'both' : here ? 'this point' : there ? 'last point' : 'neither';
}

/**
 * The looks in one log line. Distances and ages only: no coordinates and nothing of the cookie itself.
 * `startMs` and `refreshedMs` (when the script tapped "Update location") are the phone's clock too.
 */
export function describeCookieLooks(looks: CookieLook[], point: Coordinate, last: Coordinate | null, startMs: number, refreshedMs: number | null): string {
  const since = (ms: number) => `${Math.round((ms - startMs) / 1000)} s`;
  const parts = looks.map((l) => {
    const head = `${l.moment} (${since(l.atMs)}): `;
    if (l.cookie === undefined) return head + 'Chrome did not answer';
    if (l.cookie === null) return head + 'none';
    if (l.cookie === 'unreadable') return head + 'written another way';
    const c = l.cookie;
    const age = c.takenAtMs === null ? 'no time' : c.takenAtMs < startMs ? `taken ${long(startMs - c.takenAtMs)} before this run` : `taken ${since(c.takenAtMs)} into this run`;
    return head + `${cookieBelongsTo(c, point, last)}, ${far(metres(c, point))} from this point${last ? `, ${far(metres(c, last))} from the last` : ''}, ${age}`;
  });
  return [last ? `points ${far(metres(point, last))} apart` : 'last point not known', ...parts, refreshedMs === null ? 'location not refreshed' : `refresh tapped at ${since(refreshedMs)}`].join(' · ');
}
