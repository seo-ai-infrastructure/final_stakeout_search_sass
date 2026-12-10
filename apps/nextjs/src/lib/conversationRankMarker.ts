import { RANK_COLORS, RANK_KEYS, RANK_SCALE, rankKey, rankTextColor, type RankKey } from './gridColumns';
import { conversationListRank, isTurnRecommendation, type TurnRankValue } from './conversationTurnRank';

export const RECOMMENDED_GOLD = '#FACC15';
const darkInk = '#090D16';
export const CONVERSATION_RANK_COLORS = { ...RANK_COLORS, four: '#06B6D4', five: '#8B5CF6' };
export const CONVERSATION_RANK_SCALE = RANK_KEYS.map((key, index) => ({
  key, label: key === 'none' ? '#21+' : RANK_SCALE[index][0], fill: CONVERSATION_RANK_COLORS[key],
}));

export function conversationRankTextColor(fill: string) {
  if (fill === RECOMMENDED_GOLD || fill === CONVERSATION_RANK_COLORS.four || fill === CONVERSATION_RANK_COLORS.five) return darkInk;
  return rankTextColor(fill);
}

// One annular quarter, rotated clockwise from the upper left. The gaps keep both
// the label and the colored face clear of the center glyph.
const quarter = 'M5.5 38.8A34.5 34.5 0 0 1 38.8 5.5L38.8 28.5A11.55 11.55 0 0 0 28.5 38.8Z';
const labelCenters = [[24, 24], [56, 24], [56, 56], [24, 56]];

export function conversationRankAppearance(value: TurnRankValue | undefined) {
  if (isTurnRecommendation(value)) return {
    label: 'R', fill: RECOMMENDED_GOLD,
    description: 'recommended in the lead snippet' + (value.rank ? ', list rank #' + value.rank : ''),
  };
  if (value === 'absent') return { label: '20+', description: '20+, business not found in the reviewed turn', fill: RANK_COLORS.none };
  if (value === 'M') return { label: 'M', description: 'business named without a numbered rank', fill: '#397b9a' };
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return { label: '#' + value, description: 'rank ' + value, fill: CONVERSATION_RANK_COLORS[rankKey('COMPLETED', value) ?? 'pending'] };
  }
  return { label: '—', description: 'rank unknown', fill: RANK_COLORS.pending };
}

export type ConversationRankFilter = RankKey | 'recommended' | 'mentioned' | 'absent' | 'unknown';

export function turnMatchesRankFilter(value: TurnRankValue | undefined, filter: ConversationRankFilter) {
  switch (filter) {
    case 'recommended': return isTurnRecommendation(value);
    case 'mentioned': return value === 'M';
    case 'absent': return value === 'absent';
    case 'unknown': return conversationRankAppearance(value).label === '—';
    default: {
      const rank = conversationListRank(value);
      return rank !== null && rank > 0 && Number.isSafeInteger(rank) && rankKey('COMPLETED', rank) === filter;
    }
  }
}

export function pointMatchesRankFilter(ranks: readonly TurnRankValue[] | undefined, turn: number | null, filter: ConversationRankFilter | null) {
  return !filter || (turn ? turnMatchesRankFilter(ranks?.[turn - 1], filter)
    : labelCenters.some((_, index) => turnMatchesRankFilter(ranks?.[index], filter)));
}

/** Include the full 80px marker and leave room for navigation and attribution. */
export function conversationMapInsets(width: number, height: number) {
  return {
    left: Math.min(56, Math.floor(width / 5)), right: Math.min(84, Math.floor(width / 4)),
    top: Math.min(56, Math.floor(height / 5)), bottom: Math.min(78, Math.floor(height / 4)),
  };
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
  activeTurn: number | null, selected: boolean, filter: ConversationRankFilter | null = null,
) {
  const graphic = svg('svg', { viewBox: '0 0 80 80', 'aria-hidden': 'true', focusable: 'false' });
  const quietPoint = !ranks?.some(value => value != null && value !== 'absent');
  graphic.append(svg('circle', {
    cx: 40, cy: 40, r: 38.4, fill: '#10171d', stroke: selected ? '#93a4ad' : '#4a5965',
    'stroke-width': selected ? 1.6 : quietPoint ? .7 : 1, 'stroke-opacity': quietPoint && !selected ? .55 : 1,
  }));
  const descriptions: string[] = [];
  labelCenters.forEach(([x, y], i) => {
    const { label: rank, fill, description } = conversationRankAppearance(ranks?.[i]);
    descriptions.push('Turn ' + (i + 1) + ', ' + description);
    const active = activeTurn === i + 1;
    const highlighted = (!activeTurn || active) && (!filter || turnMatchesRankFilter(ranks?.[i], filter));
    const unknown = rank === '—';
    const absent = rank === '20+';
    const group = svg('g', { 'data-turn': i + 1, opacity: highlighted ? 1 : .45 });
    const shape = { d: quarter, transform: 'rotate(' + 90 * i + ' 40 40)' };
    const recommended = rank === 'R';
    group.append(svg('path', {
      ...shape, fill, 'fill-opacity': unknown || absent ? .35 : 1,
      stroke: active ? '#fffaf2' : recommended ? RECOMMENDED_GOLD : absent ? '#ff918c' : '#ffffff',
      'stroke-width': active ? 1.65 : unknown || absent ? .8 : 1, 'stroke-opacity': active || recommended ? 1 : unknown || absent ? .52 : .24,
      'stroke-linejoin': 'round', ...(unknown ? { 'stroke-dasharray': '2 2.5' } : {}),
    }));
    // The diamond remains identifiable when compact mode hides the text.
    if (recommended) group.append(svg('rect', {
      x: x - 7.5, y: y - 7.5, width: 15, height: 15, rx: 2,
      transform: 'rotate(45 ' + x + ' ' + y + ')', fill, stroke: darkInk, 'stroke-width': 1.7,
    }));
    const textColor = unknown ? '#aab8c2' : absent ? '#ffc3bd' : conversationRankTextColor(fill);
    group.append(label(rank, x, y, rank.length > 2 ? 10.4 : 11.8, textColor));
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
  button.hidden = !pointMatchesRankFilter(ranks, activeTurn, filter);
  button.replaceChildren(graphic);
  button.title = summary;
  button.setAttribute('aria-label', summary);
  button.setAttribute('aria-pressed', String(selected));
}
