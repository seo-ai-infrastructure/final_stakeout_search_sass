import assert from 'node:assert/strict';
import test from 'node:test';
import { labOpen } from '../apps/nextjs/src/lib/labOffer';

test('Lab checkout stays open at and beyond the former Friday cutoff', () => {
  assert.equal(labOpen(Date.parse('2026-12-18T04:59:59.999Z')), true);
  assert.equal(labOpen(Date.parse('2026-12-18T05:00:00.000Z')), true);
  assert.equal(labOpen(Date.parse('2027-03-01T17:00:00.000Z')), true);
});
