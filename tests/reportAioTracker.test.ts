import test from 'node:test';
import assert from 'node:assert/strict';
import { reportAioTracker } from '../apps/nextjs/src/lib/reportAioTracker';
import type { GridPinData } from '../apps/nextjs/src/components/GeoGridDashboard';
import type { AiPresenceData } from '../packages/core/aiFlags';

const presence = (patch: Partial<AiPresenceData> = {}): AiPresenceData => ({
  v: 288, status: 'parsed', identity: null, featured: null, named: false, listingCitedAsSource: false,
  listingInSources: null, websiteCited: false, advertised: false, suggestedId: null, citedSites: [], ...patch,
});
const pin = (id: string, triggered: boolean, flags: AiPresenceData | null = presence(), patch: Partial<GridPinData> = {}): GridPinData => ({
  id, rowIdx: 0, colIdx: 0, lat: 40, lng: -73, zip: '11743', city: 'Huntington', stateCode: 'NY', status: 'COMPLETED',
  rankFound: 3, topCompetitors: [], hasAiOverview: triggered, targetCitedInAi: false, aiOverviewText: null, aiCitations: [], videoUrl: null, proxyMeta: null,
  insights: { v: 1, finder: [], you: { pos: null, miles: null }, ads: [], adsAboveYou: null, ai: { shown: triggered, named: [], sources: [], ...(flags ? { presence: flags } : {}) } },
  ...patch,
});

test('report tracker respects raw no-AIO even when stored parsed evidence conflicts', () => {
  const s = reportAioTracker([
    pin('a', false, presence({ named: true, featured: { kind: 'card', card_position: 1, after_expansion: false }, citedSites: ['example.com'] })),
    pin('b', false, presence({ status: 'unparsed' })),
  ], 'Example Firm');
  assert.equal(s.triggered.length, 0);
  assert.equal(s.noOverview.length, 2);
  assert.equal(s.readable.length, 0);
  assert.equal(s.flags.featured.length, 0);
  assert.equal(s.citedDomains.length, 0);
  assert.deepEqual(s.points.map((p) => p.positionLabel), ['–', '–']);
  assert.equal(s.averagePosition, null);
});

test('flags overlap independently, while business appearances count each point once', () => {
  const s = reportAioTracker([pin('a', true, presence({
    featured: { kind: 'card', card_position: 2, after_expansion: false }, named: true,
    listingCitedAsSource: { links: 1, sentences: 1 }, websiteCited: 'verified',
    citedSites: ['https://www.example.com/a', 'example.com/b', 'maps.google.com'],
  }))], 'Example Firm');
  assert.equal(s.appeared.length, 1);
  for (const key of ['featured', 'named', 'listing', 'website'] as const) assert.equal(s.flags[key].length, 1);
  assert.deepEqual(s.citedDomains, ['example.com']);
});

test('no AIO, unread, confirmed absence and unnumbered presence stay separate; averages exclude markers', () => {
  const s = reportAioTracker([
    pin('no', false),
    pin('unread', true, presence({ status: 'unparsed' }), { proxyMeta: { isp: null, finderShown: null, rankFrom: null, aiPosition: 1 } }),
    pin('missing', true),
    pin('inline', true, presence({ featured: { kind: 'inline', sentence_index: 1 }, named: true })),
    pin('ranked', true, presence({ featured: { kind: 'card', card_position: 12, after_expansion: false } })),
    pin('failed', true, presence(), { status: 'FAILED' }),
  ], 'Example Firm');
  assert.deepEqual(s.points.map((p) => p.positionLabel), ['–', '?', 'Not included', 'Present', '#12']);
  assert.equal(s.unread.length, 1);
  assert.equal(s.readable.length, 3);
  assert.equal(s.appeared.length, 2);
  assert.equal(s.averagePosition, 12);
  assert.equal(s.flags.featuredInline.length, 1);
});

test('earlier readings preserve observed list positions without inventing detailed flags', () => {
  const s = reportAioTracker([pin('legacy', true, null, { targetCitedInAi: true, proxyMeta: { isp: null, finderShown: null, rankFrom: null, aiPosition: 3 } })], 'Example Firm');
  assert.equal(s.summary.length, 1);
  assert.equal(s.readable.length, 1);
  assert.equal(s.detailed.length, 0);
  assert.equal(s.points[0].positionLabel, '#3');
  assert.equal(s.flags.named.length, 0);
});
