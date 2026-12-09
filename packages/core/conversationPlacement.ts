/**
 * Shared geographic placement for previews and bounded conversation pilots. These pure
 * functions do not create a scan, select a device, or claim Census or usable-land verification.
 * Each returned point represents one proposed conversation at one unique location.
 */
export type ConversationShape = 'balance' | 'spokes' | 'hex' | 'multi';
export type ConversationCount = 1 | 16 | 24 | 36 | 48;
export type ConversationPoint = {
  id: string;
  number: number;
  lat: number;
  lng: number;
  role: 'reference' | 'sample' | 'hub' | 'gap';
  label: string;
  distanceMiles: number;
  /** Illustrative area-group index, not measured income or a Census classification. */
  band?: number;
};

export const CONVERSATION_COUNTS = [1, 16, 24, 36, 48] as const;
export const CONVERSATION_SHAPES: readonly {
  id: ConversationShape;
  name: string;
  description: string;
}[] = [
  { id: 'balance', name: 'Market Balance', description: 'Compare areas across four distance bands.' },
  { id: 'spokes', name: 'Distance Spokes', description: 'Sample matched distances in four directions.' },
  { id: 'hex', name: 'Hex Spread', description: 'Spread locations across a hexagonal pattern.' },
  { id: 'multi', name: 'Multiple Centers', description: 'Explore four hubs and the areas around them.' },
];

type Coordinate = { lat: number; lng: number };
type Offset = {
  x: number;
  y: number;
  role: ConversationPoint['role'];
  label: string;
  band?: number;
};

const EARTH_RADIUS_MILES = 3958.7613;
const TO_RADIANS = Math.PI / 180;
const TO_DEGREES = 180 / Math.PI;

function polar(radius: number, degrees: number): { x: number; y: number } {
  const angle = degrees * TO_RADIANS;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
}

function radialDistances(count: number): number[] {
  const radii = [0.25, 0.5, 1];
  while (radii.length < count) {
    const edges = [0, ...[...radii].sort((a, b) => a - b)];
    let left = 0, right = 0;
    for (let i = 0; i < edges.length - 1; i++) {
      // An equal-length tie keeps the lower-distance interval selected first.
      if (edges[i + 1] - edges[i] > right - left) {
        left = edges[i]; right = edges[i + 1];
      }
    }
    radii.push((left + right) / 2);
  }
  return radii.sort((a, b) => a - b);
}

function offsets(shape: ConversationShape, count: ConversationCount): Offset[] {
  const points: Offset[] = [{ x: 0, y: 0, role: 'reference', label: 'Business reference' }];
  if (count === 1) return points;
  const mainCount = count - 4;
  let gaps: { x: number; y: number }[];

  if (shape === 'balance') {
    for (let i = 0; i < mainCount; i++) {
      const distanceBand = Math.floor((i % 12) / 3);
      const group = i % 3, cycle = Math.floor(i / 12);
      const radius = Math.min((distanceBand + 1) * 0.25 - 0.015,
        Math.max(distanceBand * 0.25 + 0.015,
          [0.23, 0.44, 0.65, 0.88][distanceBand] + [0, -0.06, 0.035, -0.025][cycle]));
      const angle = [20, 75, 40, 85][distanceBand] + group * 120 + [0, 24, -20, 45][cycle];
      points.push({ ...polar(radius, angle), role: 'sample', band: group,
        label: `Illustrative area sample · distance band ${distanceBand + 1}` });
    }
    gaps = [polar(0.88, 0), polar(0.86, 140), polar(0.91, 250)];
  } else if (shape === 'spokes') {
    const radii = radialDistances(mainCount / 4);
    const directions = ['East', 'North', 'West', 'South'];
    for (let direction = 0; direction < 4; direction++) {
      for (const radius of radii) {
        points.push({ ...polar(radius, direction * 90), role: 'sample',
          label: `${directions[direction]} spoke · ${Number((radius * 100).toFixed(2))}% of selected radius` });
      }
    }
    gaps = [45, 165, 285].map((angle) => polar(0.83, angle));
  } else if (shape === 'hex') {
    gaps = [30, 150, 270].map((angle) => polar(0.98, angle));
    const candidates: Offset[] = [];
    for (let q = -4; q <= 4; q++) {
      for (let r = -4; r <= 4; r++) {
        if ((q || r) && Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= 4) {
          candidates.push({ x: (q + r / 2) * 0.23, y: Math.sqrt(3) / 2 * r * 0.23,
            role: 'sample', label: 'Hex lattice sample' });
        }
      }
    }
    const chosen = [{ x: 0, y: 0 }, ...gaps];
    const squaredDistance = (a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    const take = (index: number) => {
      const [point] = candidates.splice(index, 1);
      points.push(point); chosen.push(point);
    };
    // Keep a recognizable core in the smallest preview, then fill remaining gaps.
    for (const radius of [0.46, 0.92]) {
      for (let angle = 0; angle < 360; angle += 60) {
        const target = polar(radius, angle);
        let best = 0;
        for (let i = 1; i < candidates.length; i++) {
          if (squaredDistance(candidates[i], target) < squaredDistance(candidates[best], target)) best = i;
        }
        take(best);
      }
    }
    for (let i = 12; i < mainCount; i++) {
      let best = 0, bestSeparation = -1;
      for (let j = 0; j < candidates.length; j++) {
        const candidate = candidates[j];
        const separation = Math.min(...chosen.map((point) => squaredDistance(candidate, point)));
        const tied = Math.abs(separation - bestSeparation) < 1e-12;
        if (separation > bestSeparation + 1e-12 || (tied &&
          (candidate.x < candidates[best].x || (candidate.x === candidates[best].x && candidate.y < candidates[best].y)))) {
          best = j; bestSeparation = separation;
        }
      }
      take(best);
    }
  } else {
    const hubs = [[-0.52, 0.52], [0.52, 0.5], [-0.5, -0.5], [0.5, -0.5]];
    const satellites = mainCount / 4 - 1;
    for (let hub = 0; hub < hubs.length; hub++) {
      const [x, y] = hubs[hub];
      points.push({ x, y, role: 'hub', label: `Illustrative area hub ${hub + 1}` });
      for (let i = 0; i < satellites; i++) {
        const delta = polar(0.21, 30 + i * 360 / satellites);
        points.push({ x: x + delta.x, y: y + delta.y, role: 'sample', label: `Hub ${hub + 1} · nearby area sample` });
      }
    }
    gaps = [{ x: 0, y: 0.96 }, { x: -0.96, y: -0.04 }, { x: 0.96, y: -0.04 }];
  }

  return [...points, ...gaps.map((gap, i): Offset => ({ ...gap, role: 'gap', label: `Coverage-gap candidate ${i + 1}` }))];
}

function destination(center: Coordinate, offset: Offset, radiusMiles: number): Coordinate {
  const distance = Math.hypot(offset.x, offset.y) * radiusMiles;
  if (distance === 0) return { ...center };
  const delta = distance / EARTH_RADIUS_MILES;
  // Offsets use x east / y north; spherical bearings start at north.
  const bearing = Math.atan2(offset.x, offset.y);
  const lat1 = center.lat * TO_RADIANS, lng1 = center.lng * TO_RADIANS;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(delta)
    + Math.cos(lat1) * Math.sin(delta) * Math.cos(bearing));
  const lng2 = lng1 + Math.atan2(Math.sin(bearing) * Math.sin(delta) * Math.cos(lat1),
    Math.cos(delta) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: lat2 * TO_DEGREES, lng: ((lng2 * TO_DEGREES + 540) % 360) - 180 };
}

function distanceMiles(a: Coordinate, b: Coordinate): number {
  const dLat = (b.lat - a.lat) * TO_RADIANS, dLng = (b.lng - a.lng) * TO_RADIANS;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * TO_RADIANS) * Math.cos(b.lat * TO_RADIANS) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

/** Exact-size, deterministic placement preview, independent of network and scan execution. */
export function conversationDemoPoints(
  shape: ConversationShape,
  count: ConversationCount,
  center: Coordinate,
  radiusMiles: number,
): ConversationPoint[] {
  if (!CONVERSATION_SHAPES.some((option) => option.id === shape)) throw new RangeError('Unknown conversation layout.');
  if (!(CONVERSATION_COUNTS as readonly number[]).includes(count)) throw new RangeError('Choose 1, 16, 24, 36, or 48 locations.');
  if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)
    || Math.abs(center.lat) > 85 || Math.abs(center.lng) > 180) {
    throw new RangeError('Provide finite coordinates within latitude ±85 and longitude ±180.');
  }
  if (!Number.isFinite(radiusMiles) || radiusMiles < 0.1 || radiusMiles > 30) {
    throw new RangeError('Choose a radius between 0.1 and 30 miles.');
  }
  return offsets(shape, count).map((offset, i) => {
    const coordinate = destination(center, offset, radiusMiles);
    return {
      id: `location-${String(i + 1).padStart(2, '0')}`,
      number: i + 1,
      ...coordinate,
      role: offset.role,
      label: offset.label,
      distanceMiles: distanceMiles(center, coordinate),
      ...(offset.band === undefined ? {} : { band: offset.band }),
    };
  });
}

/** Fixed pilot geometry identical to buildGrid(gridSize=3, spacingKm=1.60934).
 * Center is point 05; all positions are row-major (north to south).
 */
export function conversationPilotPoints(center: Coordinate): ConversationPoint[] {
  if(!Number.isFinite(center.lat)||!Number.isFinite(center.lng)||Math.abs(center.lat)>=85||Math.abs(center.lng)>180)
    throw new RangeError('Choose a valid pilot center.');
  const dy=(1.60934/6371)*180/Math.PI, dx=dy/Math.cos(center.lat*Math.PI/180);
  return Array.from({length:9},(_,i)=>{
    const lat=+(center.lat-(Math.floor(i/3)-1)*dy).toFixed(6);
    const lng=+(center.lng+(i%3-1)*dx).toFixed(6);
    return {id:'location-'+String(i+1).padStart(2,'0'),number:i+1,lat,lng,
      role:i===4?'reference':'sample',label:i===4?'Area center':'3 × 3 grid point',
      distanceMiles:distanceMiles(center,{lat,lng})};
  });
}
