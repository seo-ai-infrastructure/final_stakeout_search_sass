import { Vector3, type Camera } from 'three';
import { OFFICE_ROSTER } from './officeRoster';
import type { OfficeAnalystState, OfficeDeskId, OfficePresentation } from './types';

export const OFFICE_DESK_LABELS = OFFICE_ROSTER;

const STATUS: Record<OfficeAnalystState, string> = {
  loading: 'Loading', idle: 'Ready', queued: 'Queued', working: 'Running',
  needs_attention: 'Needs attention', offline: 'Offline', locked: 'Access required',
};

/** LIVE identifies an implemented role. Readiness still comes from its authorized presentation. */
export function officeDeskLabelStatus(presentation?: OfficePresentation, fallback?: OfficeAnalystState, now = Date.now()) {
  let state = presentation?.analystState ?? fallback ?? 'loading';
  if (presentation) {
    if (!presentation.countsAvailable && !['offline', 'locked'].includes(state)) state = 'loading';
    if (['idle', 'queued', 'working'].includes(state)) {
      const heartbeat = presentation.heartbeatAt ? Date.parse(presentation.heartbeatAt) : NaN;
      if (!Number.isFinite(heartbeat) || Math.abs(now - heartbeat) >= 90_000) state = 'offline';
    }
  }
  const count = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
  const queued = presentation?.countsAvailable ? count(presentation.queuedCount) : null;
  const saved = presentation?.countsAvailable ? count(presentation.readyCount) : null;
  const attention = presentation?.countsAvailable ? count(presentation.attentionCount) : null;
  return {
    state,
    label: state === 'needs_attention' && attention !== null && attention > 0 ? `${attention} ${attention === 1 ? 'Needs' : 'Need'} Attention`
      : state === 'offline' && presentation?.analystLabel === 'Connecting specialist' ? 'Connecting' : STATUS[state],
    detail: presentation?.analystDescription ?? 'Open this desk to inspect its current work and available actions.',
    count: queued !== null && queued > 0 ? `${queued} queued` : state !== 'needs_attention' && saved !== null ? `${saved} saved` : null,
  };
}

export type OfficeProjectedAnchor = { id: OfficeDeskId; x: number; y: number; depth: number };
export type OfficeLabelSize = { width: number; height: number };
export type OfficeLabelPlacement = OfficeProjectedAnchor & OfficeLabelSize & {
  left: number; top: number; anchorX: number; anchorY: number; visible: boolean;
};
export type OfficeLabelObstacle = Pick<OfficeLabelPlacement, 'left' | 'top' | 'width' | 'height'>;
export type OfficeLabelViewport = { width: number; height: number; top?: number; bottom?: number; padding?: number; obstacles?: readonly OfficeLabelObstacle[] };

/** Coordinates use the actual renderer camera, including focus, manual pan, zoom and resize. */
export function projectOfficeDeskAnchor(id: OfficeDeskId, point: { x: number; y: number; z: number }, camera: Camera, width: number, height: number): OfficeProjectedAnchor {
  const projected = new Vector3(point.x, point.y, point.z).project(camera);
  return { id, x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2, depth: projected.z };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const overlaps = (a: Pick<OfficeLabelPlacement, 'left' | 'top' | 'width' | 'height'>, b: Pick<OfficeLabelPlacement, 'left' | 'top' | 'width' | 'height'>, gap = 8) =>
  a.left < b.left + b.width + gap && a.left + a.width + gap > b.left && a.top < b.top + b.height + gap && a.top + a.height + gap > b.top;

/** Keep measured HTML cards inside the viewport, with visible leaders when collision avoidance moves them. */
export function layoutOfficeDeskLabels(anchors: readonly OfficeProjectedAnchor[], sizes: Partial<Record<OfficeDeskId, OfficeLabelSize>>, viewport: OfficeLabelViewport, selected: OfficeDeskId | null = null): OfficeLabelPlacement[] {
  const pad = viewport.padding ?? 12, top = Math.max(pad, viewport.top ?? 64), bottom = Math.max(pad, viewport.bottom ?? 28);
  const availableWidth = Math.max(0, viewport.width - pad * 2), availableHeight = Math.max(0, viewport.height - top - bottom);
  const compact = viewport.width <= 600;
  const obstacles = compact ? [] : (viewport.obstacles ?? []).filter(obstacle => [obstacle.left, obstacle.top, obstacle.width, obstacle.height].every(Number.isFinite) && obstacle.width > 0 && obstacle.height > 0);
  const placed: OfficeLabelPlacement[] = [];
  const validItems: OfficeLabelPlacement[] = [];
  const ordered = [...anchors].sort((a, b) => Number(b.id === selected) - Number(a.id === selected) || a.y - b.y || a.x - b.x);
  for (const anchor of ordered) {
    const size = sizes[anchor.id] ?? (compact ? { width: Math.min(174, (availableWidth - 8) / 2), height: 56 } : { width: 176, height: 76 });
    const valid = [anchor.x, anchor.y, anchor.depth, size.width, size.height, viewport.width, viewport.height].every(Number.isFinite)
      && anchor.depth >= -1 && anchor.depth <= 1 && size.width > 0 && size.height > 0 && size.width <= availableWidth && size.height <= availableHeight;
    const item: OfficeLabelPlacement = { ...anchor, ...size, left: pad, top, anchorX: clamp(anchor.x, pad, viewport.width - pad), anchorY: clamp(anchor.y, top, viewport.height - bottom), visible: false };
    if (!valid) { placed.push(item); continue; }
    const preferredX = anchor.x - size.width / 2, preferredY = anchor.y - size.height - 12;
    const left = (x: number) => clamp(x, pad, viewport.width - pad - size.width);
    const upper = (y: number) => clamp(y, top, viewport.height - bottom - size.height);
    const xs = [...new Set([preferredX, preferredX - size.width - 8, preferredX + size.width + 8, pad, viewport.width - pad - size.width,
      ...placed.filter(p => p.visible).flatMap(p => [p.left - size.width - 8, p.left + p.width + 8]),
      ...obstacles.flatMap(obstacle => [obstacle.left - size.width - 8, obstacle.left + obstacle.width + 8])].map(left))];
    const ys = [...new Set([preferredY, preferredY - size.height - 8, anchor.y + 12, top, viewport.height - bottom - size.height,
      ...placed.filter(p => p.visible).flatMap(p => [p.top - size.height - 8, p.top + p.height + 8]),
      ...obstacles.flatMap(obstacle => [obstacle.top - size.height - 8, obstacle.top + obstacle.height + 8])].map(upper))];
    const candidates = xs.flatMap(x => ys.map(y => ({ ...item, left: x, top: y, visible: true })))
      .filter(candidate => placed.every(other => !other.visible || !overlaps(candidate, other)) && obstacles.every(obstacle => !overlaps(candidate, obstacle, 4)))
      .sort((a, b) => (a.left - preferredX) ** 2 + (a.top - preferredY) ** 2 - ((b.left - preferredX) ** 2 + (b.top - preferredY) ** 2));
    const result = candidates[0] ?? item;
    placed.push(result); validItems.push(result);
  }
  // Seven compact cards need two predictable columns. On wider stages use a complete
  // grid only when nearest-anchor placement could not fit every measured card.
  if (validItems.length && (compact || validItems.some(item => !item.visible))) {
    const gap = 8, cellWidth = Math.max(...validItems.map(item => item.width)), cellHeight = Math.max(...validItems.map(item => item.height));
    const columns = Math.min(validItems.length, compact ? 2 : validItems.length, Math.floor((availableWidth + gap) / (cellWidth + gap) + 1e-6));
    const rows = Math.ceil(validItems.length / columns), totalHeight = rows * cellHeight + (rows - 1) * gap;
    if (columns > 0 && totalHeight <= availableHeight) {
      validItems.sort((a, b) => a.y - b.y || a.x - b.x);
      const y = clamp(validItems.reduce((sum, item) => sum + item.y, 0) / validItems.length - totalHeight / 2, top, viewport.height - bottom - totalHeight);
      validItems.forEach((item, index) => {
        const row = Math.floor(index / columns), column = index % columns;
        const rowCount = Math.min(columns, validItems.length - row * columns), rowWidth = rowCount * cellWidth + (rowCount - 1) * gap;
        item.left = (viewport.width - rowWidth) / 2 + column * (cellWidth + gap) + (cellWidth - item.width) / 2;
        item.top = y + row * (cellHeight + gap); item.visible = true;
      });
    }
  }
  return anchors.map(anchor => placed.find(item => item.id === anchor.id)!);
}

/** Attach to the closest edge of the card instead of drawing a line through its text. */
export function officeDeskLabelLeader(placement: OfficeLabelPlacement) {
  const { left, top, width, height, anchorX, anchorY } = placement;
  const edges = [
    { x: clamp(anchorX, left + 8, left + width - 8), y: top },
    { x: clamp(anchorX, left + 8, left + width - 8), y: top + height },
    { x: left, y: clamp(anchorY, top + 8, top + height - 8) },
    { x: left + width, y: clamp(anchorY, top + 8, top + height - 8) },
  ].sort((a, b) => (a.x - anchorX) ** 2 + (a.y - anchorY) ** 2 - ((b.x - anchorX) ** 2 + (b.y - anchorY) ** 2));
  const outside = anchorX < left || anchorX > left + width || anchorY < top || anchorY > top + height;
  return { fromX: edges[0].x, fromY: edges[0].y, toX: anchorX, toY: anchorY, visible: placement.visible && outside };
}
