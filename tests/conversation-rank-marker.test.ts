import test from 'node:test';
import assert from 'node:assert/strict';
import { compactConversationPins, conversationMapInsets, conversationRankAppearance, pointMatchesRankFilter } from '../apps/nextjs/src/lib/conversationRankMarker';
import { rankColor, RANK_COLORS } from '../apps/nextjs/src/lib/gridColumns';

test('each measured turn uses its exact Chrome map color, including ranks past twenty', () => {
  for (const rank of [1, 2, 3, 4, 5, 6, 7, 8, 9, 20, 21, 46]) {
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
