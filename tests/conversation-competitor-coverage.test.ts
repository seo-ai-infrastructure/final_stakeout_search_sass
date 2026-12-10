import assert from 'node:assert/strict';
import test from 'node:test';
import type { ObservedCompetitor } from '../packages/core/conversationObservations';
import { competitorCoverage } from '../apps/nextjs/src/lib/conversationCompetitorCoverage';

function entry(name: string, rank: number | null): ObservedCompetitor {
  return { name, rank, source: rank === null ? 'mention' : 'ordered_list', excerpt: rank === null ? name : rank + '. ' + name };
}

test('counts distinct known points including empty lists, preserves observed ranks and exact point receipts', () => {
  const points = [
    { id: 'a', number: 1, competitors: [entry('tracked spa', 2), entry('River-Spa', null), entry('River Spa', 4)] },
    { id: 'b', number: 2, competitors: [entry('River spa', 2), entry('North Spa', 1)] },
    { id: 'c', number: 3, competitors: [entry('RIVER SPA', null)] },
    { id: 'd', number: 4, competitors: [] },
    { id: 'e', number: 5 },
  ];
  const { readable, rows } = competitorCoverage([...points, points[0]], 'Tracked Spa');
  assert.equal(readable, 4);
  assert.deepEqual(rows.map(r => r.key), ['river spa', 'north spa']);
  assert.deepEqual([rows[0].best, rows[0].worst, rows[0].mentionOnly], [2, 4, 1]);
  assert.deepEqual(rows[0].locations.map(({id, number, evidence}) => [id, number, evidence.excerpt]), [
    ['a', 1, '4. River Spa'], ['b', 2, '2. River spa'], ['c', 3, 'RIVER SPA'],
  ]);
});

test('keeps mention-only results unranked and coverage local to its own turn', () => {
  const first = competitorCoverage([{ id: 'a', number: 1, competitors: [entry('Maple', null)] }], '');
  assert.equal(first.readable, 1);
  assert.deepEqual([first.rows[0].best, first.rows[0].worst, first.rows[0].mentionOnly], [null, null, 1]);
  const second = competitorCoverage([{ id: 'a', number: 1 }], '');
  assert.deepEqual(second, { readable: 0, rows: [] });
});

test('combines safe aliases across point receipts while keeping distinct businesses and target aliases out of that row', () => {
  const { rows, readable } = competitorCoverage([
    { id: 'west', number: 1, competitors: [
      entry('River & Birch LLC', 5), entry('Tracked & Sons, L.L.C.', 3),
    ] },
    { id: 'east', number: 2, competitors: [
      entry('River and Birch', null), entry('River and Birch | Service Center', 2),
      entry('River and Birchwood LLC', 1),
    ] },
  ], 'Tracked and Sons');
  assert.equal(readable, 2);
  assert.deepEqual(rows.map(row => row.name), ['River & Birch LLC', 'River and Birchwood LLC']);
  assert.deepEqual(rows[0].locations.map(({id, evidence}) => [id, evidence.excerpt]), [
    ['west', '5. River & Birch LLC'], ['east', '2. River and Birch | Service Center'],
  ]);
  assert.deepEqual([rows[0].locations.length, rows[0].best, rows[0].worst, rows[0].mentionOnly], [2, 2, 5, 0]);
});
