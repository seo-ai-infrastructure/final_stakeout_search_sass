import { RANK_COLORS, rankColor, rankTextColor } from './gridColumns';

import type { TurnRankValue } from './conversationTurnRank';

const sectors = [
  { shape: 'M36 36H7.5A28.5 28.5 0 0 1 36 7.5Z', x: 22, y: 23 },
  { shape: 'M36 36V7.5A28.5 28.5 0 0 1 64.5 36Z', x: 50, y: 23 },
  { shape: 'M36 36H64.5A28.5 28.5 0 0 1 36 64.5Z', x: 50, y: 49 },
  { shape: 'M36 36V64.5A28.5 28.5 0 0 1 7.5 36Z', x: 22, y: 49 },
];
let markerSequence = 0;

export function conversationRankAppearance(value: TurnRankValue | undefined) {
  if (value === 'M') return { label: 'M', description: 'mentioned without an ordered rank', fill: '#415b72' };
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return { label: '#' + value, description: 'rank ' + value, fill: rankColor('COMPLETED', value) };
  }
  return { label: '—', description: 'rank unknown', fill: RANK_COLORS.pending };
}

/** Compare screen distances so small viewports and tightly spaced grids also get compact pins. */
export function compactConversationPins(zoom: number, pixels: { x: number; y: number }[]) {
  return zoom < 11.5 || pixels.some((a, index) =>
    pixels.slice(index + 1).some(b => Math.abs(a.x - b.x) < 70 && Math.abs(a.y - b.y) < 80)
  );
}

function svg<K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number>) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

function label(text: string, x: number, y: number, size: number, color: string) {
  const element = svg('text', {
    x, y, 'text-anchor': 'middle', 'dominant-baseline': 'central',
    'font-size': size, 'font-weight': 700, fill: color,
  });
  element.textContent = text;
  return element;
}

export function paintConversationRankMarker(
  button: HTMLElement, index: number, ranks: readonly TurnRankValue[] | undefined,
  activeTurn: number | null, selected: boolean,
) {
  const graphic = svg('svg', { viewBox: '0 0 72 78', 'aria-hidden': 'true', focusable: 'false' });
  const hatchId = 'loop-rank-hatch-' + ++markerSequence;
  const defs = svg('defs', {});
  const hatch = svg('pattern', { id: hatchId, width: 5, height: 5, patternUnits: 'userSpaceOnUse' });
  hatch.append(svg('path', { d: 'M-1 1L1 -1M0 5L5 0M4 6L6 4', stroke: '#a9b5bf', 'stroke-width': .82, opacity: .55 }));
  defs.append(hatch);
  graphic.append(defs, svg('path', {
    d: 'M36 78L29.3 66.8C14.8 63.7 4 51.2 4 35.7C4 17.9 18.3 3.6 36 3.6S68 17.9 68 35.7C68 51.2 57.2 63.7 42.7 66.8Z',
    fill: '#131b1e', stroke: selected ? '#f8f5e9' : '#93a3a5', 'stroke-width': selected ? 2.4 : 1.15, 'stroke-linejoin': 'round',
  }));
  const descriptions: string[] = [];
  sectors.forEach(({ shape, x, y }, i) => {
    const { label: rank, fill, description } = conversationRankAppearance(ranks?.[i]);
    descriptions.push('Turn ' + (i + 1) + ', ' + description);
    const active = activeTurn === i + 1;
    const group = svg('g', { 'data-turn': i + 1, opacity: activeTurn && !active ? .43 : 1 });
    group.append(svg('path', { d: shape, fill, stroke: '#111a1c', 'stroke-width': 1.45, 'stroke-linejoin': 'round' }));
    if (rank === '—') group.append(svg('path', { d: shape, fill: 'url(#' + hatchId + ')' }));
    if (active) group.append(svg('path', { d: shape, fill: 'none', stroke: '#fbfbf0', 'stroke-width': 1.85, 'stroke-linejoin': 'round' }));
    group.append(label(rank, x, y, rank.length > 2 ? 8.7 : 10.5, rankTextColor(fill)));
    graphic.append(group);
  });
  graphic.append(
    svg('circle', { cx: 36, cy: 36, r: 9.8, fill: '#151e21', stroke: activeTurn ? '#f0eee5' : '#6e7e80', 'stroke-width': activeTurn ? 1.13 : .8 }),
    label(activeTurn ? 'T' + activeTurn : '1–4', 36, 36.3, 8.4, '#edf1ee'),
  );
  const name = 'Point ' + (index + 1);
  button.replaceChildren(graphic);
  if (selected) {
    const caption = document.createElement('span');
    caption.textContent = name;
    caption.setAttribute('aria-hidden', 'true');
    button.append(caption);
  }
  const summary = [name, ...descriptions, activeTurn ? 'Turn ' + activeTurn + ' highlighted' : 'All turns', 'Inspect point'].join('. ');
  button.title = summary;
  button.setAttribute('aria-label', summary);
  button.setAttribute('aria-pressed', String(selected));
}
