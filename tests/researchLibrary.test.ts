import assert from 'node:assert/strict';
import test from 'node:test';
import { researchResponse, researchScope } from '../apps/nextjs/src/lib/researchLibrary';

const owner = { id: 'reviewer', role: 'ADMIN', teamOf: null };
const signedIn = { agent: false, getViewer: async () => owner };
const req = (q = '') => new Request('https://example.test/admin/research-library' + q);

test('private library denies anonymous, customer, delegated and agent sessions before reading any asset', async () => {
  for (const session of [
    { ...signedIn, getViewer: async () => null },
    { ...signedIn, getViewer: async () => { throw new Error('UNAUTHORIZED'); } },
    { ...signedIn, getViewer: async () => ({ ...owner, role: 'USER' }) },
    { ...signedIn, getViewer: async () => ({ ...owner, role: 'BLOCKED' }) },
    { ...signedIn, getViewer: async () => ({ ...owner, teamOf: 'agency' }) },
    { ...signedIn, agent: true },
  ]) {
    for (const q of ['', '?download=html', '?download=csv', '?download=pdf', '?download=notes']) {
      let loaded = false;
      const r = await researchResponse(req(q), session, async () => { loaded = true; return null; });
      assert.equal(r.status, 404);
      assert.equal(loaded, false);
      assert.match(r.headers.get('Cache-Control') ?? '', /no-store/);
      assert.match(r.headers.get('X-Robots-Tag') ?? '', /noindex/);
    }
  }
});

test('other administrators cannot select another account or an arbitrary key', async () => {
  const other = { ...signedIn, getViewer: async () => ({ ...owner, id: 'different' }) };
  assert.notEqual(await researchScope(other), await researchScope(signedIn));
  let reads = 0;
  const r = await researchResponse(req('?owner=reviewer&download=pdf'), other, async (scope, key) => {
    reads++;
    assert.equal(scope, 'research-library-v3.1:different');
    assert.equal(key, 'pdf');
    return null;
  });
  assert.equal(r.status, 404);
  assert.equal(reads, 1);
  for (const q of ['?download=other', '?download=notes&download=pdf', '?download=csv&download=html', '?download=']) {
    const bad = await researchResponse(req(q), signedIn, async () => { reads++; return null; });
    assert.equal(bad.status, 404);
  }
  assert.equal(reads, 1);
});

test('unreviewed content and storage errors fail closed', async () => {
  for (const load of [async () => 'broken', async () => { throw new Error('internal'); }]) {
    const r = await researchResponse(req(), signedIn, load);
    assert.equal(r.status, 503);
    assert.equal(await r.text(), 'Preview unavailable');
  }
});

test('source notes require the signed-in review scope and an approved file', async () => {
  const r = await researchResponse(req('?download=notes'), signedIn, async (scope, key) => {
    assert.equal(scope, 'research-library-v3.1:reviewer');
    assert.equal(key, 'notes');
    return null;
  });
  assert.equal(r.status, 404);
  const invalid = await researchResponse(req('?download=notes'), signedIn, async () => 'broken');
  assert.equal(invalid.status, 503);
  assert.match(invalid.headers.get('Cache-Control') ?? '', /no-store/);
});
