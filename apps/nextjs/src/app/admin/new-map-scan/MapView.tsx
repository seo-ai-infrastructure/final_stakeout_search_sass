'use client';
import { useRef, useState, useEffect } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Focus, Maximize2, Minimize2, Minus, Plus, Layers } from 'lucide-react';
import type { Layout, LL } from './plan';
import s from './builder.module.css';
export const colors = ['#4ce8bd', '#60b5ff', '#c0a0ff'];
type Engine = { L: typeof Leaflet; m: Leaflet.Map };
export default function MapView({
  layout,
  skip,
  toggle,
  ring,
  ghosts,
  drive,
}: {
  layout: Layout;
  skip: string[];
  toggle: (key: string) => void;
  ring: boolean;
  ghosts: boolean;
  drive: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [engine, ready] = useState<Engine | null>(null);
  const [full, expand] = useState(false),
    [light, invert] = useState(false),
    [error, fail] = useState(false);
  const [reset, frame] = useState(0);
  useEffect(() => {
    let closed = false,
      m: Leaflet.Map | undefined,
      observer: ResizeObserver | undefined;
    import('leaflet')
      .then((L) => {
        if (!el.current || closed) return;
        m = L.map(el.current, {
          zoomControl: false,
          zoomSnap: 0.1,
          scrollWheelZoom: false,
          preferCanvas: true,
          attributionControl: false,
        });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: s.tiles })
          .on('tileerror', () => fail(true))
          .on('tileload', () => fail(false))
          .addTo(m);
        observer = new ResizeObserver(() => m?.invalidateSize());
        observer.observe(el.current);
        ready({ L, m });
      })
      .catch(() => fail(true));
    return () => {
      closed = true;
      observer?.disconnect();
      m?.remove();
    };
  }, []);
  useEffect(() => {
    if (!full) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false);
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [full]);
  useEffect(() => {
    if (!engine) return;
    const { m, L } = engine;
    const bounds = L.latLngBounds(layout.pins.map((p) => [p.lat, p.lng] as LL));
    layout.rings.forEach((zone) => zone[0].forEach((pt) => bounds.extend(pt)));
    if (ghosts) layout.outside.forEach((pt) => bounds.extend(pt));
    if (ring) bounds.extend(L.latLng(layout.center).toBounds(9656));
    m.invalidateSize().fitBounds(bounds, { padding: [42, 42], maxZoom: 15, animate: false });
  }, [engine, layout, full, reset, ghosts, ring]);
  useEffect(() => {
    if (!engine) return;
    const { m, L } = engine,
      group = L.layerGroup().addTo(m);
    for (let i = layout.rings.length - 1; i >= 0; i--) {
      const color = colors[drive ? i : 1];
      L.polygon(layout.rings[i], {
        color,
        fillColor: color,
        weight: 1.6,
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(group);
    }
    if (ring)
      L.circle(layout.center, {
        radius: 4828.032,
        color: '#efb95d',
        dashArray: '6 5',
        fill: false,
        weight: 2,
        interactive: false,
      }).addTo(group);
    if (ghosts)
      for (const pt of [...layout.outside, ...layout.water])
        L.circleMarker(pt, {
          radius: 2.2,
          weight: 1,
          fillOpacity: 0.2,
          color: '#8295b0',
          interactive: false,
        }).addTo(group);
    for (const p of [...layout.pins].sort((a, b) => +a.center - +b.center)) {
      const off = skip.includes(p.key),
        dense = layout.pins.length > 130;
      const color = p.center ? '#f5283e' : off ? '#455268' : colors[p.band];
      const dot = L.circleMarker([p.lat, p.lng], {
        radius: p.center ? 9 : dense ? 3 : 6,
        color: off ? '#96a2b9' : '#fbfbff',
        weight: p.center ? 2 : dense ? 0.7 : 1.5,
        fillColor: color,
        fillOpacity: off ? 0.48 : 1,
      }).addTo(group);
      const zone = drive ? p.band * 5 + '–' + (p.band + 1) * 5 + ' min · ' : '';
      dot.bindTooltip(p.center ? 'Business origin' : zone + (off ? 'Tap to restore' : 'Tap to exclude'), {
        direction: 'top',
        offset: [0, -8],
      });
      if (!p.center) dot.on('click', () => toggle(p.key));
    }
    return () => {
      group.remove();
    };
  }, [layout, engine, ring, ghosts, skip, toggle, drive]);
  return (
    <div className={s.scene + ' ' + (full ? s.full : '') + ' ' + (light ? s.light : '')}>
      <div ref={el} className={s.canvas} aria-label="Scan points. Select a pin to exclude or restore it." />
      <div className={s.maptools}>
        <button aria-label="Expand or collapse" onClick={() => expand(!full)}>
          {full ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button aria-label="Switch map colors" onClick={() => invert(!light)}>
          <Layers />
        </button>
        <button aria-label="Zoom in" onClick={() => engine?.m.zoomIn(0.5)}>
          <Plus />
        </button>
        <button aria-label="Zoom out" onClick={() => engine?.m.zoomOut(0.5)}>
          <Minus />
        </button>
        <button aria-label="Fit coverage" onClick={() => frame(reset + 1)}>
          <Focus />
        </button>
      </div>
      {error && <small className={s.error}>Street tiles unavailable</small>}
      <div className={s.credit}>
        {drive && (
          <>
            <a href="https://www.geoapify.com/" target="_blank" rel="noopener">
              Powered by Geoapify
            </a>{' '}
            ·{' '}
          </>
        )}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
          © OpenStreetMap contributors
        </a>
      </div>
    </div>
  );
}
