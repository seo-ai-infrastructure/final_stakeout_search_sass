import test from 'node:test';
import assert from 'node:assert/strict';
import { compactConversationPins, conversationRankAppearance } from '../apps/nextjs/src/lib/conversationRankMarker';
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
  assert.notEqual(conversationRankAppearance('M').fill, conversationRankAppearance(null).fill);
  assert.deepEqual(conversationRankAppearance('absent'), { label: '○', description: 'not mentioned', fill: 'none' });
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
