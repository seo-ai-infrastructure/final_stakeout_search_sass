import { OFFERED_GRID_SIZES } from '@stakeout/core/gridSizes';

export type LL = [number, number];
type Zone = { rings: LL[][]; bounds: [number, number, number, number] };
export type Snapshot = {
  lat: number;
  lng: number;
  label: string;
  mode?: Mode;
  detail?: string;
  route?: LL[];
  rivals?: { name: string; count: number }[];
  observations?: LL[];
  cities?: { id: string; name: string }[];
  selected?: string;
  width?: number;
  originOnly?: boolean;
  stamp?: number;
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
export const scales = [0.5, 1, 2, 3, 5];
export const minutes = [5, 10, 15, 20, 30];
export const presets = ['Neighborhood', 'Local market', 'Service area', 'Extended', 'Regional'];
export const cap = Math.max(...OFFERED_GRID_SIZES) ** 2;
export type Options = { mode: Mode; band: number; size: number; miles: number };
export type Pin = { key: string; lat: number; lng: number; band: number; center: boolean };
export type Layout = {
  center: LL;
  rings: LL[][][];
  pins: Pin[];
  outside: LL[];
  water: LL[];
  label: string;
  mode: Mode;
  route?: LL[];
  observations?: LL[];
  width?: number;
  originOnly?: boolean;
};
export const km = (mi: number) =>
  mi === 0.5 ? 0.80467 : mi === 1 ? 1.60934 : mi === 2 ? 3.21868 : mi === 3 ? 4.82802 : mi === 4 ? 6.43736 : 8.04672;
export const launchable = (mode: Mode) =>
  ['drive', 'grid', 'density', 'boundaries', 'corridor', 'competitors'].includes(mode);
export function recommend(counts: number[], budget: number, perPin: number) {
  const valid = counts.map((n) => n >= 3 && n <= cap);
  const fit = counts.findIndex((n, i) => valid[i] && n * perPin <= budget);
  // Still display a reviewable shape when even the coarsest grid exceeds the balance.
  return fit >= 0
    ? fit
    : valid.some(Boolean)
      ? valid.lastIndexOf(true)
      : Math.max(
          0,
          counts.findLastIndex((n) => n >= 3),
        );
}
export type Selection = {
  mode: Mode;
  minutes?: number;
  threshold?: number;
  city?: string;
  destination?: string;
  width?: number;
  term?: string;
  rival?: string;
  address?: string;
};
export function build(site: Site, snap: Snapshot | null, options: Options): Layout {
  const { mode, band, size, miles } = options;
  const drive = mode === 'drive';
  if (mode !== 'grid' && (!snap || mode !== (snap.mode ?? 'drive') || !snap.zones[band]))
    throw Error('Coverage unavailable');
  const useSnapshot = mode !== 'grid' && snap;
  const center: LL = useSnapshot ? [useSnapshot.lat, useSnapshot.lng] : [site.centerLat, site.centerLng];
  const map: Layout = {
    center,
    mode,
    width: useSnapshot ? snap?.width : undefined,
    route: useSnapshot ? snap?.route : undefined,
    observations: useSnapshot ? snap?.observations : undefined,
    originOnly: !!useSnapshot && snap?.originOnly,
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
  if (mode !== 'grid' && snap) {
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
      if (zone === (snap.mode ? -1 : 3)) map.water.push([lat, lng]);
      else map.pins.push({ lat, lng, key, band: drive ? zone : 1, center: i === 0 && j === 0 });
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
    layout.mode !== o.mode ||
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
