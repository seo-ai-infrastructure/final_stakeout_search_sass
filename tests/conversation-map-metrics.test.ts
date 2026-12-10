import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationMapMetrics } from '../apps/nextjs/src/lib/conversationMapMetrics';
import type { TurnRankValue } from '../apps/nextjs/src/lib/conversationTurnRank';

const lead = (rank: number | null): TurnRankValue => ({ kind: 'recommendation', rank });

test('visibility and retention use point cohorts while rank and ordinary mentions use individual turns', () => {
  const rows: [string, TurnRankValue[]][] = [
    ['a', [lead(3), 'M', 'absent', 2]],
    ['b', ['M', null, lead(null), 'absent']],
    ['c', ['absent', 1, 'M', lead(null)]],
    ['d', [4, 'absent', null, null]],
    ['e', [null, null, null, 'M']],
  ];
  assert.deepEqual(conversationMapMetrics(new Map(rows)), {
    firstKnown: 4, firstVisible: 3, retentionEligible: 2, retained: 1,
    knownTurns: 14, mentions: 4, rankedTurns: 4, averageRank: 2.5,
  });
});

test('unknowns leave empty denominators while verified absences produce measured zeroes', () => {
  const empty = { firstKnown: 0, firstVisible: 0, retentionEligible: 0, retained: 0,
    knownTurns: 0, mentions: 0, rankedTurns: 0, averageRank: null };
  assert.deepEqual(conversationMapMetrics(new Map()), empty);
  assert.deepEqual(conversationMapMetrics(new Map([['partial', [null, null]]])), empty);
  assert.deepEqual(conversationMapMetrics(new Map([['absent', ['absent', null, null, 'absent']]])),
    { ...empty, firstKnown: 1, knownTurns: 2 });
});
