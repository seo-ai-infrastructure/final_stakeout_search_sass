'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Grid2X2, Map as MapIcon } from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/mapWorker';
import { appleRankObservation } from '@/lib/appleMapsReport';
import { declutterBasemap, quietBasemap } from '@/lib/censusLayer';
import type { GridPinData, GridScanData } from './GeoGridDashboard';
import styles from './AppleMapsReport.module.css';

export function applePointArea(pin: GridPinData) {
  const city = pin.city?.trim();
  const state = pin.stateCode?.trim();
  const zip = pin.zip?.trim();
  return city && city.toLowerCase() !== 'abmps'
    ? [city, state].filter(Boolean).join(', ') + (zip ? ' · ' + zip : '')
    : zip ? 'ZIP ' + zip : 'Search location';
}

export function appleRankTone(pin: GridPinData, keyword?: string) {
  const result = appleRankObservation(pin, keyword);
  return result.state === 'unavailable' ? 'unknown'
    : result.state === 'not_found' ? 'absent'
      : result.rank! <= 3 ? 'top' : result.rank! <= 10 ? 'middle' : 'lower';
}

function pointDescription(pin: GridPinData, keyword: string) {
  return `Row ${pin.rowIdx + 1}, column ${pin.colIdx + 1}. ${applePointArea(pin)}. ${appleRankObservation(pin, keyword).detail}.`;
}

type Props = { scan: GridScanData; selected: string | null; onSelect: (id: string) => void };

/** A local graphite map treatment; the tile source and its attribution stay unchanged. */
function styleAppleBasemap(map: maplibregl.Map) {
  for (const layer of map.getStyle().layers ?? []) {
    const source = 'source-layer' in layer ? layer['source-layer'] : undefined;
    try {
      if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', '#202125');
      else if (layer.type === 'fill' && source === 'water') {
        map.setPaintProperty(layer.id, 'fill-color', '#142F40');
        map.setPaintProperty(layer.id, 'fill-outline-color', '#345262');
      } else if (layer.type === 'fill' && (source === 'park' || /park|wood|grass/i.test(layer.id))) {
        map.setPaintProperty(layer.id, 'fill-color', '#294132');
        map.setPaintProperty(layer.id, 'fill-opacity', 0.55);
      } else if (layer.type === 'fill' && source === 'building') {
        map.setPaintProperty(layer.id, 'fill-color', '#414145');
        map.setPaintProperty(layer.id, 'fill-opacity', 0.45);
      } else if (layer.type === 'line' && source === 'transportation') {
        const mainRoad = /motorway|trunk/i.test(layer.id);
        map.setPaintProperty(layer.id, 'line-color', mainRoad ? '#8B8774' : '#62646C');
        map.setPaintProperty(layer.id, 'line-opacity', mainRoad ? 0.75 : 0.48);
      } else if (layer.type === 'symbol') {
        map.setPaintProperty(layer.id, 'text-color', source === 'transportation_name' ? '#B5B5BD' : '#E0E0E5');
        map.setPaintProperty(layer.id, 'text-halo-color', '#202125');
        map.setPaintProperty(layer.id, 'text-halo-width', 1.4);
      }
    } catch { /* An alternate configured style may omit these paint properties. */ }
  }
}

export function AppleMapsRankMap({ scan, selected, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<{ id: string; marker: maplibregl.Marker; button: HTMLButtonElement }[]>([]);
  const choose = useRef(onSelect); choose.current = onSelect;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<'map' | 'grid'>('map');
  const located = useMemo(() => scan.pins.filter((pin) => Number.isFinite(pin.lat) && Number.isFinite(pin.lng) && Math.abs(pin.lat) <= 90 && Math.abs(pin.lng) <= 180), [scan.pins]);
  const available = useRef(located); available.current = located;
  const hasCoordinates = located.length > 0;
  const coordinateKey = JSON.stringify(located.map((pin) => [pin.id, pin.lat, pin.lng]));
  const markerKey = JSON.stringify(located.map((pin) => [pin.id, pin.lat, pin.lng, pin.rowIdx, pin.colIdx, pin.city, pin.stateCode, pin.zip, appleRankObservation(pin, scan.keyword)]));
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const fittedCoordinates = useRef('');

  useEffect(() => {
    if (!container.current || !available.current.length) return;
    setReady(false); setFailed(false); fittedCoordinates.current = '';
    let instance: maplibregl.Map;
    let disposed = false;
    try {
      const first = available.current[0];
      instance = new maplibregl.Map({
        container: container.current,
        style: process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/dark',
        center: [first.lng, first.lat], zoom: 12,
        attributionControl: { compact: true }, cooperativeGestures: true,
      });
      instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    } catch { setFailed(true); return; }
    map.current = instance;
    let loaded = false;
    instance.on('load', () => {
      if (disposed) return;
      loaded = true;
      try { declutterBasemap(instance); quietBasemap(instance); styleAppleBasemap(instance); } catch { /* The saved points work with an alternate basemap too. */ }
      setReady(true); setFailed(false);
    });
    const timeout = window.setTimeout(() => { if (!loaded && !disposed) setFailed(true); }, 12000);
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (!disposed) instance.resize(); });
    resize?.observe(container.current);
    return () => {
      disposed = true; window.clearTimeout(timeout); resize?.disconnect();
      markers.current.forEach(({ marker }) => marker.remove()); markers.current = [];
      instance.remove(); map.current = null;
    };
  }, [scan.id, hasCoordinates]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready) return;
    markers.current.forEach(({ marker }) => marker.remove()); markers.current = [];
    const bounds = new maplibregl.LngLatBounds();
    for (const pin of available.current) {
      bounds.extend([pin.lng, pin.lat]);
      const button = document.createElement('button');
      button.type = 'button'; button.className = styles.mapPin;
      button.dataset.tone = appleRankTone(pin, scan.keyword);
      button.textContent = appleRankObservation(pin, scan.keyword).label;
      button.title = pointDescription(pin, scan.keyword);
      button.setAttribute('aria-label', pointDescription(pin, scan.keyword));
      button.setAttribute('aria-pressed', String(selectedRef.current === pin.id));
      button.addEventListener('click', () => choose.current(pin.id));
      const marker = new maplibregl.Marker({ element: button, anchor: 'center' }).setLngLat([pin.lng, pin.lat]).addTo(instance);
      markers.current.push({ id: pin.id, marker, button });
    }
    instance.resize();
    if (available.current.length && fittedCoordinates.current !== coordinateKey) {
      instance.fitBounds(bounds, { padding: 55, maxZoom: 14, animate: false });
      fittedCoordinates.current = coordinateKey;
    }
  }, [markerKey, coordinateKey, ready]);

  useEffect(() => { markers.current.forEach(({ id, button }) => button.setAttribute('aria-pressed', String(id === selected))); }, [selected, markerKey, ready]);
  useEffect(() => { if (ready && mode === 'map') map.current?.resize(); }, [mode, ready]);

  const gridSize = Math.max(1, scan.gridSize);
  const pointsByCell = new Map(scan.pins.map((pin) => [`${pin.rowIdx}:${pin.colIdx}`, pin]));
  const useGrid = mode === 'grid' || failed || !ready || !hasCoordinates;
  const missingCoordinates = scan.pins.length - located.length;
  return <>
    <div className={styles.mapContext}>
      <p>Where your business appeared in Apple Maps</p>
      <div className={styles.viewToggle} role="group" aria-label="Rank map view">
        <button type="button" onClick={() => setMode('map')} aria-pressed={mode === 'map' && !failed && hasCoordinates} disabled={failed || !hasCoordinates}><MapIcon size={13} aria-hidden="true" />Map</button>
        <button type="button" onClick={() => setMode('grid')} aria-pressed={mode === 'grid' || failed || !hasCoordinates}><Grid2X2 size={13} aria-hidden="true" />Grid</button>
      </div>
    </div>
    <div className={styles.mapFrame}>
      <div ref={container} className={styles.mapCanvas + (useGrid ? ' ' + styles.mapHidden : '')} aria-label="Apple Maps rankings at the recorded search coordinates" aria-hidden={useGrid} />
      <div className={styles.pointGridWrap + (!useGrid ? ' ' + styles.gridHidden : '')}>
        <p className={styles.gridDirection}>North <span>Rows run north to south · columns run west to east</span></p>
        <div className={styles.gridScroll}>
          <div className={styles.pointGrid} style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`, minWidth: gridSize * 34, maxWidth: Math.min(gridSize * 70, 480) }} aria-label="Apple Maps rankings in the scan grid">
            {Array.from({ length: gridSize * gridSize }, (_, index) => {
              const row = Math.floor(index / gridSize), col = index % gridSize;
              const pin = pointsByCell.get(`${row}:${col}`);
              return pin ? <button key={pin.id} type="button" className={styles.gridPoint} data-tone={appleRankTone(pin, scan.keyword)} aria-label={pointDescription(pin, scan.keyword)} title={pointDescription(pin, scan.keyword)} aria-pressed={selected === pin.id} onClick={() => onSelect(pin.id)}>
                <strong>{appleRankObservation(pin, scan.keyword).label}</strong><span>R{row + 1} C{col + 1}</span>
              </button> : <div key={`${row}:${col}`} className={styles.emptyGridPoint} title={`No point recorded at row ${row + 1}, column ${col + 1}`} aria-label={`No point recorded at row ${row + 1}, column ${col + 1}`}>·</div>;
            })}
          </div>
        </div>
      </div>
    </div>
    {failed && <p className={styles.mapNotice} role="status">The geographic map is unavailable. Every saved point remains available in the grid and point list.</p>}
    {!failed && !ready && hasCoordinates && mode === 'map' && <p className={styles.mapNotice} role="status">Loading the map. You can inspect the saved grid now.</p>}
    {missingCoordinates > 0 && <p className={styles.mapNotice}>{missingCoordinates} {missingCoordinates === 1 ? 'point without usable coordinates appears' : 'points without usable coordinates appear'} in the grid and point list.</p>}
    <div className={styles.legend} aria-label="Apple Maps rank legend">
      <span><i data-tone="top" /> #1–3</span><span><i data-tone="middle" /> #4–10</span><span><i data-tone="lower" /> #11–25</span><span><i data-tone="absent" /> NF · not found in captured results</span><span><i data-tone="unknown" /> — · ranking unavailable</span>
    </div>
    <p className={styles.mapCaption}>Each point is a search location, not a business address. Select a point to review its saved results and recording.</p>
  </>;
}
