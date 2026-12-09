'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import type { Map as GLMap, Marker as GLMarker, GeoJSONSource, ExpressionSpecification } from 'maplibre-gl';
import type { FeatureCollection, Geometry, Polygon, MultiPolygon } from 'geojson';
import type { ConversationPoint, ConversationShape } from '@/lib/aiConversationDemo';
import { APPLE_MAP_STYLE_URL, appleMapsBasemapStyle } from '@/lib/appleMapsBasemap';
import { liftAboveShading } from '@/lib/censusLayer';
import { MAP_WORKER_URL } from '@/lib/mapWorker';
import census from '@/data/demographics-demo.json';
import 'maplibre-gl/dist/maplibre-gl.css';
import 'leaflet/dist/leaflet.css';
import styles from './AIConversationMap.module.css';

type Center = { lat: number; lng: number };
type Status = 'loading' | 'ready' | 'error';
type Metric = 'income' | 'owners' | 'age' | 'none';
type CensusProperties = { GEOID: string; income: number | null; owners: number | null; age: number | null };
type CensusCollection = FeatureCollection<Polygon | MultiPolygon, CensusProperties>;
export type ConversationCensusStatus = { sourceLabel: string; available: boolean };
export type ConversationBusinessReference = Center & { name: string; sourceLabel: string };
type Props = {
  points: ConversationPoint[];
  center: Center;
  businessReference?: ConversationBusinessReference | null;
  radiusMiles: number;
  shape: ConversationShape;
  selectedId: string;
  onSelect: (id: string) => void;
  onCenterChange: (center: Center) => void;
  metric: Metric;
  resetKey: number;
  onStatus?: (status: Status) => void;
  onCensusStatus?: (status: ConversationCensusStatus) => void;
};

const SOURCE_LABEL = 'Polk County · 2019–2023 ACS estimates';
const CENSUS_METRICS = {
  income: { title: 'Median household income', thresholds: [60_000, 100_000], labels: ['Under $60k', '$60k–$99k', '$100k+'], colors: ['#f0e5ce', '#dfc497', '#bb9758'] },
  owners: { title: 'Owner-occupied share', thresholds: [50, 75], labels: ['Under 50%', '50%–74%', '75%+'], colors: ['#d9e5ee', '#a6bdcf', '#7597b2'] },
  age: { title: 'Median year built', thresholds: [1970, 2000], labels: ['Before 1970', '1970–1999', '2000+'], colors: ['#b9a8c5', '#d0c5d8', '#e7e0eb'] },
};
const TRACTS = census.tracts as Record<string, { income: number | null; owner_pct: number | null; year_built: number | null }>;

function finite(value: unknown): number | null { return typeof value === 'number' && Number.isFinite(value) ? value : null; }
function pinColor(point: ConversationPoint) { return point.role === 'reference' ? '#de2529' : point.role === 'gap' ? '#e7bc4c' : '#315975'; }
function duration() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400; }

/** The business stays at its own coordinates; suppress a duplicate symbol at the area center. */
function separateBusinessReference(reference: ConversationBusinessReference | null | undefined, center: Center) {
  if (!reference || !Number.isFinite(reference.lat) || !Number.isFinite(reference.lng)
    || Math.abs(reference.lat) > 90 || Math.abs(reference.lng) > 180) return null;
  const radians = Math.PI / 180;
  const deltaLat = (reference.lat - center.lat) * radians, deltaLng = (reference.lng - center.lng) * radians;
  const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(center.lat * radians) * Math.cos(reference.lat * radians) * Math.sin(deltaLng / 2) ** 2;
  const meters = 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
  return meters > 5 ? reference : null;
}

function businessReferenceButton(reference: ConversationBusinessReference) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = styles.businessReference;
  button.dataset.businessReference = 'true';
  const label = `${reference.name} · ${reference.sourceLabel} · Business reference only; not a sampled location or phone session.`;
  button.title = label;
  button.setAttribute('aria-label', label);
  // Fixed decorative SVG only. The user-provided business name remains plain attribute text.
  button.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l1.5-5h13L20 10"/><path d="M4 10a2.7 2.7 0 0 0 5.3 0a2.7 2.7 0 0 0 5.4 0a2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12.5V20h13v-7.5"/><path d="M10 20v-4.5h4V20"/></svg>';
  button.addEventListener('click', event => event.stopPropagation());
  return button;
}

/** GeoJSON point containment preserves polygon holes; only used to show the actual data's coverage. */
function inRing(lng: number, lat: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > lat) !== (b[1] > lat) && lng < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function inPolygon(point: Center, rings: number[][][]) {
  return !!rings.length && inRing(point.lng, point.lat, rings[0]) && !rings.slice(1).some(ring => inRing(point.lng, point.lat, ring));
}
function hasCoverage(point: Center, data: CensusCollection) {
  return data.features.some(feature => feature.geometry.type === 'Polygon'
    ? inPolygon(point, feature.geometry.coordinates)
    : feature.geometry.coordinates.some(polygon => inPolygon(point, polygon)));
}

function destination(center: Center, miles: number, degrees: number): [number, number] {
  const angle = miles * 1.609344 / 6371, bearing = degrees * Math.PI / 180;
  const lat = center.lat * Math.PI / 180, lng = center.lng * Math.PI / 180;
  const nextLat = Math.asin(Math.sin(lat) * Math.cos(angle) + Math.cos(lat) * Math.sin(angle) * Math.cos(bearing));
  const nextLng = lng + Math.atan2(Math.sin(bearing) * Math.sin(angle) * Math.cos(lat), Math.cos(angle) - Math.sin(lat) * Math.sin(nextLat));
  return [((nextLng * 180 / Math.PI + 540) % 360) - 180, nextLat * 180 / Math.PI];
}
function frame(center: Center, radius: number, shape: ConversationShape): FeatureCollection<Geometry> {
  const circle = (fraction: number) => Array.from({ length: 65 }, (_, i) => destination(center, radius * fraction, i / 64 * 360));
  const features: FeatureCollection<Geometry>['features'] = [{ type: 'Feature', properties: { kind: 'boundary' }, geometry: { type: 'Polygon', coordinates: [circle(1)] } }];
  if (shape === 'balance') for (const fraction of [.25, .5, .75]) features.push({ type: 'Feature', properties: { kind: 'guide' }, geometry: { type: 'LineString', coordinates: circle(fraction) } });
  if (shape === 'spokes') for (const bearing of [0, 90, 180, 270]) features.push({ type: 'Feature', properties: { kind: 'guide' }, geometry: { type: 'LineString', coordinates: [[center.lng, center.lat], destination(center, radius, bearing)] } });
  return { type: 'FeatureCollection', features };
}
function colorExpression(metric: Exclude<Metric, 'none'>): ExpressionSpecification {
  const config = CENSUS_METRICS[metric];
  return ['case', ['==', ['get', metric], null], 'rgba(0,0,0,0)', ['step', ['get', metric], config.colors[0], config.thresholds[0], config.colors[1], config.thresholds[1], config.colors[2]]] as ExpressionSpecification;
}
function pinButton(point: ConversationPoint, selected: boolean, onSelect: (id: string) => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `${styles.pin} ${selected ? styles.selected : ''} ${point.role === 'reference' ? styles.reference : ''} ${point.role === 'gap' ? styles.gap : ''}`;
  button.style.setProperty('--point-color', pinColor(point));
  button.dataset.locationId = point.id;
  button.dataset.reference = String(point.role === 'reference');
  const label = document.createElement('span');
  label.className = styles.pinLabel;
  label.dataset.pinLabel = 'true';
  label.setAttribute('aria-hidden', 'true');
  label.textContent = String(point.number);
  button.append(label);
  button.setAttribute('aria-label', `Location ${point.number}: ${point.label}${point.role === 'reference' ? '. Drag to move the area.' : ''}`);
  button.setAttribute('aria-pressed', String(selected));
  button.title = `Location ${point.number} · ${point.label}${point.role === 'reference' ? ' · Drag to move' : ''}`;
  button.addEventListener('click', event => { event.stopPropagation(); onSelect(point.id); });
  return button;
}

type ScreenMarker = { element: HTMLElement; x: number; y: number };
/** Keep every coordinate visible; only its screen-space symbol changes as the camera moves. */
function sizeMarkers(projected: ScreenMarker[], width: number, height: number) {
  let dense = false;
  projected.forEach((point, index) => {
    let nearest = Infinity;
    projected.forEach((other, otherIndex) => {
      if (index !== otherIndex) nearest = Math.min(nearest, Math.hypot(point.x - other.x, point.y - other.y));
    });
    const maxSize = point.element.dataset.reference === 'true' ? 40 : 36;
    const size = Math.max(5, Math.min(maxSize, nearest * .72));
    const numbered = size >= 23;
    dense ||= !numbered && point.x >= -size && point.x <= width + size && point.y >= -size && point.y <= height + size;
    point.element.style.setProperty('--point-size', `${size.toFixed(1)}px`);
    point.element.style.setProperty('--point-border', `${Math.min(3, Math.max(1, size * .075)).toFixed(1)}px`);
    point.element.style.setProperty('--point-font', numbered ? `${Math.min(12, size * .34).toFixed(1)}px` : '0px');
    point.element.style.setProperty('--point-halo', size < 23 ? '1px' : '3px');
    point.element.dataset.numberVisible = String(numbered);
    const label = point.element.querySelector<HTMLElement>('[data-pin-label]');
    if (label) {
      label.hidden = !numbered;
      label.style.display = numbered ? 'block' : 'none';
    }
  });
  return dense;
}

function focusedLocation() {
  return document.activeElement instanceof HTMLElement ? document.activeElement.dataset.locationId : undefined;
}

/** Display-only planner. It has no scan, account, billing, queue, or phone calls. */
export default function AIConversationMap(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<GLMap | null>(null);
  const markers = useRef<GLMarker[]>([]);
  const businessMarker = useRef<GLMarker | null>(null);
  const refreshMarkerSizes = useRef<() => void>(() => {});
  const current = useRef(props); current.current = props;
  const [ready, setReady] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [status, setStatus] = useState<Status>('loading');
  const [dense, setDense] = useState(false);
  const [geometry, setGeometry] = useState<CensusCollection | null>(null);
  const pointKey = JSON.stringify(props.points.map(point => [point.id, point.lat, point.lng]));
  const separateBusiness = separateBusinessReference(props.businessReference, props.center);
  const businessKey = JSON.stringify(separateBusiness);
  const coverage = useMemo(() => geometry ? props.points.filter(point => hasCoverage(point, geometry)).length : 0, [geometry, pointKey]);
  const available = coverage > 0;
  const context = props.metric !== 'none' && available;
  const sourceLabel = coverage > 0 && coverage < props.points.length ? `${SOURCE_LABEL} · partial area coverage` : SOURCE_LABEL;
  const reportStatus = (next: Status) => { setStatus(next); current.current.onStatus?.(next); };

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/data/polk-demographics-fallback.geojson', { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error('Census context unavailable');
      return response.json() as Promise<FeatureCollection<Polygon | MultiPolygon, { GEOID: string }>>;
    }).then(data => {
      if (controller.signal.aborted) return;
      setGeometry({ ...data, features: data.features.map(feature => {
        const tract = TRACTS[feature.properties.GEOID];
        return { ...feature, properties: { GEOID: feature.properties.GEOID, income: finite(tract?.income), owners: finite(tract?.owner_pct), age: finite(tract?.year_built) } };
      }) });
    }).catch(() => { /* The geographic preview remains usable without Census context. */ });
    return () => controller.abort();
  }, []);

  useEffect(() => { current.current.onCensusStatus?.({ sourceLabel, available }); }, [available, sourceLabel]);

  useEffect(() => {
    if (fallback || !container.current) return;
    let disposed = false;
    let instance: GLMap | undefined;
    let observer: ResizeObserver | undefined;
    let loaded = false;
    const useFallback = () => { if (!disposed) { setReady(false); reportStatus('loading'); setFallback(true); } };
    const timeout = window.setTimeout(() => { if (!loaded) useFallback(); }, 15_000);
    reportStatus('loading');
    void import('maplibre-gl').then(gl => {
      if (disposed || !container.current) return;
      gl.setWorkerUrl(MAP_WORKER_URL);
      instance = new gl.Map({
        container: container.current,
        style: process.env.NEXT_PUBLIC_APPLE_MAP_STYLE_URL?.trim() || APPLE_MAP_STYLE_URL,
        transformStyle: (_previous, next) => appleMapsBasemapStyle(next),
        center: [current.current.center.lng, current.current.center.lat], zoom: 11.5,
        attributionControl: { compact: true }, cooperativeGestures: true,
      });
      map.current = instance;
      instance.addControl(new gl.NavigationControl({ showCompass: false }), 'top-right');
      instance.addControl(new gl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
      instance.on('load', () => {
        if (disposed || !instance) return;
        loaded = true; window.clearTimeout(timeout);
        const beforeLabels = instance.getStyle().layers.find(layer => layer.type === 'symbol')?.id;
        instance.addSource('conversation-census', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        instance.addLayer({ id: 'conversation-census-fill', type: 'fill', source: 'conversation-census', layout: { visibility: 'none' }, paint: { 'fill-color': colorExpression('income'), 'fill-opacity': .42 } }, beforeLabels);
        instance.addLayer({ id: 'conversation-census-border', type: 'line', source: 'conversation-census', layout: { visibility: 'none' }, paint: { 'line-color': '#ab9773', 'line-opacity': .35, 'line-width': .6 } }, beforeLabels);
        liftAboveShading(instance, beforeLabels);
        instance.addSource('conversation-frame', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        instance.addLayer({ id: 'conversation-area', type: 'fill', source: 'conversation-frame', filter: ['==', ['get', 'kind'], 'boundary'], paint: { 'fill-color': '#de2529', 'fill-opacity': .018 } });
        instance.addLayer({ id: 'conversation-boundary', type: 'line', source: 'conversation-frame', filter: ['==', ['get', 'kind'], 'boundary'], paint: { 'line-color': '#8b7560', 'line-width': 1.3, 'line-opacity': .5, 'line-dasharray': [4, 5] } });
        instance.addLayer({ id: 'conversation-guides', type: 'line', source: 'conversation-frame', filter: ['==', ['get', 'kind'], 'guide'], paint: { 'line-color': '#8b7560', 'line-width': 1, 'line-opacity': .3, 'line-dasharray': [3, 5] } });
        setReady(true); reportStatus('ready');
      });
      instance.getCanvas().addEventListener('webglcontextlost', useFallback);
      observer = new ResizeObserver(() => instance?.resize()); observer.observe(container.current);
    }).catch(useFallback);
    return () => {
      disposed = true; window.clearTimeout(timeout); observer?.disconnect();
      markers.current.forEach(marker => marker.remove()); markers.current = [];
      businessMarker.current?.remove(); businessMarker.current = null;
      instance?.getCanvas().removeEventListener('webglcontextlost', useFallback);
      instance?.remove(); map.current = null;
    };
  }, [fallback]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || fallback) return;
    let disposed = false;
    void import('maplibre-gl').then(gl => {
      if (disposed) return;
      const restoreFocus = focusedLocation();
      markers.current.forEach(marker => marker.remove());
      markers.current = current.current.points.map(point => {
        const marker = new gl.Marker({ element: pinButton(point, point.id === current.current.selectedId, id => current.current.onSelect(id)), anchor: 'center', draggable: point.role === 'reference' }).setLngLat([point.lng, point.lat]).addTo(instance);
        if (point.role === 'reference') marker.on('dragend', () => {
          const position = marker.getLngLat().wrap();
          current.current.onCenterChange({ lat: Number(Math.max(-85, Math.min(85, position.lat)).toFixed(6)), lng: Number(position.lng.toFixed(6)) });
        });
        return marker;
      });
      refreshMarkerSizes.current();
      if (restoreFocus) markers.current.find(marker => marker.getElement().dataset.locationId === restoreFocus)?.getElement().focus({ preventScroll: true });
    });
    return () => { disposed = true; };
  }, [ready, fallback, pointKey, props.selectedId]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || fallback || !separateBusiness) return;
    let disposed = false;
    let marker: GLMarker | undefined;
    void import('maplibre-gl').then(gl => {
      if (disposed) return;
      marker = new gl.Marker({ element: businessReferenceButton(separateBusiness), anchor: 'center', draggable: false })
        .setLngLat([separateBusiness.lng, separateBusiness.lat]).addTo(instance);
      businessMarker.current = marker;
    });
    return () => { disposed = true; marker?.remove(); if (businessMarker.current === marker) businessMarker.current = null; };
  }, [ready, fallback, businessKey]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || fallback) return;
    let pending = 0;
    const refresh = () => {
      if (pending) return;
      pending = window.requestAnimationFrame(() => {
        pending = 0;
        const canvas = instance.getCanvas();
        setDense(sizeMarkers(markers.current.map(marker => {
          const point = instance.project(marker.getLngLat());
          return { element: marker.getElement(), x: point.x, y: point.y };
        }), canvas.clientWidth, canvas.clientHeight));
      });
    };
    refreshMarkerSizes.current = refresh;
    instance.on('zoom', refresh); instance.on('move', refresh); instance.on('resize', refresh);
    refresh();
    return () => {
      window.cancelAnimationFrame(pending);
      instance.off('zoom', refresh); instance.off('move', refresh); instance.off('resize', refresh);
      refreshMarkerSizes.current = () => {};
    };
  }, [ready, fallback]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || fallback) return;
    const now = current.current;
    (instance.getSource('conversation-frame') as GeoJSONSource).setData((now.points.length === 1 || now.points.length === 9) ? { type: 'FeatureCollection', features: [] } : frame(now.center, now.radiusMiles, now.shape));
    const corners = [0, 90, 180, 270].map(bearing => destination(now.center, now.radiusMiles, bearing));
    const west = Math.min(...corners.map(point => point[0])), east = Math.max(...corners.map(point => point[0]));
    const south = Math.min(...corners.map(point => point[1])), north = Math.max(...corners.map(point => point[1]));
    instance.fitBounds([[west, south], [east, north]], { padding: { top: 65, bottom: 115, left: 45, right: 45 }, maxZoom: 15, duration: duration() });
  }, [ready, fallback, pointKey, props.center.lat, props.center.lng, props.radiusMiles, props.shape, props.resetKey]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || fallback) return;
    (instance.getSource('conversation-census') as GeoJSONSource).setData(geometry ?? { type: 'FeatureCollection', features: [] });
    for (const id of ['conversation-census-fill', 'conversation-census-border']) instance.setLayoutProperty(id, 'visibility', context ? 'visible' : 'none');
    if (props.metric !== 'none') instance.setPaintProperty('conversation-census-fill', 'fill-color', colorExpression(props.metric));
  }, [ready, fallback, geometry, context, props.metric]);

  const legend = props.metric === 'none' ? null : CENSUS_METRICS[props.metric];
  return <div className={styles.root}>
    {fallback ? <LeafletPreview {...props} geometry={geometry} context={context} onStatus={reportStatus} onDenseChange={setDense} /> : <div ref={container} className={styles.canvas} role="region" aria-label="Interactive map of planned AI conversation locations" />}
    <div className={styles.mapHint}>{dense ? 'Zoom in for location numbers' : 'Drag the red point to move the area'}</div>
    {status === 'loading' && <div className={styles.status} role="status"><span />Loading map…</div>}
    {status === 'error' && <div className={styles.status} role="status">Map tiles are unavailable. Location controls still work.</div>}
    {context && legend && <div className={styles.legend}>
      <strong>{legend.title}</strong>
      <div className={styles.legendItems}>{legend.labels.map((label, i) => <span key={label}><i style={{ background: legend.colors[i] }} />{label}</span>)}</div>
      <small>{sourceLabel}</small>
    </div>}
    {props.metric !== 'none' && !available && status !== 'loading' && <div className={styles.contextNote}>Census preview covers Polk County, Florida. Planned locations work nationwide.</div>}
  </div>;
}

function LeafletPreview(props: Props & { geometry: CensusCollection | null; context: boolean; onStatus: (status: Status) => void; onDenseChange: (dense: boolean) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const library = useRef<typeof Leaflet | null>(null);
  const overlays = useRef<Leaflet.LayerGroup | null>(null);
  const markers = useRef<{ marker: Leaflet.Marker; element: HTMLButtonElement }[]>([]);
  const refreshMarkerSizes = useRef<() => void>(() => {});
  const current = useRef(props); current.current = props;
  const [ready, setReady] = useState(false);
  const pointKey = JSON.stringify(props.points.map(point => [point.id, point.lat, point.lng]));
  const separateBusiness = separateBusinessReference(props.businessReference, props.center);
  const businessKey = JSON.stringify(separateBusiness);

  useEffect(() => {
    let disposed = false; let instance: Leaflet.Map | undefined; let observer: ResizeObserver | undefined; let loaded = false;
    const timeout = window.setTimeout(() => { if (!disposed && !loaded) current.current.onStatus('error'); }, 12_000);
    void import('leaflet').then(module => {
      if (disposed || !container.current) return;
      const L = module.default; library.current = L;
      instance = L.map(container.current, { zoomControl: false, scrollWheelZoom: false, zoomSnap: .25, zoomDelta: .5, fadeAnimation: false, zoomAnimation: false, markerZoomAnimation: false });
      map.current = instance;
      instance.attributionControl.setPrefix(false);
      L.control.zoom({ position: 'topright' }).addTo(instance);
      L.control.scale({ imperial: true, metric: false, position: 'bottomright' }).addTo(instance);
      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { minZoom: 2, maxZoom: 19, keepBuffer: 0, updateWhenIdle: true, updateWhenZooming: false, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors' });
      tiles.on('tileload', () => { if (!disposed) { loaded = true; window.clearTimeout(timeout); current.current.onStatus('ready'); } });
      tiles.addTo(instance);
      overlays.current = L.layerGroup().addTo(instance);
      observer = new ResizeObserver(() => instance?.invalidateSize({ animate: false, pan: false })); observer.observe(container.current);
      setReady(true);
    }).catch(() => { if (!disposed) current.current.onStatus('error'); });
    return () => { disposed = true; window.clearTimeout(timeout); observer?.disconnect(); instance?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const instance = map.current, L = library.current, group = overlays.current;
    if (!ready || !instance || !L || !group) return;
    const restoreFocus = focusedLocation();
    group.clearLayers();
    markers.current = [];
    if (props.context && props.geometry && props.metric !== 'none') {
      const metric = props.metric, config = CENSUS_METRICS[metric];
      L.geoJSON(props.geometry, { interactive: false, style: feature => {
        const value = finite(feature?.properties?.[metric]);
        const color = value === null ? 'transparent' : config.colors[value < config.thresholds[0] ? 0 : value < config.thresholds[1] ? 1 : 2];
        return { fillColor: color, fillOpacity: .32, color: '#ab9773', weight: .6, opacity: value === null ? 0 : .35 };
      } }).addTo(group);
    }
    if (props.points.length > 1) L.geoJSON(frame(props.center, props.radiusMiles, props.shape), { interactive: false, style: feature => ({ color: '#8b7560', weight: feature?.properties?.kind === 'boundary' ? 1.3 : 1, opacity: .45, dashArray: '4 5', fillColor: '#de2529', fillOpacity: .018 }) }).addTo(group);
    for (const point of props.points) {
      const button = pinButton(point, point.id === props.selectedId, id => current.current.onSelect(id));
      if (point.role !== 'reference') L.DomEvent.disableClickPropagation(button);
      const marker = L.marker([point.lat, point.lng], { icon: L.divIcon({ className: styles.leafletMarker, html: button, iconSize: [36, 36], iconAnchor: [18, 18] }), draggable: point.role === 'reference', keyboard: false, title: `Location ${point.number}: ${point.label}`, bubblingMouseEvents: false });
      if (point.role === 'reference') marker.on('dragend', () => {
        const position = marker.getLatLng().wrap();
        current.current.onCenterChange({ lat: Number(Math.max(-85, Math.min(85, position.lat)).toFixed(6)), lng: Number(position.lng.toFixed(6)) });
      });
      marker.addTo(group);
      markers.current.push({ marker, element: button });
    }
    refreshMarkerSizes.current();
    if (restoreFocus) markers.current.find(item => item.element.dataset.locationId === restoreFocus)?.element.focus({ preventScroll: true });
  }, [ready, pointKey, props.selectedId, props.geometry, props.context, props.metric, props.center.lat, props.center.lng, props.radiusMiles, props.shape]);

  useEffect(() => {
    const instance = map.current, L = library.current;
    if (!ready || !instance || !L || !separateBusiness) return;
    const button = businessReferenceButton(separateBusiness);
    L.DomEvent.disableClickPropagation(button);
    const marker = L.marker([separateBusiness.lat, separateBusiness.lng], {
      icon: L.divIcon({ className: styles.leafletBusinessMarker, html: button, iconSize: [30, 30], iconAnchor: [15, 15] }),
      draggable: false, keyboard: false, bubblingMouseEvents: false, zIndexOffset: -200, title: button.title,
    }).addTo(instance);
    return () => { marker.remove(); };
  }, [ready, businessKey]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    let pending = 0;
    const refresh = () => {
      if (pending) return;
      pending = window.requestAnimationFrame(() => {
        pending = 0;
        const size = instance.getSize();
        current.current.onDenseChange(sizeMarkers(markers.current.map(({ marker, element }) => {
          const point = instance.latLngToContainerPoint(marker.getLatLng());
          return { element, x: point.x, y: point.y };
        }), size.x, size.y));
      });
    };
    refreshMarkerSizes.current = refresh;
    instance.on('zoom move resize', refresh);
    refresh();
    return () => { window.cancelAnimationFrame(pending); instance.off('zoom move resize', refresh); refreshMarkerSizes.current = () => {}; };
  }, [ready]);

  useEffect(() => {
    const instance = map.current, L = library.current;
    if (!ready || !instance || !L) return;
    const points = [0, 90, 180, 270].map(bearing => destination(props.center, props.radiusMiles, bearing));
    instance.fitBounds(L.latLngBounds(points.map(([lng, lat]) => [lat, lng])), { paddingTopLeft: [45, 65], paddingBottomRight: [45, 115], maxZoom: 15, animate: false });
  }, [ready, pointKey, props.center.lat, props.center.lng, props.radiusMiles, props.resetKey]);

  return <div ref={container} className={`${styles.canvas} ${styles.leafletCanvas}`} role="region" aria-label="Interactive 2D map of planned AI conversation locations" />;
}
