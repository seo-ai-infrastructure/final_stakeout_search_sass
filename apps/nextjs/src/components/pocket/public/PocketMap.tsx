'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import './pocket-map.css';

type PocketMapProps = {
  lat: number;
  lng: number;
  /** Miles between adjacent points. Omit for a single search. */
  spacing?: number;
  mark?: string;
  onMove?: (lat: number, lng: number) => void;
};

const rad = Math.PI / 180;
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(v, high));
const worldY = (lat: number) => (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2;
const zoomLimit = (z: number) => clamp(z, 5, 18);

export default function PocketMap({ lat, lng, spacing, mark, onMove }: PocketMapProps) {
  const view = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [{ width, height }, measure] = useState({ width: 0, height: 0 });
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState<'loading' | 'failed' | 'ready'>('loading');

  useEffect(() => {
    const node = view.current;
    if (!node) return;
    const resize = () => measure({ width: node.clientWidth, height: node.clientHeight });
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Use the same spacing as buildGrid, then project each point onto the map.
  const grid = spacing !== undefined && spacing > 0;
  const step = grid ? spacing * 1.60934 / 6371 / rad : 0;
  const col = step / Math.cos(lat * rad) / 360;
  const cx = (lng + 180) / 360;
  const cy = worldY(lat);
  const extentY = Math.max(cy - worldY(lat + 2 * step), worldY(lat - 2 * step) - cy);
  const fit = grid
    ? zoomLimit(Math.floor(Math.log2(Math.min(Math.max(1, width / 2 - 49) / (2 * col), Math.max(1, height / 2 - 27) / extentY) / 256)))
    : 15;
  const zoom = zoomLimit(fit + offset);
  const scale = 256 * 2 ** zoom;
  const x0 = cx * scale - width / 2;
  const y0 = cy * scale - height / 2;
  const tiles = [];
  if (width && height) {
    for (let x = Math.floor(x0 / 256); x < Math.ceil((x0 + width) / 256); x++) {
      for (let y = Math.floor(y0 / 256); y < Math.ceil((y0 + height) / 256); y++) {
        tiles.push({ key: [zoom, x, y].join('/'), left: Math.round(x * 256 - x0), top: Math.round(y * 256 - y0) });
      }
    }
  }

  function tileState() {
    if (!layer.current) return;
    const images = Array.from(layer.current.querySelectorAll('img'));
    setStatus(images.some(t => t.complete && !t.naturalWidth) ? 'failed'
      : !images.length || images.some(t => !t.complete) ? 'loading' : 'ready');
  }
  useEffect(tileState, [width, height, zoom, lat, lng]);

  function move(dx: number, dy: number) {
    if (!onMove || (!dx && !dy)) return;
    const a = Math.atan(Math.sinh(Math.PI * (1 - 2 * (cy + dy / scale)))) / rad;
    const b = lng + dx / scale * 360;
    onMove(+clamp(a, -84, 84).toFixed(6), +clamp(b, -179.999999, 179.999999).toFixed(6));
  }
  function stopDrag(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    if (layer.current) layer.current.style.transform = '';
  }
  function place(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== e.pointerId) return;
    stopDrag(e);
    const dx = start.x - e.clientX;
    const dy = start.y - e.clientY;
    if (Math.hypot(dx, dy) >= 5) return move(dx, dy);
    const bounds = e.currentTarget.getBoundingClientRect();
    move(e.clientX - bounds.left - width / 2, e.clientY - bounds.top - height / 2);
  }

  const instructions = onMove ? ' Tap, drag or use the arrow keys to adjust the center.' : '';
  return (
    <div className="ptm">
      <div
        ref={view} className={onMove ? 'ptm-view ptm-edit' : 'ptm-view'}
        role={onMove ? 'group' : 'img'} tabIndex={onMove ? 0 : undefined}
        aria-label={(grid ? 'Five by five grid, ' + spacing + ' mile spacing.' : 'Search location.') +
          ' Center at ' + lat.toFixed(5) + ', ' + lng.toFixed(5) + '.' + instructions}
        onPointerDown={e => {
          if (!onMove || drag.current || e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={e => {
          const start = drag.current;
          if (start && start.id === e.pointerId && layer.current) {
            layer.current.style.transform = 'translate(' + (e.clientX - start.x) + 'px,' + (e.clientY - start.y) + 'px)';
          }
        }}
        onPointerUp={place} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}
        onKeyDown={e => {
          if (!onMove || drag.current) return;
          const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
          if (!dir) return;
          e.preventDefault();
          move(24 * dir[0], 24 * dir[1]);
        }}
      >
        <div ref={layer} className="ptm-layer" style={{ visibility: status === 'failed' ? 'hidden' : 'visible' }}>
          {tiles.map(t => (
            // The tile provider requires the site's origin. Never send a result URL.
            // eslint-disable-next-line @next/next/no-img-element
            <img key={t.key} src={'https://tile.openstreetmap.org/' + t.key + '.png'} alt=""
              referrerPolicy="origin" draggable={false} width={256} height={256}
              style={{ left: t.left, top: t.top }} onLoad={tileState} onError={tileState} />
          ))}
        </div>
        {grid && Array.from({ length: 25 }, (_, i) => i === 12 ? null : (
          <span key={i} className="ptm-pin" aria-hidden="true" style={{
            left: width / 2 + (i % 5 - 2) * col * scale,
            top: height / 2 + (worldY(lat - (Math.floor(i / 5) - 2) * step) - cy) * scale,
          }} />
        ))}
        <span className="ptm-center">{mark || '●'}</span>
      </div>
      <div className="ptm-tools">
        <button type="button" aria-label="Zoom in" disabled={zoom >= 18} onClick={() => setOffset(zoom + 1 - fit)}>+</button>
        <button type="button" aria-label="Zoom out" disabled={zoom <= 5} onClick={() => setOffset(zoom - 1 - fit)}>−</button>
        {grid && <button type="button" aria-label="Fit all 25 points" title="Fit all 25 points" onClick={() => setOffset(0)}>⛶</button>}
      </div>
      <span className="ptm-note" role="status">
        {status === 'failed' ? (grid ? 'Map unavailable · grid only' : 'Map unavailable · pin only') : status === 'loading' ? 'Loading map…' : ''}
      </span>
      <a className="ptm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
    </div>
  );
}
