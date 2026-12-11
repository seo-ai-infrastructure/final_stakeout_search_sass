import assert from 'node:assert/strict';
import test from 'node:test';
import { labOpen } from '../apps/nextjs/src/lib/labOffer';

test('Lab checkout stays open through Friday night and closes at midnight Eastern', () => {
  assert.equal(labOpen(Date.parse('2026-12-12T04:59:59.999Z')), true);
  assert.equal(labOpen(Date.parse('2026-12-12T05:00:00.000Z')), false);
  assert.equal(labOpen(Date.parse('2026-12-12T05:00:00.001Z')), false);
});
