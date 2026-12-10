import test from 'node:test';
import assert from 'node:assert/strict';
import { compactConversationPins, CONVERSATION_RANK_SCALE, conversationMapInsets, conversationRankAppearance, conversationRankTextColor, paintConversationRankMarker, pointMatchesRankFilter } from '../apps/nextjs/src/lib/conversationRankMarker';
import { rankColor, RANK_COLORS } from '../apps/nextjs/src/lib/gridColumns';

test('turns share the Chrome bands outside the Loop-specific fourth and fifth positions', () => {
  for (const rank of [1, 2, 3, 6, 7, 8, 9, 20, 21, 46]) {
    assert.deepEqual(conversationRankAppearance(rank), {
      label: '#' + rank, description: 'rank ' + rank, fill: rankColor('COMPLETED', rank),
    });
  }
  for (const missing of [null, undefined, 0, -1, 1.1, NaN]) {
    assert.equal(conversationRankAppearance(missing).label, '—');
    assert.equal(conversationRankAppearance(missing).fill, RANK_COLORS.pending);
  }
  assert.equal(conversationRankAppearance('M').label, 'M');
  const recommended = conversationRankAppearance({ kind:'recommendation', rank:null });
  assert.equal(recommended.label, 'R');
  assert.notEqual(recommended.fill, conversationRankAppearance(1).fill);
  assert.notEqual(recommended.fill, conversationRankAppearance('M').fill);
  assert.equal(conversationRankAppearance({ kind:'recommendation', rank:2 }).description, 'recommended in the lead snippet, list rank #2');
  assert.notEqual(conversationRankAppearance('M').fill, conversationRankAppearance(1).fill);
  assert.deepEqual(conversationRankAppearance('absent'), { label: '20+', description: '20+, business not found in the reviewed turn', fill: RANK_COLORS.none });
});

test('gold recommendations and the cyan and violet rank bands agree with the Loop legend, independently of Chrome', () => {
  const recommendation = conversationRankAppearance({kind:'recommendation',rank:4});
  assert.equal(recommendation.fill.toUpperCase(), '#FACC15');
  assert.equal(conversationRankTextColor(recommendation.fill).toUpperCase(), '#090D16');
  assert.equal(recommendation.label, 'R');
  assert.match(recommendation.description, /list rank #4/);

  for (const [rank, loopFill, chromeFill] of [[4,'#06B6D4','#C6B100'], [5,'#8B5CF6','#F7C701']] as const) {
    const position = conversationRankAppearance(rank);
    assert.equal(position.label, '#' + rank);
    assert.equal(position.fill.toUpperCase(), loopFill);
    assert.equal(conversationRankTextColor(position.fill).toUpperCase(), '#090D16');
    assert.equal(CONVERSATION_RANK_SCALE.find(band => band.label === position.label)?.fill, position.fill);
    assert.equal(rankColor('COMPLETED', rank).toUpperCase(), chromeFill);
  }
});

test('the marker paints its recommended quarter and outlined diamond gold and retains the independent ordinal', t => {
  // The marker uses the same SVG in MapLibre and Leaflet. Record its DOM output without starting a map.
  class MarkerNode {
    constructor(readonly tag: string) {}
    attributes = new Map<string,string>();
    children: MarkerNode[] = [];
    textContent = '';
    setAttribute(key: string, value: string) { this.attributes.set(key, value); }
    append(...nodes: MarkerNode[]) { this.children.push(...nodes); }
    replaceChildren(...nodes: MarkerNode[]) { this.children = nodes; }
    color(attribute: string) { return this.attributes.get(attribute)?.toUpperCase(); }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => previous ? Object.defineProperty(globalThis, 'document', previous) : Reflect.deleteProperty(globalThis, 'document'));
  Object.defineProperty(globalThis, 'document', {configurable: true, value: {createElementNS: (_namespace: string, name: string) => new MarkerNode(name)}});
  const button = new MarkerNode('button');
  paintConversationRankMarker(button as unknown as HTMLElement, 0, [{kind:'recommendation',rank:2}, 4, 5, 'M'], null, true);
  const turns = button.children[0].children.filter(node => node.attributes.has('data-turn'));
  const [first, fourth, fifth] = turns.map(group => group.children);
  assert.equal(first.find(node => node.tag === 'path')?.color('fill'), '#FACC15');
  const diamond = first.find(node => node.tag === 'rect');
  assert.ok(diamond);
  assert.equal(diamond.color('fill'), '#FACC15');
  assert.match(diamond.attributes.get('transform') ?? '', /rotate\(45\b/);
  assert.ok(diamond.attributes.get('stroke') && diamond.color('stroke') !== diamond.color('fill'));
  const text = first.find(node => node.tag === 'text');
  assert.equal(text?.color('fill'), '#090D16');
  assert.equal(text?.textContent, 'R');
  assert.equal(fourth.find(node => node.tag === 'path')?.color('fill'), '#06B6D4');
  assert.equal(fifth.find(node => node.tag === 'path')?.color('fill'), '#8B5CF6');
  assert.match(button.attributes.get('aria-label') ?? '', /Turn 1, recommended in the lead snippet, list rank #2/);
});

test('zoomed-out and crowded grids use compact pins; clearly separated nearby points keep their ranks legible', () => {
  const separated = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 22, y: 110 }];
  assert.equal(compactConversationPins(12, separated), false);
  assert.equal(compactConversationPins(11, separated), true);
  assert.equal(compactConversationPins(13, [...separated, { x: 150, y: 42 }]), true);
  assert.equal(compactConversationPins(12, [{x: 0, y: 0}]), false);
  assert.equal(compactConversationPins(12, [{x: 0, y: 0}, {x: 78, y: 0}]), true);
  assert.equal(compactConversationPins(12, [{x: 0, y: 0}, {x: 62, y: 62}]), false);
});

test('legend filters use the selected turn and count a lead recommendation with its retained numeric rank',()=>{
  const values=[{kind:'recommendation',rank:2}, 'M', 'absent', null] as const;
  for(const filter of ['recommended','top','mentioned','absent','unknown'] as const)
    assert.equal(pointMatchesRankFilter(values,null,filter),true);
  assert.equal(pointMatchesRankFilter(values,1,'recommended'),true);
  assert.equal(pointMatchesRankFilter(values,1,'top'),true);
  assert.equal(pointMatchesRankFilter(values,2,'recommended'),false);
  assert.equal(pointMatchesRankFilter(values,2,'mentioned'),true);
  assert.equal(pointMatchesRankFilter(values,3,'absent'),true);
  assert.equal(pointMatchesRankFilter(values,3,'none'),false);
  assert.equal(pointMatchesRankFilter([21],1,'none'),true);
  assert.equal(pointMatchesRankFilter([21],1,'absent'),false);
  assert.equal(pointMatchesRankFilter(values,4,'unknown'),true);
  assert.equal(pointMatchesRankFilter(undefined,1,'unknown'),true);
  assert.equal(pointMatchesRankFilter(undefined,1,'absent'),false);
  assert.equal(pointMatchesRankFilter(undefined,3,null),true);
});

test('fit padding protects the full marker, controls and attribution on desktop and phone maps',()=>{
  for(const [width,height] of [[1150,600],[375,460],[280,350]]){
    const p=conversationMapInsets(width,height);
    assert.ok(p.left>=44 && p.right>=44 && p.top>=44 && p.bottom>=44);
    assert.ok(p.right>p.left && p.bottom>p.top);
    assert.ok(p.left+p.right<width && p.top+p.bottom<height);
  }
});
