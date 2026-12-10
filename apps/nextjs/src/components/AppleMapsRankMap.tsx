'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Grid2X2, Map as MapIcon, Scan as FitIcon } from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/mapWorker';
import { appleRankObservation } from '@/lib/appleMapsReport';
import { APPLE_MAP_STYLE_URL, appleMapsBasemapStyle } from '@/lib/appleMapsBasemap';
import type { GridPinData, GridScanData } from './GeoGridDashboard';
import { AppleMaps2DMap, createAppleMapMarker } from './AppleMaps2DMap';
import styles from './AppleMapsReport.module.css';
import canvas from './AppleMapCanvas.module.css';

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

export function AppleMapsRankMap({ scan, selected, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<{ id: string; marker: maplibregl.Marker; button: HTMLButtonElement }[]>([]);
  const choose = useRef(onSelect); choose.current = onSelect;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [use2D, setUse2D] = useState(false);
  const frameId=useId();
  const [fitRequest,setFitRequest]=useState(0);
  const [retry,setRetry]=useState(0);
  const [mode, setMode] = useState<'map' | 'grid'>('map');
  const located = useMemo(() => scan.pins.filter((pin) => Number.isFinite(pin.lat) && Number.isFinite(pin.lng) && Math.abs(pin.lat) <= 90 && Math.abs(pin.lng) <= 180), [scan.pins]);
  const available = useRef(located); available.current = located;
  const hasCoordinates = located.length > 0;
  const coordinateKey = JSON.stringify(located.map((pin) => [pin.id, pin.lat, pin.lng]));
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const fittedCoordinates = useRef('');
  const mapPoints = useMemo(() => located.map((pin) => ({
    id: pin.id, lat: pin.lat, lng: pin.lng,
    label: appleRankObservation(pin, scan.keyword).label, cell:`R${pin.rowIdx+1} · C${pin.colIdx+1}`,
    tone: appleRankTone(pin, scan.keyword), description: pointDescription(pin, scan.keyword),
  })), [located, scan.keyword]);
  const markerKey=JSON.stringify(mapPoints);
  const pointData=useRef(mapPoints); pointData.current=mapPoints;

  useEffect(() => {
    if (use2D || !container.current || !available.current.length) return;
    setReady(false); setFailed(false); fittedCoordinates.current = '';
    let instance: maplibregl.Map;
    let disposed = false;
    try {
      const first = available.current[0];
      instance = new maplibregl.Map({
        container: container.current,
        style: process.env.NEXT_PUBLIC_APPLE_MAP_STYLE_URL?.trim() || APPLE_MAP_STYLE_URL,
        transformStyle: (_previous, next) => appleMapsBasemapStyle(next),
        center: [first.lng, first.lat], zoom: 12,
        attributionControl: { compact: true }, cooperativeGestures: true,
      });
      instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      instance.addControl(new maplibregl.ScaleControl({maxWidth:88,unit:'imperial'}),'bottom-left');
    } catch (error) {
      console.warn('[AppleMapsRankMap] initialization failed', error);
      setUse2D(true);
      return;
    }
    map.current = instance;
    let loaded = false;
    let firstMapError = true;
    instance.on('error', (event) => {
      if (disposed || !firstMapError) return;
      firstMapError = false;
      // A failed tile can recover. Keep the working map and expose the first cause for diagnosis.
      console.warn('[AppleMapsRankMap] map error', event.error?.message ?? 'Unknown map error');
    });
    instance.on('load', () => {
      if (disposed) return;
      loaded = true;
      setReady(true); setFailed(false);
    });
    const timeout = window.setTimeout(() => {
      if (!loaded && !disposed) {
        console.warn('[AppleMapsRankMap] map load timed out after 12 seconds');
        setUse2D(true);
      }
    }, 12000);
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (!disposed) instance.resize(); });
    resize?.observe(container.current);
    return () => {
      disposed = true; window.clearTimeout(timeout); resize?.disconnect();
      markers.current.forEach(({ marker }) => marker.remove()); markers.current = [];
      instance.remove(); map.current = null;
    };
  }, [scan.id, hasCoordinates, use2D]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready) return;
    markers.current.forEach(({ marker }) => marker.remove()); markers.current = [];
    for (const point of pointData.current) {
      const button=createAppleMapMarker(point,selectedRef.current,id=>choose.current(id));
      const marker=new maplibregl.Marker({element:button,anchor:'center'}).setLngLat([point.lng,point.lat]).addTo(instance);
      markers.current.push({id:point.id,marker,button});
    }
  }, [markerKey, ready]);

  useEffect(() => {
    const instance=map.current;
    if (!instance || !ready || mode!=='map') return;
    instance.resize();
    const viewKey=coordinateKey+'|'+fitRequest;
    if (!available.current.length || viewKey===fittedCoordinates.current) return;
    const bounds=new maplibregl.LngLatBounds();
    for (const pin of available.current) bounds.extend([pin.lng,pin.lat]);
    instance.fitBounds(bounds,{padding:55,maxZoom:14,animate:false});
    fittedCoordinates.current=viewKey;
  }, [coordinateKey,fitRequest,ready,mode]);

  useEffect(() => { markers.current.forEach(({ id, button }) => button.setAttribute('aria-pressed', String(id === selected))); }, [selected, markerKey, ready]);

  useEffect(() => {
    const instance=map.current, point=available.current.find(p=>p.id===selected);
    if (instance && point && !instance.getBounds().contains([point.lng,point.lat])) {
      instance.panTo([point.lng,point.lat],{duration:0});
    }
  }, [selected]);

  const gridSize = Math.max(1, scan.gridSize);
  const pointsByCell = new Map(scan.pins.map((pin) => [`${pin.rowIdx}:${pin.colIdx}`, pin]));
  const useGrid = mode === 'grid' || failed || !ready || !hasCoordinates;
  const missingCoordinates = scan.pins.length - located.length;
  return <>
    <div className={styles.mapContext}>
      <p>{located.length} mapped search {located.length===1?'location':'locations'}</p>
      <div className={canvas.tools}>
        {!useGrid&&<button type="button" className={canvas.fit} aria-controls={frameId} onClick={()=>setFitRequest(n=>n+1)}>
          <FitIcon size={15} aria-hidden="true"/> Fit points
        </button>}
        <div className={styles.viewToggle} role="group" aria-label="Rank map view">
        <button type="button" aria-controls={frameId} onClick={()=>{
          if(failed){setFailed(false);setReady(false);setRetry(v=>v+1);}
          setMode('map');
        }} aria-pressed={mode==='map'&&!failed&&hasCoordinates} disabled={!hasCoordinates}><MapIcon size={13} aria-hidden="true" />{failed?'Retry map':'Map'}</button>
        <button type="button" aria-controls={frameId} onClick={() => setMode('grid')} aria-pressed={mode === 'grid' || failed || !hasCoordinates}><Grid2X2 size={13} aria-hidden="true" />Grid</button>
        </div>
      </div>
    </div>
    <div id={frameId} className={styles.mapFrame}>
      {use2D ? <AppleMaps2DMap key={retry} fitRequest={fitRequest} scanId={scan.id} points={mapPoints} selected={selected} active={mode === 'map'} hidden={useGrid} onSelect={onSelect} onStatus={(status) => { setReady(status === 'ready'); setFailed(status === 'failed'); }} />
        : <div ref={container} className={styles.mapCanvas+' '+canvas.geography + (useGrid ? ' ' + styles.mapHidden : '')} aria-label="Apple Maps rankings at the recorded search coordinates" aria-hidden={useGrid} />}
      <div className={styles.pointGridWrap + (!useGrid ? ' ' + styles.gridHidden : '')}>
        <p className={styles.gridDirection}>North <span>Rows run north to south · columns run west to east</span></p>
        <div className={styles.gridScroll}>
          <div className={styles.pointGrid} style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`, minWidth: gridSize * 44 + (gridSize - 1) * 12, maxWidth: Math.min(gridSize * 70, 480) }} aria-label="Apple Maps rankings in the scan grid">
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
    {failed && <p className={styles.mapNotice} role="status">The basemap could not load. Select a point in the grid or retry the map.</p>}
    {!failed && !ready && hasCoordinates && mode === 'map' && <p className={styles.mapNotice} role="status">Loading the map. You can inspect the saved grid now.</p>}
    {missingCoordinates > 0 && <p className={styles.mapNotice}>{missingCoordinates} {missingCoordinates === 1 ? 'point without usable coordinates appears' : 'points without usable coordinates appear'} in the grid and point list.</p>}
    <div className={styles.legend} aria-label="Apple Maps rank legend">
      <span><i data-tone="top" /> #1–3</span><span><i data-tone="middle" /> #4–10</span><span><i data-tone="lower" /> #11–25</span><span><i data-tone="absent" /> NF · not found in captured results</span><span><i data-tone="unknown" /> — · ranking unavailable</span>
    </div>
    <p className={styles.mapCaption}>Markers show recorded search locations. Select a point to review its saved results and recording.</p>
  </>;
}
