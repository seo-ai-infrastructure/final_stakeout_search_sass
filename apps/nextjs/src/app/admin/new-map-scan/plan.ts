import { OFFERED_GRID_SIZES } from '@stakeout/core/gridSizes';

export type LL = [number, number];
type Zone = { rings: LL[][]; bounds: [number, number, number, number] };
export type Snapshot = {
  lat: number;
  lng: number;
  label: string;
  zones: Zone[];
  dots: [number, number, number, number, number, number][];
};
export type Site = {
  id: string;
  name: string;
  centerLat: number;
  centerLng: number;
  centerLabel: string;
  domain: string | null;
  kgmid: string | null;
  keywords: string[];
};
export type Mode = 'drive' | 'grid' | 'density' | 'boundaries' | 'corridor' | 'competitors';
export const scales = [0.5, 1, 2];
export const presets = ['Neighborhood', 'Local market', 'Service area'];
export const cap = Math.max(...OFFERED_GRID_SIZES) ** 2;
export type Options = { mode: Mode; band: number; size: number; miles: number };
export type Pin = { key: string; lat: number; lng: number; band: number; center: boolean };
export type Layout = { center: LL; rings: LL[][][]; pins: Pin[]; outside: LL[]; water: LL[]; label: string };
export const km = (mi: number) => (mi === 0.5 ? 0.80467 : mi === 1 ? 1.60934 : 3.21868);
export const launchable = (mode: Mode) => mode === 'grid' || mode === 'drive';
export function recommend(counts: number[], budget: number, perPin: number) {
  const valid = counts.map((n) => n >= 3 && n <= cap);
  const fit = counts.findIndex((n, i) => valid[i] && n * perPin <= budget);
  // Still display a reviewable shape when even the coarsest grid exceeds the balance.
  return fit >= 0 ? fit : Math.max(0, valid.lastIndexOf(true));
}
export function build(site: Site, snap: Snapshot | null, options: Options): Layout {
  const { mode, band, size, miles } = options;
  const drive = mode === 'drive';
  if (drive && !snap) throw Error('No drive-time snapshot');
  const useSnapshot = mode !== 'grid' && snap;
  const center: LL = useSnapshot ? [useSnapshot.lat, useSnapshot.lng] : [site.centerLat, site.centerLng];
  const map: Layout = {
    center,
    rings: [],
    pins: [],
    water: [],
    outside: [],
    label: useSnapshot ? useSnapshot.label : site.centerLabel,
  };
  const dy = ((km(miles) / 6371) * 180) / Math.PI,
    dx = dy / Math.cos((center[0] * Math.PI) / 180);
  const ll = (i: number, j: number): LL => [+(center[0] - j * dy).toFixed(6), +(center[1] + i * dx).toFixed(6)];
  const half = (size - 1) / 2;
  if (drive && snap) {
    const step = miles * 2;
    const [west, east, north, south] = snap.zones[band].bounds;
    map.rings = snap.zones.slice(0, band + 1).map((z) => z.rings);
    // Half-mile indices on the local WGS84 projection. Membership bitset was
    // evaluated against the original contours, before display simplification.
    const occupied = new Set<string>();
    for (const [i, j, zone, mask, lat, lng] of snap.dots) {
      if (i % step || j % step || !(mask & (1 << band))) continue;
      const key = i + '_' + j;
      occupied.add(key);
      if (zone === 3) map.water.push([lat, lng]);
      else map.pins.push({ lat, lng, key, band: zone, center: i === 0 && j === 0 });
    }
    for (let i = west; i <= east; i++)
      for (let j = north; j <= south; j++) {
        if (!(i % step || j % step || occupied.has(i + '_' + j))) map.outside.push(ll(i / step, j / step));
      }
  } else if (mode === 'grid') {
    for (let row = 0; row < size; row++)
      for (let col = 0; col < size; col++) {
        const [lat, lng] = ll(col - half, row - half);
        map.pins.push({ lat, lng, key: row + '_' + col, center: row === half && col === half, band: 1 });
      }
  } else {
    // Design studies only. These illustrative masks cannot be submitted.
    const polygon =
      mode === 'boundaries'
        ? [
            [-4, -3],
            [0, -3],
            [0, -4],
            [3, -4],
            [3, 0],
            [4, 0],
            [4, 2],
            [-1, 2],
            [-1, 3],
            [-4, 3],
          ]
        : mode === 'corridor'
          ? [
              [-6, 1],
              [-2, -0.5],
              [2, -1],
              [6, -3],
              [6, -1],
              [2, 1],
              [-2, 1.5],
              [-6, 3],
            ]
          : mode === 'density'
            ? [
                [-3, -2],
                [-1, -2],
                [-1, -4],
                [1, -4],
                [1, -3],
                [2, -3],
                [2, -1],
                [4, -1],
                [4, 2],
                [2, 2],
                [2, 3],
                [-2, 3],
                [-2, 1],
                [-3, 1],
              ]
            : Array.from({ length: 64 }, (_, n) => {
                const a = (n * Math.PI) / 32;
                return [4 * Math.cos(a) + 1, 3 * Math.sin(a) * (1 - 0.45 * Math.cos(a))];
              });
    map.rings = [[polygon.map(([x, y]) => ll(x / miles, y / miles))]];
    const xs = polygon.map((p) => p[0]),
      ys = polygon.map((p) => p[1]);
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += miles)
      for (let y = Math.ceil(Math.min(...ys) / miles) * miles; y <= Math.max(...ys); y += miles) {
        let inside = false;
        polygon.forEach(([a, b], k) => {
          const [c, d] = polygon[(k + 1) % polygon.length];
          if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside;
        });
        const [lat, lng] = ll(x / miles, y / miles);
        if (inside) map.pins.push({ lat, lng, key: x + '_' + y, center: !x && !y, band: 1 });
        else map.outside.push([lat, lng]);
      }
  }
  return map;
}
// The scan service inserts the business at the center itself. Including it
// again would double-charge one pin. Reject any request that could fall back
// to the default square or silently truncate the custom point set.
export function placement(layout: Layout, o: Options, skip: string[]) {
  const active = layout.pins.filter((p) => !skip.includes(p.key));
  if (
    !launchable(o.mode) ||
    !OFFERED_GRID_SIZES.includes(o.size) ||
    !scales.includes(o.miles) ||
    active.length < 3 ||
    active.length > cap ||
    !active.some((p) => p.center) ||
    layout.pins.length - active.length !== skip.length
  )
    return null;
  if (o.mode === 'grid') return { gridSize: o.size, skip };
  const points = active.filter((p) => !p.center).map(({ lat, lng }) => ({ lat, lng }));
  const gridSize = OFFERED_GRID_SIZES.find((n) => n * n >= active.length);
  if (
    !gridSize ||
    new Set(active.map((p) => p.lat.toFixed(4) + ',' + p.lng.toFixed(4))).size !== active.length ||
    points.some((p) => Math.abs(p.lat - layout.center[0]) > 0.45 || Math.abs(p.lng - layout.center[1]) > 0.6)
  )
    return null;
  return { gridSize, points };
}
export function canUse(
  owner: string | undefined,
  user: { id: string; role: string; teamOf?: string | null },
  agent: boolean,
) {
  return !!owner && owner === user.id && user.role === 'ADMIN' && !user.teamOf && !agent;
}
