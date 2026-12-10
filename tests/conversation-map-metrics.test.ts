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
    byTurn: [
      { known: 4, visible: 3, eligible: 3, retained: 3 },
      { known: 3, visible: 2, eligible: 2, retained: 1 },
      { known: 3, visible: 2, eligible: 2, retained: 1 },
      { known: 4, visible: 3, eligible: 2, retained: 1 },
    ],
    firstKnown: 4, firstVisible: 3, retentionEligible: 2, retained: 1,
    knownTurns: 14, mentions: 4, rankedTurns: 4, averageRank: 2.5,
  });
});

test('unknowns leave empty denominators while verified absences produce measured zeroes', () => {
  const empty = { firstKnown: 0, firstVisible: 0, retentionEligible: 0, retained: 0,
    knownTurns: 0, mentions: 0, rankedTurns: 0, averageRank: null,
    byTurn: Array.from({ length: 4 }, () => ({known: 0, visible: 0, eligible: 0, retained: 0})),
  };
  assert.deepEqual(conversationMapMetrics(new Map()), empty);
  assert.deepEqual(conversationMapMetrics(new Map([['partial', [null, null]]])), empty);
  assert.deepEqual(conversationMapMetrics(new Map([['absent', ['absent', null, null, 'absent']]])),
    { ...empty, firstKnown: 1, knownTurns: 2,
      byTurn: empty.byTurn.map((turn, i) => ({...turn, known: i === 0 || i === 3 ? 1 : 0})),
    });
});

test('a later appearance stays outside the T1 cohort and an unread turn makes a gap in both series', () => {
  const metrics = conversationMapMetrics(new Map<string, TurnRankValue[]>([
    ['early', [lead(null), null, 2, 'absent']],
    ['late', ['absent', null, lead(8), 5]],
  ]));
  assert.deepEqual(metrics.byTurn, [
    { known: 2, visible: 1, eligible: 1, retained: 1 },
    { known: 0, visible: 0, eligible: 0, retained: 0 },
    { known: 2, visible: 2, eligible: 1, retained: 1 },
    { known: 2, visible: 1, eligible: 1, retained: 0 },
  ]);
  assert.equal(metrics.averageRank, 5);
  assert.equal(metrics.mentions, 0);
});
