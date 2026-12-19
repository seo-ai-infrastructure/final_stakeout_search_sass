import assert from 'node:assert/strict';
import test from 'node:test';
import { embedLayout, embedOneBox, embedReport, type EmbedPin } from '../apps/nextjs/src/lib/embedHtml';

const scan = {
  targetBusiness: 'Ada Heating', keyword: 'heating', gridSize: 2, city: null, stateCode: null,
  completedAt: null, arp: null, solv: null,
};
const panel = {
  status: 'COMPLETED', rankFound: null, topCompetitors: ['Maple Plumbing'],
  proxyMeta: { rankFrom: 'single_business', finderShown: false, privateField: 'DO_NOT_EXPOSE' },
};

test('OneBox ownership follows the displayed business, including the prospect view', () => {
  assert.equal(embedOneBox(panel, scan.targetBusiness), 'other');
  assert.equal(embedOneBox(panel, 'Maple Plumbing'), 'own');
  assert.equal(embedOneBox({ ...panel, rankFound: 1, topCompetitors: [scan.targetBusiness] }, scan.targetBusiness), 'own');
});

test('an incomplete list, a failed pin or a conflicting pack cannot grant a OneBox', () => {
  assert.equal(embedOneBox({ ...panel, proxyMeta: { rankFrom: 'map_pack' } }, scan.targetBusiness), null);
  assert.equal(embedOneBox({ ...panel, status: 'FAILED' }, scan.targetBusiness), null);
  assert.equal(embedOneBox({ ...panel, topCompetitors: [] }, scan.targetBusiness), 'unknown');
  assert.equal(embedOneBox({ ...panel, proxyMeta: { ...panel.proxyMeta, localPack: { moreButton: true } } }, scan.targetBusiness), 'unknown');
});

test('live maps and fallback grids distinguish both panels from list misses without exporting raw evidence', () => {
  const pins: EmbedPin[] = (['own', 'other', 'unknown', null] as const).map((oneBox, i) => ({
    rowIdx: Math.floor(i / 2), colIdx: i % 2, lat: 41 - Math.floor(i / 2) * .01, lng: -90 + i % 2 * .01,
    status: 'COMPLETED', rankFound: null, targetCitedInAi: null, oneBox,
  }));
  const layout = embedLayout(scan, pins, true);
  assert.ok(layout);
  for (const map of [layout, null]) {
    const html = embedReport(scan, pins, null, null, map);
    assert.match(html, /OneBox held by this business/);
    assert.match(html, /OneBox held by another business/);
    assert.match(html, /Local result unverified/);
    assert.match(html, /1-Box · Own panel \(1\)/);
    assert.match(html, /1-Box · Other business \(1\)/);
    assert.match(html, /1 of 4 rank in the top 3/);
    assert.match(html, /This business held 1 of 2 OneBox panels/);
    assert.doesNotMatch(html, /Maple Plumbing|DO_NOT_EXPOSE|proxyMeta/);
  }
});
