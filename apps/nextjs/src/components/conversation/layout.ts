import { lattice, check } from '../../app/admin/new-map-scan/geometry';
import {
  build,
  minutes,
  type Layout,
  type LL,
  type Site,
  type Snapshot,
  type Selection,
} from '../../app/admin/new-map-scan/plan';

function grid(n: number): LL[] {
  const mid = (n - 1) / 2;
  return Array.from({ length: n * n }, (_, i) => [(i % n) - mid, Math.floor(i / n) - mid]);
}
export const patterns: Record<string, { name: string; points: LL[] }> = {
  spokes: {
    name: 'Spokes',
    points: [
      [0, -1],
      [-1, 0],
      [0, 0],
      [1, 0],
      [0, 1],
    ],
  },
  grid: { name: '3 × 3', points: grid(3) },
  diamond: { name: 'Diamond', points: grid(5).filter(([x, y]) => Math.abs(x) + Math.abs(y) <= 2) },
  square: { name: '4 × 4', points: grid(4) },
  single: { name: 'Single', points: [[0, 0]] },
  hex: {
    name: 'Hex spread',
    points: [
      [0, 0],
      ...Array.from({ length: 6 }, (_, i): LL => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)]),
    ],
  },
  balance: {
    name: 'Market balance',
    points: [
      [0, -1],
      [-1, 0],
      [0, 0],
      [1, 1],
      [-1, 1],
    ],
  },
  multi: {
    name: 'Multiple centers',
    points: [
      [0, -1],
      [1, -1],
      [0, 0],
      [-1, 1],
      [0, 1],
    ],
  },
};
export const modes: Record<string, string> = {
  drive: 'Drive time',
  density: 'Density',
  boundaries: 'Boundaries',
  corridor: 'Corridor',
  competitors: 'Competitors',
};
export type Choice = { pattern: string; miles: number; duration: number; selection: Selection | null };
export type LoopMap = Layout & { limited: number; outline?: LL[] };
export function loopLayout(site: Site, choice: Choice, snapshot: Snapshot | null): LoopMap {
  const { pattern, miles, duration, selection } = choice;
  check([3, 4, 5].includes(miles), 'Choose 3, 4 or 5 miles between locations.');
  if (selection) {
    check(
      Object.hasOwn(modes, selection.mode) && snapshot && snapshot.mode === selection.mode,
      'Refresh coverage before continuing.',
    );
    const band = selection.mode === 'drive' ? minutes.indexOf(duration) : 0;
    check(band >= 0 && !!snapshot.zones[band], 'Choose a valid travel time.');
    const layout = build(site, snapshot, { mode: selection.mode, band, size: 5, miles });
    // Keep the nearest sixteen, retaining the original row-major order.
    const distance = (key: string) => Math.hypot(...key.split('_').map(Number));
    const keep = new Set([...layout.pins].sort((a, b) => distance(a.key) - distance(b.key)).slice(0, 16));
    const excess = layout.pins.filter((p) => !keep.has(p));
    return {
      ...layout,
      pins: layout.pins.filter((p) => keep.has(p)),
      limited: excess.length,
      outside: layout.outside.concat(excess.map((p): LL => [p.lat, p.lng])),
    };
  }
  check(typeof pattern === 'string' && Object.hasOwn(patterns, pattern), 'Select a layout.');
  const origin = { lat: site.centerLat, lng: site.centerLng, label: site.centerLabel };
  const pins = patterns[pattern].points.map(([x, y], i) => {
    const [lat, lng] = lattice(origin, x * miles * 2, y * miles * 2);
    return { lat: +lat.toFixed(6), lng: +lng.toFixed(6), center: !x && !y, key: String(i), band: 1 };
  });
  const edges: Record<string, number[]> = {
    spokes: [0, 3, 4, 1],
    grid: [0, 2, 8, 6],
    diamond: [0, 8, 12, 4],
    square: [0, 3, 15, 12],
    hex: [1, 2, 3, 4, 5, 6],
  };
  return {
    mode: 'grid',
    center: [origin.lat, origin.lng],
    label: origin.label,
    pins,
    outside: [],
    water: [],
    rings: [],
    limited: 0,
    outline: edges[pattern]?.map((i) => [pins[i].lat, pins[i].lng]),
  };
}
export function reviewed(layout: LoopMap, skip: string[]) {
  check(
    Array.isArray(skip) && skip.length <= 16 && skip.every((k) => typeof k === 'string'),
    'Review excluded pins.',
  );
  const active = layout.pins.filter((p) => !skip.includes(p.key));
  check(
    active.length > 0 &&
      active.length <= 16 &&
      active.length + skip.length === layout.pins.length &&
      !layout.pins.some((p) => p.center && skip.includes(p.key)),
    'Review the selected locations.',
  );
  return active.map((p): LL => [p.lat, p.lng]);
}
