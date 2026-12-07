import assert from 'node:assert/strict';
import test from 'node:test';
import { GET, POST } from '../apps/nextjs/src/app/office-demo/[[...asset]]/route';

const url = 'https://www.stakeoutsearch.com/office-demo';
const context = (asset?: string[]) => ({ params: Promise.resolve({ asset }) });

test('anonymous office visitors see the invitation form, without loading private assets', async () => {
  const entry = await GET(new Request(url), context());
  assert.equal(entry.status, 200);
  assert.match(entry.headers.get('cache-control') || '', /no-store/);
  assert.match(entry.headers.get('x-robots-tag') || '', /noindex/);
  const html = await entry.text();
  assert.match(html, /Invitation code/);
  assert.doesNotMatch(html, /scan\.js|R4 · C1/);
  for (const name of ['scan.js', 'evidence.js', 'agency-floor.svg', 'brooklyn-client-brief.pdf']) {
    const asset = await GET(new Request(url), context([name]));
    assert.equal(asset.status, 403);
    assert.equal(asset.headers.get('referrer-policy'), 'no-referrer');
  }
});

test('an invalid office invitation cannot issue a session', async () => {
  const request = new Request(url, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({ invite: 'invalid' }),
  });
  const result = await POST(request, context());
  assert.equal(result.status, 403);
  assert.equal(result.headers.get('set-cookie'), null);
});
