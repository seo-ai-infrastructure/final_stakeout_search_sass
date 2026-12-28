import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const directory = 'apps/nextjs/public/research-files/';
const html = readFileSync(directory + 'library.html', 'utf8');
const csv = readFileSync(directory + 'sources.csv', 'utf8');

test('public library stays separate from owner data and scan tools', () => {
  assert.deepEqual(readdirSync(directory).sort(), ['library.html', 'playbooks.pdf', 'sources.csv', 'trial-notes.pdf']);
  for (const text of [html, csv]) {
    assert.doesNotMatch(text, /\/(?:admin|scans|api\/scans)\/|id="assets"|data:(?:video|audio)\/|data:image\/jpeg|["'](?:latitude|longitude|scanId|userId|accountId)["']\s*:/i);
  }
  const data = JSON.parse(html.match(/<script id="dataset" type="application\/json">([^<]+)<\/script>/)![1]);
  assert.deepEqual(Object.keys(data).sort(), ['C', 'D', 'P', 'catalog', 'cols', 'keys', 'topics']);
  assert.equal(data.D.length, 265);
  assert.equal(new Set(data.D.map((row: { id: string }) => row.id)).size, data.D.length);
  const notes = JSON.parse(html.match(/<script id="excerpts" type="application\/json">([^<]+)<\/script>/)![1]);
  assert.equal(notes.length, 20);
  for (const item of notes) {
    assert.ok(item.quote && item.where && item.url.startsWith('https://'));
    assert.ok(csv.includes(item.url));
  }
});

test('public page pins both inline scripts, limits connections and ships its downloads', () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2);
  for (const script of scripts) {
    const hash = createHash('sha256').update(script[1]).digest('base64');
    assert.ok(html.includes("'sha256-" + hash + "'"));
  }
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("form-action 'none'"));
  assert.ok(!html.includes("script-src 'unsafe-inline'"));
  for (const file of ['playbooks.pdf', 'trial-notes.pdf']) {
    assert.ok(html.includes('/research-files/' + file));
    assert.equal(readFileSync(directory + file).subarray(0, 5).toString(), '%PDF-');
  }
  assert.ok(html.includes('/research-files/sources.csv'));
});
