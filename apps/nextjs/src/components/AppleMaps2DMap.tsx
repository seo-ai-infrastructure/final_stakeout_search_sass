'use client';

import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import styles from './AppleMapsReport.module.css';

export type AppleMaps2DPoint = {
  id: string; lat: number; lng: number; label: string; tone: string; description: string;
};
type Props = {
  scanId: string;
  points: AppleMaps2DPoint[];
  selected: string | null;
  active: boolean;
  hidden: boolean;
  onSelect: (id: string) => void;
  onStatus: (status: 'loading' | 'ready' | 'failed') => void;
};

/** Geographic fallback for browsers without WebGL2; rankings remain the saved Apple observations. */
export function AppleMaps2DMap({ scanId, points, selected, active, hidden, onSelect, onStatus }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const library = useRef<typeof Leaflet | null>(null);
  const markers = useRef<{ id: string; marker: Leaflet.Marker; button: HTMLButtonElement }[]>([]);
  const latest = useRef({ points, selected, onSelect, onStatus });
  latest.current = { points, selected, onSelect, onStatus };
  const fitted = useRef('');
  const [generation, setGeneration] = useState(0);
  const coordinateKey = JSON.stringify(points.map((point) => [point.id, point.lat, point.lng]));
  const markerKey = JSON.stringify(points);
  const hasPoints = points.length > 0;

  useEffect(() => {
    // No tile requests while the user has selected the grid view.
    if (!active || !hasPoints || !container.current) return;
    let disposed = false;
    let instance: Leaflet.Map | null = null;
    let resize: ResizeObserver | null = null;
    let loaded = false;
    let successfulTiles = 0, failedTiles = 0;
    latest.current.onStatus('loading');
    const timeout = window.setTimeout(() => {
      if (!disposed && !loaded) {
        console.warn('[AppleMaps2DMap] map tiles did not load within 12 seconds');
        latest.current.onStatus('failed');
      }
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
      const current = latest.current.points;
      instance.fitBounds(L.latLngBounds(current.map((point) => [point.lat, point.lng])), { padding: [55, 55], maxZoom: 14, animate: false });
      fitted.current = JSON.stringify(current.map((point) => [point.id, point.lat, point.lng]));

      // Standard interactive OSM use: current viewport only, browser HTTP cache, a valid
      // Referer and visible attribution. No offline cache, prefetch or server-side proxy.
      // https://operations.osmfoundation.org/policies/tiles/
      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, minZoom: 2, keepBuffer: 0, updateWhenIdle: true, updateWhenZooming: false,
        referrerPolicy: 'strict-origin-when-cross-origin',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      });
      tiles.on('loading', () => { successfulTiles = 0; failedTiles = 0; });
      tiles.on('tileload', () => {
        if (disposed) return;
        successfulTiles += 1;
        loaded = true;
        window.clearTimeout(timeout);
        latest.current.onStatus('ready');
      });
      tiles.on('tileerror', () => { failedTiles += 1; });
      tiles.on('load', () => {
        if (!disposed && !successfulTiles && failedTiles) {
          console.warn('[AppleMaps2DMap] no map tiles loaded for the viewport');
          latest.current.onStatus('failed');
        }
      });
      tiles.addTo(instance);
      resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
        if (!disposed) instance?.invalidateSize({ animate: false, pan: false });
      });
      resize?.observe(container.current);
      setGeneration((value) => value + 1);
    }).catch((error) => {
      if (disposed) return;
      console.warn('[AppleMaps2DMap] initialization failed', error);
      latest.current.onStatus('failed');
    });

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      resize?.disconnect();
      markers.current.forEach(({ marker }) => marker.remove());
      markers.current = [];
      instance?.remove();
      map.current = null;
      fitted.current = '';
    };
  }, [scanId, active, hasPoints]);

  useEffect(() => {
    const instance = map.current, L = library.current;
    if (!active || !instance || !L) return;
    markers.current.forEach(({ marker }) => marker.remove());
    markers.current = [];
    for (const point of latest.current.points) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = styles.mapPin;
      button.dataset.tone = point.tone; button.textContent = point.label;
      button.title = point.description;
      button.setAttribute('aria-label', point.description);
      button.setAttribute('aria-pressed', String(latest.current.selected === point.id));
      button.addEventListener('click', () => latest.current.onSelect(point.id));
      L.DomEvent.disableClickPropagation(button);
      const icon = L.divIcon({ className: styles.rasterMarker, html: button, iconSize: [44, 44], iconAnchor: [22, 22] });
      // The inner native button supplies focus, Enter/Space activation and the accessible label.
      const marker = L.marker([point.lat, point.lng], { icon, keyboard: false, interactive: false }).addTo(instance);
      markers.current.push({ id: point.id, marker, button });
    }
    if (latest.current.points.length && fitted.current !== coordinateKey) {
      instance.fitBounds(L.latLngBounds(latest.current.points.map((point) => [point.lat, point.lng])), { padding: [55, 55], maxZoom: 14, animate: false });
      fitted.current = coordinateKey;
    }
  }, [markerKey, coordinateKey, generation, active]);

  useEffect(() => {
    markers.current.forEach(({ id, button }) => button.setAttribute('aria-pressed', String(id === selected)));
  }, [selected, generation, markerKey]);

  // Leaflet adds its own container classes. Keep React's className stable so a loading/ready
  // transition does not replace them (the tile sizing rules depend on .leaflet-container).
  return <div ref={container} className={`${styles.mapCanvas} ${styles.rasterMap}`} style={{ visibility: hidden ? 'hidden' : 'visible' }} aria-label="Apple Maps rankings at the recorded search coordinates, on an OpenStreetMap basemap" aria-hidden={hidden} />;
}
