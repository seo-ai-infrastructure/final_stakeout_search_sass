'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { DiscoveryArea } from '@/lib/prospectDiscoveryCore';
import styles from './ProspectCoverageFallback.module.css';

type Point = [number, number];
type OutlineFeature = { type: 'Feature'; properties?: { name?: string }; geometry: { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] } };
type LocatedArea = DiscoveryArea & { lat: number; lng: number };
type Extent = { west: number; east: number; south: number; north: number; global: boolean };
type Props = { areas: DiscoveryArea[]; selectedId: string | null; onSelect: (id: string) => void; onUseList: () => void };

const WIDTH = 900, HEIGHT = 420, PAD_X = 48, PAD_Y = 42;
const number = new Intl.NumberFormat('en-US');
const shortNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const globalExtent: Extent = { west: -180, east: 180, south: -90, north: 90, global: true };

function locatedArea(area: DiscoveryArea): area is LocatedArea {
  return area.lat !== null && area.lng !== null && Number.isFinite(area.lat) && Number.isFinite(area.lng) && Math.abs(area.lat) <= 90 && Math.abs(area.lng) <= 180;
}

/** Regional equirectangular overview; wide or dateline-spanning data uses the whole world. */
function extentOf(areas: LocatedArea[]): Extent {
  if (!areas.length) return globalExtent;
  const longs = areas.map((area) => area.lng), lats = areas.map((area) => area.lat);
  const west = Math.min(...longs), east = Math.max(...longs), south = Math.min(...lats), north = Math.max(...lats);
  if (east - west > 180 || north - south > 100) return globalExtent;
  const centerLng = (west + east) / 2, centerLat = (south + north) / 2;
  const latitudeScale = Math.max(.2, Math.cos(centerLat * Math.PI / 180));
  const aspect = (WIDTH - 2 * PAD_X) / (HEIGHT - 2 * PAD_Y);
  let lngSpan = Math.max(10, (east - west) * 1.45), latSpan = Math.max(6, (north - south) * 1.45);
  if (lngSpan * latitudeScale / latSpan < aspect) lngSpan = latSpan * aspect / latitudeScale;
  else latSpan = lngSpan * latitudeScale / aspect;
  if (lngSpan > 220 || latSpan > 140) return globalExtent;
  const left = Math.max(-180, Math.min(180 - lngSpan, centerLng - lngSpan / 2));
  const bottom = Math.max(-90, Math.min(90 - latSpan, centerLat - latSpan / 2));
  return { west: left, east: left + lngSpan, south: bottom, north: bottom + latSpan, global: false };
}

function projection(extent: Extent) {
  const longitude = (extent.west + extent.east) / 2, latitude = (extent.south + extent.north) / 2;
  const longitudeScale = extent.global ? 1 : Math.max(.2, Math.cos(latitude * Math.PI / 180));
  const scale = Math.min((WIDTH - 2 * PAD_X) / ((extent.east - extent.west) * longitudeScale), (HEIGHT - 2 * PAD_Y) / (extent.north - extent.south));
  return ([lng, lat]: Point): Point => [WIDTH / 2 + (lng - longitude) * longitudeScale * scale, HEIGHT / 2 - (lat - latitude) * scale];
}

/** Unwrap a ring before clipping, so a date-line edge never draws across the world. */
function unwrapRing(coordinates: number[][]): Point[] {
  const ring: Point[] = [];
  for (const coordinate of coordinates) {
    if (!Array.isArray(coordinate) || !Number.isFinite(coordinate[0]) || !Number.isFinite(coordinate[1]) || Math.abs(coordinate[0]) > 180.000001 || Math.abs(coordinate[1]) > 90) continue;
    let lng = Math.max(-180, Math.min(180, coordinate[0]));
    const previous = ring.at(-1)?.[0];
    if (previous !== undefined) {
      while (lng - previous > 180) lng -= 360;
      while (lng - previous < -180) lng += 360;
    }
    ring.push([lng, coordinate[1]]);
  }
  return ring;
}

/** Sutherland–Hodgman clipping keeps polygons and holes inside the visible geographic extent. */
function clipRing(points: Point[], extent: Extent): Point[] {
  let result = points;
  const edges: [0 | 1, number, boolean][] = [[0, extent.west, true], [0, extent.east, false], [1, extent.south, true], [1, extent.north, false]];
  for (const [axis, boundary, lower] of edges) {
    const input = result; result = [];
    if (!input.length) break;
    let previous = input[input.length - 1];
    let previousInside = lower ? previous[axis] >= boundary : previous[axis] <= boundary;
    for (const current of input) {
      const inside = lower ? current[axis] >= boundary : current[axis] <= boundary;
      if (inside !== previousInside) {
        const fraction = (boundary - previous[axis]) / (current[axis] - previous[axis]);
        result.push([previous[0] + fraction * (current[0] - previous[0]), previous[1] + fraction * (current[1] - previous[1])]);
      }
      if (inside) result.push(current);
      previous = current; previousInside = inside;
    }
  }
  return result;
}

function featurePath(feature: OutlineFeature, extent: Extent, project: (point: Point) => Point) {
  const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  const paths: string[] = [];
  for (const polygon of polygons) for (const coordinates of polygon) {
    const unwrapped = unwrapRing(coordinates);
    if (unwrapped.length < 3) continue;
    for (const shift of [-360, 0, 360]) {
      const ring = clipRing(unwrapped.map(([lng, lat]): Point => [lng + shift, lat]), extent);
      if (ring.length < 3) continue;
      paths.push(ring.map((point, index) => { const [x, y] = project(point); return `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`; }).join('') + 'Z');
    }
  }
  return paths.join('');
}

function ticks(min: number, max: number) {
  const step = [1, 2, 5, 10, 15, 30, 60, 90].find((size) => size >= (max - min) / 6) ?? 90;
  const values: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max; value += step) values.push(value);
  return values;
}

function readOutline(data: unknown): OutlineFeature[] {
  if (!data || typeof data !== 'object' || !('type' in data) || data.type !== 'FeatureCollection' || !('features' in data) || !Array.isArray(data.features)) throw new Error('Outline unavailable');
  const features = data.features.filter((feature): feature is OutlineFeature => !!feature && feature.type === 'Feature' && !!feature.geometry && ['Polygon', 'MultiPolygon'].includes(feature.geometry.type) && Array.isArray(feature.geometry.coordinates));
  if (!features.length) throw new Error('Outline unavailable');
  return features;
}

export default function ProspectCoverageFallback({ areas, selectedId, onSelect, onUseList }: Props) {
  const [outline, setOutline] = useState<OutlineFeature[] | null>(null);
  const [failed, setFailed] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const [displayWidth, setDisplayWidth] = useState(WIDTH);
  const id = 'coverage-' + useId().replace(/:/g, '');
  const located = useMemo(() => areas.filter(locatedArea), [areas]);
  const hasCoordinates = located.length > 0;
  const extent = useMemo(() => extentOf(located), [located]);
  const project = useMemo(() => projection(extent), [extent]);
  const paths = useMemo(() => outline?.map((feature, index) => ({ id: `${feature.properties?.name ?? 'area'}-${index}`, d: featurePath(feature, extent, project) })).filter((path) => path.d) ?? [], [outline, extent, project]);
  const maximum = Math.max(1, ...located.map((area) => Number.isFinite(area.points) ? Math.max(0, area.points) : 0));
  const selected = areas.find((area) => area.id === selectedId);
  // Large marks go first, keeping small areas selectable and keyboard order stable on selection.
  const ordered = useMemo(() => [...located].sort((a, b) => b.points - a.points), [located]);
  const screenScale = Math.max(.2, Math.min(1, displayWidth / WIDTH));

  useEffect(() => {
    if (!hasCoordinates) return;
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6000);
    setFailed(false);
    fetch('/data/prospect-world-outline.json', { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('Outline unavailable'); return response.json() as Promise<unknown>; })
      .then((data) => { if (active) setOutline(readOutline(data)); })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => window.clearTimeout(timer));
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [hasCoordinates]);

  useEffect(() => {
    if (!svg.current) return;
    const element = svg.current;
    const measure = () => setDisplayWidth(element.clientWidth || WIDTH);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [outline, hasCoordinates, failed]);

  if (!hasCoordinates || failed) return <div className={styles.empty} role="status"><h3>{failed ? 'The coverage outline is unavailable.' : 'Map coordinates are unavailable.'}</h3><p>Choose from the same searched areas in the area list.</p><button type="button" className={styles.listButton} onClick={onUseList}>Use area list</button></div>;

  return <section className={styles.overview} aria-labelledby={id + '-heading'}>
    <div className={styles.heading}><div><h3 id={id + '-heading'}>Coverage overview</h3><p>Select an area to explore its stored searches.</p></div><button type="button" className={styles.listButton} onClick={onUseList}>Use area list</button></div>
    {!outline ? <div className={styles.loading} role="status">Loading coverage overview…</div> : <svg ref={svg} className={styles.map} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-labelledby={id + '-title'} aria-describedby={id + '-description'}>
      <title id={id + '-title'}>{extent.global ? 'World overview of searched areas' : 'Geographic overview of searched areas'}</title>
      <desc id={id + '-description'}>Each bubble is centered on an area’s average recorded search coordinates. Bubble area represents completed search points. Select a bubble with Enter or Space, or use the area list for overlapping locations.</desc>
      <defs><clipPath id={id + '-clip'}><rect x="8" y="8" width={WIDTH - 16} height={HEIGHT - 16} rx="8" /></clipPath></defs>
      <g clipPath={`url(#${id}-clip)`}>
        <rect width={WIDTH} height={HEIGHT} className={styles.water} aria-hidden="true" />
        <g className={styles.graticule} aria-hidden="true">
          {ticks(extent.west, extent.east).map((longitude) => { const [x, top] = project([longitude, extent.north]); const [, bottom] = project([longitude, extent.south]); return <line key={'lng' + longitude} x1={x} y1={top} x2={x} y2={bottom} />; })}
          {ticks(extent.south, extent.north).map((latitude) => { const [left, y] = project([extent.west, latitude]); const [right] = project([extent.east, latitude]); return <line key={'lat' + latitude} x1={left} y1={y} x2={right} y2={y} />; })}
        </g>
        <g className={styles.land} fillRule="evenodd" aria-hidden="true">{paths.map((path) => <path key={path.id} d={path.d} />)}</g>
        <text x="24" y="29" className={styles.north} aria-hidden="true">N ↑</text>
        {ordered.map((area) => {
          const [x, y] = project([area.lng, area.lat]);
          const radius = (37 / Math.max(.6, screenScale)) * Math.sqrt((Number.isFinite(area.points) ? Math.max(0, area.points) : 0) / maximum);
          const labelY = y + radius + 17 / screenScale > HEIGHT - 16 ? -radius - 8 / screenScale : radius + 17 / screenScale;
          const active = area.id === selectedId;
          const label = `${area.name}. ${number.format(area.points)} completed search points across ${number.format(area.scans)} ${area.scans === 1 ? 'scan' : 'scans'}.`;
          return <g key={area.id} className={styles.marker} transform={`translate(${x},${y})`} role="button" tabIndex={0} aria-label={label} aria-pressed={active} onClick={() => onSelect(area.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(area.id); } }}>
            <title>{label}</title>
            <circle r={Math.max(24 / screenScale, radius + 4)} className={styles.hit} />
            <circle r={Math.max(24 / screenScale, radius + 5)} className={styles.focusRing} />
            <circle r={radius} className={styles.bubble} />
            <circle r="2.2" className={styles.center} />
            <text y={labelY} textAnchor="middle" className={styles.count} style={{ fontSize: 12 / screenScale }} aria-hidden="true">{shortNumber.format(area.points)}</text>
          </g>;
        })}
      </g>
    </svg>}
    <div className={styles.selection} aria-live="polite">{selected ? <><strong>{selected.name}</strong><span>{number.format(selected.points)} completed search points · {number.format(selected.scans)} {selected.scans === 1 ? 'scan' : 'scans'}{!locatedArea(selected) ? ' · Coordinates unavailable' : ''}</span></> : <span>Choose a bubble or use the area list to see coverage details.</span>}</div>
    <div className={styles.caption}><p>Bigger bubbles mean more completed search points. Centers are average search coordinates, not business locations.{located.length < areas.length ? ` ${number.format(areas.length - located.length)} areas without coordinates remain in the list.` : ''} {extent.global ? 'World view. ' : ''}Overview boundaries; use the area list for detail.</p><a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noopener noreferrer">Natural Earth · overview boundaries</a></div>
  </section>;
}
