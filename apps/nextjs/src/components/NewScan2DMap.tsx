'use client';

import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import type { GridShape } from '@stakeout/core/gridSizes';
import 'leaflet/dist/leaflet.css';
import styles from './NewScanWizard.module.css';

export type NewScan2DPoint = {
  key: string; lat: number; lng: number; isCenter: boolean; skipped: boolean; out: boolean; n: number;
};
type Props = {
  centerLat: number; centerLng: number; gridSize: number; spacingKm: number; shape: GridShape;
  fixedLayout?: boolean;
  points: NewScan2DPoint[];
  onCenterChange: (lat: number, lng: number) => void;
  onTogglePoint: (key: string) => void;
  onStatus: (status: 'loading' | 'ready' | 'error') => void;
};
type Coordinate = [number, number];

/** The existing preview is authoritative: exclusions stay visible, outside-shape points do not. */
export function newScan2DFrame(points: NewScan2DPoint[], centerLat: number, centerLng: number, spacingKm: number, shape: GridShape, fixedLayout = false) {
  const visible = points.filter((point) => !point.out);
  if (fixedLayout || !visible.length) return { points: visible, outline: [] as Coordinate[], lines: [] as Coordinate[][] };
  const lats = visible.map((point) => point.lat), lngs = visible.map((point) => point.lng);
  const north = Math.max(...lats), south = Math.min(...lats), west = Math.min(...lngs), east = Math.max(...lngs);
  const stepLat = (spacingKm / 6371) * (180 / Math.PI), stepLng = stepLat / Math.cos(centerLat * Math.PI / 180);
  const N = north + stepLat / 3, S = south - stepLat / 3, W = west - stepLng / 3, E = east + stepLng / 3;
  const outline: Coordinate[] = shape === 'round'
    ? Array.from({ length: 49 }, (_, i) => {
      const angle = i / 48 * Math.PI * 2;
      return [centerLat + Math.sin(angle) * (N - S) / 2 * 1.04, centerLng + Math.cos(angle) * (E - W) / 2 * 1.04];
    })
    : [[N, W], [N, E], [S, E], [S, W], [N, W]];
  const lines: Coordinate[][] = shape === 'round' ? [] : [
    ...[...new Set(lats)].map((lat): Coordinate[] => [[lat, west], [lat, east]]),
    ...[...new Set(lngs)].map((lng): Coordinate[] => [[north, lng], [south, lng]]),
  ];
  return { points: visible, outline, lines };
}

function fitPreview(instance: Leaflet.Map, L: typeof Leaflet, points: NewScan2DPoint[], shape: GridShape) {
  if (!points.length) return;
  const width = instance.getSize().x;
  const narrow = width < 760, compact = width <= 1120;
  instance.fitBounds(L.latLngBounds(points.map((point) => [point.lat, point.lng])), {
    paddingTopLeft: [narrow ? 44 : compact ? 390 : 440, narrow ? (shape === 'custom' ? 320 : 265) : compact ? 250 : 205],
    paddingBottomRight: [narrow ? 44 : 105, 145], maxZoom: 14, animate: false,
  });
}

/** Interactive geographic setup when the browser cannot create the vector map. */
export function NewScan2DMap(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const library = useRef<typeof Leaflet | null>(null);
  const overlays = useRef<Leaflet.FeatureGroup | null>(null);
  const latest = useRef(props); latest.current = props;
  const fitted = useRef('');
  const [generation, setGeneration] = useState(0);
  const coordinateKey = JSON.stringify([props.fixedLayout, props.shape, props.spacingKm, props.points.filter((point) => !point.out).map((point) => [point.key, point.lat, point.lng])]);
  const markerKey = JSON.stringify(props.points);

  useEffect(() => {
    if (!container.current) return;
    let disposed = false, loaded = false;
    let instance: Leaflet.Map | null = null;
    let resize: ResizeObserver | null = null;
    let successfulTiles = 0, failedTiles = 0;
    latest.current.onStatus('loading');
    const timeout = window.setTimeout(() => {
      if (!disposed && !loaded) latest.current.onStatus('error');
    }, 12000);

    void import('leaflet').then((module) => {
      if (disposed || !container.current) return;
      const L = module.default;
      library.current = L;
      instance = L.map(container.current, {
        zoomControl: false, attributionControl: true, scrollWheelZoom: false,
        zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false,
      });
      map.current = instance;
      L.control.zoom({ position: 'topright' }).addTo(instance);
      instance.attributionControl.setPrefix(false);
      const current = latest.current;
      fitPreview(instance, L, current.points.filter((point) => !point.out), current.shape);
      instance.on('click', (event: Leaflet.LeafletMouseEvent) => {
        const position = event.latlng.wrap();
        latest.current.onCenterChange(Number(Math.max(-85, Math.min(85, position.lat)).toFixed(6)), Number(position.lng.toFixed(6)));
      });

      // Standard interactive OSM use: current viewport only, normal HTTP cache and visible
      // attribution. No prefetch, offline cache or tile proxy.
      // https://operations.osmfoundation.org/policies/tiles/
      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, minZoom: 2, keepBuffer: 0, updateWhenIdle: true, updateWhenZooming: false,
        referrerPolicy: 'strict-origin-when-cross-origin',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      });
      tiles.on('loading', () => { successfulTiles = 0; failedTiles = 0; });
      tiles.on('tileload', () => {
        if (disposed) return;
        successfulTiles += 1; loaded = true;
        window.clearTimeout(timeout);
        latest.current.onStatus('ready');
      });
      tiles.on('tileerror', () => { failedTiles += 1; });
      tiles.on('load', () => {
        if (!disposed && !successfulTiles && failedTiles) latest.current.onStatus('error');
      });
      tiles.addTo(instance);
      overlays.current = L.featureGroup().addTo(instance);
      resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
        if (disposed || !instance) return;
        instance.invalidateSize({ animate: false, pan: false });
        const current = latest.current;
        fitPreview(instance, L, current.points.filter((point) => !point.out), current.shape);
      });
      resize?.observe(container.current);
      setGeneration((value) => value + 1);
    }).catch((error) => {
      if (disposed) return;
      console.warn('[NewScan2DMap] initialization failed', error);
      latest.current.onStatus('error');
    });

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      resize?.disconnect();
      overlays.current?.clearLayers(); overlays.current = null;
      instance?.remove(); map.current = null; fitted.current = '';
    };
  }, []);

  useEffect(() => {
    const instance = map.current, L = library.current, layer = overlays.current;
    if (!instance || !L || !layer) return;
    const current = latest.current;
    const frame = newScan2DFrame(current.points, current.centerLat, current.centerLng, current.spacingKm, current.shape, current.fixedLayout);
    layer.clearLayers();
    if (frame.outline.length) L.polygon(frame.outline, { color: '#007aff', weight: 1.3, opacity: .7, fillOpacity: .035, interactive: false }).addTo(layer);
    frame.lines.forEach((line) => L.polyline(line, { color: '#007aff', weight: 1, opacity: .3, dashArray: '2 4', interactive: false }).addTo(layer));
    for (const point of frame.points) {
      if (point.isCenter) {
        const center = document.createElement('div');
        center.className = styles.centerPin;
        center.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l1.5-5h13L20 10"/><path d="M4 10a2.7 2.7 0 0 0 5.3 0a2.7 2.7 0 0 0 5.4 0a2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12.5V20h13v-7.5"/><path d="M10 20v-4.5h4V20"/></svg>';
        const icon = L.divIcon({ className: styles.rasterCenterMarker, html: center, iconSize: [44, 44], iconAnchor: [22, 22] });
        const marker = L.marker([point.lat, point.lng], { icon, draggable: true, bubblingMouseEvents: false, title: 'Drag to move the scan territory', zIndexOffset: 1000 }).addTo(layer);
        marker.getElement()?.setAttribute('aria-label', 'Grid center: drag to move the scan territory, or use the center coordinate fields');
        marker.on('dragend', () => {
          const position = marker.getLatLng().wrap();
          latest.current.onCenterChange(Number(Math.max(-85, Math.min(85, position.lat)).toFixed(6)), Number(position.lng.toFixed(6)));
        });
        continue;
      }
      const dot = document.createElement('span');
      dot.className = styles.gridPin + (point.skipped ? ' ' + styles.skippedPin : '');
      dot.style.width = dot.style.height = (current.gridSize <= 5 ? 18 : current.gridSize <= 7 ? 15 : 12) + 'px';
      dot.textContent = point.skipped ? '−' : '';
      let element: HTMLElement = dot;
      if (current.fixedLayout) {
        dot.setAttribute('role', 'img');
        dot.setAttribute('aria-label', `Scan point ${point.n}`);
        dot.title = `Scan point ${point.n}`;
        dot.style.cursor = 'default';
        dot.style.pointerEvents = 'auto';
      } else {
        const button = document.createElement('button');
        button.type = 'button'; button.className = styles.rasterPinButton;
        button.setAttribute('aria-pressed', String(!point.skipped));
        button.setAttribute('aria-label', `Point ${point.n}: ${point.skipped ? 'excluded, click to include' : 'active, click to exclude'}`);
        button.title = point.skipped ? 'Skipped (not charged). Click to include.' : 'Click to skip this point';
        dot.setAttribute('aria-hidden', 'true');
        button.append(dot);
        button.addEventListener('click', () => latest.current.onTogglePoint(point.key));
        element = button;
      }
      L.DomEvent.disableClickPropagation(element);
      const icon = L.divIcon({ className: styles.rasterMarker, html: element, iconSize: [44, 44], iconAnchor: [22, 22] });
      L.marker([point.lat, point.lng], { icon, keyboard: false, interactive: false }).addTo(layer);
    }
    // Excluding a point changes its appearance/cost, never the chosen map view.
    if (fitted.current !== coordinateKey) {
      fitPreview(instance, L, frame.points, current.shape);
      fitted.current = coordinateKey;
    }
  }, [coordinateKey, markerKey, generation]);

  // Leaflet adds .leaflet-container and related classes. React must never rewrite this className
  // on a loading/ready transition, or the library's tile sizing rules stop applying.
  return <div ref={container} className={`${styles.mapCanvas} ${styles.map2DCanvas}`} aria-label="Scan grid at the selected coordinates on an OpenStreetMap basemap" />;
}
