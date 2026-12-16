import type { LL, Snapshot, Mode } from './plan';
export type Origin = { lat: number; lng: number; label: string };
export type Box = [number, number, number, number];
export type Feature = {
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, string | number>;
};
export class CoverageError extends Error {}
export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CoverageError(message);
}
const rad = Math.PI / 180;
export function project(c: Origin) {
  const a = rad * c.lat;
  const x = 111412.84 * Math.cos(a) - 93.5 * Math.cos(3 * a);
  const y = 111132.92 - 559.82 * Math.cos(2 * a) + 1.175 * Math.cos(4 * a);
  return {
    xy: ([lat, lng]: LL): LL => [((lng - c.lng) * x) / 1609.344, ((lat - c.lat) * y) / 1609.344],
    ll: ([i, j]: LL): LL => [c.lat + (j * 1609.344) / y, c.lng + (i * 1609.344) / x],
  };
}
// Vincenty direct on WGS84. East and south are integer half-mile grid offsets.
export function lattice(c: Origin, i: number, j: number): LL {
  if (!i && !j) return [c.lat, c.lng];
  const f = 1 / 298.257223563,
    b = 6378137 * (1 - f),
    a = Math.atan2(i, -j),
    u = Math.atan((1 - f) * Math.tan(c.lat * rad));
  const sa = Math.cos(u) * Math.sin(a),
    ca2 = 1 - sa * sa,
    usq = ca2 * ((6378137 / b) ** 2 - 1);
  const A = 1 + (usq / 16384) * (4096 + usq * (-768 + usq * (320 - 175 * usq)));
  const B = (usq / 1024) * (256 + usq * (-128 + usq * (74 - 47 * usq)));
  const s1 = Math.atan2(Math.tan(u), Math.cos(a)),
    s0 = (Math.hypot(i, j) * 804.672) / (b * A);
  let s = s0;
  for (let n = 0; n < 5; n++) {
    const m = Math.cos(2 * s1 + s);
    s =
      s0 +
      B *
        Math.sin(s) *
        (m +
          (B / 4) * (Math.cos(s) * (2 * m * m - 1) - (B / 6) * m * (4 * Math.sin(s) ** 2 - 3) * (4 * m * m - 3)));
  }
  const q = Math.sin(u) * Math.sin(s) - Math.cos(u) * Math.cos(s) * Math.cos(a);
  const lat = Math.atan2(
    Math.sin(u) * Math.cos(s) + Math.cos(u) * Math.sin(s) * Math.cos(a),
    (1 - f) * Math.hypot(sa, q),
  );
  const lambda = Math.atan2(
    Math.sin(s) * Math.sin(a),
    Math.cos(u) * Math.cos(s) - Math.sin(u) * Math.sin(s) * Math.cos(a),
  );
  const C = (f / 16) * ca2 * (4 + f * (4 - 3 * ca2)),
    m = Math.cos(2 * s1 + s);
  const L = lambda - (1 - C) * f * sa * (s + C * Math.sin(s) * (m + C * Math.cos(s) * (2 * m * m - 1)));
  return [lat / rad, c.lng + L / rad];
}
export function polygons(f: Feature): LL[][][] {
  const g = f.geometry;
  check(g && ['MultiPolygon', 'Polygon'].includes(g.type), 'The source did not return a polygon.');
  return ((g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as LL[][][]).map((p) =>
    p.map((r) => r.map(([lng, lat]) => [lat, lng] as LL)),
  );
}
export function bounds(r: LL[]): Box {
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity;
  for (const [lat, lng] of r) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [west, south, east, north];
}
export function inside(rings: LL[][]) {
  const [w, s, e, n] = bounds(rings[0]);
  return ([y, x]: LL) => {
    if (x < w || x > e || y < s || y > n) return false;
    let hit = false;
    for (const r of rings)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [a, b] = r[i],
          [c, d] = r[j];
        if (a > y !== c > y && x < ((d - b) * (y - a)) / (c - a) + b) hit = !hit;
      }
    return hit;
  };
}
export function clip(r: LL[], box: Box) {
  for (const [i, k, dir] of [
    [1, box[0], 1],
    [0, box[1], 1],
    [1, box[2], -1],
    [0, box[3], -1],
  ]) {
    const out: LL[] = [];
    let prev = r[r.length - 1];
    for (const pt of r) {
      const pass = dir * (pt[i] - k) >= 0;
      if (pass !== dir * (prev[i] - k) >= 0) {
        const t = (k - prev[i]) / (pt[i] - prev[i]);
        out.push([prev[0] + (pt[0] - prev[0]) * t, prev[1] + (pt[1] - prev[1]) * t]);
      }
      if (pass) out.push(pt);
      prev = pt;
    }
    r = out;
  }
  return r;
}
export function segment(p: LL, a: LL, b: LL) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
// Simplify the drawing only. Membership is computed using every original vertex.
function draw(r: LL[]) {
  if (r.length < 6) return r;
  const out: LL[] = [r[0]];
  function part(a: number, b: number) {
    let distance = 0.00042,
      index = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segment(r[i], r[a], r[b]);
      if (d > distance) {
        index = i;
        distance = d;
      }
    }
    if (index < 0) {
      out.push(r[b]);
      return;
    }
    part(a, index);
    part(index, b);
  }
  part(0, r.length - 1);
  return (out.length < 4 ? r : out).map(([lat, lng]): LL => [+lat.toFixed(5), +lng.toFixed(5)]);
}
export type Mask = { polys: LL[][][]; test?: (p: LL) => boolean };
export function sample(c: Origin, mode: Mode, masks: Mask[]) {
  const { xy } = project(c);
  const center: LL = [c.lat, c.lng];
  const tests = masks.map((m) => {
    const ps = m.polys.map(inside);
    return m.test ?? ((p: LL) => ps.some((hit) => hit(p)));
  });
  const zones: Snapshot['zones'] = masks.map((m) => {
    const pts = [center, ...m.polys.flatMap((p) => p[0])];
    const [y1, x1, y2, x2] = bounds(pts.map(xy));
    const box: Box = [Math.ceil(x1 * 2), Math.floor(x2 * 2), Math.ceil(-y2 * 2), Math.floor(-y1 * 2)];
    check(
      box.every((q) => Math.abs(q) <= 60),
      'This area extends beyond the 30-mile scan window. Select a smaller area.',
    );
    return { bounds: box, rings: m.polys.flatMap((p) => p.map(draw)) };
  });
  const dots: Snapshot['dots'] = [];
  const extent = (k: number) => Math.max(...zones.map((z) => Math.abs(z.bounds[k])));
  for (let j = -extent(2); j <= extent(3); j++)
    for (let i = -extent(0); i <= extent(1); i++) {
      const pt = lattice(c, i, j);
      let flags = 0,
        band = -1;
      for (let k = 0; k < tests.length; k++) {
        const [w, e, n, s] = zones[k].bounds;
        if (i < w || i > e || j < n || j > s) continue;
        if ((!i && !j) || tests[k](pt)) {
          flags |= 1 << k;
          if (band < 0) band = k;
        }
      }
      if (flags) dots.push([i, j, band, flags, +pt[0].toFixed(6), +pt[1].toFixed(6)]);
    }
  check(
    dots.every((p) => Math.abs(p[4] - c.lat) <= 0.45 && Math.abs(p[5] - c.lng) <= 0.6),
    'Some points exceed the scan service range. Choose a smaller area.',
  );
  return { ...c, mode, zones, dots, originOnly: !tests[0](center) };
}
export function excludeWater(dots: Snapshot['dots'], features: Feature[]) {
  const water = features.flatMap(polygons).map(inside);
  for (const pt of dots) {
    if (water.some((test) => test([pt[4], pt[5]]))) {
      check(pt[0] !== 0 || pt[1] !== 0, 'The origin falls on mapped water. Confirm the business location first.');
      pt[2] = -1;
    }
  }
}
