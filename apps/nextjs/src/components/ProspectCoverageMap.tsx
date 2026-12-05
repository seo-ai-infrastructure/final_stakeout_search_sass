'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/mapWorker';
import { declutterBasemap, quietBasemap } from '@/lib/censusLayer';
import type { DiscoveryArea } from '@/lib/prospectDiscoveryCore';
import base from './Prospects.module.css';
import styles from './ProspectFinder.module.css';

type Props = { areas: DiscoveryArea[]; selectedId: string | null; onSelect: (id: string) => void; onUseList: () => void };
const CoverageFallback = dynamic(() => import('./ProspectCoverageFallback'), { ssr: false, loading: () => <p className={styles.mapLoading}>Loading the geographic overview…</p> });

export default function ProspectCoverageMap(props: Props) {
  const [compatibility, setCompatibility] = useState(false);
  const useCompatibility = useCallback(() => setCompatibility(true), []);
  return compatibility ? <CoverageFallback {...props} /> : <InteractiveCoverageMap {...props} onUnavailable={useCompatibility} />;
}

function InteractiveCoverageMap({ areas, selectedId, onSelect, onUseList, onUnavailable }: Props & { onUnavailable: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<{ id: string; marker: maplibregl.Marker; button: HTMLButtonElement }[]>([]);
  const choose = useRef(onSelect); choose.current = onSelect;
  const [ready, setReady] = useState(false);
  const located = useMemo(() => areas.filter((area): area is DiscoveryArea & { lat: number; lng: number } => area.lat !== null && area.lng !== null && Number.isFinite(area.lat) && Number.isFinite(area.lng) && Math.abs(area.lat) <= 90 && Math.abs(area.lng) <= 180), [areas]);
  const coordinates = JSON.stringify(located.map((area) => [area.id, area.name, area.lat, area.lng, area.points, area.scans]));
  const available = useRef(located); available.current = located;
  const hasCoordinates = located.length > 0;
  useEffect(() => {
    if (!container.current || !available.current.length) return;
    setReady(false);
    let instance: maplibregl.Map;
    try {
      const first = available.current[0];
      instance = new maplibregl.Map({ container: container.current, style: process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/dark', center: [first.lng, first.lat], zoom: 8, attributionControl: { compact: true }, cooperativeGestures: true });
    } catch { onUnavailable(); return; }
    map.current = instance;
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    let didLoad = false;
    instance.on('load', () => { didLoad = true; declutterBasemap(instance); quietBasemap(instance); setReady(true); });
    const timeout = window.setTimeout(() => { if (!didLoad) onUnavailable(); }, 12000);
    const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => instance.resize()) : null;
    resize?.observe(container.current);
    return () => { window.clearTimeout(timeout); resize?.disconnect(); markers.current.forEach(({ marker }) => marker.remove()); markers.current = []; instance.remove(); map.current = null; };
  }, [hasCoordinates, onUnavailable]);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready) return;
    markers.current.forEach(({ marker }) => marker.remove()); markers.current = [];
    const current = available.current;
    if (!current.length) return;
    const maximum = Math.max(...current.map((area) => area.points), 1);
    const bounds = new maplibregl.LngLatBounds();
    for (const area of current) {
      bounds.extend([area.lng, area.lat]);
      const button = document.createElement('button'); button.type = 'button'; button.className = styles.mapButton;
      button.setAttribute('aria-label', `${area.name}. ${area.points.toLocaleString('en-US')} completed search points across ${area.scans} scans.`);
      button.setAttribute('aria-pressed', String(selectedId === area.id));
      const bubble = document.createElement('span'); bubble.className = styles.mapBubble; bubble.setAttribute('aria-hidden', 'true');
      const diameter = Math.max(14, 76 * Math.sqrt(area.points / maximum)); bubble.style.width = `${diameter}px`; bubble.style.height = `${diameter}px`;
      const count = document.createElement('strong'); count.textContent = new Intl.NumberFormat('en-US', { notation: area.points >= 1000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(area.points); count.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span'); label.textContent = area.name; label.setAttribute('aria-hidden', 'true');
      button.append(bubble, count, label); button.addEventListener('click', () => choose.current(area.id));
      const marker = new maplibregl.Marker({ element: button, anchor: 'center' }).setLngLat([area.lng, area.lat]).addTo(instance);
      markers.current.push({ id: area.id, marker, button });
    }
    instance.resize(); instance.fitBounds(bounds, { padding: 70, maxZoom: 10, animate: false });
    // Rebuild geographic markers only when coverage changes, not when an area is selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinates, ready]);
  useEffect(() => { markers.current.forEach(({ id, button }) => button.setAttribute('aria-pressed', String(id === selectedId))); }, [selectedId, ready, coordinates]);
  if (!located.length) return <div className={styles.empty}><h3>Map coordinates are unavailable.</h3><p>These searched areas are still available in the list.</p><button type="button" className={base.button} onClick={onUseList}>Use area list</button></div>;
  return <div className={styles.mapWrap}>
    <div ref={container} className={styles.map} role="group" aria-label="Map of areas with stored searches. Bubbles mark the average recorded search position within each area, not business locations." />
    <div className={styles.mapLegend}><span>Bubble size indicates completed search points. Positions are the average of recorded search coordinates in each area.{located.length < areas.length ? ` ${areas.length - located.length} areas without coordinates are available in the list.` : ''}</span><button type="button" className={base.textButton} onClick={onUseList}>Use area list</button></div>
  </div>;
}
