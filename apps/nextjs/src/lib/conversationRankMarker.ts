import { RANK_COLORS, rankColor, rankTextColor } from './gridColumns';
import type { TurnRankValue } from './conversationTurnRank';

// One annular quarter, rotated clockwise from the upper left. The gaps keep both
// the label and the colored face clear of the center glyph.
const quarter = 'M5.5 38.8A34.5 34.5 0 0 1 38.8 5.5L38.8 28.5A11.55 11.55 0 0 0 28.5 38.8Z';
const labelCenters = [[24, 24], [56, 24], [56, 56], [24, 56]];
let markerSequence = 0;

export function conversationRankAppearance(value: TurnRankValue | undefined) {
  if (value === 'absent') return { label: '○', description: 'not mentioned', fill: 'none' };
  if (value === 'M') return { label: 'M', description: 'mentioned without an ordered rank', fill: '#27566e' };
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return { label: '#' + value, description: 'rank ' + value, fill: rankColor('COMPLETED', value) };
  }
  return { label: '—', description: 'rank unknown', fill: RANK_COLORS.pending };
}

/** Allow room for an 80px circular marker before switching to compact mode. */
export function compactConversationPins(zoom: number, pixels: { x: number; y: number }[]) {
  return zoom < 11.5 || pixels.some((a, index) =>
    pixels.slice(index + 1).some(b => Math.hypot(a.x - b.x, a.y - b.y) < 84)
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
  if (text.length > 3) {
    element.setAttribute('textLength', '23');
    element.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
  element.textContent = text;
  return element;
}

export function paintConversationRankMarker(
  button: HTMLElement, index: number, ranks: readonly TurnRankValue[] | undefined,
  activeTurn: number | null, selected: boolean,
) {
  const graphic = svg('svg', { viewBox: '0 0 80 80', 'aria-hidden': 'true', focusable: 'false' });
  const hatchId = 'loop-rank-hatch-' + ++markerSequence;
  const defs = svg('defs', {});
  const hatch = svg('pattern', { id: hatchId, width: 5, height: 5, patternUnits: 'userSpaceOnUse' });
  hatch.append(svg('path', { d: 'M-1 1L1 -1M0 5L5 0M4 6L6 4', stroke: '#afbdcc', 'stroke-width': .85, opacity: .45 }));
  defs.append(hatch);
  graphic.append(defs, svg('circle', {
    cx: 40, cy: 40, r: 38.4, fill: '#10171d', stroke: selected ? '#93a4ad' : '#4a5965',
    'stroke-width': selected ? 1.6 : 1,
  }));
  const descriptions: string[] = [];
  labelCenters.forEach(([x, y], i) => {
    const { label: rank, fill, description } = conversationRankAppearance(ranks?.[i]);
    descriptions.push('Turn ' + (i + 1) + ', ' + description);
    const active = activeTurn === i + 1;
    const group = svg('g', { 'data-turn': i + 1, opacity: activeTurn && !active ? .53 : 1 });
    const shape = { d: quarter, transform: 'rotate(' + 90 * i + ' 40 40)' };
    const absent = rank === '○';
    group.append(svg('path', {
      ...shape, fill, stroke: active ? '#fffaf2' : absent ? '#81909e' : '#ffffff',
      'stroke-width': active ? 1.65 : 1, 'stroke-opacity': active || absent ? 1 : .24, 'stroke-linejoin': 'round',
    }));
    if (rank === '—') group.append(svg('path', { ...shape, fill: 'url(#' + hatchId + ')' }));
    if (absent) {
      group.append(svg('circle', { cx: x, cy: y, r: 3.6, fill: 'none', stroke: '#bdc8d0', 'stroke-width': 1.4 }));
    } else {
      group.append(label(rank, x, y, rank.length > 2 ? 10.4 : 11.8, rankTextColor(fill)));
    }
    graphic.append(group);
  });
  graphic.append(svg('circle', { cx: 40, cy: 40, r: 10.1, fill: '#161e25', stroke: activeTurn ? '#c4ccd2' : '#64737d', 'stroke-width': .9 }));
  if (activeTurn) {
    graphic.append(label('T' + activeTurn, 40, 40, 8.6, '#f1f4f5'));
  } else {
    const locator = svg('g', { fill: 'none', stroke: '#e8eef0', 'stroke-width': 1.4 });
    locator.append(
      svg('path', { d: 'M44.8 38.4C44.8 41.5 40 46 40 46S35.2 41.5 35.2 38.4a4.8 4.8 0 1 1 9.6 0Z', 'stroke-linejoin': 'round' }),
      svg('circle', { cx: 40, cy: 38.4, r: 1.55 }),
    );
    graphic.append(locator);
  }
  const summary = ['Point ' + (index + 1), ...descriptions, activeTurn ? 'Turn ' + activeTurn + ' highlighted' : 'All turns', 'Inspect point'].join('. ');
  button.replaceChildren(graphic);
  button.title = summary;
  button.setAttribute('aria-label', summary);
  button.setAttribute('aria-pressed', String(selected));
}
