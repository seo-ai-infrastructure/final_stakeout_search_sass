import test from 'node:test';
import assert from 'node:assert/strict';
import { productHref, clientWorkspaceHref } from '../apps/nextjs/src/lib/productNavigation';

test('product navigation preserves a shared client without changing other query parameters', () => {
  assert.equal(productHref('/office', 'Brandon & Co'), '/office?client=Brandon+%26+Co');
  assert.equal(productHref('/profiles?tab=agents', 'broderick'), '/profiles?tab=agents&client=broderick');
  assert.equal(productHref('/scans', ''), '/scans');
  assert.equal(productHref('/learn', 'broderick'), '/learn');
});

test('client switcher stays in Office when selecting or clearing a client', () => {
  assert.equal(clientWorkspaceHref('/office', 'broderick'), '/office?client=broderick');
  assert.equal(clientWorkspaceHref('/office', ''), '/office');
  assert.equal(clientWorkspaceHref('/scans', 'a/b'), '/scans?client=a%2Fb');
});
