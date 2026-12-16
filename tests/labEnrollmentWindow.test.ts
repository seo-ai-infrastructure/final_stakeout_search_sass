import assert from 'node:assert/strict';
import test from 'node:test';
import { labOpen } from '../apps/nextjs/src/lib/labOffer';

test('Lab checkout stays open through Thursday night and closes at Friday midnight Eastern', () => {
  assert.equal(labOpen(Date.parse('2026-12-18T04:59:59.999Z')), true);
  assert.equal(labOpen(Date.parse('2026-12-18T05:00:00.000Z')), false);
  assert.equal(labOpen(Date.parse('2026-12-18T05:00:00.001Z')), false);
});
